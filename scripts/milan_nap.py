"""Date-exact NeTEx fallback for Lombardy's public National Access Point.
No calendar extension, no inferred service days, no live position claims.
Only timetabled passing times with known coordinates are retained.
"""
import collections, concurrent.futures, datetime as dt, gzip, io, json, math, pathlib, re, tempfile, time, urllib.request, xml.etree.ElementTree as ET
from zoneinfo import ZoneInfo
BASE=pathlib.Path(__file__).resolve().parents[1]
OUT=BASE/"milan-data"
TZ=ZoneInfo("Europe/Rome")
TODAY=dt.datetime.now(TZ).date()
# Retain exactly published service days through the requested quarter.
# After March, resume the ordinary rolling four-day horizon automatically.
TARGET=dt.date(2027,3,31)
HORIZON=max(TODAY+dt.timedelta(days=2),TARGET)
DAYS=[TODAY+dt.timedelta(days=i) for i in range(-1,(HORIZON-TODAY).days+1)]
DATES=[d.strftime("%Y%m%d") for d in DAYS]
STARTS=[int(dt.datetime.combine(d,dt.time(12),TZ).timestamp())-43200 for d in DAYS]
CAT="https://www.cciss.it/nap/mmtis/public/en/catalog/Dataset/5486"
API="https://www.cciss.it/nap/mmtis/public/api/v1/download/blob/Asset/"
# Current validated-resource links from the official catalogue. Each is a
# separate published transport dataset, not a passenger reservation database.
ASSETS={
131116:"AMSC",131873:"GELMI",131910:"BONOMI",131947:"GIANOLINI",131984:"STECAV",132021:"STIE",
132058:"TRASPBS-SUD",132275:"CTB",132312:"BRESCIATRASP",132349:"STAR-MOB",132386:"STPS",131679:"CAL",
131716:"LECCOTRASP",131753:"FORTI",131790:"BGTRASP-EST",132121:"PEREGO",132158:"SABBA",132195:"MOVIBUS",
132232:"APAM",131161:"FNMA",131198:"RAINOLDI",131272:"NET",131309:"ATB",131346:"COMO-FUNBUS",
131383:"ARRIVA-ITA",131420:"SAV",131457:"LAVALLE",131494:"TRENORD",131531:"BGTRASP-SUD",131568:"BGTRASP-OV",
131605:"TRASPBS-NORD",131642:"NLI",191301:"ATM",310527:"TRENITALIA",310444:"SAI",502800:"FOGLIANI",
663958:"TEB",686247:"AUTOGUIDOVIE",1251813:"VARESINE",1999843:"CALDANA",1999880:"COMINARDISRL",
2000073:"CASARGO",2000110:"VERTICAB",2000147:"ADDABUS",2000209:"SACO",2000246:"SKIVALCH",
2000308:"GORGONZOLA",1999687:"SILVESTRI",1999724:"STAV",1999910:"MONTEISOLA"}
PRIMARY={"ATM":"atm","TRENORD":"trenord","TRENITALIA":"trenitalia","STAR-MOB":"star","BRESCIATRASP":"brescia",
"ARRIVA-ITA":"arriva","AUTOGUIDOVIE":"autoguidovie","VARESINE":"varesine","NET":"net","MOVIBUS":"movibus","STAV":"stav"}
MODE={"bus":"BUS","coach":"COACH","rail":"RAIL","train":"RAIL","metro":"SUBWAY","tram":"TRAM","trolleybus":"TROLLEY",
"water":"FERRY","ferry":"FERRY","cableway":"CABLE","funicular":"CABLE","lift":"CABLE","air":"AIRPLANE"}
def tag(e):return e.tag.rsplit("}",1)[-1]
def direct(e,n):
    if e is None:return None
    return next((x for x in e if tag(x)==n),None)
def descendants(e,n):return (x for x in e.iter() if tag(x)==n)
def value(e,n):
    child=direct(e,n)
    return (child.text or "").strip() if child is not None else ""
def ref(e,n,deep=False):
    x=next(descendants(e,n),None) if deep else direct(e,n)
    return (x.get("ref") or "") if x is not None else ""
