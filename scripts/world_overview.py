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

def lookup(seq,key):
    if isinstance(seq,dict):return seq.get(key,seq.get(str(key)))
    return seq[key] if isinstance(key,int) and 0<=key<len(seq) else None

def point(st, stops, n):
    for j in range(len(st)-1):
        a,b = st[j],st[j+1]
        A,B = lookup(stops,a[0]),lookup(stops,b[0])
        if A is None or B is None:return None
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

# Other existing radar formats. Read sparse-checkout files or their exact tracked blob.
import subprocess
import io

def tracked(path):
    path=Path(path)
    if path.is_file(): return path.read_bytes()
    return subprocess.check_output(["git","show","HEAD:"+path.as_posix()],stderr=subprocess.DEVNULL,timeout=90)

def tracked_json(path):
    raw=tracked(path)
    if str(path).endswith(".gz"): raw=gzip.decompress(raw)
    return json.loads(raw)

def empty_frames(timestamps):
    return [defaultdict(lambda:[0,0.0,0.0]) for _ in timestamps]

def add_pos(frame, p, k):
    if p is None: return
    lat,lon=p
    if not (math.isfinite(lat) and math.isfinite(lon) and -90<=lat<=90 and -180<=lon<=180): return
    g=frame[(math.floor(lat/CELL),math.floor(lon/CELL),k)]
    g[0]+=1;g[1]+=lat;g[2]+=lon

def merge_frames(dst,src):
    for a,b in zip(dst,src):
        for key,v in b.items():
            g=a[key]
            for i in range(3):g[i]+=v[i]

def label_mode(x):
    k=str(x).lower()
    if any(v in k for v in ("rail","train","vlak","sleeper","highspeed","intercity","suburban")) and "bus" not in k: return "rail"
    if "tram" in k: return "tram"
    if "metro" in k or "subway" in k: return "metro"
    if any(v in k for v in ("ferry","ship","boat","lod","loď","trajekt")): return "ferry"
    if any(v in k for v in ("bus","coach","trolej","trolley","odm")): return "bus"
    return "other"

def emit(frames,indices,clocks,seq,stops,k,base=0):
    if len(seq)<2: return
    lo=bisect.bisect_left(clocks,seq[0][2]+base)
    hi=bisect.bisect_left(clocks,seq[-1][1]+base)
    for j in range(lo,hi):
        add_pos(frames[indices[j]],point(seq,stops,clocks[j]-base),k)

# Hourly files already materialize service dates and absolute UTC trip starts.
HOURLY=[
 ("slovensko-data","UTC","sk","Slovensko"),
 ("nemecko-recko-data","UTC","de","Německo"),
 ("polsko-ukrajina-data","UTC","plua","Polsko a Ukrajina"),
 ("belorusko-data","UTC","by","Bělorusko"),
 ("rumunsko-data","UTC","ro","Rumunsko"),
 ("turecko-svycarsko-data","UTC","tr","Turecko"),
 ("nizozemsko-data","UTC","nl","Nizozemsko"),
 ("japonsko-data","Asia/Tokyo","jp","Japonsko"),
 ("regiojet-flixbus-cz-data","UTC","rj","RegioJet a FlixBus"),
]
def hourly_region(folder,base_code,base_name,source):
    if folder=="nemecko-recko-data" and source.startswith("gr-"):return "gr","Řecko"
    if folder=="turecko-svycarsko-data" and source.startswith("ch-"):return "ch","Švýcarsko"
    if folder=="polsko-ukrajina-data" and source.startswith("cz-"):return None
    if folder=="regiojet-flixbus-cz-data" and "flix" in source.lower():return None
    return base_code,base_name

