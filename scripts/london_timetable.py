import gzip
import csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, collections, re, tempfile
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit
OUT=pathlib.Path("london-data")
OUT.mkdir(exist_ok=True)
today=dt.datetime.now(ZoneInfo("Europe/London")).date()
dates=[today+dt.timedelta(days=i) for i in range(-1,3)]
feeds=[
 ("London","https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/london/"),
 ("Rail","https://storage.travelwhiz.app/generated-gtfs/gb-nationalrail.gtfs.zip"),
 ("Coach","https://storage.travelwhiz.app/generated-gtfs/uk-coach.gtfs.zip")]
def rows(z,n):
    if n not in z.namelist(): return
    with z.open(n) as f: yield from csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig"))
def secs(t):
    try:
        h,m,s=map(int,t.split(":"));return h*3600+m*60+s
    except (ValueError,AttributeError):return None
def mode(t,agency,feed):
    try:t=int(t)
    except:return None
    if t in (4,1000,1200) or 1000<=t<1200 or 1200<=t<1300: return None
    if feed=="Coach": return "coach" if t==3 or 200<=t<300 or 700<=t<800 else None
    if t in (5,6,7) or 1300<=t<1400:return "cable"
    if t==1 or 400<=t<500:return "tube"
    if t==0 or 900<=t<1000:return "dlr" if "docklands" in agency.lower() or "dlr" in agency.lower() else "tram"
    if t==2 or 100<=t<200:return "rail"
    if t==3 or t==11 or 200<=t<300 or 700<=t<800:return "bus"
    return None
