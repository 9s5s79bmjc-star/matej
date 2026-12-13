import csv, io, json, zipfile, urllib.request, re, os, datetime
from collections import defaultdict
urls=[("CZ","https://data.jr.ggu.cz/results/latest/JDF_merged_GTFS.zip"),("SK","https://transiq.xhyrom.dev/gtfs/sk/regiojet-as.zip"),("RAIL","https://data.jr.ggu.cz/results/latest/CZPTT_GTFS.zip"),("RAIL_SK","https://www.zsr.sk/files/pre-cestujucich/cestovny-poriadok/gtfs/gtfs.zip"),("RAIL_PL","https://mkuran.pl/gtfs/polish_trains.zip")]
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
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"RegioJet personal timetable project"}),timeout=120) as f:
        z=zipfile.ZipFile(io.BytesIO(f.read()))
    agencies={r.get("agency_id","") for r in rows(z,"agency.txt") if re.search(r"regio\s*jet|student\s*agency",r.get("agency_name","")+" "+r.get("agency_url",""),re.I)}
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
    if key.startswith("RAIL_"):
        today=datetime.datetime.now(datetime.timezone.utc).date()
        end=(today+datetime.timedelta(days=45)).strftime("%Y%m%d")
        begin=(today-datetime.timedelta(days=2)).strftime("%Y%m%d")
        eligible={k for k,c in cal.items() if c.get("end_date","")>=begin and c.get("start_date","")<=end}
        eligible.update(k for k,ds in ex.items() if any(begin<=d<=end and x=="1" for d,x in ds.items()))
        trips={k:t for k,t in trips.items() if t["service"] in eligible}
        if not trips: raise ValueError("No current or upcoming RegioJet services in feed")
        svc={t["service"] for t in trips.values()}
        cal={k:v for k,v in cal.items() if k in svc}
        ex={k:v for k,v in ex.items() if k in svc}
    used={s["sid"] for t in trips.values() for s in t["st"]}
    return {"key":key,"source":url,"stops":{k:stops[k] for k in used},"trips":list(trips.values()),"cal":cal,"ex":dict(ex),"info":next(rows(z,"feed_info.txt"),{})}
try:
    with open("regiojet-data.json",encoding="utf-8") as f: previous={m["key"]:m for m in json.load(f).get("models",[])}
except (OSError,ValueError,KeyError): previous={}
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
with open("regiojet-data.json","w",encoding="utf-8") as f: json.dump(out,f,ensure_ascii=False,separators=(",",":"))
