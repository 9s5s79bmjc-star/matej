"""Import verified public GTFS schedules, not live locations.
Each source retains its original license; JSON is an adapted subset.
Never extend a source calendar. No credentials or paid services."""
import os, csv, io, json, zipfile, urllib.request, urllib.parse, datetime as dt, pathlib, gzip, concurrent.futures, collections, re, hashlib, sys, tempfile, unicodedata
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
    opts=cfg.get("sourceOptions",{}).get(sid,{})
    dst=ROOT/code;dst.mkdir(exist_ok=True)
    file=dst/(sid+".json.gz");meta=dst/(sid+".meta.json")
    today=dt.datetime.now(ZoneInfo(cfg["zone"])).date()
    cutoff=today-dt.timedelta(days=2)
    if opts.get("notBefore"):
        cutoff=max(cutoff,dt.date.fromisoformat(opts["notBefore"]))
    first,latest=None,None
    try:
        limit=opts.get("maxZip",cfg.get("maxZip",110_000_000))
        # Oman: retry the previous official Mwasalat distribution endpoint only
        # when the primary endpoint cannot provide a valid ZIP. Do not revive
        # an archive of unknown age; the GTFS calendar below must also be valid.
        candidates=[url]
        if code=="om" and sid=="mwasalat":
            candidates.append("https://app.mwasalat.om/tmsp/data/gtfs/gtfs.zip")
        errors=[]
        for candidate in candidates:
            data=tempfile.SpooledTemporaryFile(max_size=10_000_000)
            try:
                req=urllib.request.Request(candidate,headers={"User-Agent":"Matej public timetable radar (https://github.com/9s5s79bmjc-star/matej)"})
                digest=hashlib.sha256();size=0
                with urllib.request.urlopen(req,timeout=45 if len(candidates)>1 else 90) as response:
                    modified=response.headers.get("Last-Modified")
                    if candidate!=url:
                        from email.utils import parsedate_to_datetime
                        stamp=parsedate_to_datetime(modified) if modified else None
                        if stamp is None or stamp.tzinfo is None or not dt.timedelta(0)<=dt.datetime.now(dt.timezone.utc)-stamp<=dt.timedelta(days=45):
                            raise ValueError("Záložní GTFS nemá potvrzenou nedávnou aktualizaci")
                    while True:
                        block=response.read(1024*1024)
                        if not block:break
                        size+=len(block)
                        if size>limit:raise ValueError("ZIP přesahuje bezpečný limit")
                        data.write(block);digest.update(block)
                data.seek(0)
                if not zipfile.is_zipfile(data):raise ValueError("Zdroj nevrátil platný ZIP")
                data.seek(0)
                sha=digest.hexdigest()
                url=candidate
                break
            except Exception as e:
                data.close()
                errors.append(str(e))
        else:
            raise ValueError("; ".join(errors))
        if meta.exists() and file.exists():
            old=json.loads(meta.read_text())
            if old.get("sha256")==sha and old.get("status")=="ok" and old.get("checked_date")==today.isoformat():
                return old
        with zipfile.ZipFile(data) as z:
            names={n.rsplit("/",1)[-1]:n for n in z.namelist() if not n.endswith("/")}
            if sum(i.file_size for i in z.infolist() if i.filename.rsplit("/",1)[-1] in {"agency.txt","stops.txt","routes.txt","trips.txt","stop_times.txt","calendar.txt","calendar_dates.txt","frequencies.txt","translations.txt"})>opts.get("maxExtract",cfg.get("maxExtract",1_300_000_000)):raise ValueError("Rozbalené požadované GTFS tabulky přesahují limit")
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
                # TransJakarta uses historical service start dates (2004) with a genuine
                # published end date. Bound the scan/cache to current data, never extend it.
                if (b-a).days>3660 and code=="id" and sid=="transjakarta":
                    if b<cutoff:continue
                    a=max(a,cutoff)
                    start_key=int(a.strftime("%Y%m%d"))
                    s=[max(s[0],start_key) if s[0] else 0,s[1],s[2],[x for x in s[3] if x>=start_key],[x for x in s[4] if x>=start_key]]
                # Explicit source-declared horizon, never expand service dates.
                if opts.get("notAfter"):
                    cap=dt.date.fromisoformat(opts["notAfter"])
                    if b<cutoff or a>cap:continue
                    a=max(a,cutoff);b=min(b,cap)
                    if a>b:continue
                    lo_key=int(a.strftime("%Y%m%d"));hi_key=int(b.strftime("%Y%m%d"))
                    s=[max(s[0],lo_key) if s[0] else 0,min(s[1],hi_key) if s[1] else 0,s[2],[x for x in s[3] if lo_key<=x<=hi_key],[x for x in s[4] if lo_key<=x<=hi_key]]
                if (b-a).days>3660:continue
                while a<=b and not active(s,a):a+=dt.timedelta(days=1)
                while b>=a and not active(s,b):b-=dt.timedelta(days=1)
                if b<a:continue
                first=min(first,a) if first else a;latest=max(latest,b) if latest else b
                if b>=cutoff:
                    if opts.get("windowDays") or opts.get("notBefore"):
                        # Bound only our cached slice, never extend the published service.
                        low=max(a,cutoff);high=min(b,today+dt.timedelta(days=opts["windowDays"]-1)) if opts.get("windowDays") else b
                        lo_key=int(low.strftime("%Y%m%d"));hi_key=int(high.strftime("%Y%m%d"))
                        if low>high:continue
                        reg_lo=max(s[0],lo_key);reg_hi=min(s[1],hi_key)
                        v=[reg_lo,reg_hi,s[2],[x for x in s[3] if lo_key<=x<=hi_key],[x for x in s[4] if lo_key<=x<=hi_key]] if s[0] and reg_lo<=reg_hi else [0,0,0,[x for x in s[3] if lo_key<=x<=hi_key],[x for x in s[4] if lo_key<=x<=hi_key]]
                        while low<=high and not active(v,low):low+=dt.timedelta(days=1)
                        while high>=low and not active(v,high):high-=dt.timedelta(days=1)
                        if low<=high:live[k]=(v,low,high)
                    else:live[k]=(s,a,b)
            stopids={};stops=[];translations={}
            if code=="tw":
                for r in rows("translations"):
                    if r.get("table_name")=="stops" and r.get("field_name")=="stop_name" and r.get("language","").lower().startswith("en") and r.get("record_id"):translations[r["record_id"]]=r.get("translation","")
            for r in rows("stops"):
                try:
                    lat=float(r["stop_lat"]);lon=float(r["stop_lon"])
                    if not -90<=lat<=90 or not -180<=lon<=180 or (lat==0 and lon==0):continue
                    stopids[r["stop_id"]]=len(stops)
                    stops.append([translations.get(r.get("stop_id")) or r.get("stop_name",""),round(lat,5),round(lon,5),r.get("platform_code","")])
                except:continue
            routeids={};routes=[]
            exclude_agency=cfg.get("excludeAgencyBySource",{}).get(sid)
            for r in rows("routes"):
                try:typ=int(r["route_type"])
                except:continue
                if typ==1100 or 1101<=typ<1200:continue # no aviation
                if cfg.get("railOnly") and not (typ in (0,1,2) or 100<=typ<200 or 300<=typ<500 or 900<=typ<1000):continue
                agency_name=agency.get(r.get("agency_id",""),next(iter(agency.values()),{})).get("agency_name",name)
                normalized="".join(ch for ch in unicodedata.normalize("NFKD",agency_name.lower()) if not unicodedata.combining(ch))
                if exclude_agency and re.search(exclude_agency,normalized):continue
                routeids[r["route_id"]]=len(routes)
                routes.append([r.get("route_short_name") or r.get("route_long_name") or r["route_id"],r.get("route_long_name",""),typ,agency_name])
            servids={x:i for i,x in enumerate(live)};trips={};total=0
            for r in rows("trips"):
                if r.get("route_id") not in routeids:continue
                total+=1
                if r.get("service_id") not in servids or r.get("service_id") in opts.get("excludeServiceIds",[]):continue
                trips[r["trip_id"]]=[routeids[r["route_id"]],servids[r["service_id"]],r.get("trip_headsign",""),r.get("trip_short_name",""),[],[]]
            if len(trips)>opts.get("maxTrips",600000):raise ValueError("Překročen bezpečný limit počtu rozpisů; nutné rozdělení zdroje")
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
            endpoints=[dt.date(2027,1,1),dt.date(2027,1,31),dt.date(2027,2,28),march]
            endpoint_counts={d.isoformat():sum(tcount[i] for i,s in enumerate(service_list) if active(s,d)) for d in endpoints}
            march_count=endpoint_counts[march.isoformat()]
            # A clipped cache can be shorter than the source calendar. Count only
            # already validated trip templates with service on the full source calendar.
            original_march_count=sum(tcount[i] for i,k in enumerate(live) if active(services[k],march))
            active_today=sum(tcount[i] for i,s in enumerate(service_list) if active(s,today))
            record={"id":sid,"name":name,"url":url,"info":info,"license":license,"zone":zone,"published":feedinfo.get("feed_version") or modified or "", "downloaded":dt.datetime.now(dt.timezone.utc).isoformat(),
                "checked_date":today.isoformat(),"sha256":sha,"status":"ok" if result else "expired-or-empty","source_from":str(first or ""),"source_to":str(latest or ""),"from":str(start or ""),"to":str(end or ""),"total":total,"trips":len(result),"today":active_today,"march31":march_count,"endpoint_counts":endpoint_counts,"source_march31_for_cached_templates":original_march_count,"frequency_templates":freqcount,"nonexact_intervals":interval,"invalid":bad}
            if opts.get("windowDays"):
                record["note"]="Klouzavý uložený výřez do "+str(end or "bez dat")+"; konec zdrojového kalendáře "+str(latest or "neověřen")+". Časy vycházejí výhradně z původního GTFS."
            if opts.get("note"):
                record["note"]=(record.get("note","")+" "+opts["note"]).strip()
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
            elif file.exists():record["archive_file"]=file.name
            dump(meta,record)
            print(code,sid,record["status"],record["trips"],record["to"],flush=True)
            return record
    except Exception as e:
        print(code,sid,str(e),flush=True)
        if meta.exists() and file.exists():
            old=json.loads(meta.read_text());old["status"]="stale";old["error"]=str(e)[:200];dump(meta,old);return old
        record={"id":sid,"name":name,"url":url,"info":info,"license":license,"status":"error","error":str(e)[:200]}
        dump(meta,record);return record

