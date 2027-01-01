"""Generate dated, compact GTFS windows for the NZ radar using public feeds."""
import csv, io, json, os, sys, zipfile, urllib.request, collections, datetime as dt
from pathlib import Path
from zoneinfo import ZoneInfo
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from gtfs_calendar_audit import calendar_audit,NoCurrentTrips

FEEDS = [
("Auckland Transport","https://gtfs.at.govt.nz/gtfs.zip","https://at.govt.nz/"),
("Metlink","https://static.opendata.metlink.org.nz/v1/gtfs/full.zip","https://www.metlink.org.nz/"),
("BUSIT Waikato","https://wrcscheduledata.blob.core.windows.net/wrcgtfs/busit-nz-public.zip","https://www.busit.co.nz/"),
("Baybus","https://au-gtfs.remix.com/boprc-nz-public.zip","https://www.baybus.co.nz/"),
("Orbus Otago","https://www.orc.govt.nz/transit/google_transit.zip","https://www.orc.govt.nz/orbus/"),
("CityLink Northland","https://au-gtfs.remix.com/nrc-nz-public.zip","https://www.nrc.govt.nz/transport/"),
("Hawke’s Bay","https://data.trilliumtransit.com/gtfs/hbrc-nz/hbrc-nz.zip","https://www.hbrc.govt.nz/"),
("Nelson eBus","https://data.trilliumtransit.com/gtfs/nsn-nz/nsn-nz.zip","https://ebus.nz/"),
("Taranaki","https://data.trilliumtransit.com/gtfs/trc-nz/trc-nz.zip","https://www.trc.govt.nz/"),
("Horizons Connect","https://www.horizons.govt.nz/HRC/media/Data/files/tranzit/HRC_GTFS_Production.zip","https://www.horizons.govt.nz/"),
# Public MobilityData archive of the licensed Environment Canterbury feed.
("Metro Canterbury – Christchurch","https://files.mobilitydatabase.org/mdb-1313/latest.zip","https://www.metroinfo.co.nz/about/developer-resources/"),
]
ALTERNATES = {
    "Metro Canterbury – Christchurch": ("https://files.mobilitydatabase.org/mdb-1313/mdb-1313-202701010002/mdb-1313-202701010002.zip",),
}
ATTRIBUTION = {"Metro Canterbury – Christchurch": "Environment Canterbury / Metro Canterbury, CC BY 4.0; GTFS converted to dated map snapshots. Archive: https://mobilitydatabase.org/feeds/gtfs/mdb-1313"}
DAY=86400
STEP=4*3600
TZ=ZoneInfo("Pacific/Auckland")
TODAY=dt.datetime.now(TZ).date()
DATES=[TODAY+dt.timedelta(days=i) for i in range(-1,3)]
WINDOWS=[(d,s) for d in DATES[1:] for s in range(6)]
WD="monday tuesday wednesday thursday friday saturday sunday".split()

def time(s):
    if not s: return None
    h,m,z=map(int,s.split(":"))
    return h*3600+m*60+z
def mode(t):
    t=int(t or 3)
    if t==2 or 100<=t<200: return "rail"
    if t==0 or 900<=t<1000: return "tram"
    if t==1 or 400<=t<500: return "metro"
    if t==4 or 1000<=t<1200: return "ferry"
    if t==3 or 200<=t<300 or 700<=t<900: return "bus"
    return "other"
