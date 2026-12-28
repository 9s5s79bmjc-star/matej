"""Import verified public GTFS schedules, not live locations.
Each source retains its original license; JSON is an adapted subset.
Never extend a source calendar. No credentials or paid services."""
import csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, gzip, concurrent.futures, collections, re, hashlib, sys
from zoneinfo import ZoneInfo
ROOT=pathlib.Path("nove-radary")
CFG=json.loads((ROOT/"sources.json").read_text())
WEEK="monday tuesday wednesday thursday friday saturday sunday".split()
def dump(p,x): p.write_text(json.dumps(x,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
def date(s):
    try:return dt.datetime.strptime(s,"%Y%m%d").date()
    except:return None
def sec(s):
    try:
        h,m,z=map(int,s.split(":"))
        return h*3600+m*60+z if 0<=h<72 and 0<=m<60 and 0<=z<60 else None
    except:return None
def import_one(code,cfg,source):
    sid,name,url,info,license=source
    dst=ROOT/code;dst.mkdir(exist_ok=True)
    file=dst/(sid+".json.gz");meta=dst/(sid+".meta.json")
    today=dt.datetime.now(ZoneInfo(cfg["zone"])).date()
    cutoff=today-dt.timedelta(days=2)
    first,latest=None,None
    try:
        req=urllib.request.Request(url,headers={"User-Agent":"Matej public timetable radar (https://github.com/9s5s79bmjc-star/matej)"})
        with urllib.request.urlopen(req,timeout=60) as r:
            modified=r.headers.get("Last-Modified")
            data=r.read(110_000_001)
        if len(data)>110_000_000:raise ValueError("ZIP přesahuje 110 MB")
        sha=hashlib.sha256(data).hexdigest()
        if meta.exists() and file.exists():
            old=json.loads(meta.read_text())
            if old.get("sha256")==sha and old.get("status")=="ok":return old
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            names={n.rsplit("/",1)[-1]:n for n in z.namelist() if not n.endswith("/")}
            if sum(i.file_size for i in z.infolist())>1_300_000_000:raise ValueError("Rozbalený GTFS přesahuje limit")
            def rows(n):
                if n+".txt" in names:
                    with z.open(names[n+".txt"]) as f:
                        yield from csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig",errors="replace",newline=""))
            agency={r.get("agency_id",""):r for r in rows("agency")}
            feedinfo=next(rows("feed_info"),{})
            zone=next((x.get("agency_timezone") for x in agency.values() if x.get("agency_timezone")),cfg["zone"])
            try:ZoneInfo(zone)
            except:zone=cfg["zone"]
            services={}
            for r in rows("calendar"):
                a,b=date(r.get("start_date","")),date(r.get("end_date",""))
                if not a or not b or a>b:continue
                services[r["service_id"]]=[int(a.strftime("%Y%m%d")),int(b.strftime("%Y%m%d")),sum(1<<i for i,w in enumerate(WEEK) if r.get(w)=="1"),[],[]]
            for r in rows("calendar_dates"):
                d=date(r.get("date",""))
                if not d or r.get("exception_type") not in ("1","2"):continue
                v=services.setdefault(r["service_id"],[0,0,0,[],[]])
                v[3 if r["exception_type"]=="1" else 4].append(int(d.strftime("%Y%m%d")))
            def active(s,d):
                k=int(d.strftime("%Y%m%d"))
                return k not in s[4] and (k in s[3] or (s[0]<=k<=s[1] and s[2]&(1<<d.weekday())))
            # Use only days actually covered by the original calendar; no extrapolation.
            live={}
            for k,s in services.items():
                lo=date(str(s[0])) if s[0] else None
                hi=date(str(s[1])) if s[1] else None
                starts=[date(str(x)) for x in s[3]]+([lo] if lo else [])
                ends=[date(str(x)) for x in s[3]]+([hi] if hi else [])
                if not starts:continue
                a,b=min(starts),max(ends)
                if (b-a).days>3660:continue
                while a<=b and not active(s,a):a+=dt.timedelta(days=1)
                while b>=a and not active(s,b):b-=dt.timedelta(days=1)
                if b<a:continue
                first=min(first,a) if first else a;latest=max(latest,b) if latest else b
                if b>=cutoff:live[k]=(s,a,b)
            stopids={};stops=[]
            for r in rows("stops"):
                try:
                    lat=float(r["stop_lat"]);lon=float(r["stop_lon"])
                    if not -90<=lat<=90 or not -180<=lon<=180 or (lat==0 and lon==0):continue
                    stopids[r["stop_id"]]=len(stops)
                    stops.append([r.get("stop_name",""),round(lat,5),round(lon,5),r.get("platform_code","")])
                except:continue
            routeids={};routes=[]
            for r in rows("routes"):
                try:typ=int(r["route_type"])
                except:continue
                if typ==1100 or 1101<=typ<1200:continue # no aviation
                routeids[r["route_id"]]=len(routes)
                routes.append([r.get("route_short_name") or r.get("route_long_name") or r["route_id"],r.get("route_long_name",""),typ,agency.get(r.get("agency_id",""),next(iter(agency.values()),{})).get("agency_name",name)])
            servids={x:i for i,x in enumerate(live)};trips={};total=0
            for r in rows("trips"):
                if r.get("route_id") not in routeids:continue
                total+=1
                if r.get("service_id") not in servids:continue
                trips[r["trip_id"]]=[routeids[r["route_id"]],servids[r["service_id"]],r.get("trip_headsign",""),r.get("trip_short_name",""),[],[]]
            if len(trips)>600000:raise ValueError("Více než 600 000 platných záznamů; nutné rozdělení zdroje")
            for r in rows("frequencies"):
                t=trips.get(r.get("trip_id"))
                if t is None:continue
                a,b=sec(r.get("start_time","")),sec(r.get("end_time",""))
                try:h=int(r["headway_secs"])
                except:continue
                if a is not None and b is not None and 0<h<=86400 and b>a:
                    t[5].append([a,b,h,1 if r.get("exact_times")=="1" else 0])
            for r in rows("stop_times"):
                t=trips.get(r.get("trip_id"));idx=stopids.get(r.get("stop_id"))
                if t is None or idx is None:continue
                a,d=sec(r.get("arrival_time","")),sec(r.get("departure_time",""))
                if a is None:a=d
                if d is None:d=a
                if a is None or d is None:continue
                try:q=int(r["stop_sequence"])
                except:continue
                t[4].append([q,idx,a,d])
            result=[];tcount=collections.Counter();freqcount=0;bad=0;interval=0
            for t in trips.values():
                t[4].sort()
                seq=[x[1:] for x in t[4]]
                if len(seq)<2 or any(x[1]>x[2] or (i>0 and seq[i-1][2]>x[1]) for i,x in enumerate(seq)):
                    bad+=1;continue
                if t[5]:
                    freqcount+=1
                    interval+=sum(1 for x in t[5] if not x[3])
                t[4]=seq;tcount[t[1]]+=1;result.append(t)
            service_list=[v[0] for v in live.values()]
            used_ranges=[(a,b) for i,(s,a,b) in enumerate(live.values()) if i in tcount]
            end=max((b for a,b in used_ranges),default=None)
            start=min((a for a,b in used_ranges),default=None)
            march=dt.date(2027,3,31)
            march_count=sum(tcount[i] for i,s in enumerate(service_list) if active(s,march))
            active_today=sum(tcount[i] for i,s in enumerate(service_list) if active(s,today))
            record={"id":sid,"name":name,"url":url,"info":info,"license":license,"zone":zone,"published":feedinfo.get("feed_version") or modified or "", "downloaded":dt.datetime.now(dt.timezone.utc).isoformat(),
                "sha256":sha,"status":"ok" if result else "expired-or-empty","source_from":str(first or ""),"source_to":str(latest or ""),"from":str(start or ""),"to":str(end or ""),"total":total,"trips":len(result),"today":active_today,"march31":march_count,"frequency_templates":freqcount,"nonexact_intervals":interval,"invalid":bad}
            if result:
                # Deduplicate sequences using relative arrival/departure times.
                # This avoids hundreds of MB of repeated city bus patterns.
                patterns=[];pattern_ids={}
                for t in result:
                    base=t[4][0][2]
                    p=tuple((s,a-base,d-base) for s,a,d in t[4])
                    idx=pattern_ids.get(p)
                    if idx is None:
                        idx=len(patterns);pattern_ids[p]=idx;patterns.append(p)
                    t[4]=idx;t.append(base)
                v={"patterns":patterns,"format":2,"license":license,"source":name,"info":info,"downloaded":record["downloaded"],"published":record["published"],"zone":zone,"stops":stops,"routes":routes,"services":service_list,"trips":result}
                encoded=json.dumps(v,ensure_ascii=False,separators=(",",":")).encode()
                if len(encoded)>90_000_000:raise ValueError("Datový výstup přes 90 MB; nutné další rozdělení zdroje")
                out=gzip.compress(encoded,compresslevel=5,mtime=0)
                if len(out)>48_000_000:raise ValueError("Komprimovaný datový výstup přes 48 MB")
                file.write_bytes(out);record["file"]=file.name;record["bytes"]=len(out)
            elif file.exists():file.unlink()
            dump(meta,record)
            print(code,sid,record["status"],record["trips"],record["to"],flush=True)
            return record
    except Exception as e:
        print(code,sid,str(e),flush=True)
        if meta.exists() and file.exists():
            old=json.loads(meta.read_text());old["status"]="stale";old["error"]=str(e)[:200];dump(meta,old);return old
        record={"id":sid,"name":name,"url":url,"info":info,"license":license,"status":"error","error":str(e)[:200]}
        dump(meta,record);return record
def main():
    jobs=[(code,cfg,source) for code,cfg in CFG.items() for source in cfg["sources"]]
    result=collections.defaultdict(list)
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        futures={pool.submit(import_one,*j):j[0] for j in jobs}
        for f in concurrent.futures.as_completed(futures):result[futures[f]].append(f.result())
    for code,cfg in CFG.items():
        d=ROOT/code
        ordered=sorted(result[code],key=lambda r:r["id"])
        dump(d/"manifest.json",{"title":cfg["title"],"sources":ordered})
    dump(ROOT/"coverage.json",{code:sorted(result[code],key=lambda r:r["id"]) for code in CFG})
if __name__=="__main__":main()
