import csv, datetime as dt, json, math, os, re, tempfile, urllib.request, zipfile, io, sys
from collections import defaultdict
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit, write_calendar_index
SOURCES={
 "pid":("https://data.pid.cz/PID_GTFS.zip","PID / ROPID a IDSK – CC BY, upravený výřez"),
 "jmk":("https://kordis-jmk.cz/gtfs/gtfs.zip","KORDIS JMK / otevřená data IDS JMK – upravený výřez"),
 "duk":("https://www.spojenka.cz/jrdata/jizdnirady-gtfs.zip","Spojenka / CIS JŘ a SŽ – nekomerční geografický výřez"),
 "plzen":("https://www.spojenka.cz/jrdata/jizdnirady-gtfs.zip","Spojenka / CIS JŘ a SŽ – Plzeňský kraj, přibližný nekomerční výřez"),
 "jih":("https://www.spojenka.cz/jrdata/jizdnirady-gtfs.zip","Spojenka / CIS JŘ a SŽ – Jihočeský kraj, přibližný nekomerční výřez"),
 "pmdp":("https://jizdnirady.pmdp.cz/jr/gtfs","PMDP – CC BY 4.0, upravený výřez")}
BOUNDS={"plzen":(48.93,50.12,12.32,14.03),"jih":(48.55,49.70,13.50,15.65)}
def rows(z,n):
    if n not in z.namelist(): return
    with z.open(n) as f:
        yield from csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig"))
def coord(a,b):
    try:
        p=[round(float(a),5),round(float(b),5)]
        return p if -90<=p[0]<=90 and -180<=p[1]<=180 else None
    except (ValueError,TypeError): return None
def sec(x):
    try:
        h,m,s=map(int,x.split(":"))
        return h*3600+m*60+s
    except (ValueError,AttributeError): return None
def dist(a,b):
    return math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*111195*math.cos(math.radians((a[0]+b[0])/2)))
def mode(x):
    try: n=int(x)
    except: return "ostatni"
    if n==0 or 900<=n<1000: return "tram"
    if n==1 or 400<=n<500: return "metro"
    if n==2 or 100<=n<200 or 300<=n<400: return "vlak"
    if n==3 or 200<=n<300 or 700<=n<800: return "bus"
    if n==4 or 1000<=n<1100 or n==1200: return "lod"
    if n==11 or 800<=n<900: return "trolej"
    if n in (5,6,7) or 1300<=n<1500: return "lan"
    return "ostatni"