def import_stations(code,cfg):
    """One-time, small, non-vehicle OSM stop layer; do not renew if already cached."""
    if not cfg.get("stations"):return
    file=ROOT/code/"stations.json"
    if file.exists():return
    parts=[]
    for box in cfg["stations"]:
        b=",".join(str(x) for x in box)
        parts += [f'nwr["railway"~"^(station|halt|tram_stop)$"]({b});',f'nwr["amenity"="bus_station"]({b});',f'node["highway"="bus_stop"]["name"]({b});']
    query="[out:json][timeout:35];("+''.join(parts)+");out center 1500;"
    try:
        req=urllib.request.Request("https://overpass-api.de/api/interpreter",data=urllib.parse.urlencode({"data":query}).encode(),headers={"User-Agent":"Matej public timetable radar (https://github.com/9s5s79bmjc-star/matej)"})
        with urllib.request.urlopen(req,timeout=50) as r:
            raw=r.read(8_000_001)
        if len(raw)>8_000_000:raise ValueError("OSM limit")
        rows=[]
        for el in json.loads(raw).get("elements",[]):
            tags=el.get("tags",{});p=el.get("center",el);lat=p.get("lat");lon=p.get("lon")
            if lat is None or lon is None:continue
            name=tags.get("name:en") or tags.get("name") or tags.get("ref")
            if not name:continue
            rows.append([name,lat,lon,tags.get("railway") or tags.get("amenity") or tags.get("highway")])
        if rows:dump(file,{"source":"OpenStreetMap contributors","license":"ODbL-1.0","url":"https://www.openstreetmap.org/copyright","downloaded":dt.datetime.now(dt.timezone.utc).isoformat(),"stations":rows})
        print(code,"OSM stops",len(rows),flush=True)
    except Exception as e:print(code,"OSM stations unavailable",str(e)[:140],flush=True)

