#!/usr/bin/env python3
"""Build a dated RegioJet coach-only timetable from public GTFS feeds (no synthetic trips)."""
import argparse, base64, csv, gzip, io, json, os, re, tempfile, urllib.request, zipfile, time as retry_time
from collections import defaultdict
from datetime import datetime, timedelta, time
from pathlib import Path
from zoneinfo import ZoneInfo

from enrich import fill_coordinates, extend_buses, deduplicate_buses, compress_shapes


BASE = Path(__file__).resolve().parent
SOURCES = {
    "czrail": ("CZPTT – Oběhy / JrUtil", "https://motis.obehy.cz/get-feeds/cz-czptt-gtfs.zip", "train"),
    "skrail": ("ŽSR – iTranSys", "https://www.zsr.sk/files/pre-cestujucich/cestovny-poriadok/gtfs/gtfs.zip", "train"),
    "plrail": ("Polish trains – PKP PLK / Koleje Mazowieckie / Mikołaj Kuranowski", "https://mkuran.pl/gtfs/polish_trains.zip", "train"),
    "pid": ("PID – ROPID", "https://data.pid.cz/PID_GTFS.zip", "train"),
}
TZ = ZoneInfo("Europe/Prague")
def sec(v):
    try:
        h,m,s = map(int,v.split(":")); return h*3600+m*60+s
    except (ValueError,AttributeError): return None
def coord(s):
    try:
        a,b=float(s["stop_lat"]),float(s["stop_lon"])
        return [round(a,5),round(b,5)] if 30<=a<=75 and -20<=b<=50 else None
    except (ValueError,TypeError,KeyError): return None
def rows(z,name):
    if name not in z.namelist(): return
    with z.open(name) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig"))