def inside(p):return 51.27<=p[0]<=51.72 and -0.57<=p[1]<=0.36
shards=collections.defaultdict(list);counts=collections.Counter();errors=[];success=[];calendar_sources=[]
for feed,url in feeds:
    try:
        print("Downloading",feed,flush=True)
        with tempfile.TemporaryFile() as tmp:
            with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"London personal timetable map"}),timeout=120) as f:
                while chunk:=f.read(1024*1024):tmp.write(chunk)
            tmp.seek(0)
            with zipfile.ZipFile(tmp) as z:
                agencies={r["agency_id"]:r.get("agency_name","") for r in rows(z,"agency.txt")}
                routes={}
                for r in rows(z,"routes.txt"):
                    agency=agencies.get(r.get("agency_id"),"")
                    m=mode(r.get("route_type"),agency,feed)
                    if m:routes[r["route_id"]]=(r.get("route_short_name") or r.get("route_long_name") or r["route_id"],m,agency)
                stops={}
                local=set()
                for r in rows(z,"stops.txt"):
                    try:p=[float(r["stop_lat"]),float(r["stop_lon"])]
                    except:continue
                    if not (48<=p[0]<=61 and -11<=p[1]<=3):continue
                    k=r["stop_id"];stops[k]=[r.get("stop_name",""),round(p[0],5),round(p[1],5)]
                    if inside(p):local.add(k)
                cal={r["service_id"]:r for r in rows(z,"calendar.txt")}
                ex=collections.defaultdict(dict)
                for r in rows(z,"calendar_dates.txt"):ex[r["service_id"]][r["date"]]=r["exception_type"]
                def active(s,d):
                    ds=d.strftime("%Y%m%d");e=ex.get(s,{}).get(ds);c=cal.get(s,{})
                    return e=="1" or (e!="2" and c.get("start_date","")<=ds<=c.get("end_date","") and c.get(d.strftime("%A").lower())=="1")
                svc={s:[d for d in dates if active(s,d)] for s in set(cal)|set(ex)}
                trips={r["trip_id"]:(routes[r["route_id"]],svc[r["service_id"]],r.get("shape_id","")) for r in rows(z,"trips.txt") if r.get("route_id") in routes and svc.get(r.get("service_id"))}
                localtrips=set();calendar_touches=set()
                for r in rows(z,"stop_times.txt"):
                    if r["stop_id"] in local:
                        calendar_touches.add(r["trip_id"])
                        if r["trip_id"] in trips:localtrips.add(r["trip_id"])
                seq=collections.defaultdict(list)
                for r in rows(z,"stop_times.txt"):
                    k=r["trip_id"]
                    if k not in localtrips or r["stop_id"] not in stops:continue
                    a,d=secs(r.get("arrival_time")),secs(r.get("departure_time"))
                    if a is None:a=d
                    if d is None:d=a
                    if a is None:continue
                    try:q=int(r["stop_sequence"])
                    except:continue
                    seq[k].append((q,r["stop_id"],a,d))
                shape_ids={trips[k][2] for k in seq if trips[k][2]}
                shapes=collections.defaultdict(list)
                for r in rows(z,"shapes.txt"):
                    sid=r.get("shape_id")
                    if sid not in shape_ids:continue
                    try:
                        q=int(r["shape_pt_sequence"]);lat=round(float(r["shape_pt_lat"]),5);lon=round(float(r["shape_pt_lon"]),5)
                        if not (-90<=lat<=90 and -180<=lon<=180):continue
                    except (ValueError,TypeError,KeyError):continue
                    shapes[sid].append((q,lat,lon))
                for sid,pts in list(shapes.items()):
                    coords=[]
                    for _,lat,lon in sorted(pts):
                        p=[lat,lon]
                        if not coords or p!=coords[-1]:coords.append(p)
                    if len(coords)>=2:shapes[sid]=coords
                    else:del shapes[sid]
                print(feed,"usable shapes",len(shapes),flush=True)
                for k,st in seq.items():
                    st.sort()
                    if len(st)<2:continue
                    (name,m,agency),days,shape=trips[k]
                    if st[-1][2]<st[0][3]:continue
                    # Include only chunks where a trip is near London; retain full stops for detail.
                    windows=set()
                    for i,(_,sid,a,d) in enumerate(st):
                        if sid in local:
                            lo=st[max(i-1,0)][3];hi=st[min(i+1,len(st)-1)][2]
                            if hi>=lo:windows.update(range(max(0,lo//10800),min(16,hi//10800)+1))
                    if not windows:continue
                    record=[name,m,agency,[[sid,a,d] for _,sid,a,d in st],shape if shape in shapes else ""]
                    for day in days:
                        for w in windows:
                            actual=day+dt.timedelta(days=w//8)
                            if actual<today or actual>today+dt.timedelta(days=2):continue
                            key=(actual.isoformat(),w%8)
                            shards[key].append((day.isoformat(),record,stops,feed,shapes))
                    counts[m]+=1
                audit=calendar_audit(lambda n: rows(z,n),routes,today,calendar_touches)
                calendar_sources.append({"id":feed,"name":feed,"url":url,"status":"ok","source_calendar":audit})
                success.append(feed)
                print(feed,"done",len(seq),flush=True)
    except Exception as e:
        errors.append(feed+": "+str(e));print(errors[-1],flush=True)
if not success:raise SystemExit("No usable source")
files=[]
for (date,w),trips in shards.items():
    stations={};items=[];seen=set();geometries={}
    for service,record,stops,feed,shapes in trips:
        n,m,agency,st,shape=record
        key=(service,m,n,st[0][0],st[0][2],st[-1][0],st[-1][1])
        if key in seen:continue
        seen.add(key)
        for sid,a,d in st:stations[feed+":"+sid]=stops[sid]
        shape_key=feed+":"+shape if shape else ""
        if shape_key:geometries[shape_key]=shapes[shape]
        items.append([service,n,m,agency,[[feed+":"+sid,a,d] for sid,a,d in st],shape_key])
    filename=f"{date}-{w}.json.gz"
    with gzip.open(OUT/filename,"wt",encoding="utf-8",compresslevel=5) as f:
        json.dump({"stops":stations,"trips":items,"shapes":geometries},f,ensure_ascii=False,separators=(",",":"))
    files.append(filename)
(OUT/"index.json").write_text(json.dumps({"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"sources":success,"calendar_sources":calendar_sources,"errors":errors,"counts":dict(counts),"files":files,"geometry_version":1}),encoding="utf-8")
for pattern in ("????-??-??-?.json","????-??-??-?.json.gz"):
    for p in OUT.glob(pattern):
        if p.name not in files:p.unlink()
print(counts,errors,flush=True)
