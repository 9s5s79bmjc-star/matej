import csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, collections, gzip, tempfile, math, hashlib
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit
OUT=pathlib.Path("rim-data")
OUT.mkdir(exist_ok=True)
TODAY=dt.datetime.now(ZoneInfo("Europe/Rome")).date()
DAYS=[TODAY+dt.timedelta(days=i) for i in (-1,0,1)]
FEEDS=[("rome","Roma Servizi per la Mobilità","https://romamobilita.it/sites/default/files/rome_static_gtfs.zip","https://romamobilita.it/sistemi-e-tecnologie/open-data/","CC BY 3.0; pouze pro podporu cestování","Europe/Rome")]
def get(url):
    return urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Rome public transport passenger information"}),timeout=90)
def rows(z,name):
    names=[n for n in z.namelist() if n.rsplit("/",1)[-1]==name]
    if names:
        with z.open(names[0]) as f: yield from csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig"))
def secs(v):
    try:
        h,m,s=map(int,v.split(":"))
        return h*3600+m*60+s if 0<=h<=72 and 0<=m<60 and 0<=s<60 else None
    except: return None
def mode(v):
    try: n=int(v)
    except: return None
    if n==0 or 900<=n<1000:return "tram"
    if n==1 or 400<=n<500:return "metro"
    if n==2 or 100<=n<200:return "rail"
    if n==11 or 800<=n<900:return "trolley"
    if n==3 or 200<=n<300 or 700<=n<800:return "bus"
def inside(p):return 41.65<=p[1]<=42.15 and 12.15<=p[2]<=12.85
def xy(a,b):return ((a[0]-b[0])*111)**2+((a[1]-b[1])*111*math.cos(math.radians(a[0])))**2
def snap(shape,stops):
    # Match ordered stops to actual shape vertices, never draw straight between stops.
    idx=0; result=[]
    for p in stops:
        if idx>=len(shape):return None
        k=min(range(idx,len(shape)),key=lambda i:xy(shape[i],p[1:3]))
        if xy(shape[k],p[1:3])>.25:return None
        result.append(k);idx=k
    return result if result[-1]>result[0] else None
def extract(z,key,tzdefault):
    agencies={r.get("agency_id",""):(r.get("agency_name",""),r.get("agency_timezone") or tzdefault) for r in rows(z,"agency.txt")}
    routes={}
    for r in rows(z,"routes.txt"):
        m=mode(r.get("route_type"))
        if m:
            a,tz=agencies.get(r.get("agency_id"),next(iter(agencies.values()),("",tzdefault)))
            name=r.get("route_short_name") or r.get("route_long_name") or r["route_id"]
            if m=="rail" and not (str(r.get("route_type"))=="109" or any(v in (name+" "+r.get("route_long_name","")).lower() for v in ("metromare","roma-lido","roma lido","termini-centocelle","termini centocelle","roma-viterbo","roma viterbo","piazzale flaminio"))):continue
            if m=="bus" and str(name).strip() in ("60","74","90"):m="trolley" if str(r.get("route_type"))=="11" else "bus"
            routes[r["route_id"]]=[name,m,a,tz]
    stops={}
    for r in rows(z,"stops.txt"):
        try:
            lat,lon=float(r["stop_lat"]),float(r["stop_lon"])
            if -90<=lat<=90 and -180<=lon<=180:stops[r["stop_id"]]=[r.get("stop_name",""),round(lat,5),round(lon,5),r.get("platform_code","")]
        except:pass
    cal={r["service_id"]:r for r in rows(z,"calendar.txt")}; ex=collections.defaultdict(dict)
    for r in rows(z,"calendar_dates.txt"):ex[r["service_id"]][r["date"]]=r["exception_type"]
    def active(s,d):
        ds=d.strftime("%Y%m%d");e=ex.get(s,{}).get(ds);c=cal.get(s,{})
        return e=="1" or (e!="2" and c.get("start_date","")<=ds<=c.get("end_date","") and c.get(d.strftime("%A").lower())=="1")
    svc={s:[d for d in DAYS if active(s,d)] for s in set(cal)|set(ex)}
    trips={r["trip_id"]:(r["route_id"],svc[r["service_id"]],r.get("shape_id",""),r.get("trip_headsign","")) for r in rows(z,"trips.txt") if r.get("route_id") in routes and svc.get(r.get("service_id"))}
    # Frequency-based trips without explicit individual departures are not invented.
    freq={r["trip_id"] for r in rows(z,"frequencies.txt")}
    trips={k:v for k,v in trips.items() if k not in freq}
    relevant=set()
    for r in rows(z,"stop_times.txt"):
        if r["trip_id"] in trips and r["stop_id"] in stops and inside(stops[r["stop_id"]]):relevant.add(r["trip_id"])
    seq=collections.defaultdict(list)
    for r in rows(z,"stop_times.txt"):
        k=r["trip_id"];s=r["stop_id"]
        if k not in relevant or s not in stops:continue
        a,d=secs(r.get("arrival_time")),secs(r.get("departure_time"))
        if a is None:a=d
        if d is None:d=a
        if a is None:continue
        try:seq[k].append((int(r["stop_sequence"]),s,a,d))
        except:pass
    wanted={trips[k][2] for k in seq if trips[k][2]}
    shapes=collections.defaultdict(list)
    for r in rows(z,"shapes.txt"):
        if r["shape_id"] not in wanted:continue
        try:
            lat,lon=float(r["shape_pt_lat"]),float(r["shape_pt_lon"])
            if -90<=lat<=90 and -180<=lon<=180:shapes[r["shape_id"]].append((int(r["shape_pt_sequence"]),round(lat,5),round(lon,5)))
        except:pass
    shapes={k:[[a,b] for _,a,b in sorted(v)] for k,v in shapes.items() if len(v)>1}
    outst={};outr={};outsh={};out=[];matchcache={}
    for k,v in seq.items():
        v.sort()
        if len(v)<2 or any(a>d or (i and a<v[i-1][3]) for i,(_,s,a,d) in enumerate(v)):continue
        r,days,sh,head=trips[k];route=routes[r]
        if False:continue
        key2=(sh,tuple(s for _,s,_,_ in v))
        if key2 not in matchcache:matchcache[key2]=snap(shapes[sh],[stops[s] for _,s,_,_ in v]) if sh in shapes else None
        indices=matchcache[key2]
        if indices:outsh[sh]=shapes[sh]
        for _,s,_,_ in v:outst[s]=stops[s]
        outr[r]=route[:3]
        try:zone=ZoneInfo(route[3])
        except:continue
        # GTFS day starts at local noon minus 12 actual hours, also during DST.
        for day in days:
            base=int(dt.datetime.combine(day,dt.time(12),zone).timestamp())-43200
            out.append([r,head,base,[[s,a,d,q] for q,s,a,d in v],sh if indices else "",indices or [],k,day.strftime("%Y%m%d")])
    source_calendar=calendar_audit(lambda name:rows(z,name),set(routes),TODAY)
    return {"stops":outst,"routes":outr,"shapes":outsh,"trips":out,"frequencyOmitted":len(freq),"source_calendar":source_calendar}