def hourly(countries,timestamps):
    for folder,zone,code,name in HOURLY:
        groups={}
        try:
            manifest=tracked_json(Path(folder)/"manifest.json")
            for i,t in enumerate(timestamps):
                key=dt.datetime.fromtimestamp(t,ZoneInfo(zone)).strftime("%Y%m%d-%H")
                fn=manifest["hours"].get(key)
                if fn:groups.setdefault(fn,[]).append((t,i))
        except Exception as e:
            print(folder,"manifest unavailable:",e,flush=True);continue
        output={};counts=defaultdict(set);failed=0
        for fn,samples in groups.items():
            clocks=[v[0] for v in samples]; indices=[v[1] for v in samples]
            try:
                raw=tracked(Path(folder)/fn)
                with gzip.GzipFile(fileobj=io.BytesIO(raw)) as f:
                    for line in f:
                        if not line.strip():continue
                        d=json.loads(line)
                        source=str(d.get("source",""))
                        region=hourly_region(folder,code,name,source)
                        if region is None:continue
                        frames=output.setdefault(region,empty_frames(timestamps))
                        counts[region].add(source)
                        routes,stops=d["routes"],d["stops"]
                        # Skip modelled intervals without a precise published departure.
                        for t in d["trips"]:
                            if len(t)<8 or t[6]:continue
                            r=routes[t[0]]
                            if "flixbus" in " ".join(str(x) for x in r).lower():continue
                            emit(frames,indices,clocks,t[7],stops,label_mode(r[3]),t[5])
            except Exception as e:
                failed+=1;print(folder,fn,"skipped:",e,flush=True)
        for (c,n),frames in output.items():
            append_country(countries,c,n,frames,len(counts[(c,n)]),failed)

def mask_dated(d,timestamps):
    frames=empty_frames(timestamps)
    dates={str(x).replace("-",""):i for i,x in enumerate(d["dates"])}
    windows=time_windows(d["tz"],timestamps)
    patterns=d["patterns"]; routes=d["routes"];stops=d["stops"]
    for row in d["departures"]:
        if len(row)<3:continue
        p=patterns[row[0]];r=routes[p[0]]
        if "flixbus" in " ".join(str(x) for x in r).lower():continue
        mask=int(row[2],0) if isinstance(row[2],str) else int(row[2])
        for day,clocks,indices in windows:
            i=dates.get(day.strftime("%Y%m%d"))
            if i is not None and mask & (1<<i):
                emit(frames,indices,clocks,p[2],stops,label_mode(r[2]),row[1])
    return frames

def dated_routes(d,timestamps):
    frames=empty_frames(timestamps)
    dates={str(x).replace("-",""):i for i,x in enumerate(d["dates"])}
    windows=time_windows(d["zone"],timestamps)
    for t in d["trips"]:
        if len(t)<6 or t[5]:continue
        r=d["routes"][t[0]]
        if "flixbus" in " ".join(str(x) for x in r).lower():continue
        for day,clocks,indices in windows:
            i=dates.get(day.strftime("%Y%m%d"))
            if i is not None and i<len(t[3]) and t[3][i]:
                emit(frames,indices,clocks,t[4],d["stops"],label_mode(r[3]))
    return frames

def absolute_dates(d,timestamps):
    frames=empty_frames(timestamps)
    for t in d["trips"]:
        if len(t)<8 or t[7]:continue
        if "flixbus" in " ".join(str(x) for x in t[:4]).lower():continue
        for i in t[4]:
            if 0<=i<len(d["starts"]):
                emit(frames,list(range(len(timestamps))),timestamps,t[6],d["stops"],label_mode(t[3]),d["starts"][i])
    return frames

def append_country(countries,code,name,frames,ok,failed):
    compact=[[[round(v[1]/v[0],3),round(v[2]/v[0],3),k[2],v[0]] for k,v in sorted(f.items())] for f in frames]
    countries.append({"code":code,"name":name,"sources":ok,"failed":failed,"frames":compact})
    print(f"{code}: {ok} sources, {sum(x[3] for x in compact[0])} scheduled positions",flush=True)