def clean_date(s):
    try:return dt.date.fromisoformat(s[:10])
    except ValueError:return None
def flag(s):return s.lower() not in ("false","0")
def valid_location(e):
    if e is None:return None
    c=direct(e,"Centroid")
    loc=direct(c,"Location") if c is not None else direct(e,"Location")
    if loc is None:return None
    try:
        lat=float(value(loc,"Latitude"));lon=float(value(loc,"Longitude"))
    except ValueError:
        pos=next(descendants(loc,"pos"),None)
        if pos is None or not pos.text:return None
        try: lat,lon=map(float,pos.text.split()[:2])
        except ValueError:return None
    if not (math.isfinite(lat) and math.isfinite(lon) and 35<=lat<=60 and -12<=lon<=35):return None
    return round(lat,6),round(lon,6)
def local(p):return 44.75<=p[1]<=46.65 and 8.25<=p[2]<=11.05
def display_name(e):
    n=value(e,"Name");s=value(e,"ShortName")
    return s if s and (not n or n in (value(e,"PublicCode"),value(e,"PrivateCode")) or n.isdigit()) else n or s
def calendar(root):
    periods={}
    operating_days={}
    for e in descendants(root,"OperatingDay"):
        day=clean_date(value(e,"CalendarDate") or value(e,"Date"))
        if day in DAYS:operating_days[e.get("id")]=DAYS.index(day)
    for e in descendants(root,"UicOperatingPeriod"):
        start=clean_date(value(e,"FromDate"))
        end=clean_date(value(e,"ToDate"))
        bits="".join(value(e,"ValidDayBits").split())
        if start is None or not bits:continue
        periods[e.get("id")]={i for i,d in enumerate(DAYS) if 0<=(d-start).days<len(bits) and bits[(d-start).days]=="1" and (end is None or d<=end)}
    active=collections.defaultdict(set);excluded=collections.defaultdict(set)
    for e in descendants(root,"DayTypeAssignment"):
        k=ref(e,"DayTypeRef")
        if not k:continue
        days=set(periods.get(ref(e,"OperatingPeriodRef") or ref(e,"UicOperatingPeriodRef"),set()))
        d=clean_date(value(e,"Date"))
        if d in DAYS:days.add(DAYS.index(d))
        day=operating_days.get(ref(e,"OperatingDayRef"))
        if day is not None:days.add(day)
        (active if flag(value(e,"isAvailable") or value(e,"IsAvailable")) else excluded)[k].update(days)
    return {k:v-excluded[k] for k,v in active.items()}
def seconds(e,kind):
    text=value(e,kind+"Time")
    m=re.match(r"^(\d{1,2}):(\d{2}):(\d{2})",text)
    if not m:return None
    h,mi,s=map(int,m.groups())
    try:offset=int(value(e,kind+"DayOffset") or "0")
    except ValueError:return None
    if not 0<=mi<60 or not 0<=s<60 or not 0<=offset<=3:return None
    return h*3600+mi*60+s+offset*86400
def parse(body,asset,label,source_url=None):
    root=ET.fromstring(body)
    return parse_root(root,asset,label,source_url)

# NeTEx may be hundreds of MB decompressed. Retain the small reference
# objects in pass one, then process each complete journey separately in
# pass two. Never build the entire XML tree for the oversized assets.
METADATA_TAGS={"OperatingDay","UicOperatingPeriod","DayTypeAssignment","Operator",
               "StopPlace","ScheduledStopPoint","PassengerStopAssignment",
               "Line","Route","ServiceJourneyPattern","JourneyPattern"}
def selected_elements(path,names):
    stack=[]
    kept=None
    for event,e in ET.iterparse(path,events=("start","end")):
        if event=="start":
            stack.append(e)
            if kept is None and tag(e) in names:kept=e
            continue
        if kept is e:
            yield e
            kept=None
        if kept is None and len(stack)>1:
            stack[-2].remove(e)
        stack.pop()