def split_cache(data):
    # Generate independent bounded chunks, preserving all validated trips.
    # Each part has the reference dictionaries needed by its own trips.
    def chunk(trips):
        ss={st[0] for t in trips for st in t[3]}
        rr={t[0] for t in trips}
        sh={t[4] for t in trips if t[4]}
        part={"stops":{k:data["stops"][k] for k in ss},
              "routes":{k:data["routes"][k] for k in rr},
              "shapes":{k:data["shapes"][k] for k in sh},"trips":trips}
        raw=gzip.compress(json.dumps(part,ensure_ascii=False,separators=(",",":"),sort_keys=True).encode(),mtime=0)
        if len(raw)<=12*1024*1024:
            yield raw
        elif len(trips)>1:
            mid=len(trips)//2
            yield from chunk(trips[:mid])
            yield from chunk(trips[mid:])
        else:
            raise ValueError("one trip exceeds cache part size")
    # Compact partition by actual service day first.
    for day in sorted({t[7] for t in data["trips"]}):
        day_trips=[t for t in data["trips"] if t[7]==day]
        yield from chunk(day_trips)
manifest={"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"sources":[]}
for key,name,url,source,lic,tz in FEEDS:
    entry={"id":key,"name":name,"source":source,"license":lic}
    try:
        # The same public, attributed Roma feed is also catalogued at MobilityDatabase
        # (mdb-1294); italy-data/index.json confirms matching service dates and counts.
        candidates=[url,"https://files.mobilitydatabase.org/mdb-1294/latest.zip"]
        errors=[]
        for candidate in candidates:
            try:
                with tempfile.TemporaryFile() as f:
                    with get(candidate) as remote:
                        total=0
                        while chunk:=remote.read(1024*1024):
                            total+=len(chunk)
                            if total>250*1024*1024:raise ValueError("feed exceeds size limit")
                            f.write(chunk)
                    f.seek(0)
                    with zipfile.ZipFile(f) as z:data=extract(z,key,tz)
                if not data["trips"]:raise ValueError("no valid services for dates")
                entry["download_url"]=candidate
                break
            except Exception as exc:
                errors.append(candidate+": "+str(exc))
                print("Rome source attempt failed:",errors[-1],flush=True)
        else:
            raise ValueError("; ".join(errors))
        parts=list(split_cache(data))
        files=[]
        for encoded in parts:
            filename=key+"-"+hashlib.sha256(encoded).hexdigest()[:16]+".json.gz"
            if filename not in files:files.append(filename)
            (OUT/filename).write_bytes(encoded)
        entry.update(count=len(data["trips"]),mapped=sum(bool(t[4]) for t in data["trips"]),files=files,file=files[0],status="ok",source_calendar=data["source_calendar"])
        for old in OUT.glob(key+"*.json.gz"):
            if old.name not in files:old.unlink()
    except Exception as e:
        print(name,str(e));entry.update(status="error",error=str(e)[:150])
        # Preserve previous valid files; do not advertise a failed new import.
        try:
            old=json.loads((OUT/"manifest.json").read_text())
            prior=next(x for x in old["sources"] if x["id"]==key and x["status"] in ("ok","retained"))
            files=prior.get("files") or [prior["file"]]
            if files and all((OUT/f).is_file() for f in files):
                entry={**prior,"status":"retained","error":str(e)[:150],"generated":prior.get("generated") or old["generated"]}
        except (OSError,ValueError,KeyError,StopIteration):pass
    manifest["sources"].append(entry)
    print(entry,flush=True)
(OUT/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2))
