import csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, collections, gzip, tempfile, math
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit
OUT=pathlib.Path("pobalti-data")
OUT.mkdir(exist_ok=True)
TODAY=dt.datetime.now(ZoneInfo("Europe/Riga")).date()
DAYS=[TODAY+dt.timedelta(days=i) for i in (-1,0,1)]
FEEDS=[
("ee","Estonsko – Transpordiamet","https://eu-gtfs.remix.com/estonia_unified_gtfs.zip","https://imo.ut.ee/en/public-transport-register-open-data/","otevřený registr, licence zrcadla uváděná CC0", "Europe/Tallinn"),
("lv","Lotyšsko – ATD","https://www.atd.lv/sites/default/files/GTFS/gtfs-latvia-lv.zip","https://data.gov.lv/dati/eng/dataset/atd-gtfs","CC0 1.0","Europe/Riga"),
("lt","Litva – LTSA","https://www.visimarsrutai.lt/gtfs/gtfs_all.zip","https://data.gov.lt/datasets/1929/","CC BY 4.0","Europe/Vilnius"),
("vivi","ViVi – železnice","https://www.vivi.lv/uploads/GTFS.zip","https://data.gov.lv/dati/lv/dataset/iekszemes-dzelzcela-vilcienu-kustibas-saraksts-gtfs-formata","otevřená data","Europe/Riga"),
("riga","Rīgas satiksme","https://saraksti.rigassatiksme.lv/riga/gtfs.zip","https://data.gov.lv/dati/eng/dataset/marsrutu-saraksti-rigas-satiksme-sabiedriskajam-transportam","CC0 1.0","Europe/Riga"),
("flix","FlixBus / FlixTrain","https://transport.data.gouv.fr/resources/11681/download","https://transport.data.gouv.fr/datasets/flixbus-horaires-theoriques-du-reseau-europeen-1/","ODbL 1.0","Europe/Berlin")]
def get(url):
    return urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Baltic timetable map (personal open-data project)"}),timeout=90)
def rows(z,name):
    names=[n for n in z.namelist() if n.rsplit("/",1)[-1]==name]
    if names:
        with z.open(names[0]) as f:
            reader=csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig",newline=""))
            columns=[str(v or "").strip().lower().replace("\ufeff","") for v in (reader.fieldnames or [])]
            if name=="calendar_dates.txt":
                print("Calendar dates columns", columns, flush=True)
            reader.fieldnames=columns
            for row in reader:
                yield {k:(v.strip() if isinstance(v,str) else v) for k,v in row.items() if k is not None}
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
def inside(p):return 53.8<=p[1]<=59.9 and 20.7<=p[2]<=28.4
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
            routes[r["route_id"]]=[r.get("route_short_name") or r.get("route_long_name") or r["route_id"],m,a,tz]
    stops={}
    for r in rows(z,"stops.txt"):
        try:
            lat,lon=float(r["stop_lat"]),float(r["stop_lon"])
            if -90<=lat<=90 and -180<=lon<=180:stops[r["stop_id"]]=[r.get("stop_name",""),round(lat,5),round(lon,5),r.get("platform_code","")]
        except:pass
    cal={r["service_id"]:r for r in rows(z,"calendar.txt")}; ex=collections.defaultdict(dict)
    for r in rows(z,"calendar_dates.txt"):
        if not {"service_id","date","exception_type"}.issubset(r):
            raise ValueError("Invalid calendar_dates header: "+",".join(r))
        if r["exception_type"] not in ("1","2"):
            raise ValueError("Invalid exception_type: "+str(r["exception_type"]))
        ex[r["service_id"]][r["date"]]=r["exception_type"]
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
        if key=="flix" and route[1] not in ("rail","bus"):continue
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
            out.append([r,head,base,[[s,a,d] for _,s,a,d in v],sh if indices else "",indices or []])
    # Record published calendar dates independently from the rolling map file.
    # Whole-feed counts for FlixBus are explicitly not a Baltic-only trip total.
    report=calendar_audit(lambda name:rows(z,name),set(routes),TODAY)
    return {"stops":outst,"routes":outr,"shapes":outsh,"trips":out,"frequencyOmitted":len(freq),"source_calendar":report}
def encode(data):
    return gzip.compress(json.dumps(data,ensure_ascii=False,separators=(",",":")).encode(),mtime=0)
def subset(data,trips):
    stops={s for t in trips for s,_,_ in t[3]}
    routes={t[0] for t in trips}
    shapes={t[4] for t in trips if t[4]}
    return {"stops":{s:data["stops"][s] for s in stops},"routes":{r:data["routes"][r] for r in routes},"shapes":{s:data["shapes"][s] for s in shapes},"trips":trips,"frequencyOmitted":data["frequencyOmitted"]}
def partition(data):
    # Split by route so geometry is shared inside each shard, without dropping trips.
    stack=[data]; result=[]
    while stack:
        d=stack.pop()
        encoded=encode(d)
        if len(encoded)<=12*1024*1024:
            result.append(encoded); continue
        if len(d["trips"])<=1:raise ValueError("one trip exceeds 12 MB")
        trips=sorted(d["trips"],key=lambda t:(t[0],t[4],t[2]))
        mid=len(trips)//2
        stack.extend([subset(d,trips[mid:]),subset(d,trips[:mid])])
    return result
manifest={"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"sources":[]}
for key,name,url,source,lic,tz in FEEDS:
    entry={"id":key,"name":name,"source":source,"license":lic}
    try:
        if key=="riga":
            try:
                with get("https://data.gov.lv/dati/api/3/action/package_show?id=marsrutu-saraksti-rigas-satiksme-sabiedriskajam-transportam") as f:pkg=json.load(f)["result"]
                candidates=[r for r in pkg["resources"] if r.get("format","").lower()=="zip"]
                if candidates:url=max(candidates,key=lambda r:r.get("last_modified") or r.get("created") or "")["url"]
            except Exception:pass
        candidates=[(url,None)]
        if key=="lv":
            # Official ATD calendar archived by MobilityData on 21 October,
            # source calendar through 20 April 2027; only actual active dates
            # from that file are used. Fresh official source always wins.
            candidates.append(("https://files.mobilitydatabase.org/mdb-992/mdb-992-202610210125/mdb-992-202610210125.zip","2026-10-21"))
        errors=[]
        for candidate,archived in candidates:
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
                entry["downloadUrl"]=candidate
                if archived:
                    entry["archived"]=archived
                    entry["note"]="Archivovaný zdroj ATD; kalendář zahrnuje datum, pozdější změny neověřeny."
                break
            except Exception as e:
                errors.append(str(e));data=None
        if data is None:raise ValueError("; ".join(errors))
        if not data["trips"]:raise ValueError("no valid services for dates")
        report=data.pop("source_calendar",None)
        if report:entry["source_calendar"]=report
        shards=partition(data)
        files=[key+".json.gz"] if len(shards)==1 else [f"{key}-part-{i:02d}.json.gz" for i in range(len(shards))]
        for p in list(OUT.glob(key+"-part-*.json.gz"))+[OUT/(key+".json.gz")]:
            if p.name not in files:p.unlink(missing_ok=True)
        for file,encoded in zip(files,shards):(OUT/file).write_bytes(encoded)
        entry.update(count=len(data["trips"]),mapped=sum(bool(t[4]) for t in data["trips"]),file=files[0],files=files,status="ok")
    except Exception as e:
        print(name,str(e));entry.update(status="error",error=str(e)[:150])
        (OUT/(key+".json.gz")).unlink(missing_ok=True)
    manifest["sources"].append(entry)
    print(entry,flush=True)
(OUT/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2))