def parse_stream(path,asset,label,source_url=None):
    root=ET.Element("metadata")
    for e in selected_elements(path,METADATA_TAGS):root.append(e)
    return parse_root(root,asset,label,source_url,selected_elements(path,{"ServiceJourney"}))

def parse_root(root,asset,label,source_url=None,journeys=None):
    daytypes=calendar(root)
    if not any(daytypes.values()):raise ValueError("no date-valid service calendars")
    ops={e.get("id"):display_name(e) for e in descendants(root,"Operator") if e.get("id")}
    places={};quays={};point_map={};point_names={}
    for e in descendants(root,"StopPlace"):
        k=e.get("id");name=display_name(e);p=valid_location(e)
        if not k:continue
        for q in descendants(e,"Quay"):
            if not q.get("id"):continue
            qp=valid_location(q) or p
            if qp and name:quays[q.get("id")]=[name,*qp,value(q,"PublicCode") or value(q,"ShortName"),""]
            if p is None:p=qp
        if p and name:places[k]=[name,*p,"",""]
    for e in descendants(root,"ScheduledStopPoint"):
        k=e.get("id");p=valid_location(e);name=display_name(e)
        if not k:continue
        if name:point_names[k]=name
        if p and name:point_map[k]=[name,*p,"",value(e,"PublicCode")]
    for e in descendants(root,"PassengerStopAssignment"):
        k=ref(e,"ScheduledStopPointRef");place=places.get(ref(e,"StopPlaceRef"));quay=quays.get(ref(e,"QuayRef"))
        p=quay or place
        if k and p:
            point_map[k]=list(p)
            if point_names.get(k) and not point_names[k].isdigit():point_map[k][0]=point_names[k]
    routes={};route_lines={}
    for e in descendants(root,"Line"):
        k=e.get("id");m=MODE.get(value(e,"TransportMode").lower(),"OTHER")
        if k and m!="AIRPLANE":routes[k]=(value(e,"PublicCode") or value(e,"ShortName") or display_name(e) or k,
                         ops.get(ref(e,"OperatorRef")) or label,m)
    for e in descendants(root,"Route"):
        if e.get("id"):route_lines[e.get("id")]=ref(e,"LineRef",True)
    patterns={}
    for e in root.iter():
        if tag(e) not in ("ServiceJourneyPattern","JourneyPattern") or not e.get("id"):continue
        pts=direct(e,"pointsInSequence")
        if pts is None:continue
        links=[];line=ref(e,"LineRef",True) or route_lines.get(ref(e,"RouteRef",True),"")
        ordered=list(pts)
        if ordered and all((p.get("order") or "").isdigit() for p in ordered):ordered.sort(key=lambda p:int(p.get("order")))
        for p in ordered:
            k=p.get("id");s=ref(p,"ScheduledStopPointRef",True)
            if k and s:links.append((k,s))
        if links:patterns[e.get("id")]=(line,links)
    stops=[];sidx={};trips=[]
    for sj in (descendants(root,"ServiceJourney") if journeys is None else journeys):
        tid=sj.get("id")
        days=set()
        for d in descendants(sj,"DayTypeRef"):days.update(daytypes.get(d.get("ref"),set()))
        if not days or not tid:continue
        pid=ref(sj,"ServiceJourneyPatternRef") or ref(sj,"JourneyPatternRef")
        pline,links=patterns.get(pid,("",[]))
        line=routes.get(ref(sj,"LineRef",True) or pline)
        if not line:continue
        times={}
        ptime=direct(sj,"passingTimes")
        if ptime is None:continue
        for p in ptime:
            k=ref(p,"StopPointInJourneyPatternRef") or ref(p,"ScheduledStopPointRef")
            a,b=seconds(p,"Arrival"),seconds(p,"Departure")
            if a is None:a=b
            if b is None:b=a
            if k and a is not None and b is not None:times[k]=(a,b)
        seq=[];bad=False;prev=-1
        for i,(k,s) in enumerate(links,1):
            p=point_map.get(s);ab=times.get(k) or times.get(s)
            if p is None or ab is None:continue
            a,b=ab
            # Explicit day offsets preferred. If absent, only a midnight wrap
            # between late evening and early morning is accepted.
            while prev>a and prev%86400>=18*3600 and a%86400<6*3600:a+=86400;b+=86400
            if b<a and a%86400>=18*3600 and b%86400<6*3600:b+=86400
            if a<prev or b<a or b>3*86400:bad=True;break
            seq.append((s,p,a,b,i));prev=b
        if bad or len(seq)<2 or not any(local(p) for _,p,_,_,_ in seq):continue
        st=[]
        for s,p,a,b,i in seq:
            key=tuple(p)
            if key not in sidx:sidx[key]=len(stops);stops.append(p)
            st.append([sidx[key],a,b,None])
        num,op,m=line
        if m=="RAIL":num=value(sj,"PublicCode") or value(sj,"PrivateCode") or num
        meta={"kind":"nap","source":source_url or API+str(asset)+"/checkedResource","primary":PRIMARY.get(label),"asset":label}
        trips.append([str(asset)+":"+tid,num,op,m,sorted(days),"",st,[],display_name(sj),[x[4] for x in seq],[x[0] for x in seq],meta])
    return stops,trips
