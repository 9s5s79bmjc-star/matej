import csv, io, json, zipfile, urllib.request, datetime as dt, re, unicodedata, pathlib
from collections import defaultdict
from zoneinfo import ZoneInfo
from tempfile import TemporaryFile
TZ=ZoneInfo("Europe/Prague")
today=dt.datetime.now(TZ).date()
days=[today+dt.timedelta(days=i) for i in range(-1,4)]
keys=[d.strftime("%Y%m%d") for d in days]
names={"beroun":{"beroun"},"smichov":{"prahasmichov","prahasmichovnadr","prahasmichovnadrazi"},"rudna":{"rudnauprahy"},"zlicin":{"prahazlicin"}}
def norm(s):return re.sub(r"[^a-z0-9]","",unicodedata.normalize("NFKD",s or "").encode("ascii","ignore").decode().lower())
def rows(z,n):
    if n in z.namelist():
        with z.open(n) as f:yield from csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig"))
def secs(t):
    try:
        h,m,s=map(int,t.split(":"));return h*3600+m*60+s
    except:return None
def extract(url,label):
    with TemporaryFile() as f:
        with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Personal noncommercial station timetable"}),timeout=120) as a:
            while True:
                b=a.read(1048576)
                if not b:break
                f.write(b)
        f.seek(0)
        with zipfile.ZipFile(f) as z:
            agencies={r.get("agency_id",""):r.get("agency_name","") for r in rows(z,"agency.txt")}
            routes={}
            for r in rows(z,"routes.txt"):
                try:t=int(r["route_type"])
                except:continue
                if (t==2 or 100<=t<200 or 300<=t<400) and r.get("is_substitute_transport","0")!="1":
                    routes[r["route_id"]]=[r.get("route_short_name") or r.get("route_long_name") or "",agencies.get(r.get("agency_id",""),"")]
            masks={}
            for r in rows(z,"calendar.txt"):
                masks[r["service_id"]]=sum(1<<i for i,d in enumerate(days) if r["start_date"]<=keys[i]<=r["end_date"] and r[d.strftime("%A").lower()]=="1")
            for r in rows(z,"calendar_dates.txt"):
                if r["date"] not in keys:continue
                b=1<<keys.index(r["date"]);k=r["service_id"];m=masks.get(k,0)
                masks[k]=(m|b) if r["exception_type"]=="1" else (m&~b)
            stops={r["stop_id"]:[r.get("stop_name",""),r.get("platform_code",""),r.get("parent_station","")] for r in rows(z,"stops.txt")}
            targets={}
            for k,s in stops.items():
                parent=stops.get(s[2],[""])[0]
                for id,aliases in names.items():
                    if norm(s[0]) in aliases or norm(parent) in aliases:targets[k]=id
            trips={r["trip_id"]:[routes[r["route_id"]],masks[r["service_id"]],r.get("trip_short_name",""),r.get("trip_headsign","")] for r in rows(z,"trips.txt") if r["route_id"] in routes and masks.get(r["service_id"],0)}
            hit=set()
            for r in rows(z,"stop_times.txt"):
                if r["stop_id"] in targets and r["trip_id"] in trips and r.get("pickup_type","0")!="1":hit.add(r["trip_id"])
            times=defaultdict(list)
            for r in rows(z,"stop_times.txt"):
                k=r["trip_id"];s=r["stop_id"]
                if k not in hit or s not in stops:continue
                a,d=secs(r.get("arrival_time","")),secs(r.get("departure_time",""))
                if a is None and d is None:continue
                if a is None:a=d
                if d is None:d=a
                times[k].append((int(r["stop_sequence"]),s,a,d,r.get("pickup_type","0")))
            result={"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"dates":[d.isoformat() for d in days],"bases":[int(dt.datetime.combine(d,dt.time(12),TZ).timestamp())-43200 for d in days],"source":label,"url":url,"trips":[]}
            count=defaultdict(int)
            for k,v in times.items():
                v.sort();meta=trips[k]
                if len(v)<2:continue
                st=[[stops[s][0],a,d,stops[s][1],q,s] for q,s,a,d,p in v]
                ix=[[targets[s],i] for i,(q,s,a,d,p) in enumerate(v) if s in targets and p!="1" and i<len(v)-1]
                if not ix:continue
                for id,i in ix:count[id]+=1
                result["trips"].append([*meta,st,ix,k])
            if not all(count[id] for id in names):raise RuntimeError("Missing stations: "+str(dict(count)))
            result["counts"]=dict(count)
            return result
try:result=extract("https://www.spojenka.cz/jrdata/jizdnirady-gtfs.zip","Spojenka / CIS JŘ a Správa železnic – nekomerční výřez")
except Exception as e:
    print("National source failed:",repr(e),flush=True)
    result=extract("https://data.pid.cz/PID_GTFS.zip","PID / ROPID a IDSK – CC BY, pouze spoje PID")
# Match PID realtime identifiers to nationwide schedules only by unique train number,
# exact planned departure, date and normalized station name.
try:
    pid=result if "data.pid.cz" in result["url"] else extract("https://data.pid.cz/PID_GTFS.zip","PID / ROPID a IDSK – CC BY")
    def number(x):
        n=re.findall(r"\d+",x or "")
        return str(int(n[0])) if len(n)==1 else ""
    lookup=defaultdict(set)
    for t in pid["trips"]:
        route,mask,num,dest,st,ix,tid=t
        n=number(num)
        if not n:continue
        for day in range(len(days)):
            if not mask&(1<<day):continue
            for s in st:
                lookup[(day,n,norm(s[0]),s[2])].add((tid,s[4]))
    linked=0
    for t in result["trips"]:
        route,mask,num,dest,st,ix,tid=t
        direct=pid is result
        refs={}
        for day in range(len(days)):
            if not mask&(1<<day):continue
            for i,s in enumerate(st):
                if direct:ref=(tid,s[4])
                else:
                    matches=lookup.get((day,number(num),norm(s[0]),s[2]),set())
                    if len(matches)!=1:continue
                    ref=next(iter(matches))
                refs[str(day)+":"+str(i)]=list(ref)
        t.append(refs)
        linked+=len(refs)
    result["rtLinks"]=linked
    print("PID realtime links:",linked,flush=True)
except Exception as e:print("PID matching unavailable:",repr(e),flush=True)
print(result["source"],result["counts"],len(result["trips"]),flush=True)
pathlib.Path("ctyri-nadrazi-data.json").write_text(json.dumps(result,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
