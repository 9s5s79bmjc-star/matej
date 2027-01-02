"""Materialize a lightweight, world-wide index of existing booking/dated offer records.
Pins are departure places, never vehicles and never proof of seat availability.
Only published data already in booking-data is used. Dated records retain their dates.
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
www.flixbus.com www.flixbus.cz www.flixtrain.de""".split())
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
        rec={k:x[k] for k in ("operator","number","dep","arr","arrivalDay","duration","kind","seen","tz","evidence","nightService","bookingNote","sourceUrl","price","currency") if k in x and x[k] is not None}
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
