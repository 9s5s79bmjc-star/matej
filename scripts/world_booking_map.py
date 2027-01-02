"""Materialize a lightweight, world-wide index of existing booking/dated offer records.
Pins are departure places, never vehicles and never proof of seat availability.
Published booking data and cached carrier timetables are used. Dated records retain their dates.
"""
import json, re, sys, datetime, urllib.parse
from collections import defaultdict
from pathlib import Path
from zoneinfo import ZoneInfo
BASE="0123456789bcdefghjkmnpqrstuvwxyz"
# Booking venues and carriers from the existing public booking dataset. Exclude
# local timetable PDFs and unrelated planning/traffic sources.
HOSTS=set("""www.busbud.com busbud.com 12go.asia www.baolau.com www.bookaway.com
ticket.ady.az stcgh.com seatreservation.railway.gov.lk www.ouigo.com ticket.rzd.ru
bilet.railways.kz giavere.dsvn.vn webventas.sofse.gob.ar www.greyhound.com.au
giantibis.com www.plataforma10.com.py www.intercape.co.za avtovagzal.az
www.queenslandrailtravel.com.au dticket.railway.co.th chicagowatertaxi.com
www.curreriviaggi.it futabus.vn www.alkhanjryonline.com puffingbillyrailway.org.au
events.q-tickets.com www.sncft.com.tn bookings.journeybeyondrail.com.au
mwasalat.om amadeus.moby.it www.toremar.it ichnusalines.com
www.greatjourneysnz.com royalrailway.easybook.com www.12306.cn
premierms.com.au www.fireflyexpress.com.au edrsc.com gccbus.com obs.enr.gov.eg
irs.thsrc.com.tw passenger.edrsc.com tremdepassageiros.vale.com jett.com.jo
www.alsa.es www.ksr.com.au phuonghengbus.com vorestog.dk sa-rail.co.za
salyvip.com book.perurail.com tren.cl metickets.krc.co.ke rovos.com
buscps.com wcwr.com.au www.alilauro.it www.klook.com www.trip.com www.etihadrail.ae
sntri.com.tn www.intercity.co.nz www.nationalexpress.com www.regiojet.cz regiojet.cz
www.flixbus.com www.flixbus.cz www.flixtrain.de www.amtrak.com
www.chilepasajes.cl travel.egotickets.com abctransport.com
www.ontarionorthland.ca maritimebus.com www.orleansexpress.com www.coldshot.ca
www.marineatlantic.ca limocar.ca gokasper.com www.krcrail.ca www.tshiuetin.net
booking.porthardyexpressbus.com banffairporter.zaui.net prod.banffjaspercollection.com
thecanadabus.betterez.com epicrides.ca yvrskylynx.com www.whistler.com onexbus.com
www.intercitybus.ca www.traversiers.com ca.landline.com www.ridebooker.com
thompsonbus.betterez.com greywolfbuslines.betterez.com www.diamondnorthexpress.ca
capebretonshuttle.ca www.ferries.ca mylmi.labradormarine.com quickcoach.com""".split())
def valid_url(value):
    try:
        u=urllib.parse.urlsplit(value or "")
        return u.scheme=="https" and u.hostname in HOSTS and not u.username and not u.password and not u.port and not u.path.lower().endswith(".pdf")
    except (ValueError,TypeError):return False
def geo(s):
    if not isinstance(s,str) or not re.fullmatch(r"[0123456789bcdefghjkmnpqrstuvwxyz]{4,12}",s):return None
    lat=[-90.,90.];lon=[-180.,180.];odd=False
    for ch in s:
        n=BASE.index(ch)
        for i in range(4,-1,-1):
            a=lat if odd else lon;m=(a[0]+a[1])/2
            a[0 if n&(1<<i) else 1]=m;odd=not odd
    return [round(sum(lat)/2,5),round(sum(lon)/2,5)]
def today(tz,now):
    try:return now.astimezone(ZoneInfo(tz or "UTC")).date().isoformat()
    except Exception:return now.date().isoformat()
def pretty_label(x):
    # A catalog URL can encode a search slug but may not have actual station names.
    p=urllib.parse.unquote(urllib.parse.urlsplit(x.get("url","")).path)
    parts=[q for q in p.split("/") if q]
    return next((q.replace("-"," ") for q in parts if len(q)>8 and "-" in q and not re.fullmatch(r"[a-z0-9]{4,12}-[a-z0-9]{4,12}",q)),"Vyhledat spoj")