def other_formats(countries,timestamps):
    # National Italian and Spanish indexes list the actual cached feeds (not just calendar audit totals).
    for folder,code,name in [("italie-data","it","Itálie"),("spain-data","es","Španělsko")]:
        frames=empty_frames(timestamps);ok=failed=0;seen=set()
        try:
            index=tracked_json(Path(folder)/"index.json")
            for f in index.get("feeds",[]):
                if f.get("status")!="ok" or not f.get("id") or not f.get("bytes"):continue
                if "flixbus" in (f.get("name","")+f.get("id","")).lower():continue
                # Avoid duplicate publisher URLs for equivalent cached data.
                url=f.get("url")
                if url and url in seen:continue
                try:
                    d=tracked_json(Path(folder)/(f["id"]+".json"))
                    merge_frames(frames,mask_dated(d,timestamps));ok+=1
                    if url:seen.add(url)
                except Exception as e:failed+=1;print(folder,f.get("id"),"skipped:",e,flush=True)
        except Exception as e:print(folder,"index unavailable:",e,flush=True)
        if ok:append_country(countries,code,name,frames,ok,failed)
    # Croatia and Slovenia's snapshot includes explicit service-day flags.
    for folder,code,name in [("chorvatsko-data","hr","Chorvatsko"),("slovinsko-data","si","Slovinsko")]:
        frames=empty_frames(timestamps);ok=failed=0
        try:
            index=tracked_json(Path(folder)/"calendar-index.json")
            for f in index.get("sources",[]):
                id=f.get("id","")
                if not id or "flix" in id.lower():continue
                try:
                    d=tracked_json(Path(folder)/(id+".json"))
                    merge_frames(frames,dated_routes(d,timestamps));ok+=1
                except Exception as e:failed+=1;print(folder,id,"skipped:",e,flush=True)
        except Exception as e:print(folder,"index unavailable:",e,flush=True)
        if ok:append_country(countries,code,name,frames,ok,failed)
    frames=empty_frames(timestamps);ok=failed=0
    for id in ["vor","wienerlinien","rail"]:
        try:
            d=tracked_json(Path("viden-data")/(id+".json.gz"))
            merge_frames(frames,absolute_dates(d,timestamps));ok+=1
        except Exception as e:failed+=1;print("viden",id,"skipped:",e,flush=True)
    if ok:append_country(countries,"at","Rakousko a Vídeň",frames,ok,failed)

# Direct regional timetable formats with geocoded stops and explicit times. They
# eliminate the browser snapshot dependency at coarse zoom. These remain JŘ
# estimates, never GPS or new departures.
def baltic_overview(countries,timestamps):
    frames=empty_frames(timestamps);ok=failed=0
    try:
        folder=Path("pobalti-data")
        m=tracked_json(folder/"manifest.json")
        generated=dt.datetime.fromisoformat(m["generated"].replace("Z","+00:00")).timestamp()
        if timestamps[0]-generated>72*3600 or generated>timestamps[0]+300:raise ValueError("Baltic source is stale")
        for source in m.get("sources",[]):
            if source.get("status")!="ok" or source.get("id")=="flix":continue
            for file in source.get("files") or [source.get("file")]:
                if not file:continue
                try:
                    d=tracked_json(folder/file);stops=d["stops"];routes=d["routes"]
                    for t in d["trips"]:
                        if len(t)<4 or len(t[3])<2:continue
                        r=lookup(routes,t[0])
                        if r is None:continue
                        if "flixbus" in " ".join(map(str,r)).lower():continue
                        k=label_mode(r[1])
                        if k=="other":continue
                        seq=t[3];base=t[2]
                        if base+seq[-1][1]<=timestamps[0] or base+seq[0][2]>timestamps[-1]:continue
                        if not all(lookup(stops,v[0]) is not None for v in seq):continue
                        emit(frames,list(range(len(timestamps))),timestamps,seq,stops,k,base)
                    ok+=1
                except Exception as e:failed+=1;print("pobalti",file,"skipped:",e,flush=True)
    except Exception as e:print("pobalti manifest unavailable:",e,flush=True)
    if ok:append_country(countries,"baltic","Pobaltí",frames,ok,failed)