def load_from(feed):
    name,url,web=feed
    print("Loading",name,flush=True)
    req=urllib.request.Request(url,headers={"User-Agent":"Matej-NZ-Radar/1.0 (public timetable map; github.com/9s5s79bmjc-star/matej)"})
    with urllib.request.urlopen(req,timeout=45) as res:
        data=res.read(80_000_001)
    if len(data)>80_000_000: raise ValueError("archive too large")
    z=zipfile.ZipFile(io.BytesIO(data))
    if sum(f.file_size for f in z.infolist())>450_000_000: raise ValueError("uncompressed archive too large")
    files={f.filename.rsplit("/",1)[-1]: f for f in z.infolist() if not f.is_dir()}
    def rows(n):
        if n not in files: return
        with io.TextIOWrapper(z.open(files[n]),encoding="utf-8-sig",newline="") as fp:
            yield from csv.DictReader(fp)
    service=collections.defaultdict(set)
    for c in rows("calendar.txt"):
        for d in DATES:
            ds=d.strftime("%Y%m%d")
            if c["start_date"]<=ds<=c["end_date"] and c.get(WD[d.weekday()])=="1":
                service[c["service_id"]].add(d)
    dmap={d.strftime("%Y%m%d"):d for d in DATES}
    for c in rows("calendar_dates.txt"):
        d=dmap.get(c["date"])
        if d:
            if c["exception_type"]=="1": service[c["service_id"]].add(d)
            elif c["exception_type"]=="2": service[c["service_id"]].discard(d)
    stops={}
    for s in rows("stops.txt"):
        try:
            lat,lon=float(s["stop_lat"]),float(s["stop_lon"])
            if not (-50<lat<-30 and (160<lon<=180 or -180<=lon<-165)): continue
            stops[s["stop_id"]]=[s.get("stop_name",""),round(lat,6),round(lon,6),s.get("platform_code","")]
        except (ValueError,TypeError): continue
    agency={a.get("agency_id",""):a["agency_name"] for a in rows("agency.txt")}
    routes={}
    for r in rows("routes.txt"):
        routes[r["route_id"]]=[mode(r.get("route_type")), agency.get(r.get("agency_id",""),next(iter(agency.values()),name)),r.get("route_short_name") or r.get("route_long_name") or r["route_id"]]
    calendar=calendar_audit(rows,set(routes),TODAY)
    trips={t["trip_id"]:t for t in rows("trips.txt") if service.get(t["service_id"]) and t["route_id"] in routes}
    if not trips: raise NoCurrentTrips("no valid services for current dates",calendar)
    seq=collections.defaultdict(list)
    for s in rows("stop_times.txt"):
        tid=s["trip_id"]; sid=s["stop_id"]
        if tid not in trips or sid not in stops: continue
        a,d=time(s.get("arrival_time")),time(s.get("departure_time"))
        if a is None: a=d
        if d is None: d=a
        seq[tid].append((int(s["stop_sequence"]),sid,a,d))
    freq=collections.defaultdict(list)
    for f in rows("frequencies.txt"):
        if f["trip_id"] in trips:
            start,end,head=time(f["start_time"]),time(f["end_time"]),int(f["headway_secs"])
            if start is not None and end is not None and head>=30: freq[f["trip_id"]].append((start,end,head))
    out=collections.defaultdict(list)
    for tid,t in trips.items():
        ss=sorted(seq.get(tid,[]))
        timed=[i for i,x in enumerate(ss) if x[2] is not None]
        if len(timed)<2: continue
        # Interpolate intermediate untimed stops only between known times.
        ss=ss[timed[0]:timed[-1]+1]
        for i,x in enumerate(ss):
            if x[2] is not None: continue
            p=i-1
            q=i+1
            while q<len(ss) and ss[q][2] is None: q+=1
            val=round(ss[p][3]+(ss[q][2]-ss[p][3])/(q-p))
            ss[i]=(x[0],x[1],val,val)
        start,end=ss[0][3],ss[-1][2]
        if end<=start or end-start>2*DAY: continue
        offsets=[0] if tid not in freq else [v-start for s,e,h in freq[tid] for v in range(s,e,h)][:3000]
        r=routes[t["route_id"]]
        for date in service[t["service_id"]]:
            for off in offsets:
                for wd,slot in WINDOWS:
                    shift=(date-wd).days*DAY+off
                    lo=slot*STEP-3600; hi=(slot+1)*STEP+5400
                    if start+shift>hi or end+shift<lo: continue
                    out[(wd,slot)].append([tid+":"+str(off)+":"+date.isoformat(),*r,t.get("trip_headsign") or stops[ss[-1][1]][0],[[sid,a+shift,d+shift] for _,sid,a,d in ss]])
    if not out: raise NoCurrentTrips("no timed trips in output windows",calendar)
    print(name, "trips by window",sum(map(len,out.values())),flush=True)
    return stops,out,calendar

def load(feed):
    name,url,web=feed
    errors=[]
    for candidate in (url,*ALTERNATES.get(name,())):
        try:
            stops,windows,calendar=load_from((name,candidate,web))
            return stops,windows,calendar,candidate
        except Exception as e:
            errors.append(e)
    # Preserve the last structured calendar failure instead of disguising expired data.
    raise next((e for e in reversed(errors) if isinstance(e,NoCurrentTrips)),errors[-1])

def main():
    dst=Path(sys.argv[1] if len(sys.argv)>1 else "novy-zeland/data")
    dst.mkdir(parents=True,exist_ok=True)
    combined={w:{"day":w[0].isoformat(),"slot":w[1],"stops":[],"trips":[]} for w in WINDOWS}
    statuses=[]
    # Two independent publishers at a time; each archive accessed once per refresh.
    with ThreadPoolExecutor(max_workers=2) as ex:
        futures=[ex.submit(load,f) for f in FEEDS]
        for (name,url,web),future in zip(FEEDS,futures):
            try:
                stops,windows,calendar,used_url=future.result()
                idx=len(statuses)
                statuses.append({"name":name,"url":used_url,"website":web,"ok":True,"source_calendar":calendar,**({"attribution":ATTRIBUTION[name],"license":"https://creativecommons.org/licenses/by/4.0/"} if name in ATTRIBUTION else {})})
                for w,raw in windows.items():
                    target=combined[w]; si={}
                    for row in raw:
                        ss=[]
                        for sid,a,d in row[-1]:
                            if sid not in si:
                                si[sid]=len(target["stops"]);target["stops"].append(stops[sid])
                            ss.append([si[sid],a,d])
                        target["trips"].append([str(idx)+":"+row[0],*row[1:-1],idx,ss])
            except Exception as e:
                print(name,type(e).__name__,str(e)[:150],flush=True)
                statuses.append({"name":name,"url":url,"website":web,"ok":False,"error":str(e)[:150],**({"source_calendar":e.calendar} if isinstance(e,NoCurrentTrips) else {})})
    if not any(s["ok"] for s in statuses): raise SystemExit("No usable source; retaining previous snapshots")
    manifest={"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"sources":statuses,"days":[d.isoformat() for d in DATES[1:]],"windowHours":4}
    keep=set()
    for (date,slot),v in combined.items():
        v["sources"]=statuses
        v["generated"]=manifest["generated"]
        path=dst/f"{date.isoformat()}-{slot}.json"
        path.write_text(json.dumps(v,ensure_ascii=False,separators=(",",":")),encoding="utf-8");keep.add(path.name)
    (dst/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    for p in dst.glob("20??-??-??-?.json"):
        if p.name not in keep:p.unlink()
    print("Completed",len(keep),"windows",sum(s["ok"] for s in statuses),"sources")
if __name__=="__main__":main()