def prepare(key):
    url,label=SOURCES[key]
    today=dt.datetime.now(ZoneInfo("Europe/Prague")).date()
    dates=[today+dt.timedelta(days=i) for i in range(-1,4)]
    ds=[d.strftime("%Y%m%d") for d in dates]
    with tempfile.TemporaryFile() as f:
        with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Personal Czech transit timetable radar"}),timeout=120) as a:
            while True:
                block=a.read(1024*1024)
                if not block: break
                f.write(block)
        f.seek(0)
        with zipfile.ZipFile(f) as z:
            masks={}
            for r in rows(z,"calendar.txt"):
                masks[r["service_id"]]=sum(1<<i for i,d in enumerate(dates) if r["start_date"]<=ds[i]<=r["end_date"] and r[d.strftime("%A").lower()]=="1")
            di={d:i for i,d in enumerate(ds)}
            for r in rows(z,"calendar_dates.txt"):
                if r["date"] not in di: continue
                i=di[r["date"]]; k=r["service_id"]; m=masks.get(k,0)
                masks[k]=(m|(1<<i)) if r["exception_type"]=="1" else (m&~(1<<i))
            agencies={r.get("agency_id",""):r.get("agency_name","") for r in rows(z,"agency.txt")}
            routes={}
            route_meta={}
            for r in rows(z,"routes.txt"):
                rid=r["route_id"]
                routes[rid]=[r.get("route_short_name") or r.get("route_long_name") or rid,mode(r.get("route_type")),r.get("route_long_name","")]
                route_meta[rid]=[agencies.get(r.get("agency_id",""),next(iter(agencies.values()),"") if len(agencies)==1 else ""),r.get("route_type","")]
            stops={}; region=set()
            for r in rows(z,"stops.txt"):
                p=coord(r.get("stop_lat"),r.get("stop_lon"))
                if not p: continue
                k=r["stop_id"]
                stops[k]=[r.get("stop_name",""),*p,r.get("platform_code","")]
                if re.search(r"(?:^|[,;| /])U\d",r.get("zone_id","")) or (50.0<=p[0]<=51.08 and 12.88<=p[1]<=14.95): region.add(k)
            trips={r["trip_id"]:[r["route_id"],masks[r["service_id"]],r.get("shape_id",""),r.get("trip_headsign",""),r.get("trip_short_name","")] for r in rows(z,"trips.txt") if masks.get(r["service_id"],0) and r["route_id"] in routes}
            if key in BOUNDS:
                a,b,c,d=BOUNDS[key]
                region={k for k,s in stops.items() if a<=s[1]<=b and c<=s[2]<=d}
            touched=None
            if key in ("duk","plzen","jih"):
                hit=set();touched=set()
                for r in rows(z,"stop_times.txt"):
                    if r["stop_id"] in region:
                        touched.add(r["trip_id"])
                        if r["trip_id"] in trips: hit.add(r["trip_id"])
                trips={k:v for k,v in trips.items() if k in hit}
            times=defaultdict(list)
            for r in rows(z,"stop_times.txt"):
                k=r["trip_id"]
                if k not in trips: continue
                a,b=sec(r.get("arrival_time")),sec(r.get("departure_time"))
                if a is None and b is None: continue
                if a is None:a=b
                if b is None:b=a
                try:q=int(r["stop_sequence"])
                except:continue
                times[k].append((q,r["stop_id"],a,b))
            want={v[2] for v in trips.values() if v[2]}
            raw=defaultdict(list)
            for r in rows(z,"shapes.txt"):
                if r.get("shape_id") not in want: continue
                p=coord(r.get("shape_pt_lat"),r.get("shape_pt_lon"))
                try:q=int(r["shape_pt_sequence"])
                except:continue
                if p:raw[r["shape_id"]].append((q,p))
            for k,v in raw.items():raw[k]=[p for _,p in sorted(v)]
            out={"source":label,"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"dates":[d.isoformat() for d in dates],"stops":[],"patterns":[],"trips":[]}
            stopidx={}; patidx={}; geo={}
            def stopid(k):
                if k not in stopidx:
                    stopidx[k]=len(out["stops"]);out["stops"].append(stops[k])
                return stopidx[k]
            def legs_for(shape,ids):
                if not shape or shape not in raw:return None
                k=(shape,ids)
                if k in geo:return geo[k]
                geo[k]=None;pts=raw[shape]
                if len(pts)<2:return None
                ix=[]; start=0
                for sid in ids:
                    if start>=len(pts):return None
                    p=stops[sid][1:3]
                    j=min(range(start,len(pts)),key=lambda i:dist(pts[i],p))
                    if dist(pts[j],p)>300:return None
                    ix.append(j);start=j
                legs=[]
                for a,b in zip(ix,ix[1:]):
                    leg=pts[a:b+1]
                    if len(leg)<2 or any(dist(x,y)>2500 for x,y in zip(leg,leg[1:])):legs.append(None)
                    else:legs.append(leg)
                if any(legs):geo[k]=legs
                return geo[k]
            for k,v in trips.items():
                st=sorted(times.get(k,[]))
                if len(st)<2 or any(s[1] not in stops for s in st):continue
                if any(a>b or (i and a<st[i-1][3]) for i,(_,_,a,b) in enumerate(st)):continue
                ids=tuple(x[1] for x in st)
                pkey=(v[0],v[2],ids)
                if pkey not in patidx:
                    patidx[pkey]=len(out["patterns"])
                    out["patterns"].append([*routes[v[0]],[stopid(s) for s in ids],legs_for(v[2],ids),*route_meta[v[0]]])
                out["trips"].append([patidx[pkey],v[1],v[3],v[4],[n for x in st for n in x[2:]]])
            if not out["trips"]:raise ValueError("No current trips")
            os.makedirs("cz-radar-data",exist_ok=True)
            dest=f"cz-radar-data/{key}.json"
            with open(dest+".tmp","w",encoding="utf-8") as o:json.dump(out,o,ensure_ascii=False,separators=(",",":"))
            if os.path.getsize(dest+".tmp")>90_000_000:raise ValueError("Too large")
            os.replace(dest+".tmp",dest)
            # Calendar proof covers the same regional stop scope, not only the short map cache.
            audit=calendar_audit(lambda n: rows(z,n), routes, today, touched)
            side=f"cz-radar-data/{key}-calendar.json"
            with open(side+".tmp","w",encoding="utf-8") as o:
                json.dump({"generated":out["generated"],"sources":[{"id":key,"name":label,"url":url,"status":"ok","source_calendar":audit}]},o,ensure_ascii=False,separators=(",",":"))
            os.replace(side+".tmp",side)
            print(key,len(out["trips"]),"trips",len(out["patterns"]),"patterns",sum(bool(p[4]) for p in out["patterns"]),"with shapes",flush=True)
if __name__=="__main__":
    fail=[]
    for key in sys.argv[1:] or SOURCES:
        try:prepare(key)
        except Exception as e: print(key,repr(e),flush=True);fail.append(key)
    write_calendar_index('cz-radar-data',set(sys.argv[1:] or SOURCES)-set(fail))
    if fail: print("Failed sources:",fail)
    if len(fail)==len(sys.argv[1:] or SOURCES):sys.exit(1)
