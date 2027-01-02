"""Generate compact, non-GPS world overview clusters from local GTFS-derived schedules.
Only explicitly timed trips valid on the service date are included."""
import bisect
import datetime as dt
import gzip
import json
import math
import sys
import time
from collections import defaultdict
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path("nove-radary")
COUNTRIES = {"fr":"Francie","be":"Belgie","dk":"Dánsko","hu":"Maďarsko","kr":"Jižní Korea","cn":"Čína","al":"Albánie","xk":"Kosovo","am":"Arménie","bo":"Bolívie","mx":"Mexiko","tw":"Tchaj-wan","il":"Izrael","ru":"Rusko","ge":"Gruzie","om":"Omán","kz":"Kazachstán","jo":"Jordánsko","az":"Ázerbájdžán","qa":"Katar","mk":"Severní Makedonie","ae":"SAE","ar":"Argentina","id":"Indonésie","cu":"Kuba","dz":"Alžírsko","my":"Malajsie","ph":"Filipíny"}
STEP = 300
N = 25
CELL = 0.5
UTC = dt.timezone.utc

def read(path):
    if path.suffix == ".gz":
        with gzip.open(path, "rt", encoding="utf-8") as f: return json.load(f)
    return json.loads(path.read_text(encoding="utf-8"))

def valid(service, day):
    key = day.year*10000 + day.month*100 + day.day
    return key not in service[4] and (key in service[3] or service[0] <= key <= service[1] and service[2] & (1 << day.weekday()))

def mode(n):
    if n == 2 or 100 <= n < 200 or 300 <= n < 400: return "rail"
    if n == 0 or 900 <= n < 1000: return "tram"
    if n == 1 or 400 <= n < 500: return "metro"
    if n == 4 or 1000 <= n < 1100 or 1200 <= n < 1300: return "ferry"
    if n in (6,7) or 1300 <= n < 1500: return "other"
    return "bus"

def load_data(folder, source):
    d = read(folder / source["file"])
    if source.get("format") == "il-snapshot":
        groups, pa, pb = [read(folder / name) for name in source["parts"]]
        d["patterns"] = pa + pb
        trips = []
        for i, (route, pattern) in enumerate(d["groups"]):
            sequence = d["patterns"][pattern]
            if len(sequence)<2 or any(x[2]<x[1] or j and x[1]<sequence[j-1][2] for j,x in enumerate(sequence)): continue
            for mask, delta in groups[i]:
                at=0
                for delta_sec in delta:
                    at+=delta_sec
                    trips.append([route,mask,"","",pattern,[],at])
        d["trips"]=trips
    return d

def time_windows(zone, timestamps):
    locals_ = [dt.datetime.fromtimestamp(t, ZoneInfo(zone)) for t in timestamps]
    first = locals_[0].date()
    # Include previous service dates for overnight and multi-day journeys.
    days = {v.date()-dt.timedelta(days=i) for v in locals_ for i in range(6)}
    out=[]
    for day in sorted(days):
        pairs=sorted((((v.date()-day).days*86400+v.hour*3600+v.minute*60+v.second, i) for i,v in enumerate(locals_) if v.date()>=day))
        if pairs:
            out.append((day, [x[0] for x in pairs], [x[1] for x in pairs]))
    return out

def point(st, stops, n):
    for j in range(len(st)-1):
        a,b = st[j],st[j+1]
        A,B = stops[a[0]],stops[b[0]]
        if n <= a[2]: return A[1],A[2]
        if n < b[1]:
            f=(n-a[2])/max(1,b[1]-a[2])
            return A[1]+(B[1]-A[1])*f, A[2]+(B[2]-A[2])*f
    return None