# Try larger official assets serially, never in the concurrent parsing pool.
LARGE_ASSETS={"ATB","ATM","BRESCIATRASP","STAR-MOB","AUTOGUIDOVIE"}
def one_resource(item,resource="checkedResource"):
    asset,label=item;url=API+str(asset)+"/"+resource
    try:
        req=urllib.request.Request(url,headers={"User-Agent":"MilanTransportRadar/3.0 (public timetable lookup)","Accept":"*/*"})
        with urllib.request.urlopen(req,timeout=70) as r:
            raw=r.read(75_000_001)
        if len(raw)>75_000_000:raise ValueError("download too large")
        # Oversized official assets are decompressed to a bounded temporary
        # file and parsed in two streaming passes instead of keeping XML in RAM.
        if label in LARGE_ASSETS:
            compressed=raw[:2]==b"\x1f\x8b"
            stream=gzip.GzipFile(fileobj=io.BytesIO(raw)) if compressed else io.BytesIO(raw)
            limit=1_500_000_000
            with stream, tempfile.TemporaryDirectory(prefix="milan-nap-") as directory:
                xml=pathlib.Path(directory)/"resource.xml"
                written=0
                with xml.open("wb") as target:
                    while True:
                        block=stream.read(1024*1024)
                        if not block:break
                        if written==0 and b"<!DOCTYPE" in block[:65536].upper():raise ValueError("unexpected DTD")
                        written+=len(block)
                        if written>limit:raise ValueError("XML exceeds bounded streaming size")
                        target.write(block)
                del raw
                stops,trips=parse_stream(xml,asset,label,url)
        else:
            limit=180_000_000
            if raw[:2]==b"\x1f\x8b":
                with gzip.GzipFile(fileobj=io.BytesIO(raw)) as z:body=z.read(limit+1)
            else:body=raw
            if len(body)>limit:raise ValueError("XML too large")
            del raw
            if b"<!DOCTYPE" in body[:65536].upper():raise ValueError("unexpected DTD")
            stops,trips=parse(body,asset,label,url)
        if not trips or not any(any(i>=1 for i in t[4]) for t in trips):raise ValueError("no date-valid local trips")
        print(label,len(trips),"trips",flush=True)
        return asset,label,stops,trips,None
    except Exception as e:
        print(label,"unavailable",str(e)[:160],flush=True);return asset,label,[],[],str(e)[:160]
