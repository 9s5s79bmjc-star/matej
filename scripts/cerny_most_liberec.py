import csv, io, json, zipfile, urllib.request, datetime as dt, re, unicodedata, pathlib, tempfile, concurrent.futures
from collections import defaultdict
from zoneinfo import ZoneInfo
TZ=ZoneInfo("Europe/Prague")
today=dt.datetime.now(TZ).date()
days=[today+dt.timedelta(days=i) for i in range(-1,5)]
keys=[d.strftime("%Y%m%d") for d in days]
sources=[
 ("pid","PID / ROPID a IDSK","https://data.pid.cz/PID_GTFS.zip"),
 ("flix","FlixBus – oficiální evropská síť","https://gtfs.gis.flix.tech/gtfs_generic_eu.zip"),
 ("rj","RegioJet / STUDENT AGENCY – Oběhy / CIS JŘ","https://motis.obehy.cz/get-feeds/cz-jdf-filtered-gtfs.zip"),
 ("jdf","JrUtil / CIS JŘ – autobusy","https://data.jr.ggu.cz/results/latest/JDF_merged_GTFS.zip"),
 ("rail","JrUtil / CZPTT – vlaky","https://data.jr.ggu.cz/results/latest/CZPTT_GTFS.zip"),
 ("dpmlj","DPMLJ – MHD Liberec","https://www.dpmlj.cz/d/gtfs"),
]
fallback=("spojenka","Spojenka / CIS JŘ a Správa železnic","https://www.spojenka.cz/jrdata/jizdnirady-gtfs.zip")
def norm(s):return re.sub(r"[^a-z0-9]","",unicodedata.normalize("NFKD",s or "").encode("ascii","ignore").decode().lower())
def target(s,mode,local=False):
    n=norm(s)
    if mode in {"bus","tram"}:
        if re.fullmatch(r"liberec(?:fugnerova|fugnerovabusstation)(?:[a-z]?\d{1,2})?",n) or (local and re.fullmatch(r"fugnerova(?:[a-z]?\d{1,2})?",n)):
            return "liberec-fugnerova"
    if mode=="bus":
        if re.fullmatch(r"(?:praha|prague)?cernymost(?:aut(?:nadr|st|obusovenadrazi|obusovestanoviste)|busstation|[a-z]?\d{1,2})?",n):
            return "cerny-most"
        if re.fullmatch(r"liberec(?:aut(?:nadr(?:azi)?|st|stan|obusovenadrazi|obusovestanice)|busstation|coachstation)(?:[a-z]?\d{1,2})?",n):
            return "liberec-bus"
    if mode=="rail" and n in {"liberec","liberechln","liberechlavninadrazi","libereczelst","libereczelnadr","liberecnadrazi","liberecrailwaystation"}:
        return "liberec-rail"
    return None
def mode(t):
    try:t=int(t)
    except:return None
    if t==0 or 900<=t<1000:return "tram"
    if t==3 or 200<=t<300 or 700<=t<800:return "bus"
    if t==2 or 100<=t<200 or 300<=t<400:return "rail"
def coach(route):
    return route[0]=="bus" and (bool(re.search(r"regio\s*jet|student\s*agency|flix\s*bus",route[2],re.I)) or "154420" in route[1])
def board_target(raw,route):
    if raw=="liberec-fugnerova" and not coach(route):return "liberec-fugnerova-mhd"
    return raw

def rows(z,n):
    names=[x for x in z.namelist() if x.rsplit("/",1)[-1]==n]
    if names:
        with z.open(names[0]) as f:yield from csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig"))
def secs(t):
    try:
        h,m,s=map(int,t.split(":"))
        return h*3600+m*60+s if 0<=h<=72 and 0<=m<60 and 0<=s<60 else None
    except:return None