def collect(d, timestamps):
    frames=[defaultdict(lambda:[0,0.0,0.0]) for _ in timestamps]
    windows=time_windows(d["zone"], timestamps)
    routes, stops, services = d["routes"], d["stops"], d["services"]
    calendar=[[valid(s,day) for day,_,_ in windows] for s in services]
    patterns=d.get("patterns",[])
    for t in d["trips"]:
        if len(t)<6 or not any(calendar[t[1]]): continue
        r=routes[t[0]]
        # Avoid the separate global FlixBus feed's obvious overlap.
        if "flixbus" in " ".join(str(x) for x in r).lower(): continue
        k=mode(r[2])
        seq=t[4] if isinstance(t[4],list) else patterns[t[4]]
        if len(seq)<2: continue
        base=t[6] if len(t)>6 and t[6] else 0
        a,b=seq[0][2]+base,seq[-1][1]+base
        duration=b-a
        if duration<=0: continue
        for enabled,(_, clocks, indices) in zip(calendar[t[1]],windows):
            if not enabled: continue
            shifts=[0]
            if t[5]:
                shifts=[]
                for s,e,h,exact in t[5]:
                    if not exact or h<=0: continue
                    first=max(0,(clocks[0]-duration-s)//h+1)
                    for n in range(s+first*h,min(e,clocks[-1]+1),h):
                        shifts.append(n-a)
            for shift in shifts:
                lo=bisect.bisect_left(clocks,a+shift)
                hi=bisect.bisect_left(clocks,b+shift)
                for j in range(lo,hi):
                    p=point(seq,stops,clocks[j]-shift-base)
                    if not p: continue
                    lat,lon=p
                    if not (math.isfinite(lat) and math.isfinite(lon) and -90<=lat<=90 and -180<=lon<=180): continue
                    g=frames[indices[j]][(math.floor(lat/CELL),math.floor(lon/CELL),k)]
                    g[0]+=1;g[1]+=lat;g[2]+=lon
    return frames

def main(out):
    start=int(time.time())//STEP*STEP
    timestamps=[start+i*STEP for i in range(N)]
    legacy=read(ROOT/"legacy-coverage.json")
    countries=[]
    used_files=set()
    for code,name in COUNTRIES.items():
        folder=ROOT/code
        if not (folder/"manifest.json").is_file(): continue
        manifest=read(folder/"manifest.json")
        sources=manifest.get("sources",[])
        if not isinstance(sources,list):
            print(f"{code}: different timetable format; use detailed radar")
            continue
        sources=sources+[s for s in legacy.get(code,[]) if not s.get("replaces") or not any(v.get("id")==s["replaces"] and v.get("file") for v in sources)]
        frames=[defaultdict(lambda:[0,0.0,0.0]) for _ in timestamps]
        ok=failed=0
        for source in sources:
            if not source.get("file"): continue
            path=(folder/source["file"]).resolve()
            if path in used_files: continue
            try:
                d=load_data(folder,source)
                results=collect(d,timestamps)
                for dst,src in zip(frames,results):
                    for key,v in src.items():
                        g=dst[key]
                        for i in range(3): g[i]+=v[i]
                ok+=1
                used_files.add(path)
                del d,results
            except Exception as e:
                failed+=1
                print(f"{code}: {source.get('id')} skipped: {e}",file=sys.stderr)
        if ok:
            compact=[[[round(v[1]/v[0],3),round(v[2]/v[0],3),k[2],v[0]] for k,v in sorted(f.items())] for f in frames]
            countries.append({"code":code,"name":name,"sources":ok,"failed":failed,"frames":compact})
            print(f"{code}: {ok} sources, {sum(x[3] for x in compact[0])} scheduled positions")
    if not countries or not any(c["frames"][0] for c in countries): raise RuntimeError("No current schedule positions")
    payload={"version":1,"generated":int(time.time()),"start":start,"step":STEP,"countries":countries}
    with gzip.open(out,"wt",encoding="utf-8",compresslevel=5) as f: json.dump(payload,f,ensure_ascii=False,separators=(",",":"))

if __name__=="__main__":
    main(sys.argv[1])
