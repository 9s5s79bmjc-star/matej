import csv, io, json, zipfile, urllib.request, re, os, datetime, math
from collections import defaultdict
urls=[("NX","https://storage.travelwhiz.app/generated-gtfs/uk-coach.gtfs.zip")]
def rows(z,n):
    if n not in z.namelist(): return
    with z.open(n) as f:
        yield from csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig"))
def coord(a,b):
    try:
        a,b=float(a),float(b)
        if 34<=a<=72 and -25<=b<=45: return [a,b]
        if 34<=b<=72 and -25<=a<=45: return [b,a]
    except (ValueError,TypeError): pass
def sec(x):
    try:
        a,b,c=map(int,x.split(":"))
        return a*3600+b*60+c
    except (ValueError,AttributeError): return None
def process(key,url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"National Express personal timetable project"}),timeout=120) as f:
        z=zipfile.ZipFile(io.BytesIO(f.read()))
    agencies={r.get("agency_id","") for r in rows(z,"agency.txt") if re.search(r"national\s*express|\bnatx\b",r.get("agency_name","")+" "+r.get("agency_url","")+" "+r.get("agency_id",""),re.I)}
    if not agencies: raise ValueError("No matching agency")
    def bus(r):
        try: t=int(r["route_type"])
        except (ValueError,KeyError): return False
        return (t==2 or 100<=t<200) if key.startswith("RAIL") else (t==3 or 200<=t<300 or 700<=t<800)
    routes={r["route_id"]:r.get("route_short_name") or r.get("route_long_name") or r["route_id"] for r in rows(z,"routes.txt") if r.get("agency_id","") in agencies and bus(r)}
    if not routes: raise ValueError("No matching routes")
    trips={r["trip_id"]:{"id":r["trip_id"],"route":(r.get("trip_short_name") or routes[r["route_id"]]) if key.startswith("RAIL") else routes[r["route_id"]],"service":r["service_id"],"st":[]} for r in rows(z,"trips.txt") if r["route_id"] in routes}
    needed=set()
    bad=set()
    for r in rows(z,"stop_times.txt"):
        if r["trip_id"] not in trips: continue
        a,d=sec(r.get("arrival_time")),sec(r.get("departure_time"))
        if a is None and d is None: continue
        try: q=int(r["stop_sequence"])
        except (ValueError,KeyError): continue
        needed.add(r["stop_id"])
        trips[r["trip_id"]]["st"].append({"sid":r["stop_id"],"a":a if a is not None else d,"d":d if d is not None else a,"q":q})
    stops={}
    for r in rows(z,"stops.txt"):
        if r["stop_id"] not in needed: continue
        p=coord(r.get("stop_lat"),r.get("stop_lon"))
        if p: stops[r["stop_id"]]={"id":r["stop_id"],"n":r.get("stop_name",""),"p":p}
    for t in trips.values():
        t["st"].sort(key=lambda s:s["q"])
        if len(t["st"])<2 or any(s["sid"] not in stops for s in t["st"]): bad.add(t["id"])
    for k in bad: trips.pop(k)
    if not trips: raise ValueError("No trips with valid coordinates")
    svc={t["service"] for t in trips.values()}
    cal={r["service_id"]:r for r in rows(z,"calendar.txt") if r["service_id"] in svc}
    ex=defaultdict(dict)
    for r in rows(z,"calendar_dates.txt"):
        if r["service_id"] in svc: ex[r["service_id"]][r["date"]]=r["exception_type"]
    if True:
        today=datetime.datetime.now(datetime.timezone.utc).date()
        end=(today+datetime.timedelta(days=7)).strftime("%Y%m%d")
        begin=(today-datetime.timedelta(days=2)).strftime("%Y%m%d")
        eligible={k for k,c in cal.items() if c.get("end_date","")>=begin and c.get("start_date","")<=end}
        eligible.update(k for k,ds in ex.items() if any(begin<=d<=end and x=="1" for d,x in ds.items()))
        trips={k:t for k,t in trips.items() if t["service"] in eligible}
        if not trips: raise ValueError("No current or upcoming National Express services in feed")
        svc={t["service"] for t in trips.values()}
        cal={k:v for k,v in cal.items() if k in svc}
        ex={k:v for k,v in ex.items() if k in svc}
    # Use published route geometry only if present and aligned to the stops.
    shape_ids={r["trip_id"]:r.get("shape_id","") for r in rows(z,"trips.txt") if r["trip_id"] in trips}
    wanted={x for x in shape_ids.values() if x}
    raw=defaultdict(list)
    for r in rows(z,"shapes.txt"):
        if r.get("shape_id") not in wanted: continue
        p=coord(r.get("shape_pt_lat"),r.get("shape_pt_lon"))
        try: q=int(r["shape_pt_sequence"])
        except (ValueError,KeyError): continue
        if p: raw[r["shape_id"]].append((q,p))
    def dist(a,b):
        return math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*111195*math.cos(math.radians((a[0]+b[0])/2)))
    shapes={}
    memo={}
    for t in trips.values():
        sid=shape_ids.get(t["id"])
        if sid not in raw: continue
        ids=tuple(x["sid"] for x in t["st"])
        match_key=(sid,ids)
        if match_key not in memo:
            memo[match_key]=None
            pts=[p for _,p in sorted(raw[sid])]
            if len(pts)<3 or any(dist(a,b)>2500 for a,b in zip(pts,pts[1:])): continue
            inds=[]
            start=0
            for stop in ids:
                if start>=len(pts): break
                j=min(range(start,len(pts)),key=lambda i:dist(pts[i],stops[stop]["p"]))
                if dist(pts[j],stops[stop]["p"])>250: break
                inds.append(j)
                start=j+1
            if len(inds)!=len(ids): continue
            legs=[[[round(p[1],5),round(p[0],5)] for p in pts[a:b+1]] for a,b in zip(inds,inds[1:])]
            if any(len(leg)<2 for leg in legs): continue
            name=str(len(shapes))
            shapes[name]=legs
            memo[match_key]=name
        if memo[match_key] is not None: t["shape_ref"]=memo[match_key]
    print("Published geometry:",len(shapes),"patterns,",sum("shape_ref" in t for t in trips.values()),"trips")
    used={s["sid"] for t in trips.values() for s in t["st"]}
    return {"key":key,"source":url,"stops":{k:stops[k] for k in used},"trips":list(trips.values()),"shapes":shapes,"cal":cal,"ex":dict(ex),"info":next(rows(z,"feed_info.txt"),{})}
try:
    with open("national-express-data.json",encoding="utf-8") as f:
        previous={}
        for m in json.load(f).get("models",[]):
            k=m.get("key")
            if not isinstance(k,str):
                # Older geometry loop accidentally overwrote the feed key.
                k=next((key for key,url in urls if m.get("source")==url),None)
            if k:
                m["key"]=k
                previous[k]=m
except (OSError,ValueError,KeyError,TypeError): previous={}
out={"generated":datetime.datetime.now(datetime.timezone.utc).isoformat(),"models":[],"errors":[]}
for key,url in urls:
    try:
        m=process(key,url)
        out["models"].append(m)
        print(key,len(m["trips"]),"trips",len({t["route"] for t in m["trips"]}),"routes")
    except Exception as e:
        out["errors"].append(key+": "+str(e))
        print(key,str(e))
        if key in previous:
            out["models"].append(previous[key])
            out["errors"].append(key+": previous snapshot retained")
if not out["models"]: raise SystemExit("No usable data; keeping previous snapshot")
with open("national-express-data.json","w",encoding="utf-8") as f: json.dump(out,f,ensure_ascii=False,separators=(",",":"))