# Stored publisher timetables enrich the map with real, dated departures.
# They are not seat-inventory or fare APIs. No purchase takes place.
def encode_geo(lat,lon,precision=7):
    import math
    if not (isinstance(lat,(int,float)) and isinstance(lon,(int,float)) and math.isfinite(lat) and math.isfinite(lon) and -90<=lat<=90 and -180<=lon<=180):return None
    a=[-90.,90.];b=[-180.,180.];odd=False;bits=0;out=""
    for i in range(precision*5):
        rng=a if odd else b;v=lat if odd else lon;mid=sum(rng)/2
        bits=(bits<<1)|int(v>=mid);rng[0 if v>=mid else 1]=mid
        odd=not odd
        if i%5==4:out+=BASE[bits];bits=0
    return out

def station(raw,zone):
    # All callers provide [name, latitude, longitude, timezone].
    if len(raw)<3 or not isinstance(raw[0],str) or not raw[0].strip():return None
    key=encode_geo(raw[1],raw[2])
    if not key:return None
    tz=raw[3] if len(raw)>3 and raw[3] else zone
    try:ZoneInfo(tz)
    except Exception:return None
    return (raw[0],key,tz)

def to_date(raw):
    try:return datetime.date.fromisoformat(str(raw))
    except ValueError:
        try:return datetime.datetime.strptime(str(raw),"%Y%m%d").date()
        except ValueError:return None

def service_epoch(day,tz):
    # GTFS uses service-day noon minus twelve hours, including DST changes.
    return int(datetime.datetime.combine(day,datetime.time(12),ZoneInfo(tz)).timestamp())-43200

def timetable_rows(origin,dest,dep,arr,epochs,operator,number,kind,url,now,role="origin"):
    if not origin or not dest or not isinstance(dep,(int,float)) or not isinstance(arr,(int,float)) or arr<=dep:return []
    first,ak,tz=origin;last,bk,arrival_tz=dest
    if ak==bk:return []
    z1,z2=ZoneInfo(tz),ZoneInfo(arrival_tz)
    today0=now.astimezone(z1).date()
    horizon=today0+datetime.timedelta(days=90)
    groups=defaultdict(set)
    for epoch in epochs:
        try:
            a=datetime.datetime.fromtimestamp(epoch+dep,z1);b=datetime.datetime.fromtimestamp(epoch+arr,z2)
        except (ValueError,TypeError,OverflowError,OSError):continue
        if not today0<=a.date()<=horizon:continue
        groups[(a.strftime("%H:%M"),b.strftime("%H:%M"),(b.date()-a.date()).days)].add(a.date().isoformat())
    out=[]
    for (a,b,delta),dates in groups.items():
        rec={"a":ak,"b":bk,"from":first,"to":last,"operator":operator,"number":str(number or ""),"kind":kind,"url":url,"dep":a,"arr":b,"arrivalDay":delta,"tz":tz,"evidence":"gtfs-schedule","stopRole":role,"duration":round((arr-dep)/60),"nightService":delta>0 or a<"05:00" or a>="22:00"}
        out.append((rec,dates))
    return out

def publish_network(trips,add,now):
    # Every explicitly dated origin. For stops which are never origin terminals,
    # add a representative timed onward service; booking at that stop is unverified.
    origins=set();intermediate={}
    count=0
    for stops,epochs,operator,number,kind,url in trips:
        if len(stops)<2 or not epochs:continue
        first,dep=stops[0];last,arr=stops[-1]
        rows=timetable_rows(first,last,dep,arr,epochs,operator,number,kind,url,now)
        if rows and first:origins.add(first[1][:5])
        for r,dates in rows:add(r,dates);count+=1
        if not last:continue
        for st,t in stops[1:-1]:
            if not st or st[1][:5] in origins or st[1][:5] in intermediate:continue
            # Departure times are published, but pickup permissions may not be.
            rows=timetable_rows(st,last,t,arr,epochs,operator,number,kind,url,now,"intermediate")
            if rows:intermediate[st[1][:5]]=rows
    for key,rows in intermediate.items():
        if key in origins:continue
        for r,dates in rows:add(r,dates);count+=1
    return count

