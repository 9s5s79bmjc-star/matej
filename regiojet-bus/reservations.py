"""Read-only supplement from documented RegioJet Affiliate API.
Uses a limited set of direct international corridors, not exhaustive pair enumeration.
"""
import json, re, time, urllib.parse, urllib.request, urllib.error, concurrent.futures
from datetime import datetime, timedelta, time as day_time
from zoneinfo import ZoneInfo
from pathlib import Path

BASE="https://brn-ybus-pubapi.sa.cz/restapi"
# Representative direct coach corridors and intermediate booked stops.
BUS_ANCHORS={
  10202003: [10202049,10202096,10202030,10202086,10202082,10202067,2651667000,10202072,10202006,10202104,10202052,10202091,10202001,271526010,5362782005,8949671001,8949671005,10202002,17904003,17904010,721174001,17904009,1742368001,1303398000,10202004,721174000,17904007,17904008,17554000,1084369001,1084369000,1084369003,10202028,4971491000,10202044,10202045,10202023,10202021,10202009,10202069,10202068,10202020,10202080,10202085,10202084,1805420001,241620000,10202078,307730007,165611000],
  10202002: [10202052,1225791000,10202000,17653000,10202064,10202001,17554000,10202031,1225791001,165611000,2370326001,271526010,5362782005],
  10202000: [1225791000,10202052,1225791001,10202031,17653000,2370326001],
  10202052: [1225791000,1225791001,10202032,10202064,423394000],
  10202001: [10202052,10202091,165611000,271526010,5362782005],
}
def get(path,params=None):
    url=BASE+path+("?" + urllib.parse.urlencode(params) if params else "")
    req=urllib.request.Request(url,headers={"Accept":"application/json","X-Lang":"cs","User-Agent":"RegioJet timetable map/1.1"})
    # Retry only the small public metadata catalogue on temporary failures.
    # Route/booking searches remain bounded and are not endlessly retried.
    attempts=3 if path.startswith("/consts/") else 1
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(req,timeout=25) as x: return json.load(x)
        except urllib.error.HTTPError as e:
            if attempt+1>=attempts or e.code not in (429,500,502,503,504):raise
            retry=e.headers.get("Retry-After","")
            if retry and (not retry.isdigit() or int(retry)>30):raise
            time.sleep(max(2**(attempt+1),int(retry) if retry else 0))
        except (urllib.error.URLError,TimeoutError):
            if attempt+1>=attempts:raise
            time.sleep(2**(attempt+1))
def download(cache=None, date=None):
    if cache:
        cache=Path(cache); cache.mkdir(parents=True,exist_ok=True)
    def cached(name,path,params=None):
        p=cache/name if cache else None
        if p and p.exists():return json.loads(p.read_text())
        time.sleep(.4)
        data=get(path,params)
        if p:p.write_text(json.dumps(data,ensure_ascii=False,separators=(",",":")))
        return data
    locations=cached("locations-cs.json","/consts/locations")
    carriers=cached("carriers.json","/consts/carriers")
    pairs=cached("citypairs.json","/consts/cityPairs")
    owned={x["carrierId"] for x in carriers if re.search(r"regio\s*jet|student\s+agency",x.get("businessName",""),re.I)}
    bus_direct={(x["departureCityId"],x["arrivalCityId"]) for x in pairs if x.get("numberOfTransfers")==0 and "BUS" in x.get("transportTypes",[])}
    bus_wanted=[pair for origin,targets in BUS_ANCHORS.items() for target in targets for pair in [(origin,target),(target,origin)] if pair in bus_direct]
    wanted=list(dict.fromkeys(bus_wanted))
    local=date or datetime.now().astimezone().date()
    # The result contains several upcoming days. A single request per selected direction is enough
    # to supplement the current map; do not generate or assume other service-days.
    def one(pair):
        a,b=pair
        params={"fromLocationId":a,"fromLocationType":"CITY","toLocationId":b,"toLocationType":"CITY","departureTime":datetime.combine(local,day_time(),ZoneInfo("Europe/Prague")).isoformat()}
        try:
            j=cached(f"routes-{a}-{b}-{local.isoformat()}.json","/routes/search",params)
            sections=[]
            for route in j.get("routes",[]):
                if len(route.get("sections",[]))!=1:continue
                s=route["sections"][0]
                if not s.get("support") and s.get("carrierId") in owned and s.get("vehicleType")=="BUS":
                    # Store only service categories, never reservation or pricing details.
                    classes=[x.get("seatClassKey") for x in route.get("priceClasses",[]) if x.get("seatClassKey")]
                    sections.append(dict(s,seatClassKeys=classes))
            return pair,sections,None
        except Exception as e:return pair,[],str(e)[:100]
    out=[];errors=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        for pair,sections,err in pool.map(one,wanted):
            out.extend(sections)
            if err:errors.append((pair,err))
            print("booking",pair,len(sections),err or "",flush=True)
    return locations,out,len(wanted),errors
