"""Build the schedule cache from FlixBus public regional GTFS feeds."""
import csv, io, json, zipfile, urllib.request, collections, datetime as dt, pathlib, sys, os, math, hashlib
from zoneinfo import ZoneInfo
BASE = pathlib.Path(__file__).parent
REGIONS = {"eu":"eu","gb":"gb","us":"us","tr":"turkey","br":"brazil","cl":"chile","in":"india", "mx":"mexico", "au":"australia", "pe":"peru", "ca":"canada"}
OPTIONAL = {"mx":("mexico","mx"),"au":("australia","au"),"pe":("peru","pe"),"ca":("canada","ca")}
UTC = dt.timezone.utc
def rows(z, name):
    if name not in z.namelist(): return iter(())
    return csv.DictReader(io.TextIOWrapper(z.open(name), encoding="utf-8-sig", newline=""))
def sec(s):
    if not s: return None
    h,m,v=map(int,s.split(":"))
    return h*3600+m*60+v
def agency_ok(a):
    s=(a.get("agency_id","")+" "+a.get("agency_name","")).lower().replace(" ","")
    return "flixbus" in s and "flixtrain" not in s and "greyhound" not in s
def day_epoch(day,tz):
    return int(dt.datetime.combine(day,dt.time(12),ZoneInfo(tz)).timestamp())-43200

def project(p, a, b, low=0.0):
    """Nearest point of an ordered shape segment; distances in metres."""
    scale=111195.0
    c=max(0.01,math.cos(math.radians(p[0])))
    dx=(b[0]-a[0])*scale; dy=(b[1]-a[1])*scale*c
    px=(p[0]-a[0])*scale; py=(p[1]-a[1])*scale*c
    den=dx*dx+dy*dy
    q=max(low,min(1.0,(px*dx+py*dy)/den)) if den else low
    err=(px-q*dx)**2+(py-q*dy)**2
    return err,q,(a[0]+q*(b[0]-a[0]),a[1]+q*(b[1]-a[1]))

def simplify(points,tol=12):
    if len(points)<3: return points
    keep={0,len(points)-1}; stack=[(0,len(points)-1)]
    while stack:
        a,b=stack.pop()
        if b<=a+1: continue
        err,j=max((project(points[i],points[a],points[b])[0],i) for i in range(a+1,b))
        if err>tol*tol:
            keep.add(j); stack.extend(((a,j),(j,b)))
    return [points[i] for i in sorted(keep)]

def polyline(points):
    encoded=[]; prev=[0,0]
    for p in points:
        for i,v in enumerate(p):
            n=round(v*100000); delta=n-prev[i]; prev[i]=n
            x=~(delta<<1) if delta<0 else delta<<1
            while x>=32:
                encoded.append(chr((x&31)+95))
                x>>=5
            encoded.append(chr(x+63))
    return "".join(encoded)

def split_shape(points, stop_ids, stops):
    """Project stops onto the published geometry in travel order, not nearest road."""
    if len(points)<3: return None
    anchors=[]; first=0; fraction=0.0
    for sid in stop_ids:
        p=stops[sid][1:3]
        best=None
        for i in range(first,len(points)-1):
            err,q,pos=project(p,points[i],points[i+1],fraction if i==first else 0.0)
            if best is None or err<best[0]:
                best=(err,i,q,pos)
            # With an exact (sub-metre) stop match prefer the earliest occurrence.
            if err<1: break
        if best is None or best[0]>350**2: return None
        _,first,fraction,pos=best
        anchors.append((first,fraction,pos))
    legs=[]
    for (a,aq,ap),(b,bq,bp) in zip(anchors,anchors[1:]):
        if (b,bq)<(a,aq): return None
        seq=[ap]+points[a+1:b+1]+[bp]
        seq=[p for j,p in enumerate(seq) if not j or p!=seq[j-1]]
        if len(seq)<2:
            legs.append(None); continue
        # Refuse lines that are only the same straight interpolation already used.
        simple=simplify(seq)
        legs.append(polyline(simple) if len(simple)>=3 else None)
    return legs

