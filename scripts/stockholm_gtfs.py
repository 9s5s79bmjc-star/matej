"""Build Stockholm-area schedule cache from the public Trafiklab national archive.
No guessed trips. Only services valid by their calendar; archive vintage is retained.
"""
import csv, io, json, gzip, urllib.request, urllib.error, zipfile, tempfile
from pathlib import Path
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from collections import defaultdict

TODAY = datetime.now(ZoneInfo("Europe/Stockholm")).date()
DAYS = [(TODAY + timedelta(days=i)).strftime("%Y%m%d") for i in range(-1,101)]
DAYS_SET=set(DAYS)
WEEKDAY={d:datetime.strptime(d,"%Y%m%d").strftime("%A").lower() for d in DAYS}
ROOT = Path("stockholm-data")
ROOT.mkdir(exist_ok=True)
HEADERS = {"User-Agent": "StockholmRadar/1.0 (github.com/9s5s79bmjc-star/matej)"}
def request(url, timeout=100):
    return urllib.request.urlopen(urllib.request.Request(url,headers=HEADERS), timeout=timeout)
def inside(lat,lon):
    # Stockholm county, Uppsala, Arlanda, Södertälje, Nynäshamn, Norrtälje and archipelago
    return 58.73 <= lat <= 60.15 and 16.9 <= lon <= 19.8
def seconds(value):
    h,m,s=map(int,value.split(":"))
    return h*3600+m*60+s
def rows(z, file):
    if file not in z.namelist(): return
    with z.open(file) as raw:
        yield from csv.DictReader(io.TextIOWrapper(raw,encoding="utf-8-sig",newline=""))
def gzip_json(path, obj):
    tmp=path.with_suffix(".tmp")
    with gzip.open(tmp,"wt",encoding="utf-8",compresslevel=6) as f:
        json.dump(obj,f,ensure_ascii=False,separators=(",",":"))
    if tmp.stat().st_size>=95_000_000:
        tmp.unlink()
        return False
    tmp.replace(path)
    return True
def make(z, url, archive_date):
    services=defaultdict(set)
    for x in rows(z,"calendar.txt"):
        for day in DAYS:
            if x["start_date"]<=day<=x["end_date"] and x.get(WEEKDAY[day])=="1":
                services[x["service_id"]].add(day)
    for x in rows(z,"calendar_dates.txt"):
        day=x["date"]
        if day not in DAYS_SET: continue
        if x["exception_type"]=="1": services[x["service_id"]].add(day)
        elif x["exception_type"]=="2": services[x["service_id"]].discard(day)
    agencies={x.get("agency_id",""): [x.get("agency_name",""),x.get("agency_url","")] for x in rows(z,"agency.txt")}
    routes={}
    for x in rows(z,"routes.txt"):
        a=agencies.get(x.get("agency_id",""),["",""])
        routes[x["route_id"]]=[x.get("route_short_name",""),x.get("route_long_name",""),x.get("route_type",""),a[0],x.get("route_url") or a[1]]
    stops={}; nearby=set()
    for x in rows(z,"stops.txt"):
        try: lat,lon=float(x["stop_lat"]),float(x["stop_lon"])
        except (ValueError,TypeError): continue
        if not (-90<=lat<=90 and -180<=lon<=180): continue
        k=x["stop_id"]
        stops[k]=[x.get("stop_name",""),round(lat,6),round(lon,6),x.get("platform_code","")]
        if inside(lat,lon): nearby.add(k)
    trips={}
    for x in rows(z,"trips.txt"):
        if services.get(x["service_id"]) and x["route_id"] in routes:
            trips[x["trip_id"]]=[x["route_id"],x.get("trip_short_name",""),x.get("trip_headsign",""),sorted(services[x["service_id"]])]
    hits=set()
    for x in rows(z,"stop_times.txt"):
        k=x["trip_id"]
        if k in trips and x["stop_id"] in nearby: hits.add(k)
    tt=defaultdict(list)
    for x in rows(z,"stop_times.txt"):
        k=x["trip_id"]; sid=x["stop_id"]
        if k not in hits or sid not in stops: continue
        try:
            a=seconds(x.get("arrival_time") or x["departure_time"])
            b=seconds(x.get("departure_time") or x["arrival_time"])
            order=int(x["stop_sequence"])
        except (ValueError, KeyError, TypeError): continue
        if 0<=a<=b<=172800: tt[k].append((order,sid,a,b))
    used_stops=set(); used_routes=set(); out=[]
    for k, seq in tt.items():
        seq.sort()
        ss=[[s,a,b] for _,s,a,b in seq]
        if len(ss)<2 or any(ss[i][2]>ss[i+1][1] for i in range(len(ss)-1)): continue
        r,n,h,d=trips[k]
        used_routes.add(r);used_stops.update(s for s,_,_ in ss)
        out.append([k,r,n,h,d,ss])
    if not out or not any(DAYS[1] in t[4] for t in out):
        raise ValueError("archive has no valid Stockholm service for today")
    return {"source":url,"archive":archive_date,"dates":sorted({d for t in out for d in t[4]}),"generated":datetime.now(ZoneInfo("UTC")).isoformat(),
            "stops":{s:stops[s] for s in used_stops},"routes":{r:routes[r] for r in used_routes},"trips":out}
