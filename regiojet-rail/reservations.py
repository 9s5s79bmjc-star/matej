"""Read-only supplement from documented RegioJet Affiliate API.
Uses a limited set of direct international corridors, not exhaustive pair enumeration.
"""
import json, re, time, urllib.parse, urllib.request, concurrent.futures
from datetime import datetime, timedelta, time as day_time
from zoneinfo import ZoneInfo
from pathlib import Path

BASE="https://brn-ybus-pubapi.sa.cz/restapi"
# Representative direct coach corridors and intermediate booked stops.
TRAIN_ANCHORS={
 10202003:[10202000,10202002,10202052,10202091,10202001,10202033,10202038,10202031,372842000,1313136000,165611000,1225791001,1225791000,5990055004,1606573000,2737640000,5845172001,17554000,2147875000,372842004,2370326001,7122881001],
 10202052:[10202091,10202089,3798068000,10202088,10202002,165611000],
 10202091:[10202089,3798068000,10202088,10202002,165611000],
 10202033:[7122881001,508808002,10202038,10202000],
 10202002:[2147875000,10202000,10202031,2370326001,5845172001,17554000],
}
def get(path,params=None):
    url=BASE+path+("?" + urllib.parse.urlencode(params) if params else "")
    req=urllib.request.Request(url,headers={"Accept":"application/json","X-Lang":"cs","User-Agent":"RegioJet timetable map/1.1"})
    with urllib.request.urlopen(req,timeout=25) as x: return json.load(x)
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
    train_direct={(x["departureCityId"],x["arrivalCityId"]) for x in pairs if x.get("numberOfTransfers")==0 and "TRAIN" in x.get("transportTypes",[])}
    train_wanted=[pair for origin,targets in TRAIN_ANCHORS.items() for target in targets for pair in [(origin,target),(target,origin)] if pair in train_direct]
    wanted=list(dict.fromkeys(train_wanted))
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
                if not s.get("support") and s.get("carrierId") in owned and s.get("vehicleType")=="TRAIN":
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