def flix_network(path,now):
    raw=path.read_text(encoding="utf-8").strip()
    prefix="window.FLIX_DATA.push("
    if not raw.startswith(prefix) or not raw.endswith(");"):raise ValueError("Invalid Flix timetable envelope")
    d=json.loads(raw[len(prefix):-2])
    if d.get("partial") or not str(d.get("source","")).startswith("https://gtfs.gis.flix.tech/"):return
    cache={};station_cache={}
    for t in d["trips"]:
        if len(t)<5 or len(t[4])<2:continue
        label=str(t[1]);operator="FlixTrain" if label.startswith("FlixTrain") else "FlixBus" if label.startswith("FlixBus") else None
        if not operator:continue
        tz=t[2]
        if t[3] not in cache:
            cache[t[3]]=[v[1] for v in d["days"].get(t[3],[]) if len(v)>1 and isinstance(v[1],(int,float)) and now.timestamp()-3*86400<=v[1]<=now.timestamp()+92*86400]
        epochs=cache[t[3]]
        if not epochs:continue
        stops=[]
        for i,v in enumerate(t[4]):
            st=d["stops"].get(v[1])
            if not st:stops.append((None,None));continue
            sk=(v[1],tz)
            if sk not in station_cache:station_cache[sk]=station([st[0],st[1],st[2],st[4] if len(st)>4 else tz],tz)
            stops.append((station_cache[sk],v[2] if i==len(t[4])-1 else v[3]))
        yield stops,epochs,operator,label.removeprefix(operator).strip(),"train" if operator=="FlixTrain" else "bus","https://www.flixtrain.de/" if operator=="FlixTrain" else "https://www.flixbus.cz/"

def amtrak_network(path,now):
    import gzip
    with gzip.open(path,"rt",encoding="utf-8") as f:d=json.load(f)
    dates=[to_date(x) for x in d["dates"]]
    for row in d["departures"]:
        if len(row)<3 or len(row)>5 and row[5]:continue
        try:
            p=d["patterns"][row[0]];r=d["routes"][p[0]];seq=p[2]
            if len(seq)<2 or r[2] not in ("rail","bus"):continue
            tz=r[5] or d["tz"]
            mask=int(row[2],0) if isinstance(row[2],str) else int(row[2])
            epochs=[service_epoch(day,tz) for i,day in enumerate(dates) if day and now.date()-datetime.timedelta(days=3)<=day<=now.date()+datetime.timedelta(days=91) and mask&(1<<i)]
            if not epochs:continue
            stops=[]
            for i,v in enumerate(seq):
                st=d["stops"][v[0]]
                stops.append((station([st[0],st[1],st[2],st[5] if len(st)>5 else tz],tz),row[1]+(v[1] if i==len(seq)-1 else v[2])))
            operator="Amtrak" if r[2]=="rail" else "Amtrak Thruway"
            yield stops,epochs,operator, row[4] if len(row)>4 and row[4] else r[0], "train" if r[2]=="rail" else "bus","https://www.amtrak.com/"
        except (ValueError,TypeError,IndexError,KeyError):continue

def canada_network(path,now):
    d=json.loads(path.read_text(encoding="utf-8"))
    feeds={x["id"]:x for x in d["feeds"]}
    base=datetime.date.fromisoformat(d["base"])
    date_cache={}
    for trip in d["trips"]:
        f=feeds.get(trip["f"]);s=d["services"].get(trip["sv"])
        if not f or not s or not (f.get("booking") or f["id"] in ("on","mb","oe")) or not valid_url(f.get("page")):continue
        if trip.get("k") not in ("train","bus","ferry"):continue
        try:
            tz=f["tz"];first=to_date(f["start"]);last=to_date(f["end"])
            if not first or not last:continue
            key=(f["id"],trip["sv"])
            if key not in date_cache:
                start=max(first,now.date()-datetime.timedelta(days=3));end=min(last,now.date()+datetime.timedelta(days=91))
                epochs=[]
                for i in range(max(0,(end-start).days+1)):
                    day=start+datetime.timedelta(days=i);n=(day-base).days
                    if n not in s["x"] and (n in s["a"] or s["s"]<=n<=s["e"] and s["d"][(day.weekday()+1)%7]=="1"):epochs.append(service_epoch(day,tz))
                date_cache[key]=epochs
            epochs=date_cache[key]
            if not epochs:continue
            pat=d["patterns"][trip["p"]]["s"];times=trip["t"];shift=trip.get("o",0) or 0
            if len(pat)<2 or len(times)!=len(pat)*2:continue
            stops=[]
            for i,sid in enumerate(pat):
                st=d["stops"][sid]
                stops.append((station(st,tz),shift+times[i*2+(i<len(pat)-1)]))
            yield stops,epochs,trip.get("op") or f.get("name") or f["id"],trip.get("n") or trip.get("r"),trip["k"],f["page"]
        except (ValueError,TypeError,IndexError,KeyError):continue