def extract(src,archive=None):
    key,label,url=src
    with tempfile.TemporaryFile() as f:
        if archive is None:
            with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Personal noncommercial station departures"}),timeout=120) as a:
                size=0
                while True:
                    b=a.read(1048576)
                    if not b:break
                    size+=len(b)
                    if size>2_000_000_000:raise ValueError("archive too large")
                    f.write(b)
            f.seek(0)
            z=zipfile.ZipFile(f)
        else:z=zipfile.ZipFile(archive)
        with z:
            agencies={r.get("agency_id",""):r.get("agency_name","") for r in rows(z,"agency.txt")}
            routes={}
            for r in rows(z,"routes.txt"):
                m=mode(r.get("route_type"))
                if not m or (key=="rail" and m!="rail"):continue
                carrier=agencies.get(r.get("agency_id",""),next(iter(agencies.values()),"") if len(agencies)==1 else "")
                route=[m,r.get("route_short_name") or r.get("route_long_name") or r["route_id"],carrier]
                if key=="rj" and not coach(route):continue
                if "154420" in route[1] and not carrier:route[2]="RegioJet / STUDENT AGENCY"
                routes[r["route_id"]]=route
            masks={}
            for r in rows(z,"calendar.txt"):
                masks[r["service_id"]]=sum(1<<i for i,d in enumerate(days) if r["start_date"]<=keys[i]<=r["end_date"] and r.get(d.strftime("%A").lower())=="1")
            for r in rows(z,"calendar_dates.txt"):
                if r.get("date") not in keys:continue
                b=1<<keys.index(r["date"]);k=r["service_id"];m=masks.get(k,0)
                masks[k]=(m|b) if r.get("exception_type")=="1" else (m&~b)
            stops={r["stop_id"]:[r.get("stop_name",""),r.get("platform_code",""),r.get("parent_station","")] for r in rows(z,"stops.txt")}
            targets={}
            for k,s in stops.items():
                parent=stops.get(s[2],[""])[0]
                for m in ("bus","rail","tram"):
                    t=target(s[0],m,key=="dpmlj") or target(parent,m,key=="dpmlj")
                    if t:targets[(k,m)]=t
            trips={r["trip_id"]:[routes[r["route_id"]],masks[r["service_id"]],r.get("trip_short_name",""),r.get("trip_headsign","")] for r in rows(z,"trips.txt") if r.get("route_id") in routes and masks.get(r.get("service_id"),0)}
            hit=set()
            for r in rows(z,"stop_times.txt"):
                k=r["trip_id"]
                if k in trips and (r["stop_id"],trips[k][0][0]) in targets and r.get("pickup_type","0")!="1":
                    hit.add(k)
            times=defaultdict(list)
            for r in rows(z,"stop_times.txt"):
                k=r["trip_id"];s=r["stop_id"]
                if k not in hit or s not in stops:continue
                a,d=secs(r.get("arrival_time","")),secs(r.get("departure_time",""))
                if a is None and d is None:continue
                if a is None:a=d
                if d is None:d=a
                try:q=int(r["stop_sequence"])
                except:continue
                times[k].append((q,s,a,d,r.get("pickup_type","0"),r.get("drop_off_type","0")))
            result=[]; counts=defaultdict(int)
            for k,v in times.items():
                v.sort();route,mask,num,dest=trips[k];m,line,carrier=route
                # Stops that cannot be used for boarding or alighting are technical points.
                v=[x for x in v if not (x[4]=="1" and x[5]=="1")]
                if len(v)<2:continue
                st=[[stops[s][0],a,d,stops[s][1],q,s] for q,s,a,d,p,o in v]
                ix=[[board_target(targets[(s,m)],route),i] for i,(q,s,a,d,p,o) in enumerate(v) if (s,m) in targets and p!="1" and i<len(v)-1]
                if not ix:continue
                for name,i in ix:counts[name]+=1
                result.append({"mode":m,"line":line,"carrier":carrier,"mask":mask,"number":num,"destination":dest or st[-1][0],"stops":st,"targets":ix,"id":k,"source":key})
            return result,dict(counts)
def main():
    alltrips=[]; statuses=[]
    def run(src):
        try:
            a,c=extract(src)
            return src,a,c,None
        except Exception as e:return src,[],{},str(e)[:200]
    # Avoid blocking other sources if any one endpoint is unavailable.
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        results=list(pool.map(run,sources))
    coverage={name for _,_,c,_ in results for name in c}
    if not {"cerny-most","liberec-bus","liberec-rail"}.issubset(coverage) or any(err for src,a,c,err in results if src[0] in {"jdf","rail"}):
        results.append(run(fallback))
    for src,a,c,err in results:
        print(src[0],c,err or "",flush=True)
        statuses.append({"key":src[0],"label":src[1],"url":src[2],"count":c,"error":err or (None if a else "Zdroj nemá odpovídající odjezdy")})
        alltrips.extend(a)
    if not alltrips:raise RuntimeError("No matching current timetable")
    result={"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"dates":[d.isoformat() for d in days],"bases":[int(dt.datetime.combine(d,dt.time(12),TZ).timestamp())-43200 for d in days],"sources":statuses,"trips":alltrips}
    p=pathlib.Path("cerny-most-liberec-data.json")
    tmp=p.with_suffix(".tmp")
    tmp.write_text(json.dumps(result,ensure_ascii=False,separators=(",",":")),encoding="utf-8");tmp.replace(p)
if __name__=="__main__":main()
