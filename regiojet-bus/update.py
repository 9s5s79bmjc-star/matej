#!/usr/bin/env python3
"""Build a dated RegioJet coach-only timetable from public GTFS feeds (no synthetic trips)."""
import argparse, base64, csv, gzip, io, json, os, re, tempfile, urllib.request, zipfile, copy, time as retry_time
from collections import defaultdict
from datetime import datetime, timedelta, time
from pathlib import Path
from zoneinfo import ZoneInfo
from reservations import download as download_reservations, get as reservation_get, download_extra
from enrich import fill_coordinates, extend_buses, deduplicate_buses, compress_shapes, booking_groups
from road_shapes import apply_cache, shape_matches_stops, clear_shape
from source_coverage import audit as audit_source_coverage
from official_coach_timetables import download as download_official_coach, merge as merge_official_coach, canonical209, supplement_platforms
from coach_boards import download as download_coach_boards, merge as merge_coach_boards
BASE = Path(__file__).resolve().parent
SOURCES = {
    "czbus": ("CZ/CIS JŘ – JrUtil", "https://data.jr.ggu.cz/results/latest/JDF_merged_GTFS.zip", "bus"),
    "skbus": ("SK/Transiq", "https://transiq.xhyrom.dev/gtfs/sk/regiojet-as.zip", "bus"),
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
        eligible={t["trip_id"]:t for t in rows(z,"trips.txt") if t["route_id"] in routes and (key!="pid" or t.get("sub_agency_id") in agencies)}
        services={t["service_id"] for t in eligible.values()}
        dates={d.strftime("%Y%m%d"):i for i,d in enumerate(date+timedelta(days=n) for n in range(days))}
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
            if kind=="train" and key in ("plrail","skrail") and name.isdigit(): name=r.get("route_short_name") if key=="skrail" else "RJ "+name
            # CIS publishes the British stops of line 000010 in UK local
            # time. Booking timestamps verify 11:00 London = 12:00 Prague,
            # and 11:30 London = 12:30 Prague in both winter and summer.
            # Normalize these particular raw stops BEFORE matching bookings.
            if key=="czbus" and tid.startswith("CIST-000010-"):
                for stop in seq:
                    if stop[0].lower().startswith(("london,","folkestone,")):
                        stop[1]+=3600;stop[2]+=3600
            shape=shapes.get(t.get("shape_id"),[])
            # Preserve real published shape where distances are available; no fabricated geometry.
            pts=[[lat,lon,dist] for _,lat,lon,dist in sorted(shape)] if shape and any(s[5] is not None for s in seq) else []
            result.append({"id":tid,"source":key,"type":kind,"name":name,"dest":t.get("trip_headsign") or seq[-1][0],"days":sorted(active[t["service_id"]]),"stops":seq,"shape":pts})
        return result,len(routes),len(agencies)

def add_support_buses(dataset, sections, locations):
    """Treat official support/extra coaches as separate physical services.
    Their own section IDs and dated stops distinguish them from regular runs.
    Never infer a recurrence or intermediate stops from a regular service."""
    rows=[dict(s,support=False) for s in sections if s.get("support") and s.get("vehicleType")=="BUS" and s.get("id") is not None]
    groups=booking_groups(rows,locations,"bus")
    starts=dataset["starts"]
    added=0; unresolved=0
    known={(t["id"],d) for t in dataset["trips"] if t.get("support") for d in t["days"]}
    for g in groups:
        points=g["points"]
        lo,hi=points[0][1],points[-1][2]
        day=max((i for i,start in enumerate(starts) if start<=lo),default=-1)
        if day<0 or lo-starts[day]>90000 or hi-lo>72*3600 or not points[0][3] or not points[-1][3]:
            unresolved+=1
            continue
        tid="RJ-SUPPORT-"+g["id"]
        if (tid,day) in known:continue
        start=starts[day]
        stops=[[p[0],p[1]-start,p[2]-start,p[3],p[4],None] for p in points]
        dataset["trips"].append({"id":tid,"name":g["name"]+" · posilový "+g["id"][-6:],"type":"bus","source":"reservation","days":[day],"dest":stops[-1][0],"shape":[],"stops":stops,"reservation":True,"support":True,"partial":True})
        known.add((tid,day));added+=1
    return {"support_groups":len(groups),"support_added":added,"support_unresolved":unresolved}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--cache",type=Path,help="Use pre-downloaded <source>.zip from this folder")
    parser.add_argument("--date",help="Reference local date, YYYY-MM-DD (default: today)")
    parser.add_argument("--booking-cache",type=Path,help="Use cached official booking responses")
    args=parser.parse_args()
    today=datetime.fromisoformat(args.date).date() if args.date else datetime.now(TZ).date()
    first=today-timedelta(days=2); days=368
    dataset={"generated":datetime.now(TZ).isoformat(),"dates":[(first+timedelta(days=i)).isoformat() for i in range(days)],"starts":[int(datetime.combine(first+timedelta(days=i),time(12),TZ).timestamp())-43200 for i in range(days)],"feeds":[],"trips":[]}
    with tempfile.TemporaryDirectory() as tmp:
      for key,(label,url,kind) in SOURCES.items():
        try:
            path=(args.cache or Path(tmp))/(key+".zip")
            if args.cache:
                trips,routes,agencies=read_feed(path,key,first,days)
            else:
                candidates=[url,"https://motis.obehy.cz/get-feeds/cz-jdf-filtered-gtfs.zip"] if key=="czbus" else [url]*3
                failures=[]
                for attempt,candidate in enumerate(candidates):
                    try:
                        with urllib.request.urlopen(urllib.request.Request(candidate,headers={"User-Agent":"RegioJet timetable map/1.0"}),timeout=90) as src, open(path,"wb") as out:
                            while chunk:=src.read(1024*1024): out.write(chunk)
                        if not zipfile.is_zipfile(path): raise ValueError("Invalid source ZIP")
                        trips,routes,agencies=read_feed(path,key,first,days)
                        if not any(any(d>=2 for d in t["days"]) for t in trips):raise ValueError("No current or upcoming RegioJet services")
                        url=candidate
                        if "motis.obehy.cz" in candidate:label="CZ/CIS JŘ – Oběhy / JrUtil (filtrovaný výřez)"
                        break
                    except Exception as e:
                        failures.append(f"{candidate}: {e}")
                        if attempt+1<len(candidates):retry_time.sleep(5*(attempt+1))
                else:raise ValueError("; ".join(failures))
            dataset["trips"].extend(trips)
            dataset["feeds"].append({"key":key,"label":label,"url":url,"ok":True,"trips":len(trips),"routes":routes,"agencies":agencies})
            print(key,len(trips),"trips",routes,"routes")
        except Exception as e:
            dataset["feeds"].append({"key":key,"label":label,"url":url,"ok":False,"error":str(e)[:160]})
            print(key,"UNAVAILABLE:",e)
    # A source outage must not block other real data. Reuse only source trips
    # already published on exactly the same dated calendar; no extension.
    mandatory={"czbus","skbus"}
    available={f["key"] for f in dataset["feeds"] if f["ok"] and f.get("trips",0)}
    missing=mandatory-available
    if missing:
        try:
            old=json.loads(gzip.decompress(base64.b64decode(json.loads((BASE/"data.js").read_text().strip().removeprefix("window.RJ_DATA_GZ=").removesuffix(";")))))
            new_index={day:i for i,day in enumerate(dataset["dates"])}
            restored=defaultdict(list)
            for original in old["trips"]:
                key=original.get("source")
                if key not in missing:continue
                t=copy.deepcopy(original)
                valid=[new_index[old["dates"][i]] for i in t["days"] if 0<=i<len(old["dates"]) and old["dates"][i] in new_index]
                if not valid:continue
                t["days"]=sorted(set(valid))
                if "shapeRef" in t:
                    ref=t.pop("shapeRef")
                    t["shape"]=old.get("shapes",[])[ref] if isinstance(ref,int) and 0<=ref<len(old.get("shapes",[])) else []
                restored[key].append(t)
            for key,items in restored.items():
                current=any(dataset["dates"][d]>=today.isoformat() for t in items for d in t["days"])
                if not items or not current:continue
                dataset["trips"].extend(items)
                meta=next(f for f in dataset["feeds"] if f["key"]==key)
                meta.update({"cached":True,"cache_generated":old.get("generated"),"cache_valid_through":max(dataset["dates"][d] for t in items for d in t["days"]),"trips":len(items)})
                available.add(key)
                print(key,"retained",len(items),"previously dated trip patterns",meta["cache_valid_through"],flush=True)
        except Exception as e:print("Previous source cache unavailable:",e)
    if not mandatory.issubset(available):
        raise SystemExit("A required source has no current or retained dated records; old snapshot remains intact")
    original_source=copy.deepcopy(dataset["trips"])
    loc=None;sections=[];extra=[]
    try:
        # Official, documented unauthenticated read-only booking data: selected international routes.
        if args.booking_cache and (args.booking_cache/"sections.json").exists():
            loc=json.loads((args.booking_cache/"locations-cs.json").read_text())
            reservation=json.loads((args.booking_cache/"sections.json").read_text())
            sections,queries,errors=reservation["sections"],reservation["queries"],reservation["errors"]
        else:
            loc,sections,queries,errors=download_reservations(args.booking_cache,today)
        fixed=fill_coordinates(dataset,loc)
        fill_coordinates({"trips":original_source},loc)
        coverage=extend_buses(dataset,sections,loc)
        coverage["bus_duplicates_removed"]=deduplicate_buses(dataset)
        dataset["feeds"].append({"key":"reservation","label":"RegioJet – oficiální rezervace / zastávky","url":"https://regiojet.com/about-us/affiliate/api","ok":not errors,"trips":coverage["bus_booking_patterns"],"queries":queries,"failed":len(errors),"fixed_coordinates":fixed,**coverage})
        print("Booking supplement:",coverage,"filled coordinates",fixed,"queries",queries,"failed",len(errors))
    except Exception as e:
        print("Booking supplement unavailable:",e)
        dataset["feeds"].append({"key":"reservation","label":"RegioJet – oficiální rezervace / zastávky","url":"https://regiojet.com/about-us/affiliate/api","ok":False,"error":str(e)[:160]})
    if not loc:
        try:
            loc=reservation_get("/consts/locations")
            fill_coordinates(dataset,loc)
            fill_coordinates({"trips":original_source},loc)
        except Exception as e:
            print("Official station catalogue unavailable:",e)
    try:
        if not loc:raise RuntimeError("Official station catalogue unavailable")
        board_stats=merge_coach_boards(dataset,download_coach_boards(args.booking_cache,loc,full=True),loc)
        dataset["feeds"].append({"key":"coach_boards","label":"RegioJet – oficiální autobusové odjezdy","url":"https://regiojet.cz/aktuality-z-provozu/zpozdeni?delayType=departure","ok":board_stats["boards_ok"]>0,**board_stats})
        print("Official bus boards:",board_stats)
    except Exception as e:
        print("Official bus boards unavailable:",e)
        dataset["feeds"].append({"key":"coach_boards","label":"RegioJet – oficiální autobusové odjezdy","ok":False,"error":str(e)[:160]})
    try:
        # Official published line calendars supplement national GTFS. Add a new
        # date only with corroborating direct own-carrier booking evidence.
        if not loc:raise RuntimeError("Official station catalogue unavailable")
        groups,failures,station_count=download_official_coach(loc,args.booking_cache,full=today.weekday()==0)
        cache=args.booking_cache/"carriers.json" if args.booking_cache else None
        carriers=json.loads(cache.read_text()) if cache and cache.exists() else reservation_get("/consts/carriers")
        owned={x["carrierId"] for x in carriers if re.search(r"regio\s*jet|student\s+agency",x.get("businessName",""),re.I)}
        proof_path=BASE/"confirmed_bus_bookings.json"
        proof=json.loads(proof_path.read_text()) if proof_path.exists() else []
        extra,extra_queries,extra_errors=download_extra(loc,owned,today,args.booking_cache,groups)
        stats,miss=merge_official_coach(dataset,groups,loc,owned,list(sections)+proof+extra)
        through,unresolved=canonical209(dataset,groups,loc,owned)
        stats["line209"]=through
        # Preserve already checked, dated platform evidence across the rotating
        # domestic booking audit. Never extend it to other dates or overwrite
        # a freshly verified platform from the daily departure boards.
        domestic_proof_path=BASE/"confirmed_domestic_platforms.json"
        domestic_proof=json.loads(domestic_proof_path.read_text()) if domestic_proof_path.exists() else []
        domestic_proof=[q for q in domestic_proof if q.get("departureTime","")[:10]>=today.isoformat()]
        extra_stats=supplement_platforms(dataset,extra+domestic_proof,loc,owned)
        dataset["feeds"].append({"key":"intermediate_bookings","label":"RegioJet – ověření mezilehlých zastávek","url":"https://regiojet.com/about-us/affiliate/api","ok":not extra_errors,"queries":extra_queries,"errors":len(extra_errors),**extra_stats})
        dataset["feeds"].append({"key":"official_timetable","label":"RegioJet – oficiální zveřejněný jízdní řád autobusů","url":"https://regiojet.cz/kam-jezdime","ok":bool(groups) and not failures,"stations_checked":station_count,"errors":len(failures),**stats})
        print("Official bus timetables:",stats,"failed:",len(failures))
    except Exception as e:
        print("Official bus timetable supplement unavailable:",e)
        dataset["feeds"].append({"key":"official_timetable","label":"RegioJet – oficiální zveřejněný jízdní řád autobusů","ok":False,"error":str(e)[:160]})
    source_stats,unmatched_source=audit_source_coverage(original_source,dataset)
    print("Source coverage:",source_stats)
    if unmatched_source:raise SystemExit("Unverified dropped source journeys; old snapshot remains intact: "+str(unmatched_source[:8]))
    dataset["source_coverage"]=source_stats
    # Add genuine support coaches after regular-service matching, so routine
    # matching/deduplication cannot collapse them into the scheduled coach.
    if loc:
        support_stats=add_support_buses(dataset,list(sections)+list(extra),loc)
        dataset["feeds"].append({"key":"support_bookings","label":"RegioJet – posilové autobusy z rezervací","url":"https://regiojet.cz/","ok":support_stats["support_unresolved"]==0,**support_stats})
        print("Support coaches:",support_stats)
    dataset["road_geometry"]=apply_cache(dataset)
    # Keep every timetable journey even if a cached route does not fit its final
    # stops. This is a geometry quality check, not a bypass of data validation.
    invalid_final=0
    for t in dataset["trips"]:
        shape=t.get("shape")
        if "shapeRef" in t:
            ref=t["shapeRef"]; shared=dataset.get("shapes",[])
            shape=shared[ref] if isinstance(ref,int) and 0<=ref<len(shared) else None
        if ("shapeRef" in t or shape) and not shape_matches_stops(shape,t["stops"]):
            clear_shape(t);invalid_final+=len(t["days"])
    dataset["road_geometry"]["final_geometry_removed"]=invalid_final
    print("Cached road geometry:",dataset["road_geometry"])
    dataset["last_service_day"]=max(day for trip in dataset["trips"] for day in trip["days"])
    compress_shapes(dataset)
    # Compact identical patterns after date-specific official calendar supplements.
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
        if trip.get("type")!="bus" or len(trip.get("stops",[]))<2:continue
        for day in set(trip["days"]):
            if 0<=day<len(dataset["dates"]):counters[trip["source"]][dataset["dates"][day]]+=1
    calendar={"generated":dataset["generated"],"sources":[{"id":key,"status":"ok","source_calendar":{"scope":"dated imported bus records, not confirmed seat availability","active_through":max(counter),"daily_trip_templates":dict(sorted(counter.items()))}} for key,counter in sorted(counters.items()) if counter]}
    (BASE/"calendar.json").write_text(json.dumps(calendar,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
    content=base64.b64encode(gzip.compress(json.dumps(dataset,ensure_ascii=False,separators=(",",":")).encode(),mtime=0)).decode()
    (BASE/"data.js").write_text("window.RJ_DATA_GZ="+json.dumps(content)+";\n",encoding="utf-8")
    print("Compressed data:",len(content),"bytes; trip patterns:",len(dataset["trips"]))
if __name__=="__main__": main()