if __name__=="__main__":
    import argparse
    parser=argparse.ArgumentParser();parser.add_argument("--cache",type=Path);parser.add_argument("--date");args=parser.parse_args()
    l,s,n,e=download(args.cache,datetime.fromisoformat(args.date).date() if args.date else None)
    if args.cache:(args.cache/"sections.json").write_text(json.dumps({"sections":s,"queries":n,"errors":e},ensure_ascii=False,separators=(",",":")))
    print("reservation sections",len(s),"/",n,"queries; failed",len(e))

# Additional international intermediate boarding pairs, verified in the official
# published own-carrier line catalogue (principally Plzen).
EXTRA_BUS_PAIRS=[(10202002, 10202078), (10202002, 10202079), (10202002, 10202080), (10202002, 10202084), (10202002, 10202085), (10202002, 10202086), (10202002, 10202091), (10202003, 10202026), (10202003, 10202066), (10202003, 10202071), (10202003, 10202079), (10202003, 2930911000), (10202003, 4552142000), (10202003, 4552142001), (10202004, 10202006), (10202004, 10202009), (10202004, 10202020), (10202004, 10202021), (10202004, 10202023), (10202004, 10202026), (10202004, 10202028), (10202004, 10202030), (10202004, 10202044), (10202004, 10202045), (10202004, 10202049), (10202004, 10202066), (10202004, 10202067), (10202004, 10202068), (10202004, 10202069), (10202004, 10202082), (10202004, 10202096), (10202004, 10202104), (10202004, 241620000), (10202004, 1805420001), (10202004, 2651667000), (10202004, 2930911000), (10202004, 4552142000), (10202004, 4552142001), (10202004, 4971491000), (10202006, 10202004), (10202006, 10202020), (10202006, 10202066), (10202006, 10202067), (10202006, 10202068), (10202006, 10202069), (10202006, 10202082), (10202006, 2651667000), (10202006, 2930911000), (10202006, 4552142000), (10202006, 4552142001), (10202009, 10202004), (10202009, 10202096), (10202009, 1805420001), (10202020, 10202004), (10202020, 10202006), (10202020, 2651667000), (10202021, 10202004), (10202021, 10202026), (10202021, 10202028), (10202021, 10202030), (10202021, 4971491000), (10202023, 10202004), (10202023, 10202026), (10202023, 10202028), (10202023, 10202030), (10202023, 4971491000), (10202026, 10202003), (10202026, 10202004), (10202026, 10202021), (10202026, 10202023), (10202026, 10202104), (10202026, 241620000), (10202028, 10202004), (10202028, 10202021), (10202028, 10202023), (10202028, 10202104), (10202028, 241620000), (10202030, 10202004), (10202030, 10202021), (10202030, 10202023), (10202030, 10202104), (10202030, 241620000), (10202031, 10202052), (10202031, 1225791000), (10202031, 1225791001), (10202044, 10202004), (10202044, 10202045), (10202044, 10202049), (10202045, 10202004), (10202045, 10202044), (10202045, 10202049), (10202049, 10202004), (10202049, 10202044), (10202049, 10202045), (10202052, 10202031), (10202052, 10202078), (10202052, 10202079), (10202052, 10202080), (10202052, 10202084), (10202052, 10202085), (10202052, 10202086), (10202066, 10202003), (10202066, 10202004), (10202066, 10202006), (10202066, 10202082), (10202066, 2651667000), (10202066, 2930911000), (10202067, 10202004), (10202067, 10202006), (10202067, 10202082), (10202067, 2651667000), (10202067, 2930911000), (10202068, 10202004), (10202068, 10202006), (10202068, 2651667000), (10202069, 10202004), (10202069, 10202006), (10202069, 2651667000), (10202071, 10202003), (10202078, 10202002), (10202078, 10202052), (10202079, 10202002), (10202079, 10202003), (10202079, 10202052), (10202080, 10202002), (10202080, 10202052), (10202082, 10202004), (10202082, 10202006), (10202082, 10202066), (10202082, 10202067), (10202082, 4552142000), (10202082, 4552142001), (10202084, 10202002), (10202084, 10202052), (10202085, 10202002), (10202085, 10202052), (10202086, 10202002), (10202086, 10202052), (10202091, 10202002), (10202096, 10202004), (10202096, 10202009), (10202104, 10202004), (10202104, 10202026), (10202104, 10202028), (10202104, 10202030), (10202104, 4971491000), (241620000, 10202004), (241620000, 10202026), (241620000, 10202028), (241620000, 10202030), (241620000, 4971491000), (1225791000, 10202031), (1225791001, 10202031), (1805420001, 10202004), (1805420001, 10202009), (2651667000, 10202004), (2651667000, 10202006), (2651667000, 10202020), (2651667000, 10202066), (2651667000, 10202067), (2651667000, 10202068), (2651667000, 10202069), (2930911000, 10202003), (2930911000, 10202004), (2930911000, 10202006), (2930911000, 10202066), (2930911000, 10202067), (2930911000, 4552142000), (2930911000, 4552142001), (4552142000, 10202003), (4552142000, 10202004), (4552142000, 10202006), (4552142000, 10202082), (4552142000, 2930911000), (4552142001, 10202003), (4552142001, 10202004), (4552142001, 10202006), (4552142001, 10202082), (4552142001, 2930911000), (4971491000, 10202004), (4971491000, 10202021), (4971491000, 10202023), (4971491000, 10202104), (4971491000, 241620000)]