def main():
    # Short-calendar sources can be refreshed daily without refetching large national feeds.
    selected=set(os.environ.get("RADAR_COUNTRIES","").split()) or set(CFG)
    if not selected <= set(CFG):raise ValueError("Unknown radar country: "+", ".join(sorted(selected-set(CFG))))
    # Keep shared source manifests consistent when only part of the catalog is refreshed.
    while True:
        expanded=selected | {CFG[k]["alias"] for k in selected if CFG[k].get("alias")} | {k for k,c in CFG.items() if c.get("alias") in selected}
        if expanded==selected:break
        selected=expanded
    jobs=[(code,cfg,source) for code,cfg in CFG.items() if code in selected for source in cfg["sources"]]
    result=collections.defaultdict(list)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        futures={pool.submit(import_one,*j):j[0] for j in jobs if not j[1].get("sourceOptions",{}).get(j[2][0],{}).get("exclusive")}
        for f in concurrent.futures.as_completed(futures):result[futures[f]].append(f.result())
    for j in jobs:
        if j[1].get("sourceOptions",{}).get(j[2][0],{}).get("exclusive"):
            result[j[0]].append(import_one(*j))
    for code,cfg in CFG.items():
        if code not in selected:continue
        d=ROOT/code;d.mkdir(exist_ok=True)
        ordered=sorted(result[code],key=lambda r:r["id"])
        if cfg.get("alias"):
            for r in result[cfg["alias"]]:
                v=dict(r);v["shared"]=True
                if v.get("file"):v["file"]="../"+cfg["alias"]+"/"+v["file"]
                ordered.append(v)
        dump(d/"manifest.json",{"title":cfg["title"],"sources":ordered,"note":cfg.get("note",""),"refs":cfg.get("refs",[]),"stationLayer":bool(cfg.get("stations"))})
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as osm:
        list(osm.map(lambda k: import_stations(k,CFG[k]),sorted(selected)))
    dump(ROOT/"coverage.json",{code:json.loads((ROOT/code/"manifest.json").read_text())["sources"] for code in CFG})
if __name__=="__main__":main()
