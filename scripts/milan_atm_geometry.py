"""Attach Comune di Milano's published route geometry to ATM GTFS stop patterns.

CC BY 4.0: Comune di Milano / AMAT. No invented connectors or live locations.
Only geometries matching every stop in order are used; other trips remain unlocated
between stops.
"""
import collections, gzip, json, math, pathlib, re, urllib.request

SURFACE = "https://dati.comune.milano.it/dataset/8bfe2015-2669-4796-9940-36b3c155b258/resource/b5acc06f-65fb-4481-9428-347fd1c18096/download/tpl_percorsi.geojson"
METRO = "https://dati.comune.milano.it/dataset/5d24ff16-26c7-4f3a-98dd-b5b8f0b65003/resource/df024fd8-9c4e-4e22-a39e-7e91295b7a7b/download/tpl_metropercorsi.geojson"
SOURCE = "Comune di Milano / AMAT · DS538 / DS539 · CC BY 4.0"
KM = 111.2
LON = KM * math.cos(math.radians(45.47))

def route_key(label, mode):
    label = re.sub(r"\s+", "", str(label).upper())
    if mode == "SUBWAY":
        label = label.removeprefix("M")
    if label.isdigit():
        label = str(int(label))
    return mode, label

def km(a,b):
    return math.hypot((a[0]-b[0])*KM,(a[1]-b[1])*LON)

def paths(geo):
    if geo.get("type") == "LineString":
        parts = [geo.get("coordinates", [])]
    elif geo.get("type") == "MultiLineString":
        parts = geo.get("coordinates", [])
    else:
        return []
    valid = []
    for part in parts:
        points = []
        for c in part:
            if len(c)<2 or not all(isinstance(x,(int,float)) and math.isfinite(x) for x in c[:2]):
                points=[]; break
            lon,lat=c[:2]
            if not (44.5<lat<46.7 and 8<lon<11.5):
                points=[]; break
            p=(round(lat,6), round(lon,6))
            if not points or p!=points[-1]: points.append(p)
        if len(points)>1: valid.append(points)
    # Merge only parts sharing a true endpoint. Never bridge disconnected paths.
    out=[]
    while valid:
        p=valid.pop(0)
        changed=True
        while changed:
            changed=False
            for i,other in enumerate(valid):
                if p[-1]==other[0]: p+=other[1:]
                elif p[-1]==other[-1]: p+=other[-2::-1]
                elif p[0]==other[-1]: p=other[:-1]+p
                elif p[0]==other[0]: p=other[:0:-1]+p
                else: continue
                valid.pop(i); changed=True; break
        out.append(p)
    return out

def cumulative(points):
    d=0.; out=[]
    for i,p in enumerate(points):
        if i: d+=km(points[i-1],p)
        out.append([p[0],p[1],round(d,6)])
    return out

def read_index(documents):
    index=collections.defaultdict(list)
    for doc,metro in documents:
        for i,feature in enumerate(doc.get("features",[])):
            props={str(k).lower():v for k,v in (feature.get("properties") or {}).items()}
            label=props.get("linea")
            mode="SUBWAY" if metro else {"TRAM":"TRAM","BUS":"BUS","FILOBUS":"TROLLEY","TROLLEYBUS":"TROLLEY"}.get(str(props.get("mezzo","")).upper().strip())
            if label is None or mode is None: continue
            for j,p in enumerate(paths(feature.get("geometry") or {})):
                for rev in (False,True):
                    shape=cumulative(p[::-1] if rev else p)
                    sid=f"comune:{mode}:{i}:{j}:{int(rev)}"
                    index[route_key(label,mode)].append((sid,shape))
    return index

def download_index():
    docs=[]
    for url,metro in ((SURFACE,False),(METRO,True)):
        try:
            req=urllib.request.Request(url,headers={"User-Agent":"MilanTransportRadar/3.0","Accept":"application/geo+json, application/json, */*"})
            with urllib.request.urlopen(req,timeout=60) as f:
                raw=f.read(24_000_001)
            if len(raw)>24_000_000: raise ValueError("geometry exceeds limit")
            docs.append((json.loads(raw),metro))
        except Exception as e:
            print("ATM route geometry unavailable:",url,type(e).__name__,str(e)[:150],flush=True)
    index=read_index(docs)
    print("ATM published route keys:",len(index),flush=True)
    return index