DOMESTIC_BUS_PAIRS=[(10202000, 10202032), (10202000, 10202064), (10202000, 423394000), (10202002, 10202032), (10202002, 17904000), (10202002, 423394000), (10202003, 2624922001), (10202003, 2624922002), (10202003, 2624922003), (10202003, 2624922004), (10202020, 10202066), (10202020, 10202067), (10202020, 10202068), (10202020, 10202069), (10202021, 10202023), (10202021, 10202104), (10202021, 241620000), (10202023, 10202021), (10202023, 10202104), (10202023, 241620000), (10202026, 10202028), (10202026, 10202030), (10202026, 4971491000), (10202028, 10202026), (10202028, 10202030), (10202028, 4971491000), (10202030, 10202026), (10202030, 10202028), (10202030, 4971491000), (10202031, 10202032), (10202031, 10202064), (10202031, 17653000), (10202031, 17904000), (10202031, 423394000), (10202031, 2370326001), (10202032, 10202000), (10202032, 10202002), (10202032, 10202031), (10202032, 10202064), (10202032, 17653000), (10202032, 423394000), (10202032, 2370326001), (10202064, 10202000), (10202064, 10202031), (10202064, 10202032), (10202064, 17653000), (10202064, 17904000), (10202064, 423394000), (10202064, 2370326001), (10202066, 10202020), (10202066, 10202067), (10202066, 10202068), (10202066, 10202069), (10202066, 4552142000), (10202066, 4552142001), (10202067, 10202020), (10202067, 10202066), (10202067, 10202068), (10202067, 10202069), (10202067, 4552142000), (10202067, 4552142001), (10202068, 10202020), (10202068, 10202066), (10202068, 10202067), (10202068, 10202069), (10202069, 10202020), (10202069, 10202066), (10202069, 10202067), (10202069, 10202068), (10202071, 10202072), (10202072, 10202071), (10202078, 10202079), (10202078, 10202080), (10202078, 10202084), (10202078, 10202085), (10202078, 10202086), (10202079, 10202078), (10202079, 10202080), (10202079, 10202084), (10202079, 10202085), (10202079, 10202086), (10202080, 10202078), (10202080, 10202079), (10202080, 10202084), (10202080, 10202085), (10202080, 10202086), (10202082, 2930911000), (10202084, 10202078), (10202084, 10202079), (10202084, 10202080), (10202084, 10202085), (10202084, 10202086), (10202085, 10202078), (10202085, 10202079), (10202085, 10202080), (10202085, 10202084), (10202085, 10202086), (10202086, 10202078), (10202086, 10202079), (10202086, 10202080), (10202086, 10202084), (10202086, 10202085), (10202096, 1805420001), (10202104, 10202021), (10202104, 10202023), (10202104, 241620000), (17554000, 1742368001), (17554000, 2624922001), (17554000, 2624922002), (17554000, 2624922003), (17554000, 2624922004), (17653000, 10202031), (17653000, 10202032), (17653000, 10202064), (17653000, 17904000), (17653000, 423394000), (17653000, 2370326001), (17904000, 10202002), (17904000, 10202031), (17904000, 10202064), (17904000, 17653000), (17904000, 423394000), (17904000, 2370326001), (17904007, 17904008), (17904007, 17904009), (17904008, 17904007), (17904008, 17904009), (17904009, 17904007), (17904009, 17904008), (17904010, 721174000), (17904010, 721174001), (241620000, 10202021), (241620000, 10202023), (241620000, 10202104), (423394000, 10202000), (423394000, 10202002), (423394000, 10202031), (423394000, 10202032), (423394000, 10202064), (423394000, 17653000), (423394000, 17904000), (423394000, 2370326001), (721174000, 17904010), (721174000, 721174001), (721174001, 17904010), (721174001, 721174000), (1084369000, 1084369001), (1084369000, 1084369003), (1084369000, 1303398000), (1084369001, 1084369000), (1084369001, 1084369003), (1084369001, 1303398000), (1084369003, 1084369000), (1084369003, 1084369001), (1084369003, 1303398000), (1225791000, 1225791001), (1225791001, 1225791000), (1303398000, 1084369000), (1303398000, 1084369001), (1303398000, 1084369003), (1742368001, 17554000), (1742368001, 2624922001), (1742368001, 2624922002), (1742368001, 2624922003), (1742368001, 2624922004), (1805420001, 10202096), (2370326001, 10202031), (2370326001, 10202032), (2370326001, 10202064), (2370326001, 17653000), (2370326001, 17904000), (2370326001, 423394000), (2624922001, 10202003), (2624922001, 17554000), (2624922001, 1742368001), (2624922001, 2624922002), (2624922001, 2624922003), (2624922001, 2624922004), (2624922002, 10202003), (2624922002, 17554000), (2624922002, 1742368001), (2624922002, 2624922001), (2624922002, 2624922003), (2624922002, 2624922004), (2624922003, 10202003), (2624922003, 17554000), (2624922003, 1742368001), (2624922003, 2624922001), (2624922003, 2624922002), (2624922003, 2624922004), (2624922004, 10202003), (2624922004, 17554000), (2624922004, 1742368001), (2624922004, 2624922001), (2624922004, 2624922002), (2624922004, 2624922003), (2930911000, 10202082), (4552142000, 10202066), (4552142000, 10202067), (4552142000, 4552142001), (4552142001, 10202066), (4552142001, 10202067), (4552142001, 4552142000), (4971491000, 10202026), (4971491000, 10202028), (4971491000, 10202030)]