def ireland_overview(countries,timestamps):
    frames=empty_frames(timestamps);ok=failed=0
    folder=Path("dublin-data")
    try:
        index=tracked_json(folder/"index.json")
        files=set(index["files"]);groups=defaultdict(list)
        for i,t in enumerate(timestamps):
            v=dt.datetime.fromtimestamp(t,ZoneInfo("Europe/Dublin"))
            key=v.date().isoformat()+"-"+str(v.hour//3)+".json"
            if key+".gz" in files:key+=".gz"
            if key in files:groups[key].append((i,v.replace(tzinfo=None)))
        for file,samples in groups.items():
            try:
                d=tracked_json(folder/file);stops=d["stops"]
                for t in d["trips"]:
                    if len(t)<5 or len(t[4])<2:continue
                    day,name,mode_name,agency,seq=t[:5]
                    if "flixbus" in str(agency).lower():continue
                    k=label_mode(mode_name)
                    if mode_name=="dart":k="rail"
                    if k=="other":continue
                    base=dt.datetime.fromisoformat(day)
                    if not all(lookup(stops,v[0]) is not None for v in seq):continue
                    for i,v in samples:
                        n=(v-base).total_seconds()
                        if seq[0][2]<=n<seq[-1][1]:add_pos(frames[i],point(seq,stops,n),k)
                ok+=1
            except Exception as e:failed+=1;print("ireland",file,"skipped:",e,flush=True)
    except Exception as e:print("ireland index unavailable:",e,flush=True)
    if ok:append_country(countries,"ie","Irsko",frames,ok,failed)


# The US catalog includes hundreds of actual regional GTFS caches. Use all
# valid, explicitly timed departures for the overview, not the small subset
# of feeds selected by the interactive regional radar.
def usa_overview(countries,timestamps):
    frames=empty_frames(timestamps);ok=failed=0
    folder=Path("usa-data")
    seen_urls=set(); seen_ids=set(); windows_cache={}
    dedup=[set() for _ in timestamps]
    try:
        index=tracked_json(folder/"index.json")
        for f in index.get("feeds",[]):
            fid=f.get("id")
            if f.get("status")!="ok" or not fid or not f.get("bytes") or fid in seen_ids:continue
            if fid=="flix-existing":continue
            url=f.get("url")
            if url and url in seen_urls:continue
            try:
                d=tracked_json(folder/(fid+".json.gz"))
                dates={str(x).replace("-",""):i for i,x in enumerate(d["dates"])}
                routes,patterns,stops=d["routes"],d["patterns"],d["stops"]
                route_cache={}
                for row in d["departures"]:
                    # Frequency-based approximate departures are not exact trips.
                    if len(row)<3 or len(row)>5 and row[5]:continue
                    p=lookup(patterns,row[0])
                    if not p or len(p)<3 or len(p[2])<2:continue
                    route_id=p[0]
                    if route_id not in route_cache:
                        r=lookup(routes,route_id)
                        if not r or len(r)<3 or "flixbus" in " ".join(map(str,r)).lower():
                            route_cache[route_id]=None
                        else:
                            zone=r[5] if len(r)>5 and r[5] else d["tz"]
                            if zone not in windows_cache:windows_cache[zone]=time_windows(zone,timestamps)
                            w=[(day,clocks,indices,dates[day.strftime("%Y%m%d")]) for day,clocks,indices in windows_cache[zone] if day.strftime("%Y%m%d") in dates]
                            route_cache[route_id]=(r,label_mode(r[2]),w)
                    cached=route_cache[route_id]
                    if cached is None:continue
                    r,k,windows=cached
                    if not windows:continue
                    seq=p[2];start=row[1]
                    mask=int(row[2],0) if isinstance(row[2],str) else int(row[2])
                    a,b=start+seq[0][2],start+seq[-1][1]
                    if a>=b:continue
                    for day,clocks,indices,di in windows:
                        if not mask & (1<<di) or b<=clocks[0] or a>clocks[-1]:continue
                        lo=bisect.bisect_left(clocks,a);hi=bisect.bisect_left(clocks,b)
                        for j in range(lo,hi):
                            pos=point(seq,stops,clocks[j]-start)
                            if pos is None:continue
                            lat,lon=pos
                            if not (math.isfinite(lat) and math.isfinite(lon) and -90<=lat<=90 and -180<=lon<=180):continue
                            i=indices[j]
                            # Mirrors the US radar's route/headsign/time/position
                            # deduplication for feeds published by multiple agencies.
                            key=(k,str(r[0]).casefold(),str(p[1] or r[1]).casefold(),start,day,round(lat,3),round(lon,3))
                            if key in dedup[i]:continue
                            dedup[i].add(key);add_pos(frames[i],pos,k)
                ok+=1;seen_ids.add(fid)
                if url:seen_urls.add(url)
            except Exception as e:
                failed+=1;print("usa",fid,"skipped:",e,flush=True)
    except Exception as e:print("usa index unavailable:",e,flush=True)
    if ok:append_country(countries,"us","USA",frames,ok,failed)


def uk_rail_overview(countries,timestamps):
    # National Rail's explicitly dated timetable, not live train tracking.
    frames=empty_frames(timestamps)
    folder=Path("uk-complete-data")
    try:
        d=tracked_json(folder/"rail-core.json")
        seqs=[v for i in range(2) for v in tracked_json(folder/("rail-seqs-%d.json"%i))]
        trips=[v for i in range(3) for v in tracked_json(folder/("rail-trips-%d.json"%i))]
        timings=[v for i in range(7) for v in tracked_json(folder/("rail-timings-%d.json"%i))]
        if len(trips)%4:raise ValueError("Incomplete rail trip data")
        origin=dt.date.fromisoformat(d["validFrom"])
        stops=[[v[0],v[2],v[1]] for v in d["stops"]]
        windows=[((day-origin).days,clocks,indices) for day,clocks,indices in time_windows("Europe/London",timestamps) if 0<=(day-origin).days<d["days"]]
        cache={}
        for i in range(0,len(trips),4):
            tid,mid,start,_=trips[i:i+4]
            base=start*60;mask=d["masks"][mid]
            active=[(clocks,indices) for day,clocks,indices in windows if day<len(mask) and mask[day]=="1" and base<=clocks[-1]]
            if not active:continue
            if tid not in cache:
                tm=timings[tid];ids=seqs[tm[0]][0]
                seq=[];n=0
                for j,stop in enumerate(ids):
                    n+=tm[1][j]
                    a=n*60
                    if j:n+=tm[2][j]
                    seq.append([stop,a,n*60])
                cache[tid]=seq
            seq=cache[tid]
            if len(seq)<2:continue
            for clocks,indices in active:
                if base+seq[-1][1]>clocks[0]:
                    emit(frames,indices,clocks,seq,stops,"rail",base)
        append_country(countries,"gb-rail","Velká Británie",frames,1,0)
        # This is rail-only; retain independent bus, ferry and urban transit layers.
        countries[-1]["partialModes"]=["rail"]
    except Exception as e:print("uk rail unavailable:",e,flush=True)

def canada_frames(d,timestamps,city=False):
    frames=empty_frames(timestamps);origin=dt.date.fromisoformat(d["base"])
    windows={};feeds={f["id"]:f for f in d["feeds"]}
    if city:
        trips=({"f":d["routes"][t[4]][0],"p":t[0],"sv":d["svs"][t[1]],"t":d["tpl"][t[2]],"o":t[3],"op":d["routes"][t[4]][1],"k":d["routes"][t[4]][4]} for t in d["rows"])
    else:trips=d["trips"]
    for t in trips:
        f=feeds.get(t["f"]);service=d["services"].get(t["sv"])
        if not f or not service or "flixbus" in str(t.get("op","")).lower():continue
        zone=f["tz"]
        if zone not in windows:windows[zone]=time_windows(zone,timestamps)
        pat=d["patterns"][t["p"]]["s"];times=t["t"]
        if len(pat)<2 or len(times)!=2*len(pat) or any(v is None for v in times):continue
        k=label_mode(t["k"]);base=t.get("o",0) or 0
        if k=="other" or any(v not in d["stops"] for v in pat):continue
        start,end=f["start"],f["end"]
        for day,clocks,indices in windows[zone]:
            date=day.strftime("%Y%m%d")
            if not start<=date<=end or base+times[-2]<=clocks[0] or base+times[1]>clocks[-1]:continue
            n=(day-origin).days;weekday=(day.weekday()+1)%7
            if n in service["x"]:continue
            if n not in service["a"] and not (service["s"]<=n<=service["e"] and service["d"][weekday]=="1"):continue
            seq=[[sid,times[i*2],times[i*2+1]] for i,sid in enumerate(pat)]
            if any(x[2]<x[1] or i and x[1]<seq[i-1][2] for i,x in enumerate(seq)):continue
            emit(frames,indices,clocks,seq,d["stops"],k,base)
    return frames

def canada_overview(countries,timestamps):
    frames=empty_frames(timestamps);ok=failed=0
    for name in ("static-gtfs.json","static-city.json"):
        try:
            d=tracked_json(Path("kanada-radar/data")/name)
            merge_frames(frames,canada_frames(d,timestamps,name=="static-city.json"));ok+=1
        except Exception as e:failed+=1;print("canada",name,"skipped:",e,flush=True)
    if ok:append_country(countries,"ca","Kanada",frames,ok,failed)


# The South American regional pages already use these publicly cached GTFS
# archives. Read their dated timetables server-side so coarse zoom doesn't
# depend on loading multiple browser workers and ZIP files on mobile.
def gtfs_csv(z,name):
    import csv
    entry=next((x for x in z.namelist() if x.rsplit("/",1)[-1]==name+".txt"),None)
    if entry is None:return
    with z.open(entry) as raw:
        yield from csv.DictReader(io.TextIOWrapper(raw,encoding="utf-8-sig",errors="replace"))

def gtfs_seconds(value):
    try:
        h,m,s=map(int,str(value).split(":"))
        return h*3600+m*60+s if 0<=h<168 and 0<=m<60 and 0<=s<60 else None
    except (ValueError,TypeError):return None

def gtfs_archive(raw,zone,timestamps):
    import zipfile
    frames=empty_frames(timestamps)
    windows=time_windows(zone,timestamps)
    weekdays=("monday","tuesday","wednesday","thursday","friday","saturday","sunday")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        calendars={}
        for r in gtfs_csv(z,"calendar"):
            sid=r.get("service_id")
            if not sid:continue
            calendars[sid]=[bool(r.get("start_date","")<=day.strftime("%Y%m%d")<=r.get("end_date","") and r.get(weekdays[day.weekday()])=="1") for day,_,_ in windows]
        for r in gtfs_csv(z,"calendar_dates"):
            sid=r.get("service_id")
            if not sid or r.get("exception_type") not in ("1","2"):continue
            flags=calendars.setdefault(sid,[False]*len(windows))
            for i,(day,_,_) in enumerate(windows):
                if day.strftime("%Y%m%d")==r.get("date"):flags[i]=r["exception_type"]=="1"
        active={sid:[w for flag,w in zip(flags,windows) if flag] for sid,flags in calendars.items() if any(flags)}
        agency={r.get("agency_id",""):r.get("agency_name","") for r in gtfs_csv(z,"agency")}
        routes={}
        for r in gtfs_csv(z,"routes"):
            if "flixbus" in (agency.get(r.get("agency_id",""),"")+" "+r.get("route_long_name","")).lower():continue
            try:k=mode(int(r["route_type"]))
            except (ValueError,KeyError):continue
            if r.get("route_id"):routes[r["route_id"]]=k
        trips={}
        for r in gtfs_csv(z,"trips"):
            if r.get("service_id") in active and r.get("route_id") in routes and r.get("trip_id"):
                trips[r["trip_id"]]=(r["service_id"],routes[r["route_id"]])
        if not trips:return frames
        stops={}
        for r in gtfs_csv(z,"stops"):
            try:
                lat,lon=float(r["stop_lat"]),float(r["stop_lon"])
                if math.isfinite(lat) and math.isfinite(lon) and -90<=lat<=90 and -180<=lon<=180:
                    stops[r["stop_id"]]=[r.get("stop_name",""),lat,lon]
            except (ValueError,KeyError):continue
        freq=defaultdict(list)
        for r in gtfs_csv(z,"frequencies"):
            tid=r.get("trip_id")
            if tid not in trips:continue
            values=freq[tid]
            # Do not invent a departure minute for a headway-only route.
            if r.get("exact_times")!="1":continue
            start,end=gtfs_seconds(r.get("start_time")),gtfs_seconds(r.get("end_time"))
            try:step=int(r["headway_secs"])
            except (ValueError,KeyError):continue
            if start is not None and end is not None and 0<step and start<end:values.append((start,end,step))
        times=defaultdict(list)
        for r in gtfs_csv(z,"stop_times"):
            tid=r.get("trip_id");sid=r.get("stop_id")
            if tid not in trips or sid not in stops:continue
            a,d=gtfs_seconds(r.get("arrival_time")),gtfs_seconds(r.get("departure_time"))
            if a is None:a=d
            if d is None:d=a
            if a is None or d is None or a>d:continue
            try:order=int(r["stop_sequence"])
            except (ValueError,KeyError):continue
            times[tid].append((order,sid,a,d))
        for tid,scheduled in times.items():
            seq=[v[1:] for v in sorted(scheduled)]
            if len(seq)<2 or any(i and x[1]<seq[i-1][2] for i,x in enumerate(seq)):continue
            service,k=trips[tid];begin,end=seq[0][2],seq[-1][1]
            if end<=begin:continue
            duration=end-begin
            for day,clocks,indices in active[service]:
                if tid not in freq:
                    if end>clocks[0] and begin<=clocks[-1]:emit(frames,indices,clocks,seq,stops,k)
                    continue
                shifts=set()
                for a,b,h in freq[tid]:
                    first=max(0,(clocks[0]-duration-a)//h+1)
                    for n in range(a+first*h,min(b,clocks[-1]+1),h):shifts.add(n-begin)
                for shift in shifts:emit(frames,indices,clocks,seq,stops,k,shift)
    return frames

def south_america_overview(countries,timestamps):
    folder=Path("public-extra-gtfs")
    sources=[
        ("br","Brazílie",[
            ("brazil-ceara.zip","America/Fortaleza"),
            ("brazil-metrofor.zip","America/Fortaleza"),
            ("brazil-artesp.zip","America/Sao_Paulo"),
            ("brazil-porto-alegre.zip","America/Sao_Paulo"),
            ("brazil-recife-compact.zip","America/Recife")]),
        ("cl","Chile",[("chile-santiago.zip","America/Santiago")]),
        ("uy","Uruguay",[("uruguay-metropolitan.zip","America/Montevideo")]),
    ]
    for code,name,files in sources:
        frames=empty_frames(timestamps);ok=failed=0
        for file,zone in files:
            try:
                result=gtfs_archive(tracked(folder/file),zone,timestamps)
                merge_frames(frames,result);ok+=1
                print("GTFS",file,sum(v[0] for v in result[0].values()),"active positions",flush=True)
            except Exception as e:failed+=1;print("GTFS",file,"skipped:",e,flush=True)
        if ok:append_country(countries,code,name,frames,ok,failed)


def dated_stop_overview(countries,timestamps,path,zone,code,name):
    # Explicit service dates and timed stops from the existing regional cache.
    frames=empty_frames(timestamps)
    try:
        d=tracked_json(Path(path))
        windows=[(day.strftime("%Y%m%d"),clocks,indices) for day,clocks,indices in time_windows(zone,timestamps)]
        stops=d["stops"];routes=d["routes"];seen=set()
        for t in d["trips"]:
            if len(t)<6 or len(t[5])<2 or str(t[0]).startswith("res:"):continue
            if not any(date in t[4] for date,_,_ in windows):continue
            r=lookup(routes,t[1])
            if not r or len(r)<3 or "flixbus" in " ".join(str(x) for x in r).lower():continue
            try:
                n=int(r[2]);k="tram" if code=="se" and n==5 else mode(n)
            except (TypeError,ValueError):continue
            seq=[v[:3] for v in t[5]]
            if any(len(v)<3 or not isinstance(v[1],(int,float)) or not isinstance(v[2],(int,float)) for v in seq):continue
            a,b=seq[0][2],seq[-1][1]
            if a>=b:continue
            active=[(date,clocks,indices) for date,clocks,indices in windows if date in t[4] and b>clocks[0] and a<=clocks[-1]]
            if not active:continue
            if any(v[2]<v[1] or i and v[1]<seq[i-1][2] or lookup(stops,v[0]) is None for i,v in enumerate(seq)):continue
            for date,clocks,indices in active:
                key=(str(t[0]),date)
                if key in seen:continue
                seen.add(key);emit(frames,indices,clocks,seq,stops,k)
        append_country(countries,code,name,frames,1,0)
    except Exception as e:print(code,"dated timetable unavailable:",e,flush=True)


def czech_frames(d,timestamps,seen,kind_allowed=None):
    frames=empty_frames(timestamps)
    dates={day:i for i,day in enumerate(d["dates"])}
    windows=[(dates[day.isoformat()],clocks,indices) for day,clocks,indices in time_windows("Europe/Prague",timestamps) if day.isoformat() in dates]
    stops=d["stops"];patterns=d["patterns"]
    modes={"vlak":"rail","tram":"tram","bus":"bus","metro":"metro","trolej":"bus","lod":"ferry"}
    for t in d["trips"]:
        if len(t)<5:continue
        p=lookup(patterns,t[0]);ts=t[4]
        if not p or len(p)<4 or p[1] not in modes or kind_allowed and p[1] not in kind_allowed:continue
        if "flixbus" in " ".join(str(x) for x in [p[0],p[2],*p[5:7]]).lower():continue
        ids=p[3]
        if len(ids)<2 or len(ts)!=len(ids)*2 or not isinstance(t[1],int):continue
        active=[(i,clocks,indices) for i,clocks,indices in windows if t[1]&(1<<i) and ts[1]<=clocks[-1] and ts[-2]>clocks[0]]
        if not active:continue
        seq=[[sid,ts[2*j],ts[2*j+1]] for j,sid in enumerate(ids)]
        if any(v[2]<v[1] or j and v[1]<seq[j-1][2] or lookup(stops,v[0]) is None for j,v in enumerate(seq)):continue
        if seq[0][2]>=seq[-1][1]:continue
        A,B=stops[ids[0]],stops[ids[-1]]
        # Similar regional data may contain the same service; use matching
        # mode, route label, complete timed endpoints and service date.
        for i,clocks,indices in active:
            key=(d["dates"][i],p[1],str(p[0]),str(t[2]),tuple(A[1:3]),tuple(B[1:3]),ts[1],ts[-2])
            if key in seen:continue
            seen.add(key);emit(frames,indices,clocks,seq,stops,modes[p[1]])
    return frames

def czech_overview(countries,timestamps):
    frames=empty_frames(timestamps);seen=set();ok=failed=0
    root=Path("cz-radar-data")
    # PID, IDS JMK and PMDP are independent regional operators. Do not mix
    # national CIS geographic cuts (which overlap each other and these feeds).
    try:
        index=tracked_json(root/"pid-index.json")
        names=[x for x in index["files"] if x.startswith("pid-part-") and x.endswith(".json") and "/" not in x]
        pid=empty_frames(timestamps)
        for name in names:merge_frames(pid,czech_frames(tracked_json(root/name),timestamps,seen))
        if names:merge_frames(frames,pid);ok+=1
    except Exception as e:failed+=1;print("PID unavailable:",e,flush=True)
    for name in ("jmk","pmdp"):
        try:
            merge_frames(frames,czech_frames(tracked_json(root/(name+".json")),timestamps,seen));ok+=1
        except Exception as e:failed+=1;print(name,"unavailable:",e,flush=True)
    if ok:
        append_country(countries,"cz","Česko a Praha",frames,ok,failed)
        countries[-1]["aliases"]=["České kraje"]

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
    hourly(countries,timestamps)
    other_formats(countries,timestamps)
    baltic_overview(countries,timestamps)
    ireland_overview(countries,timestamps)
    usa_overview(countries,timestamps)
    uk_rail_overview(countries,timestamps)
    canada_overview(countries,timestamps)
    south_america_overview(countries,timestamps)
    dated_stop_overview(countries,timestamps,"kolumbie-data/timetable.json.gz","America/Bogota","co","Kolumbie")
    dated_stop_overview(countries,timestamps,"norsko-data/timetable.json.gz","Europe/Oslo","no","Norsko")
    dated_stop_overview(countries,timestamps,"stockholm-data/timetable.json.gz","Europe/Stockholm","se","Švédsko a Stockholm")
    czech_overview(countries,timestamps)
    if not countries or not any(c["frames"][0] for c in countries): raise RuntimeError("No current schedule positions")
    payload={"version":1,"generated":int(time.time()),"start":start,"step":STEP,"countries":countries}
    with gzip.open(out,"wt",encoding="utf-8",compresslevel=5) as f: json.dump(payload,f,ensure_ascii=False,separators=(",",":"))

if __name__=="__main__":
    main(sys.argv[1])