def get_sites():
    u="https://transport.integration.sl.se/v1/sites?expand=true"
    with request(u,45) as f: j=json.load(f)
    if not isinstance(j,list): raise ValueError("unexpected SL response")
    points=[{"id":x["id"],"name":x["name"],"lat":float(x["lat"]),"lon":float(x["lon"])}
            for x in j if x.get("lat") is not None and x.get("lon") is not None and inside(float(x["lat"]),float(x["lon"]))]
    if not points: raise ValueError("no stations")
    (ROOT/"sl-sites.json").write_text(json.dumps(points,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
try: get_sites()
except Exception as e: print("SL stations:",e)
for offset in range(1,9):
    d=TODAY-timedelta(days=offset)
    url=f"https://data.samtrafiken.se/trafiklab/gtfs-sverige-2/{d:%Y/%m}/sweden-{d:%Y%m%d}.zip"
    try:
        with tempfile.TemporaryFile() as temp:
            with request(url) as f:
                while chunk:=f.read(1024*1024): temp.write(chunk)
            temp.seek(0)
            with zipfile.ZipFile(temp) as z: data=make(z,url,d.isoformat())
        def coverage(items):
            counts=defaultdict(int)
            march_rows=0
            for t in items:
                for day in t[4]: counts[day]+=1
                march_rows+=any(day.startswith("202703") for day in t[4])
            return {"active_dates":sorted(counts),"active_through":max(counts,default=None),
                    "march_trip_records":march_rows,"march_departures":sum(n for day,n in counts.items() if day.startswith("202703")),
                    "trip_records":len(items),"departures_by_day":dict(sorted(counts.items()))}
        full=coverage(data["trips"])
        cache=full
        if not gzip_json(ROOT/"timetable.json.gz",data):
            near=set(DAYS[:5])
            data["trips"]=[[ *t[:4],[day for day in t[4] if day in near],t[5]] for t in data["trips"] if near.intersection(t[4])]
            cache=coverage(data["trips"])
            data["dates"]=cache["active_dates"]
            if not data["trips"] or not gzip_json(ROOT/"timetable.json.gz",data):
                raise ValueError("Cache too large; prior cache retained")
        meta={"generated":data["generated"],"requested_through":DAYS[-1],"source":url,"source_calendar":full,"radar_cache":cache}
        tmp=ROOT/"calendar-coverage.json.tmp"
        tmp.write_text(json.dumps(meta,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
        tmp.replace(ROOT/"calendar-coverage.json")
        print("GTFS calendar",full["active_through"],full["march_trip_records"],"March trip records; cache",cache["active_through"],cache["march_trip_records"])
        print(f"Saved {len(data['trips'])} actual GTFS trips, {len(data['stops'])} stops, {len(data['routes'])} routes from {url}")
        break
    except Exception as e: print(url,repr(e))
else:
    raise SystemExit("No usable archive; existing published cache is retained.")