def attach_shapes(z, trips, out, stops):
    """Geometry keyed per leg with content-addressed, small independently cached shards.
    A representative shape is shared only by the same route and exact ordered stop list.
    Invalid/missing geometry keeps all scheduled vehicles on the old interpolation.
    """
    if "shapes.txt" not in z.namelist(): return {}
    patterns={}; groups=collections.defaultdict(list); wanted=set()
    for t in out:
        src=trips[t[0]]; sid=src.get("shape_id")
        if not sid: continue
        ids=tuple(s[1] for s in t[4]); pattern=(src["route_id"],ids)
        groups[pattern].append(t)
        if pattern not in patterns:
            patterns[pattern]=sid; wanted.add(sid)
    raw=collections.defaultdict(list)
    for s in rows(z,"shapes.txt"):
        sid=s.get("shape_id")
        if sid not in wanted: continue
        try:
            a,b=float(s["shape_pt_lat"]),float(s["shape_pt_lon"])
            if not (math.isfinite(a) and math.isfinite(b) and -90<=a<=90 and -180<=b<=180): continue
            raw[sid].append((int(s["shape_pt_sequence"]),round(a,5),round(b,5)))
        except (ValueError,TypeError,KeyError): continue
    shards=collections.defaultdict(dict); shaped=0; leg_count=0; projected={}
    for pattern, sid in patterns.items():
        ids=pattern[1]; combination=(sid,ids)
        if combination not in projected:
            pts=[(a,b) for _,a,b in sorted(raw.get(sid,[]))]
            pts=[p for i,p in enumerate(pts) if i==0 or p!=pts[i-1]]
            projected[combination]=split_shape(pts,ids,stops)
        legs=projected[combination]
        if not legs or not any(legs): continue
        keys=[]
        for line in legs:
            if not line:
                keys.append(None); continue
            gid=hashlib.sha256(line.encode("ascii")).hexdigest()[:16]
            shard=gid[:2]
            if gid in shards[shard] and shards[shard][gid]!=line:
                raise ValueError("Geometry hash collision")
            shards[shard][gid]=line
            keys.append(gid)
        for t in groups[pattern]:
            for i,gid in enumerate(keys,1):
                if gid: t[4][i].append(gid); leg_count+=1
            shaped+=1
    print("GEOMETRY",shaped,"trip templates",leg_count,"curved legs",sum(map(len,shards.values())),"unique geometries",flush=True)
    return dict(shards)
