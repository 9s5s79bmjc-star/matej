import csv, io, json, zipfile, urllib.request, datetime, collections, pathlib
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit
today=datetime.datetime.now(ZoneInfo("Europe/Madrid")).date()
# Public Mobility Database mirror, discovered from its published catalog.
from urllib.parse import urlparse
def download(url, limit=80000000):
    req=urllib.request.Request(url,headers={"User-Agent":"Toledo-public-transit-map/1.0"})
    with urllib.request.urlopen(req,timeout=90) as r:
        data=r.read(limit+1)
        if len(data)>limit: raise ValueError("File too large")
        return data
candidates=[]
try:
    cat=download("https://files.mobilitydatabase.org/feeds_v2.csv",30000000)
    for row in csv.DictReader(io.StringIO(cat.decode("utf-8-sig"))):
        values=[str(v or "") for v in row.values()]
        hay=" ".join(values).lower()
        if "unauto" not in hay and "download/1575" not in hay:continue
        if row.get("data_type","").lower() not in ("gtfs",""):continue
        for key,value in row.items():
            value=str(value or "").strip()
            host=urlparse(value).hostname
            if host in ("files.mobilitydatabase.org","storage.googleapis.com") and (".zip" in value or "latest" in key.lower()):
                candidates.append(value)
except Exception as e: print("Mobility catalog:",e)
candidates.append("https://gtfs-source-feeds.transit.land/es-nap-1575.zip")
errors=[]
for url in dict.fromkeys(candidates):
    try:
        raw=download(url)
        z=zipfile.ZipFile(io.BytesIO(raw))
        agency=z.read("agency.txt").decode("utf-8-sig")
        if "unauto" not in agency.lower():raise ValueError("Wrong agency")
        current=today.strftime("%Y%m%d")
        valid=False
        if "calendar.txt" in z.namelist():
            valid=any(r["start_date"]<=current<=r["end_date"] for r in csv.DictReader(io.StringIO(z.read("calendar.txt").decode("utf-8-sig"))))
        if "calendar_dates.txt" in z.namelist():
            valid=valid or any(r["date"]>=current and r["exception_type"]=="1" for r in csv.DictReader(io.StringIO(z.read("calendar_dates.txt").decode("utf-8-sig"))))
        if not valid:raise ValueError("Expired timetable")
        print("Validated Unauto source:",url)
        break
    except Exception as e:
        errors.append(str(e));print("Source failed:",url,e)
else:
    raise RuntimeError("No accessible valid Unauto GTFS: "+"; ".join(errors))
def rows(name):
    if name not in z.namelist(): return iter(())
    return csv.DictReader(io.TextIOWrapper(z.open(name),encoding="utf-8-sig"))
def secs(t):
    if not t:return None
    h,m,s=map(int,t.split(":"));return h*3600+m*60+s
dates=[today+datetime.timedelta(days=i) for i in range(-1,8)]
active={d:set() for d in dates}
for r in rows("calendar.txt"):
    for d in dates:
        key=d.strftime("%Y%m%d")
        if r["start_date"]<=key<=r["end_date"] and r[d.strftime("%A").lower()]=="1":active[d].add(r["service_id"])
for r in rows("calendar_dates.txt"):
    for d in dates:
        if r["date"]==d.strftime("%Y%m%d"):
            if r["exception_type"]=="1":active[d].add(r["service_id"])
            elif r["exception_type"]=="2":active[d].discard(r["service_id"])
routes={r["route_id"]:[r.get("route_short_name") or r["route_id"],r.get("route_long_name","")] for r in rows("routes.txt")}
stops={r["stop_id"]:[r.get("stop_name",""),float(r["stop_lat"]),float(r["stop_lon"]),r.get("stop_code","")] for r in rows("stops.txt") if r.get("stop_lat") and r.get("stop_lon")}
services=set().union(*active.values())
trips={r["trip_id"]:[r["route_id"],r["service_id"],r.get("trip_headsign",""),r.get("shape_id","")] for r in rows("trips.txt") if r["service_id"] in services}
times=collections.defaultdict(list)
for r in rows("stop_times.txt"):
    t=r["trip_id"]
    if t not in trips or r["stop_id"] not in stops:continue
    a=secs(r.get("arrival_time"));b=secs(r.get("departure_time"))
    if a is None or b is None:continue
    times[t].append([int(r["stop_sequence"]),r["stop_id"],a,b])
if not stops or not routes or not times:raise ValueError("No current timetable")
if not any(t[1] in active[today] for t in trips.values()):raise ValueError("No service today in source")
shapes=collections.defaultdict(list)
ids={t[3] for t in trips.values() if t[3]}
for r in rows("shapes.txt"):
    if r["shape_id"] in ids:shapes[r["shape_id"]].append([int(r["shape_pt_sequence"]),round(float(r["shape_pt_lat"]),6),round(float(r["shape_pt_lon"]),6)])
shapes={k:[x[1:] for x in sorted(v)] for k,v in shapes.items()}
dest=pathlib.Path("toledo-data");dest.mkdir(exist_ok=True)
def write(name,obj):
    (dest/name).write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
write("calendar.json",{"generated":datetime.datetime.now(datetime.timezone.utc).isoformat(),"sources":[{"id":"unauto","name":"Unauto Toledo","url":url,"status":"ok","source_calendar":calendar_audit(rows,routes,today)}]})
write("network.json",{"stops":stops,"routes":routes,"shapes":shapes,"source":url,"updated":datetime.datetime.now(datetime.timezone.utc).isoformat(),"dates":[d.isoformat() for d in dates]})
for d in dates:
    out=[]
    for k,t in trips.items():
        if t[1] not in active[d] or k not in times:continue
        seq=[x[1:] for x in sorted(times[k])]
        if len(seq)>1:out.append([k,t[0],t[2],t[3],seq])
    write(d.isoformat()+".json",out)
for f in dest.glob("????-??-??.json"):
    if f.stem not in {d.isoformat() for d in dates}:f.unlink()
print(len(stops),len(routes),len(trips),"stops/routes/trips")