def read_feed(path, key, date, days):
    label,url,kind = SOURCES[key]
    with zipfile.ZipFile(path) as z:
        agencies = {a["agency_id"] for a in rows(z,"agency.txt") if re.search(r"regio\s*jet|student\s+agency",a.get("agency_name","")+" "+a.get("agency_url",""),re.I)}
        if key=="pid":
            # PID has a common public agency; its documented sub-agency fields
            # identify the operating carrier on each actual trip.
            subrows=list(rows(z,"route_sub_agencies.txt"))
            agencies={a["sub_agency_id"] for a in subrows if re.search(r"regio\s*jet",a.get("sub_agency_name",""),re.I)}
            allowed_routes={a["route_id"] for a in subrows if a["sub_agency_id"] in agencies}
            routes={r["route_id"]:r for r in rows(z,"routes.txt") if r["route_id"] in allowed_routes}
        else:
            routes={r["route_id"]:r for r in rows(z,"routes.txt") if r.get("agency_id") in agencies}
        routes={k:r for k,r in routes.items() if r.get("route_type")=="2" or r.get("route_type","").isdigit() and 100<=int(r["route_type"])<200}
        eligible={t["trip_id"]:t for t in rows(z,"trips.txt") if t["route_id"] in routes and (key!="pid" or t.get("sub_agency_id") in agencies)}
        services={t["service_id"] for t in eligible.values()}
        dates={d.strftime("%Y%m%d"):i for i,d in enumerate(date+timedelta(days=n) for n in range(days))}
        if key=="pid":
            info=next(rows(z,"feed_info.txt"),{})
            a,b=info.get("feed_start_date",""),info.get("feed_end_date","")
            if a and b:dates={day:i for day,i in dates.items() if a<=day<=b}
        weekdays=[(date+timedelta(days=i)).strftime("%A").lower() for i in range(days)]
        active=defaultdict(set)
        for c in rows(z,"calendar.txt"):
            if c["service_id"] not in services:continue
            for day,i in dates.items():
                wd=weekdays[i]
                if c["start_date"]<=day<=c["end_date"] and c.get(wd)=="1": active[c["service_id"]].add(i)
        for c in rows(z,"calendar_dates.txt"):
            if c["service_id"] not in services or c["date"] not in dates: continue
            if c["exception_type"]=="1": active[c["service_id"]].add(dates[c["date"]])
            elif c["exception_type"]=="2": active[c["service_id"]].discard(dates[c["date"]])
        trips={tid:t for tid,t in eligible.items() if active[t["service_id"]]}
        stops={s["stop_id"]:s for s in rows(z,"stops.txt")}
        times=defaultdict(list)
        for st in rows(z,"stop_times.txt"):
            tid=st["trip_id"]
            if tid not in trips: continue
            a,d=sec(st.get("arrival_time")),sec(st.get("departure_time"))
            if a is None: a=d
            if d is None: d=a
            if a is None: continue
            s=stops.get(st["stop_id"],{})
            p=coord(s) or coord(stops.get(s.get("parent_station"),{}))
            platform=st.get("platform") or s.get("platform_code") or ""
            try: dist=float(st.get("shape_dist_traveled",""))
            except (TypeError,ValueError): dist=None
            times[tid].append((int(st["stop_sequence"]),[s.get("stop_name",st["stop_id"]),a,d,p,platform,dist]))
        shape_ids={t.get("shape_id") for t in trips.values()}-{None,""}
        shapes=defaultdict(list)
        if shape_ids:
            for s in rows(z,"shapes.txt"):
                if s["shape_id"] not in shape_ids: continue
                try: shapes[s["shape_id"]].append((int(s["shape_pt_sequence"]),round(float(s["shape_pt_lat"]),5),round(float(s["shape_pt_lon"]),5),float(s["shape_dist_traveled"])))
                except (KeyError,ValueError): pass
        result=[]
        for tid,t in trips.items():
            seq=[s for _,s in sorted(times[tid])]
            if len(seq)<2 or seq[-1][1]<seq[0][2]: continue
            r=routes[t["route_id"]]
            name=t.get("trip_short_name") or r.get("route_short_name") or r.get("route_long_name") or "RegioJet"
            if key=="plrail":name="RJ "+name
            elif key=="skrail" and name.isdigit():name=r.get("route_short_name") or "RJ "+name
            shape=shapes.get(t.get("shape_id"),[])
            # Preserve real published shape where distances are available; no fabricated geometry.
            pts=[[lat,lon,dist] for _,lat,lon,dist in sorted(shape)] if shape and any(s[5] is not None for s in seq) else []
            result.append({"id":tid,"source":key,"type":kind,"name":name,"dest":t.get("trip_headsign") or seq[-1][0],"days":sorted(active[t["service_id"]]),"stops":seq,"shape":pts})
        return result,len(routes),len(agencies)
