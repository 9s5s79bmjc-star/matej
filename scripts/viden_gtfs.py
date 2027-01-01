"""Build a three-service-day Vienna regional GTFS fallback; no synthetic trips."""
import collections, csv, datetime as dt, gzip, html.parser, io, json, math, pathlib, re, shutil, tempfile, urllib.request, urllib.parse, zipfile
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit, write_calendar_index
CALENDAR_REFRESHED=set()
BASE=pathlib.Path(__file__).resolve().parents[1]
OUT=BASE/"viden-data"
LIST="https://api.transitous.org/source-data/processed/"
WL="https://www.wienerlinien.at/ogd_realtime/doku/ogd/gtfs/gtfs.zip"
UA="ViennaTransportRadar/2.0 (+https://github.com/9s5s79bmjc-star/matej/issues)"
T=ZoneInfo("Europe/Vienna")
TODAY=dt.datetime.now(T).date()
DAYS=[TODAY+dt.timedelta(days=i) for i in range(-1,3)]
DATES=[d.strftime("%Y%m%d") for d in DAYS]
EPOCH=[int(dt.datetime.combine(d,dt.time(12),T).timestamp())-43200 for d in DAYS]
def get(url): return urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":UA,"Accept":"*/*"}),timeout=120)
class Links(html.parser.HTMLParser):
    def __init__(self): super().__init__(); self.href=[]
    def handle_starttag(self,tag,attrs):
        if tag=="a":
            href=dict(attrs).get("href")
            if href:self.href.append(href)
def discover():
    # The Transitous project documents this public directory for bulk source downloads.
    # Inspect only its index and an explicitly linked Austria folder, not the whole corpus.
    with get(LIST) as f: content=f.read(4_000_000).decode("utf-8","replace")
    parser=Links(); parser.feed(content)
    links=[urllib.parse.urljoin(LIST,x) for x in parser.href]
    folder=[u for u in links if u.rstrip("/").lower().endswith(("/at","/austria")) and u.startswith(LIST)]
    for u in folder[:1]:
        with get(u) as f: p=Links();p.feed(f.read(4_000_000).decode("utf-8","replace"))
        links.extend(urllib.parse.urljoin(u,x) for x in p.href)
    return [u for u in links if u.startswith(LIST) and urllib.parse.urlparse(u).path.lower().endswith(".zip")]
def candidates(links,needle):
    # The timetable year turns over on the second Sunday of December.
    yr=TODAY.year; first=dt.date(yr,12,1); second=first+dt.timedelta(days=((6-first.weekday())%7)+7)
    year=yr+(TODAY>=second)
    matches=[u for u in links if needle.lower() in urllib.parse.unquote(u).lower()]
    return sorted(matches,key=lambda u: str(year) not in u)[:2]
def rows(z,name):
    names={pathlib.PurePosixPath(x).name:x for x in z.namelist()}
    if name not in names:return iter(())
    return csv.DictReader(io.TextIOWrapper(z.open(names[name]),encoding="utf-8-sig",newline=""))
def sec(s):
    try:
        h,m,v=map(int,s.split(":"));return h*3600+m*60+v
    except (ValueError,AttributeError):return None
def near(p):return 47.65<=p[0]<=48.9 and 15.4<=p[1]<=17.9
def number(x):
    try:
        f=float(x);return f if math.isfinite(f) else None
    except (TypeError,ValueError):return None
def mode(x):
    try:x=int(x)
    except (TypeError,ValueError):return "OTHER"
    if x==0 or 900<=x<1000:return "TRAM"
    if x==1 or 400<=x<500:return "SUBWAY"
    if x==2 or 100<=x<200:return "NIGHT_RAIL" if x==105 else "SUBURBAN" if x==109 else "HIGHSPEED_RAIL" if x==101 else "REGIONAL_RAIL" if x in (106,107) else "RAIL"
    if x==3 or 700<=x<900:return "BUS"
    if 200<=x<300:return "COACH"
    if x==4 or 1000<=x<1100:return "FERRY"
    if 1100<=x<1200:return "AIRPLANE"
    return "OTHER"
def extract(z,key,source):
    services=collections.defaultdict(set)
    for r in rows(z,"calendar.txt"):
        for i,d in enumerate(DAYS):
            if r.get("start_date","")<=DATES[i]<=r.get("end_date","") and r.get(("monday","tuesday","wednesday","thursday","friday","saturday","sunday")[d.weekday()])=="1":
                services[r["service_id"]].add(i)
    for r in rows(z,"calendar_dates.txt"):
        if r.get("date") not in DATES:continue
        i=DATES.index(r["date"])
        if r.get("exception_type")=="1":services[r["service_id"]].add(i)
        elif r.get("exception_type")=="2":services[r["service_id"]].discard(i)
    agency={r.get("agency_id",""):r.get("agency_name","") for r in rows(z,"agency.txt")}
    routes={}
    for r in rows(z,"routes.txt"):
        m=mode(r.get("route_type"))
        if m=="AIRPLANE":continue
        routes[r["route_id"]]=[r.get("route_short_name") or r.get("route_long_name") or r["route_id"],agency.get(r.get("agency_id",""),next(iter(agency.values()),key)),m]
    allstops={}
    local=set()
    for r in rows(z,"stops.txt"):
        lat,lon=number(r.get("stop_lat")),number(r.get("stop_lon"))
        if lat is None or lon is None or abs(lat)>90 or abs(lon)>180:continue
        p=[round(lat,6),round(lon,6)]
        allstops[r["stop_id"]]=[r.get("stop_name",""),*p,r.get("platform_code") or "",r.get("stop_code") or ""]
        if near(p):local.add(r["stop_id"])
    trips={}
    for r in rows(z,"trips.txt"):
        days=services.get(r.get("service_id"))
        route=routes.get(r.get("route_id"))
        if days and route:trips[r["trip_id"]]=[route,sorted(days),r.get("shape_id",""),r.get("trip_headsign",""),r.get("trip_short_name","")]
    if not trips or not local:raise ValueError(f"{key}: no valid schedules in {DATES}")
    times=collections.defaultdict(list)
    touches=set();calendar_touches=set()
    for r in rows(z,"stop_times.txt"):
        tid,sid=r.get("trip_id"),r.get("stop_id")
        if sid in local:calendar_touches.add(tid)
        if tid not in trips or sid not in allstops:continue
        a,d=sec(r.get("arrival_time")),sec(r.get("departure_time"))
        if a is None and d is None:continue
        if a is None:a=d
        if d is None:d=a
        if a>d:d=a
        try: seq=int(r.get("stop_sequence",""))
        except (ValueError,TypeError):continue
        times[tid].append([seq,sid,a,d,number(r.get("shape_dist_traveled"))])
        if sid in local:touches.add(tid)
    freq=collections.defaultdict(list)
    for r in rows(z,"frequencies.txt"):
        a,b=sec(r.get("start_time")),sec(r.get("end_time"))
        try:h=int(r["headway_secs"])
        except (ValueError,KeyError):continue
        if a is not None and b is not None and h>0 and b>a:freq[r["trip_id"]].append([a,b,h,r.get("exact_times")=="1"])
    result=[];used_stops={};stop_list=[];used_shapes=set()
    for tid in sorted(touches):
        ss=sorted(times[tid])
        if len(ss)<2 or ss[-1][2]<ss[0][3]:continue
        if any(b[2]<a[3] for a,b in zip(ss,ss[1:])):continue
        route,days,shape,head,short=trips[tid]
        st=[]
        for _,sid,a,d,dist in ss:
            if sid not in used_stops:used_stops[sid]=len(stop_list);stop_list.append(allstops[sid])
            st.append([used_stops[sid],a,d,dist])
        if shape and all(x[3] is not None for x in st) and all(b[3]>=a[3] for a,b in zip(st,st[1:])):used_shapes.add(shape)
        else:shape=""
        # Use trip/service number for trains where it is supplied and meaningful.
        name=short if route[2] in ("RAIL","NIGHT_RAIL","HIGHSPEED_RAIL","REGIONAL_RAIL") and short else route[0]
        result.append([tid,name,route[1],route[2],days,shape,st,freq.get(tid,[]),head])
    shape_rows=collections.defaultdict(list)
    for r in rows(z,"shapes.txt"):
        sid=r.get("shape_id")
        if sid not in used_shapes:continue
        lat,lon,dist=number(r.get("shape_pt_lat")),number(r.get("shape_pt_lon")),number(r.get("shape_dist_traveled"))
        try: seq=int(r["shape_pt_sequence"])
        except (ValueError,KeyError):continue
        if lat is not None and lon is not None and dist is not None:shape_rows[sid].append([seq,round(lat,5),round(lon,5),round(dist,3)])
    shapes={}
    for sid,pts in shape_rows.items():
        pts.sort()
        if len(pts)>1 and pts[-1][3]>pts[0][3] and all(b[3]>=a[3] for a,b in zip(pts,pts[1:])):
            # Keep ordered shape data. Thin only unusually dense shapes, preserving endpoints.
            step=max(1,len(pts)//700)
            shapes[sid]=[p[1:] for p in pts[::step]]+([pts[-1][1:]] if (len(pts)-1)%step else [])
    if not result:raise ValueError(f"{key}: no Vienna-area trips")
    audit=calendar_audit(lambda n: rows(z,n), routes, TODAY, calendar_touches)
    return {"source_calendar":audit,"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"key":key,"source":source,"dates":DATES,"starts":EPOCH,"stops":stop_list,"trips":result,"shapes":shapes}
def build(key,urls,source):
    for url in urls:
        try:
            print("Fetching",key,url,flush=True)
            with tempfile.TemporaryDirectory() as d:
                p=pathlib.Path(d)/"input.zip"
                with get(url) as f,p.open("wb") as w:shutil.copyfileobj(f,w)
                with zipfile.ZipFile(p) as z:data=extract(z,key,source)
                OUT.mkdir(exist_ok=True)
                report=data.pop("source_calendar")
                target=OUT/(key+".json.gz");temp=OUT/(key+".tmp.gz")
                with gzip.open(temp,"wt",encoding="utf8",compresslevel=6) as f:json.dump(data,f,ensure_ascii=False,separators=(",",":"))
                if temp.stat().st_size>40_000_000:temp.unlink();raise ValueError("fallback exceeds reasonable size")
                temp.replace(target)
                side=OUT/(key+"-calendar.json");tmp=side.with_suffix(".tmp")
                tmp.write_text(json.dumps({"generated":data["generated"],"sources":[{"id":key,"name":source,"url":url,"status":"ok","source_calendar":report}]},ensure_ascii=False,separators=(",",":")),encoding="utf-8");tmp.replace(side)
                CALENDAR_REFRESHED.add(key)
                print(key,len(data["stops"]),len(data["trips"]),len(data["shapes"]),"stops/trips/shapes",flush=True)
                return True
        except Exception as e:print("Failed",key,type(e).__name__,str(e)[:250],flush=True)
    return False
def main():
    try:links=discover()
    except Exception as e:print("Transitous directory unavailable",e,flush=True);links=[]
    mvo="Mobilitätsverbünde Österreich OG · https://data.mobilitaetsverbuende.at/ (via Transitous)"
    east=build("vor",candidates(links,"PTA-Eastern-Region-Flex"),mvo)
    rail=build("rail",candidates(links,"Railway-Current-Reference-Data"),mvo)
    # Official Vienna source provides local vehicles even if regional archive is unavailable.
    wl=build("wienerlinien",[WL],"Wiener Linien · CC BY 4.0 · https://www.wienerlinien.at/de/open-data")
    # Add the cross-border catchment with published, open feeds. The same geographic
    # extraction preserves full journeys touching the radar region.
    extra=[
      ("idsbk-city", ["https://www.arcgis.com/sharing/rest/content/items/aba12fd2cbac4843bc7406151bc66106/data"], "IDS BK · https://www.idsbk.sk/system/open-data/"),
      ("idsbk-region", ["https://bidsk.maps.arcgis.com/sharing/rest/content/items/5d604594faec4147b37a37adf9a94da5/data"], "IDS BK · https://www.idsbk.sk/system/open-data/"),
      ("idsjmk", ["https://kordis-jmk.cz/gtfs/gtfs.zip","https://www.arcgis.com/sharing/rest/content/items/379d2e9a7907460c8ca7fda1f3e84328/data"], "KORDIS JMK · CC BY 4.0 · https://data.brno.cz/datasets/379d2e9a7907460c8ca7fda1f3e84328/about"),
      ("hu-mav", ["https://jbb.ghsq.de/gtfs/hu-m%C3%A1v_szem%C3%A9lysz%C3%A1ll%C3%ADt%C3%A1si_zrt..gtfs.zip"], "MÁV passenger rail schedules via public Transitous/JBB source · https://www.mavcsoport.hu/"),
      ("hu-gysev", ["https://jbb.ghsq.de/gtfs/hu-gysev_zrt..gtfs.zip"], "GYSEV rail via public Transitous/JBB source · https://www.gysev.hu/"),
      ("czptt", ["https://motis.obehy.cz/get-feeds/cz-czptt-gtfs.zip"], "CZPTT / Obehy.cz · CC0-1.0 · https://motis.obehy.cz/"),
    ]
    completed=[build(key,urls,source) for key,urls,source in extra]
    # The official combined bus archive contains regional and municipal operators.
    # Split, publicly listed sources are a fallback if the combined archive fails.
    # Remove obsolete split snapshots when the combined source is refreshed.
    hu=build("hu-bus",["https://gtfs.kti.hu/public-gtfs/volanbusz_gtfs.zip"],"MÁV Személyszállítás / Volánbusz · CC0-1.0 · https://napportal.kozut.hu/en/#/informations/toc/")
    completed.append(hu)
    split=[
      ("hu-regional","https://jbb.ghsq.de/gtfs/hu-m%C3%A1v_szem%C3%A9lysz%C3%A1ll%C3%ADt%C3%A1si_zrt._-_helyk%C3%B6zi_busz.gtfs.zip"),
      ("hu-gyor","https://jbb.ghsq.de/gtfs/hu-m%C3%A1v_szem%C3%A9lysz%C3%A1ll%C3%ADt%C3%A1si_zrt._-_gy%C5%91r.gtfs.zip"),
      ("hu-sopron","https://jbb.ghsq.de/gtfs/hu-m%C3%A1v_szem%C3%A9lysz%C3%A1ll%C3%ADt%C3%A1si_zrt._-_sopron.gtfs.zip"),
      ("hu-moson","https://jbb.ghsq.de/gtfs/hu-m%C3%A1v_szem%C3%A9lysz%C3%A1ll%C3%ADt%C3%A1si_zrt._-_mosonmagyar%C3%B3v%C3%A1r.gtfs.zip"),
    ]
    if hu:
        for key,_ in split:
            (OUT/(key+".json.gz")).unlink(missing_ok=True)
            (OUT/(key+"-calendar.json")).unlink(missing_ok=True)
    else:
        completed.extend(build(key,[url],"MÁV bus timetables via public Transitous/JBB source · https://www.mavcsoport.hu/") for key,url in split)
    write_calendar_index(OUT,CALENDAR_REFRESHED)
    if not (east or rail or wl or any(completed)):raise SystemExit("No up-to-date GTFS source was obtained; existing files retained")
if __name__=="__main__":main()