def convert(z, key, today):
    agencies=[a for a in rows(z,"agency.txt") if agency_ok(a)]
    if not agencies: raise ValueError("No verifiable FlixBus agency")
    amap={a.get("agency_id",""): a["agency_timezone"] for a in agencies}
    allag=list(rows(z,"agency.txt"))
    routes={}
    for r in rows(z,"routes.txt"):
        aid=r.get("agency_id","")
        if not aid and len(allag)==1: aid=allag[0].get("agency_id","")
        if aid not in amap or not (r["route_type"]=="3" or 700<=int(r["route_type"])<800 or 200<=int(r["route_type"])<300): continue
        routes[r["route_id"]]=(r.get("route_short_name") or r.get("route_long_name") or r["route_id"],amap[aid])
    days=[today+dt.timedelta(days=i) for i in range(-4,15)]
    services=collections.defaultdict(set)
    for c in rows(z,"calendar.txt"):
        for d in days:
            v=d.strftime("%Y%m%d")
            if c["start_date"]<=v<=c["end_date"] and c[d.strftime("%A").lower()]=="1": services[c["service_id"]].add(d)
    for e in rows(z,"calendar_dates.txt"):
        try: d=dt.datetime.strptime(e["date"],"%Y%m%d").date()
        except ValueError: continue
        if d not in days: continue
        if e["exception_type"]=="1": services[e["service_id"]].add(d)
        elif e["exception_type"]=="2": services[e["service_id"]].discard(d)
    trips={t["trip_id"]:t for t in rows(z,"trips.txt") if t["route_id"] in routes and services[t["service_id"]]}
    stops={}
    for s in rows(z,"stops.txt"):
        try:
            lat,lon=float(s["stop_lat"]),float(s["stop_lon"])
            if not (-90<=lat<=90 and -180<=lon<=180): continue
        except (ValueError,TypeError): continue
        stops[s["stop_id"]]=[s["stop_name"],round(lat,5),round(lon,5),s.get("platform_code",""),s.get("stop_timezone","")]
    times=collections.defaultdict(list)
    for t in rows(z,"stop_times.txt"):
        tid=t["trip_id"]; sid=t["stop_id"]
        if tid not in trips or sid not in stops: continue
        try:
            arr=sec(t.get("arrival_time")); dep=sec(t.get("departure_time"))
            if arr is None: arr=dep
            if dep is None: dep=arr
            if arr is None or dep is None or dep<arr: continue
            times[tid].append([int(t["stop_sequence"]),sid,arr,dep])
        except (ValueError,TypeError): continue
    # Actual schedule only; no fabricated trips or missing stop times.
    out=[]; stopmap={}; daymap={}; omitted=0
    for tid,t in trips.items():
        ss=sorted(times[tid])
        if len(ss)<2 or any(b[2]<a[3] for a,b in zip(ss,ss[1:])): omitted+=1; continue
        label,tz=routes[t["route_id"]]
        for s in ss: stopmap[s[1]]=stops[s[1]]
        dk=tz+"|"+t["service_id"]
        if dk not in daymap:
            daymap[dk]=[[d.strftime("%Y%m%d"),day_epoch(d,tz)] for d in sorted(services[t["service_id"]])]
        out.append([tid,label,tz,dk,ss])
    if not out: raise ValueError("No valid bus trips in current service window")
    try:
        shards=attach_shapes(z,trips,out,stopmap)
    except Exception as e:
        print("GEOMETRY unavailable",key,str(e),file=sys.stderr)
        for t in out:
            for s in t[4]: del s[4:]
        shards={}
    return {"region":key,"source":"https://gtfs.gis.flix.tech/gtfs_generic_"+REGIONS[key]+".zip","generated":dt.datetime.now(UTC).isoformat(),"from":str(days[0]),"through":str(days[-1]),"stops":stopmap,"days":daymap,"trips":out,"routes":len(routes),"omitted":omitted,"_geometry":shards}
def main():
    successful=0
    today=dt.datetime.now(UTC).date()
    for key,region in REGIONS.items():
        try:
            errors=[]
            for suffix in OPTIONAL.get(key,(region,)):
                url="https://gtfs.gis.flix.tech/gtfs_generic_"+suffix+".zip"
                try:
                    req=urllib.request.Request(url,headers={"User-Agent":"FlixBus schedule visualization/1.1"})
                    with urllib.request.urlopen(req,timeout=25 if key in OPTIONAL else 90) as response:
                        raw=response.read(150_000_001)
                    if len(raw)>150_000_000: raise ValueError("Feed too large")
                    with zipfile.ZipFile(io.BytesIO(raw)) as z:
                        data=convert(z,key,today)
                    data["source"]=url
                    print(key,"VERIFIED",url)
                    break
                except Exception as e:
                    errors.append(url+": "+str(e))
            else:
                raise ValueError("; ".join(errors))
            geometry=data.pop("_geometry",{})
            # Keep each shard below the standard GitHub file limit. A complete
            # refresh is committed together with its matching schedule snapshots.
            for shard,paths in geometry.items():
                dest=BASE/("data-geometry-"+key+"-"+shard+".js")
                tmp=dest.with_suffix(".tmp")
                tmp.write_text(json.dumps(paths,ensure_ascii=True,separators=(",",":")),encoding="utf-8")
                tmp.replace(dest)
            dest=BASE/("data-"+key+".js")
            tmp=dest.with_suffix(".tmp")
            tmp.write_text("window.FLIX_DATA.push("+json.dumps(data,ensure_ascii=True,separators=(",",":"))+");\n",encoding="utf-8")
            tmp.replace(dest)
            successful+=1
            print(key,len(data["trips"]),"trip templates",data["routes"],"routes",data["omitted"],"invalid trips excluded")
        except Exception as e:
            print(key,"FAILED:",e,file=sys.stderr)
    if not successful: raise SystemExit("No feed updated; cached data unchanged")
if __name__=="__main__": main()