# The official NAP also links to the latest imported resource. Try that
# only for three providers with gaps, and only accept explicit future days
# after the validated resource ends. Never extend or guess the old calendar.
LATEST_GAP_ASSETS={"NET","MOVIBUS","STAV","SAI","STAR-MOB","ATM","AUTOGUIDOVIE"}
def one(item):
    checked=one_resource(item)
    asset,label,stops,trips,error=checked
    if label not in LATEST_GAP_ASSETS:return checked
    last=max((i for t in trips for i in t[4]),default=-1)
    if last>=len(DATES)-1:return checked
    _,_,extra_stops,extra_trips,extra_error=one_resource(item,"resource")
    if not extra_trips:
        if not trips and error and extra_error:return asset,label,[],[],error+"; latest import: "+extra_error
        return checked
    extension=[]
    for t in extra_trips:
        only_new=[i for i in t[4] if i>last]
        if not only_new:continue
        t[4]=only_new
        # The newer resource may reuse the same trip identifier. Keep
        # separate version identifiers for disjoint service dates.
        t[0]+=":imported"
        for st in t[6]:st[0]+=len(stops)
        extension.append(t)
    if not extension:return checked
    print(label,"newer imported resource:",len(extension),"date-valid trip templates",flush=True)
    return asset,label,stops+extra_stops,trips+extension,None

def main():
    OUT.mkdir(exist_ok=True)
    file=OUT/"nap.json.gz"
    # Preserve still-valid entries from earlier snapshots if an individual
    # asset temporarily fails, but never extend any past service date.
    old={}
    try:
        with gzip.open(file,"rt",encoding="utf-8") as f:prior=json.load(f)
        for t in prior["trips"]:
            days=[DATES.index(prior["dates"][i]) for i in t[4] if prior["dates"][i] in DATES]
            if not days or not any(i>=1 for i in days):continue
            a=int(t[0].split(":")[0])
            rec=old.setdefault(a,([],[]));t[4]=days
            for st in t[6]:p=prior["stops"][st[0]];st[0]=len(rec[0]);rec[0].append(p)
            rec[1].append(t)
    except Exception:old={}
    allst=[];allt=[];manifest=[]
    # Restrict concurrency to two because this is a shared public data service.
    # Run larger assets sequentially after all normal capped assets.
    def results():
        failed=[]
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            for a,n,st,tr,err in pool.map(one,[(a,n) for a,n in ASSETS.items() if n not in LARGE_ASSETS]):
                if not tr and err and any(x in err.lower() for x in ("reset","incompleteread","timed out","timeout","temporarily unavailable","remote end closed","connection aborted","connection refused")):
                    failed.append((a,n))
                else:yield a,n,st,tr,err
        # Retry failed transport downloads serially, never parser errors.
        for a,n in failed:
            time.sleep(8)
            yield one((a,n))
        for a,n in ASSETS.items():
            if n in LARGE_ASSETS:yield one((a,n))
    for asset,label,st,tr,err in results():
        result="ok" if tr else "unavailable"
        if not tr and asset in old:st,tr=old[asset];result="retained"
        base=len(allst)
        for t in tr:
            for s in t[6]:s[0]+=base
        allst.extend(st);allt.extend(tr)
        counts=collections.Counter(DATES[i] for t in tr for i in t[4])
        manifest.append({"asset":asset,"provider":label,"status":result,"trips":len(tr),"imported_trips":sum(1 for t in tr if len(t)>11 and str(t[11].get("source","")).endswith("/resource")),"error":err,"last_service":max(counts,default=None),"endpoint_counts":{d:counts[d] for d in ("20270101","20270131","20270228","20270331") if d in DATES}})
    data={"key":"nap","generated":dt.datetime.now(dt.timezone.utc).isoformat(),"source":"Regione Lombardia / Italian NAP / original operators (NeTEx)","source_url":CAT,"dates":DATES,"starts":STARTS,"stops":allst,"trips":allt,"shapes":{}}
    if allt:
        tmp=OUT/"nap.tmp.gz"
        with gzip.open(tmp,"wt",encoding="utf-8",compresslevel=6) as f:json.dump(data,f,ensure_ascii=False,separators=(",",":"))
        if tmp.stat().st_size>45_000_000:tmp.unlink();raise ValueError("regional cache too large")
        tmp.replace(file)
    (OUT/"nap-manifest.json").write_text(json.dumps({"checked":data["generated"],"dates":DATES,"sources":manifest},ensure_ascii=False,indent=2),encoding="utf-8")
    print("NAP total date-valid trips:",len(allt),flush=True)
if __name__=="__main__":main()
