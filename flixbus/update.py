"""Build the schedule cache from FlixBus public regional GTFS feeds."""
import csv, io, json, zipfile, urllib.request, collections, datetime as dt, pathlib, sys, os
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
    return {"region":key,"source":"https://gtfs.gis.flix.tech/gtfs_generic_"+REGIONS[key]+".zip","generated":dt.datetime.now(UTC).isoformat(),"from":str(days[0]),"through":str(days[-1]),"stops":stopmap,"days":daymap,"trips":out,"routes":len(routes),"omitted":omitted}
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
