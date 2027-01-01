#!/usr/bin/env python3
"""Read official GTFS feeds, keep real service calendars; convert to radar worker schema."""
import csv, io, json, gzip, zipfile, urllib.request, concurrent.futures, datetime as dt, pathlib, math, sys
from collections import defaultdict
from zoneinfo import ZoneInfo
root=pathlib.Path(__file__).resolve().parents[1]/"nove-radary/my"
sources=json.loads((root/"sources.json").read_text())
today=dt.datetime.now(ZoneInfo("Asia/Kuala_Lumpur")).date()
stamp=dt.datetime.now(dt.timezone.utc).isoformat()
old_path=root/"manifest.json"
try: old={x["id"]:x for x in json.loads(old_path.read_text())["sources"]}
except (OSError,ValueError,KeyError): old={}
def key(day): return int(day.strftime("%Y%m%d"))
def date(n): return dt.datetime.strptime(str(n),"%Y%m%d").date()
def clock(v):
    h,m,s=map(int,v.split(":"))
    if h<0 or h>72 or not 0<=m<60 or not 0<=s<60: raise ValueError("invalid time")
    return h*3600+m*60+s
def active(r,d):
    k=key(d)
    return k not in r[4] and (k in r[3] or r[0]<=k<=r[1] and r[2]&(1<<d.weekday()))
def import_one(s):
    out={**s,"checked":stamp}
    try:
        req=urllib.request.Request(s["url"],headers={"User-Agent":"Matej-Malaysia-Radar/1.0"})
        with urllib.request.urlopen(req,timeout=90) as r: binary=r.read(120_000_001)
        if len(binary)>120_000_000: raise ValueError("source too large")
        z=zipfile.ZipFile(io.BytesIO(binary))
        names={pathlib.PurePosixPath(n).name:n for n in z.namelist()}
        def rows(n):
            if n not in names:return []
            return csv.DictReader(io.TextIOWrapper(z.open(names[n]),encoding="utf-8-sig",newline=""))
        services={}
        for r in rows("calendar.txt"):
            try: services[r["service_id"]]=[int(r["start_date"]),int(r["end_date"]),sum((1<<i) for i,k in enumerate(("monday","tuesday","wednesday","thursday","friday","saturday","sunday")) if r.get(k)=="1"),[],[]]
            except (ValueError,KeyError): pass
        for r in rows("calendar_dates.txt"):
            try:
                k=int(r["date"]); date(k)
                x=services.setdefault(r["service_id"],[99991231,19000101,0,[],[]])
                if r["exception_type"] in ("1","2"):x[3 if r["exception_type"]=="1" else 4].append(k)
            except (ValueError,KeyError): pass
        service_ids={k:i for i,k in enumerate(services)}
        stoplist=[]; stopids={}
        for r in rows("stops.txt"):
            try:
                lat,lon=float(r["stop_lat"]),float(r["stop_lon"])
                if not (math.isfinite(lat) and math.isfinite(lon) and -90<=lat<=90 and -180<=lon<=180): continue
                stopids[r["stop_id"]]=len(stoplist)
                stoplist.append([r.get("stop_name",""),lat,lon,r.get("platform_code","")])
            except (ValueError,KeyError): pass
        routeids={}; routelist=[]
        for r in rows("routes.txt"):
            try:
                mode=int(r["route_type"])
                routeids[r["route_id"]]=len(routelist)
                routelist.append([r.get("route_short_name") or r.get("route_long_name") or r["route_id"],r.get("route_long_name",""),mode,s["name"],s["booking"]])
            except (ValueError,KeyError): pass
        times=defaultdict(list)
        for r in rows("stop_times.txt"):
            try:
                if not r.get("arrival_time") or not r.get("departure_time"): continue
                a,b=clock(r["arrival_time"]),clock(r["departure_time"])
                times[r["trip_id"]].append((int(r["stop_sequence"]),stopids[r["stop_id"]],a,b))
            except (ValueError,KeyError): pass
        fr=defaultdict(list)
        for r in rows("frequencies.txt"):
            try:
                a,b,h=clock(r["start_time"]),clock(r["end_time"]),int(r["headway_secs"])
                if a<b and h>0: fr[r["trip_id"]].append([a,b,h,1 if r.get("exact_times")=="1" else 0])
            except (ValueError,KeyError): pass
        trips=[]; invalid=0
        for r in rows("trips.txt"):
            try:
                k=r["trip_id"]; seq=[list(t[1:]) for t in sorted(times.pop(k,[]))]
                if len(seq)<2 or any(x[1]>x[2] or i and seq[i-1][2]>x[1] for i,x in enumerate(seq)): invalid+=1; continue
                trips.append([routeids[r["route_id"]],service_ids[r["service_id"]],r.get("trip_headsign",""),k,seq,fr.get(k,[])])
            except (ValueError,KeyError): invalid+=1
        if not trips or not services: raise ValueError("no dated usable trips")
        sv=list(services.values())
        used={t[1] for t in trips}
        dates=[today,dt.date(2027,1,1),dt.date(2027,1,31),dt.date(2027,2,28),dt.date(2027,3,31)]
        counts={d.isoformat():sum(1 for t in trips if active(sv[t[1]],d)) for d in dates}
        last=[]; first=[]
        for i in used:
            x=sv[i]
            ds=[d for d in x[3] if d not in x[4]]
            if x[2] and x[0]<=x[1]:
                a,b=date(x[0]),date(x[1])
                for _ in range(min(370,(b-a).days+1)):
                    if active(x,b):ds.append(key(b));break
                    b-=dt.timedelta(days=1)
                for _ in range(min(370,(date(x[1])-a).days+1)):
                    if active(x,a):ds.append(key(a));break
                    a+=dt.timedelta(days=1)
            if ds:first.append(min(ds));last.append(max(ds))
        if not last:raise ValueError("no active service dates")
        payload={"zone":s["zone"],"services":sv,"stops":stoplist,"routes":routelist,"trips":trips}
        raw=json.dumps(payload,ensure_ascii=False,separators=(",",":")).encode()
        dst=root/(s["id"]+".json.gz"); tmp=dst.with_suffix(".tmp")
        tmp.write_bytes(gzip.compress(raw,compresslevel=6,mtime=0));tmp.replace(dst)
        return {**out,"file":dst.name,"format":"gzip","status":"ok","downloaded":stamp,"from":date(min(first)).isoformat(),"to":date(max(last)).isoformat(),"trips":len(trips),"today":counts[today.isoformat()],"march31":counts["2027-03-31"],"endpoint_counts":counts,"invalid":invalid}
    except Exception as exc:
        prior=old.get(s["id"],{})
        if prior.get("file") and (root/prior["file"]).exists():return {**prior,"checked":stamp,"status":"retained","error":str(exc)[:300]}
        return {**out,"status":"unavailable","error":str(exc)[:300]}
if __name__=="__main__":
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        result=list(pool.map(import_one,sources))
    old_path.write_text(json.dumps({"title":"Malaysia – official GTFS","checked":stamp,"sources":result},ensure_ascii=False,indent=2))
    for row in result: print(row["id"],row["status"],row.get("trips",0),row.get("to"),row.get("error",""))
    if not any(r["status"] in ("ok","retained") for r in result): print("No sources downloaded; GPS and initial dated snapshots remain separate.")
