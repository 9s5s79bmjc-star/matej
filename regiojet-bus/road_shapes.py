"""One-time cached road approximations from OSRM/OSM. Not verified coach paths.
The normal daily timetable update reads the cache only; it never queries OSRM.
"""
import base64,gzip,json,math,sys,time,urllib.request
from pathlib import Path
from collections import defaultdict
BASE=Path(__file__).resolve().parent
CACHE=BASE/"road_shapes.json"
BASE_URL="https://router.project-osrm.org/route/v1/driving/"
def key_for(t):
    return ';'.join(f'{s[3][0]:.4f},{s[3][1]:.4f}' for s in t["stops"] if s[3])
def read_cache():
    try:return json.loads(gzip.decompress(base64.b64decode(json.loads(CACHE.read_text())["gzip"])))
    except Exception:return {}
def save_cache(cache):
    s=base64.b64encode(gzip.compress(json.dumps(cache,separators=(",",":")).encode(),mtime=0)).decode()
    CACHE.write_text(json.dumps({"format":1,"gzip":s},separators=(",",":"))+"\n")
def distance(a,b):
    return math.hypot((a[0]-b[0])*111.195,(a[1]-b[1])*111.195*math.cos(math.radians((a[0]+b[0])/2)))
def simplify(points,tol=.08):
    if len(points)<=2:return points
    keep={0,len(points)-1};stack=[(0,len(points)-1)]
    while stack:
        l,r=stack.pop();a,b=points[l],points[r]
        scale=math.cos(math.radians((a[0]+b[0])/2));x=(b[0]-a[0])*111.195;y=(b[1]-a[1])*111.195*scale;den=x*x+y*y
        best=tol;idx=None
        for i in range(l+1,r):
            u=(points[i][0]-a[0])*111.195;v=(points[i][1]-a[1])*111.195*scale
            q=max(0,min(1,(u*x+v*y)/den)) if den else 0
            d=math.hypot(u-x*q,v-y*q)
            if d>best:best=d;idx=i
        if idx is not None:keep.add(idx);stack.extend(((l,idx),(idx,r)))
    return [points[i] for i in sorted(keep)]
def fetch(key):
    pts=[list(map(float,x.split(','))) for x in key.split(';')]
    if len(pts)<2 or len(pts)>30:return None
    coords=';'.join(f'{lon:.4f},{lat:.4f}' for lat,lon in pts)
    url=BASE_URL+coords+"?overview=full&geometries=geojson&steps=false&alternatives=false&generate_hints=false"
    req=urllib.request.Request(url,headers={"User-Agent":"RegioJet personal timetable map/1.0","Accept":"application/json"})
    with urllib.request.urlopen(req,timeout=22) as f:d=json.load(f)
    if d.get("code")!="Ok" or not d.get("routes"):return None
    route=d["routes"][0];waypoints=d.get("waypoints",[])
    if len(waypoints)!=len(pts) or any(w.get("distance",1e6)>1000 for w in waypoints):return None
    p=[[lat,lon] for lon,lat in route["geometry"]["coordinates"]]
    if not p or len(p)<2:return None
    # Snap waypoints along ordered geometry by cumulative OSRM leg distance to
    # disambiguate crossing or repeated streets. Reject far-away/implausible paths.
    cum=[0.]
    for a,b in zip(p,p[1:]):cum.append(cum[-1]+distance(a,b))
    targets=[0.]
    for leg in route["legs"]:targets.append(targets[-1]+leg["distance"]/1000)
    if not targets[-1] or abs(targets[-1]-cum[-1])>max(1,targets[-1]*.03):return None
    ix=[0]
    for j,w in enumerate(waypoints[1:-1],1):
        wp=[w["location"][1],w["location"][0]]
        candidates=[k for k in range(ix[-1],len(p)-1) if abs(cum[k]-targets[j])<=max(.6,targets[j]*.02)]
        if not candidates:return None
        best=min(candidates,key=lambda k:distance(p[k],wp)+.01*abs(cum[k]-targets[j]))
        if distance(p[best],wp)>.15:return None
        ix.append(best)
    ix.append(len(p)-1)
    if any(b<=a for a,b in zip(ix,ix[1:])):return None
    points=[];stops=[]
    for a,b in zip(ix,ix[1:]):
        sub=simplify([[round(p[k][0],5),round(p[k][1],5),round(cum[k],3)] for k in range(a,b+1)])
        stops.append(round(cum[a],3));points.extend(sub if not points else sub[1:])
    stops.append(round(cum[-1],3))
    return {"points":points,"stops":stops}
def apply_cache(dataset):
    cache=read_cache();matched=0;patterns=set()
    for t in dataset["trips"]:
        if t["type"]!="bus" or t.get("shape") or "shapeRef" in t:continue
        k=key_for(t);r=cache.get(k)
        if not r:continue
        it=iter(r["stops"])
        for s in t["stops"]:s[5]=next(it) if s[3] else None
        t["shape"]=r["points"];t["road_estimate"]=True;matched+=len(t["days"]);patterns.add(k)
    return {"dated_trips":matched,"itineraries":len(patterns),"cached_itineraries":len(cache)}
def main():
    dataset=json.loads(gzip.decompress(base64.b64decode(json.loads((BASE/"data.js").read_text().strip()[18:-1]))))
    groups=defaultdict(list)
    for t in dataset["trips"]:
        if t["type"]=="bus" and "shapeRef" not in t and not t.get("shape"):groups[key_for(t)].append(t)
    cache=read_cache();ordered=sorted(groups,key=lambda k:-sum(len(t["days"]) for t in groups[k]));done=0
    for k in ordered:
        if k in cache:continue
        try:
            r=fetch(k)
            if r:cache[k]=r;save_cache(cache);done+=1
            print("road",len(cache),"/",len(ordered),groups[k][0]["stops"][0][0],"→",groups[k][0]["stops"][-1][0],bool(r),flush=True)
        except Exception as e:
            print("road failed",str(e)[:100],flush=True)
            if "429" in str(e) or "403" in str(e):break
        time.sleep(1.1)
    print("New road geometries",done,flush=True)
if __name__=="__main__":main()