def main():
    from reservations import download as download_reservations
    from enrich import extend_trips,merge_pid,retain_recent
    from train_merge import merge_national,separate_ukraine_connections,remove_confirmed_subsets
    from boards import download as download_boards,merge_boards
    from official_timetables import download as download_official,merge as merge_official
    from reservations import get as booking_get
    parser=argparse.ArgumentParser()
    parser.add_argument("--cache",type=Path);parser.add_argument("--date");parser.add_argument("--booking-cache",type=Path)
    args=parser.parse_args()
    today=datetime.fromisoformat(args.date).date() if args.date else datetime.now(TZ).date()
    first=today-timedelta(days=2);days=368
    dataset={"generated":datetime.now(TZ).isoformat(),"dates":[(first+timedelta(days=i)).isoformat() for i in range(days)],"starts":[int(datetime.combine(first+timedelta(days=i),time(12),TZ).timestamp())-43200 for i in range(days)],"feeds":[],"trips":[]}
    pid=[];previous=None
    try:
        prior=(BASE/"data.js").read_text().strip().split("=",1)[1].removesuffix(";")
        previous=json.loads(gzip.decompress(base64.b64decode(json.loads(prior))))
    except Exception:pass
    with tempfile.TemporaryDirectory() as tmp:
      for key,(label,url,kind) in SOURCES.items():
        try:
            path=(args.cache or Path(tmp))/(key+".zip")
            if args.cache:
                trips,routes,agencies=read_feed(path,key,first,days)
            else:
                urls=[url]
                if key=="czrail":
                    urls.append("https://data.jr.ggu.cz/results/latest/CZPTT_GTFS.zip")
                elif key=="skrail":
                    # ŽSR's old page now serves HTML; resolve the current ZIP
                    # from the national open-data catalog, as the Slovakia
                    # and combined RegioJet/FlixBus radars already do.
                    payload={"language":"sk","page":1,"pageSize":1,"filters":{"id":["ebeeedf1-aca2-451a-bdc0-35d536714888"]},"requiredFacets":[]}
                    req=urllib.request.Request("https://data.slovensko.sk/datasets/search",data=json.dumps(payload).encode("utf-8"),headers={"Content-Type":"application/json","Accept":"application/json","User-Agent":"RegioJet timetable map/1.0"})
                    try:
                        with urllib.request.urlopen(req,timeout=40) as response:
                            meta=json.load(response)
                        distributions=[d for d in meta.get("items",[{}])[0].get("distributions",[]) if d.get("downloadUrl","").startswith("https://")]
                        distributions.sort(key=lambda d:(d.get("modified") or d.get("issued") or "",".zip" in d["downloadUrl"].lower()),reverse=True)
                        urls=list(dict.fromkeys([d["downloadUrl"] for d in distributions[:2]]+["https://data.slovensko.sk/download?id=65f12583-ddfc-4363-a82f-371cf62dd4ec",url]))
                    except Exception as e:
                        print("ŽSR catalog error:",e,flush=True)
                        urls=["https://data.slovensko.sk/download?id=65f12583-ddfc-4363-a82f-371cf62dd4ec",url]
                failures=[]
                for attempt, candidate in enumerate(urls if len(urls)>1 else urls*2):
                    try:
                        request=urllib.request.Request(candidate,headers={"User-Agent":"RegioJet timetable map/1.0","Accept":"application/zip,application/octet-stream,*/*"})
                        with urllib.request.urlopen(request,timeout=100) as src,open(path,"wb") as out:
                            while chunk:=src.read(1024*1024):out.write(chunk)
                        trips,routes,agencies=read_feed(path,key,first,days)
                        if not any(any(d>=2 for d in t["days"]) for t in trips):
                            raise ValueError("No current or upcoming RegioJet services in source")
                        url=candidate
                        break
                    except Exception as e:
                        failures.append(f"{candidate}: {e}")
                        print(key,"attempt",attempt+1,"failed:",e,flush=True)
                        if attempt==0:retry_time.sleep(5)
                else:
                    raise ValueError("; ".join(failures))
            (pid if key=="pid" else dataset["trips"]).extend(trips)
            dataset["feeds"].append({"key":key,"label":label,"url":url,"ok":True,"trips":len(trips),"routes":routes,"agencies":agencies})
            print(key,len(trips),"patterns",flush=True)
        except Exception as e:
            dataset["feeds"].append({"key":key,"label":label,"url":url,"ok":False,"error":str(e)[:160]})
            print(key,"unavailable",e,flush=True)
    # A missing national source must not silently erase that country's trains.
    if not {"czrail","skrail","plrail"}.issubset({f["key"] for f in dataset["feeds"] if f["ok"] and f.get("trips",0)}):
        raise SystemExit("Required national rail feed missing; retain previous verified data.")
    try:
        loc,sections,queries,errors=download_reservations(args.booking_cache,today)
        fixed=fill_coordinates(dataset,loc)
    except Exception as e:
        print("Booking unavailable",e,flush=True);loc=[];sections=[];queries=0;errors=[str(e)];fixed=0
    stats=merge_national(dataset);stats.update(merge_pid(dataset,pid))
    stats.update(extend_trips(dataset,sections,loc) if loc else {})
    if previous:
        for t in previous["trips"]:
            if "shapeRef" in t:t["shape"]=previous.get("shapes",[])[t["shapeRef"]]
        stats["retained_recent"]=retain_recent(dataset,previous,today)
    dataset["feeds"].append({"key":"reservation","label":"RegioJet – oficiální vlakové rezervace","url":"https://regiojet.com/about-us/affiliate/api","ok":bool(loc),"queries":queries,"failed":len(errors),"fixed_coordinates":fixed,**stats})
    separate_ukraine_connections(dataset)
    if loc:
      try:
        bs=merge_boards(dataset,download_boards(args.booking_cache,loc),loc)
        dataset["feeds"].append({"key":"boards","label":"RegioJet – veřejné vlakové odjezdy a příjezdy","url":"https://regiojet.cz/aktuality-z-provozu/zpozdeni?delayType=departure","ok":bs["boards_ok"]>0,**bs})
        print("Official boards",bs,flush=True)
      except Exception as e:
        dataset["feeds"].append({"key":"boards","label":"RegioJet – veřejné tabule","ok":False,"error":str(e)[:160]})
    if loc:
      try:
        # The public operator timetable includes explicitly dated foreign services
        # and calendar exceptions not present in the Czech national feed.
        groups,failures=download_official(args.booking_cache)
        cp=(args.booking_cache/"carriers.json") if args.booking_cache else None
        carriers=json.loads(cp.read_text()) if cp and cp.exists() else booking_get("/consts/carriers")
        owned={c["carrierId"] for c in carriers if re.search(r"regio\s*jet",c.get("businessName",""),re.I)}
        stats=merge_official(dataset,groups,loc,owned)
        dataset["feeds"].append({"key":"official_timetable","label":"RegioJet – oficiální zveřejněný jízdní řád","url":"https://regiojet.cz/kam-jezdime","ok":not failures,"failed":failures,**stats})
        print("Official timetables",stats,flush=True)
      except Exception as e:
        dataset["feeds"].append({"key":"official_timetable","label":"RegioJet – oficiální jízdní řád","ok":False,"error":str(e)[:160]})
    separate_ukraine_connections(dataset)
    print("Redundant segments removed",remove_confirmed_subsets(dataset))
    dataset["last_service_day"]=max(day for trip in dataset["trips"] for day in trip["days"])
    compress_shapes(dataset)
    compact={}
    for t in dataset["trips"]:
        key=json.dumps({k:v for k,v in t.items() if k!="days"},ensure_ascii=False,sort_keys=True,separators=(",",":"))
        if key in compact:compact[key]["days"].extend(t["days"])
        else:compact[key]=t
    dataset["trips"]=list(compact.values())
    for t in dataset["trips"]:t["days"]=sorted(set(t["days"]))
    # Counts of actual date-indexed records for this specific mode and source.
    from collections import Counter
    counters=defaultdict(Counter)
    for trip in dataset["trips"]:
        if trip.get("type")!="train" or len(trip.get("stops",[]))<2:continue
        for day in set(trip["days"]):
            if 0<=day<len(dataset["dates"]):counters[trip["source"]][dataset["dates"][day]]+=1
    calendar={"generated":dataset["generated"],"sources":[{"id":key,"status":"ok","source_calendar":{"scope":"dated imported train records, not confirmed seat availability","active_through":max(counter),"daily_trip_templates":dict(sorted(counter.items()))}} for key,counter in sorted(counters.items()) if counter]}
    (BASE/"calendar.json").write_text(json.dumps(calendar,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
    content=base64.b64encode(gzip.compress(json.dumps(dataset,ensure_ascii=False,separators=(",",":")).encode(),mtime=0)).decode()
    (BASE/"data.js").write_text("window.RJ_RAIL_DATA_GZ="+json.dumps(content)+";\n")
    print("Compressed data",len(content),len(dataset["trips"]),flush=True)
if __name__=="__main__":main()