def add_network_sources(project,add,now):
    sources=[(project/"flixbus"/("data-"+key+".js"),flix_network) for key in ("eu","gb","us","tr","br","cl","in","mx","ca")]
    sources += [(project/"usa-data/mdb-11.json.gz",amtrak_network),(project/"kanada-radar/data/static-gtfs.json",canada_network)]
    for path,fn in sources:
        if not path.is_file():continue
        try:
            count=publish_network(fn(path,now),add,now)
            print("BOOKING_NETWORK",path.name,count,"dated timetable records",flush=True)
        except Exception as e:print("BOOKING_NETWORK",path.name,"unavailable:",e,flush=True)

def build(root,out,now=None):
    now=now or datetime.datetime.now(datetime.timezone.utc)
    get=lambda f:json.loads((root/f).read_text(encoding="utf-8"))
    catalog=get("catalog.json");rows=get("rows.json").get("rows",[]);cal=get("calendar-rows.json").get("services",[])
    # Catalog entries enrich dated offers but do not assert departures.
    pair={(x.get("a"),x.get("b")):x for x in catalog}
    names={}
    for x in rows+cal:
        if x.get("from") and x.get("to"):names[(x.get("a"),x.get("b"))]=(x["from"],x["to"])
    groups=defaultdict(dict)
    def add(x,dates,search=False):
        a,b=x.get("a"),x.get("b")
        if not geo(a) or not geo(b) or not valid_url(x.get("url")):return
        if not search:
            dates=sorted({d for d in dates if isinstance(d,str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}",d) and d>=today(x.get("tz"),now)})
            if not dates:return
        key=a[:5]
        start,end=x.get("from"),x.get("to")
        if not start or not end:start,end=names.get((a,b),(start or "",end or ""))
        rec={k:x[k] for k in ("operator","number","dep","arr","arrivalDay","duration","kind","seen","tz","evidence","nightService","bookingNote","sourceUrl","price","currency","stopRole") if k in x and x[k] is not None}
        rec.update(a=a,b=b,origin=start,destination=end,url=x["url"],dates=dates)
        if search:rec.update(search=True,label=pretty_label(x))
        # Keep distinct carriers, dates, places and departures; duplicate rows from two sources are merged.
        ident=(a,b,start,end,rec.get("operator","").casefold(),rec.get("number",""),rec.get("dep",""),rec.get("arr",""),search,rec["url"] if search else "")
        prev=groups[key].get(ident)
        if prev:
            prev["dates"]=sorted(set(prev["dates"]+rec["dates"]))
        else:groups[key][ident]=rec
    for r in rows:add({**pair.get((r.get("a"),r.get("b")),{}),**r},[r.get("date")])
    for r in cal:add(r,r.get("dates",[]))
    add_network_sources(root.parent,add,now)
    # Add search links even where no current dated offer is available; suppress duplicate exact URLs with dates.
    for r in catalog:
        if not isinstance(r.get("a"),str):continue
        existing=groups.get(r["a"][:5],{})
        if any(x["url"]==r.get("url") for x in existing.values()):continue
        add(r,[],True)
    out.mkdir(parents=True,exist_ok=True)
    (out/"places").mkdir(exist_ok=True)
    places=[];dated=searches=0
    write=lambda p,v:p.write_text(json.dumps(v,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    for key,by in sorted(groups.items()):
        records=list(by.values())
        if not records:continue
        records.sort(key=lambda r:(bool(r.get("search")),r["dates"][0] if r["dates"] else "",r.get("dep") or "",r.get("operator") or ""))
        n=sum(not bool(r.get("search")) for r in records);m=len(records)-n
        dated+=n;searches+=m
        # The marker is the mean of actual source origin coordinates in this group.
        pts=[geo(r["a"]) for r in records]
        lat=round(sum(p[0] for p in pts)/len(pts),5);lon=round(sum(p[1] for p in pts)/len(pts),5)
        places.append([key,lat,lon,n,m])
        write(out/"places"/(key+".json"),{"version":1,"id":key,"rows":records})
    stamp=int(now.timestamp())
    result={"version":1,"generated":stamp,"places":places,"dated":dated,"searches":searches}
    write(out/"index.json",result)
    print("BOOKING_WORLD_SUMMARY",json.dumps({"places":len(places),"dated":dated,"searches":searches}),flush=True)
    return result
if __name__=="__main__":build(Path("booking-data"),Path(sys.argv[1]))