def download_extra(locations,owned,date,cache=None,groups=None):
    """Read-only intermediate station audit, separate from full route additions."""
    cache=Path(cache) if cache else None
    # Discover all direct international passenger city pairs from the actual
    # published own-carrier timetables (rather than querying unrelated partners).
    # If metadata is temporarily unavailable, use previously audited pairs.
    wanted=list(EXTRA_BUS_PAIRS)
    domestic=list(DOMESTIC_BUS_PAIRS)
    if groups:
        try:
            from itertools import combinations
            city_code={c["id"]:country.get("code") for country in locations for c in country.get("cities",[])}
            city_for_station={s["id"]:c["id"] for country in locations for c in country.get("cities",[]) for s in c.get("stations",[])}
            f=cache/"citypairs.json" if cache else None
            cp=json.loads(f.read_text()) if f and f.exists() else get("/consts/cityPairs")
            direct={(x["departureCityId"],x["arrivalCityId"]) for x in cp if x.get("numberOfTransfers")==0 and "BUS" in x.get("transportTypes",[])}
            base={p for a,bs in BUS_ANCHORS.items() for b in bs for p in ((a,b),(b,a))}
            actual=set();domestic_actual=set()
            for rows,_ in groups.values():
                for row in rows:
                    if row.get("carrierId") not in owned:continue
                    ids=[city_for_station.get(s["stationId"]) for s in sorted(row["stations"],key=lambda s:s["index"])]
                    for a,b in combinations(ids,2):
                        if not a or not b or a==b or (a,b) not in direct:continue
                        if city_code[a]!=city_code[b]:actual.add((a,b))
                        else:domestic_actual.add((a,b))
            if actual:wanted=sorted(actual-base)
            if domestic_actual:domestic=sorted(domestic_actual-base)
        except Exception as e:
            print("International intermediate catalogue unavailable; using audited pairs:",str(e)[:100])
    # Domestic legs use a rolling seven-day audit; all published schedules are
    # still ingested every day. This keeps read-only API requests bounded.
    wanted=list(dict.fromkeys(wanted+domestic[date.toordinal()%7::7]))
    def one(pair):
        a,b=pair;local=date.isoformat()
        file=cache/f"routes-{a}-{b}-{local}.json" if cache else None
        try:
            if file and file.exists():j=json.loads(file.read_text())
            else:
                time.sleep(.5)
                j=get("/routes/search",{"fromLocationId":a,"fromLocationType":"CITY","toLocationId":b,"toLocationType":"CITY","departureTime":datetime.combine(date,day_time(),ZoneInfo("Europe/Prague")).isoformat()})
                if file:file.write_text(json.dumps(j,ensure_ascii=False,separators=(",",":")))
            rows=[]
            for route in j.get("routes",[]):
                if len(route.get("sections",[]))!=1:continue
                q=route["sections"][0]
                if q.get("vehicleType")=="BUS" and not q.get("support") and q.get("carrierId") in owned:rows.append(q)
            return pair,rows,None
        except Exception as e:return pair,[],str(e)[:100]
    out=[];errors=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        for pair,rows,error in pool.map(one,wanted):
            out.extend(rows)
            if error:errors.append((pair,error))
    return out,len(wanted),errors