def projections(shape,stop,tolerance):
    y,x=stop
    found=[]
    for a,b in zip(shape,shape[1:]):
        if not (min(a[0],b[0])-tolerance/KM<=y<=max(a[0],b[0])+tolerance/KM and min(a[1],b[1])-tolerance/LON<=x<=max(a[1],b[1])+tolerance/LON): continue
        dy=(b[0]-a[0])*KM; dx=(b[1]-a[1])*LON
        length=dy*dy+dx*dx
        if not length: continue
        q=max(0.,min(1.,((y-a[0])*KM*dy+(x-a[1])*LON*dx)/length))
        error=math.hypot((y-a[0])*KM-q*dy,(x-a[1])*LON-q*dx)
        if error<=tolerance: found.append((a[2]+q*(b[2]-a[2]),error))
    # Keep one nearest projection per ~20m along the line, including loop revisits.
    bins={}
    for d,e in found:
        k=round(d/.02)
        if k not in bins or e<bins[k][1]: bins[k]=(d,e)
    return sorted(bins.values())

def match(shape,stops,tolerance):
    prev=[]
    for i,stop in enumerate(stops):
        candidates=projections(shape,stop,tolerance)
        if not candidates: return None
        current=[]
        for d,e in candidates:
            if i==0: current.append((e*e,[d])); continue
            direct=km(stops[i-1],stop)
            # Ordered projection; reject implausible detours and allow repeated close stops.
            options=[]
            for score,distances in prev:
                delta=d-distances[-1]
                if delta<-.00001 or (direct>.06 and delta<direct*.45): continue
                if delta>max(.55,direct*3.0+.25): continue
                options.append((score+e*e+.012*max(0,delta-direct)**2,distances+[d]))
            if options: current.append(min(options,key=lambda a:a[0]))
        if not current: return None
        prev=current
    score,distances=min(prev,key=lambda a:a[0])
    if distances[-1]<=distances[0]+.001: return None
    return score,[round(d,6) for d in distances]

def existing_shape_valid(data,t,tolerance):
    sh=data["shapes"].get(t[5]); ss=t[6]
    if not sh or len(sh)<2: return False
    import bisect
    ds=[p[2] for p in sh]
    last=-1
    for s in ss:
        d=s[3]
        if not isinstance(d,(int,float)) or not math.isfinite(d) or d<last or d<ds[0] or d>ds[-1]+.00001: return False
        j=max(0,min(len(sh)-2,bisect.bisect_right(ds,d)-1))
        a,b=sh[j:j+2]
        q=max(0,min(1,(d-a[2])/max(1e-10,b[2]-a[2])))
        p=[a[0]+(b[0]-a[0])*q,a[1]+(b[1]-a[1])*q]
        if km(p,data["stops"][s[0]][1:3])>tolerance: return False
        last=d
    return ss[-1][3]>ss[0][3]

def supplement(data,index):
    cached={}; match_count=collections.Counter(); misses=collections.Counter()
    for t in data["trips"]:
        mode=t[3]
        if mode not in ("TRAM","SUBWAY","BUS","TROLLEY"): continue
        tolerance=.22 if mode=="SUBWAY" else .13
        key=(route_key(t[1],mode),tuple(s[0] for s in t[6]))
        if key not in cached:
            stop_points=[data["stops"][s][1:3] for s in key[1]]
            choices=[]
            for sid,shape in index.get(key[0],[]):
                hit=match(shape,stop_points,tolerance)
                if hit: choices.append((hit[0],sid,shape,hit[1]))
            cached[key]=min(choices,key=lambda a:a[0]) if choices else None
        chosen=cached[key]
        if chosen:
            _,sid,shape,distances=chosen
            data["shapes"][sid]=shape
            t[5]=sid
            for s,d in zip(t[6],distances): s[3]=d
            match_count[mode]+=1
        elif existing_shape_valid(data,t,tolerance):
            # Real GTFS geometry remains usable when the city GIS variant does not match.
            continue
        else:
            t[5]=""
            for s in t[6]: s[3]=None
            misses[mode]+=1
    data["municipal_geometry"]={"source":SOURCE,"surface":SURFACE,"metro":METRO,"matched":dict(match_count),"unmatched":dict(misses)}
    print("ATM matched trips:",dict(match_count),"unmatched:",dict(misses),flush=True)
    return sum(match_count.values())

def patch_existing():
    target=pathlib.Path(__file__).resolve().parents[1]/"milan-data"/"atm.json.gz"
    if not target.exists(): return
    index=download_index()
    if not index: return
    with gzip.open(target,"rt",encoding="utf-8") as f: data=json.load(f)
    if not supplement(data,index): return
    tmp=target.with_name("atm.geometry.tmp.gz")
    with gzip.open(tmp,"wt",encoding="utf-8",compresslevel=6) as f:
        json.dump(data,f,ensure_ascii=False,separators=(",",":"))
    if tmp.stat().st_size>40_000_000: tmp.unlink(); raise ValueError("ATM cache too large")
    tmp.replace(target)

if __name__=="__main__": patch_existing()
