"""Public Australian timetable import, snapshots in UTC to handle all time zones."""
import csv, io, json, zipfile, urllib.request, collections, datetime as dt, tempfile, os, sys
from pathlib import Path
from zoneinfo import ZoneInfo
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit, unquote
import hashlib, re, gzip
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from gtfs_calendar_audit import calendar_audit,combine_audits,NoCurrentTrips
DAY=86400
STEP=4*3600
UTC=dt.timezone.utc
NOW=dt.datetime.now(UTC)
TODAY=NOW.date()
DATES=[TODAY+dt.timedelta(days=i) for i in range(-1,4)]
WINDOWS=[(d,s,int(dt.datetime.combine(d,dt.time(),UTC).timestamp())+s*STEP) for d in DATES[1:4] for s in range(6)]
WD="monday tuesday wednesday thursday friday saturday sunday".split()
FEEDS=[
("byron-express","Byron Bay Express","https://byronbayexpress.com.au/wp-content/uploads/2026/09/byronbayexpress_gtfs.zip","https://byronbayexpress.com.au/timetable/","Australia/Brisbane"),
("qld-seq","Queensland – South East","https://gtfsrt.api.translink.com.au/GTFS/SEQ_GTFS.zip","https://translink.com.au/about-translink/open-data","Australia/Brisbane"),
("sa-adelaide","Adelaide Metro","https://gtfs.adelaidemetro.com.au/v1/static/latest/google_transit.zip","https://gtfs.adelaidemetro.com.au/","Australia/Adelaide"),
("wa-pta","PTA Western Australia","https://www.transperth.wa.gov.au/TimetablePDFs/GoogleTransit/Production/google_transit.zip","https://www.transperth.wa.gov.au/About/Spatial-Data-Access","Australia/Perth"),
("tas","Transport Tasmania","https://www.transport.tas.gov.au/__data/assets/file/0011/557615/tas_gtfs.zip","https://www.transport.tas.gov.au/public_transport/gtfs-data","Australia/Hobart"),
("act-bus","Transport Canberra – bus and light rail","https://transport.api.act.gov.au/gtfs/data/gtfs/v2/google_transit.zip","https://www.transport.act.gov.au/","Australia/Sydney"),
("nt-darwin","Darwin","https://dli.nt.gov.au/data-feeds/bus-gtfs/google-transit-darwin.zip","https://dli.nt.gov.au/data/bus-timetable-data-and-geographic-information","Australia/Darwin"),
("nt-alice","Alice Springs","https://dli.nt.gov.au/data-feeds/bus-gtfs/google-transit-alice.zip","https://dli.nt.gov.au/data/bus-timetable-data-and-geographic-information","Australia/Darwin"),
("vic","Transport Victoria","https://opendata.transport.vic.gov.au/dataset/3f4e292e-7f8a-4ffe-831f-1953be0fe448/resource/8af7737c-5c9e-4022-aa98-911aa04370a7/download/gtfs.zip","https://opendata.transport.vic.gov.au/dataset/gtfs-schedule","Australia/Melbourne"),
]
UA="Matej-Australia-Radar/1.0 (public timetable map; github.com/9s5s79bmjc-star/matej)"
def request(url,timeout=120):
    return urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":UA}),timeout=timeout)
def qld_regions():
    # Authoritative government catalog, not inferred file names. Only published ZIP resources.
    url="https://www.data.qld.gov.au/api/3/action/package_show?id=general-transit-feed-specification-gtfs-translink"
    try:
        with request(url,30) as f: data=json.load(f)
        out=[]
        for r in data["result"]["resources"]:
            u=r.get("url","")
            name=r.get("name","").split("—")[0].split(" - ")[0].strip()
            if "network map" in (name+" "+u).lower():continue
            if "south east queensland" in name.lower() or "seq_gtfs" in u.lower():continue
            if r.get("format","").upper()!="ZIP" or not u.lower().startswith("https://"):continue
            if not any(x in u.lower() for x in ["gtfsrt.api.translink.com.au/","data.qld.gov.au/","translink.com.au/"]):continue
            code=r.get("id","")[:8]
            out.append(("qld-"+code,"Queensland – "+name,u,"https://translink.com.au/about-translink/open-data","Australia/Brisbane"))
        return out
    except Exception as e:
        print("Queensland regional catalog:",str(e)[:150]);return []
class TransitousCatalog(HTMLParser):
    def __init__(self):
        super().__init__();self.urls=[]
    def handle_starttag(self,tag,attrs):
        if tag!="a":return
        href=dict(attrs).get("href","")
        u=urljoin("https://transitous.org/sources/",href)
        p=urlsplit(u)
        if p.scheme=="https" and p.netloc=="api.transitous.org" and re.fullmatch(r"/gtfs/au-(?:nsw|act|vic|wa|sa|tas)_[^/]+\.gtfs\.zip",p.path):
            self.urls.append(u)
def transitous_feeds(status):
    """Public processed files offered for reuse by the Transitous catalogue.
    Use only missing regions plus NSW and the separately published Bruny ferry.
    """
    ok={s["id"] for s in status if s["ok"]}
    wanted={"nsw"}
    for reg,c in (("act","act-bus"),("vic","vic"),("wa","wa-pta"),("sa","sa-adelaide")):
        if c not in ok:wanted.add(reg)
    tzs={"nsw":"Australia/Sydney","act":"Australia/Sydney","vic":"Australia/Melbourne","wa":"Australia/Perth","sa":"Australia/Adelaide","tas":"Australia/Hobart"}
    out=[]
    try:
        with request("https://transitous.org/sources/",60) as f:
            p=TransitousCatalog();p.feed(f.read(25_000_000).decode("utf-8","replace"))
        for u in dict.fromkeys(p.urls):
            part=unquote(urlsplit(u).path.rsplit("/",1)[1])
            reg=part[3:part.index("_")];provider=part.split("_",1)[1].removesuffix(".gtfs.zip")
            if reg not in wanted and not(reg=="tas" and "Bruny" in provider):continue
            key=f"{reg}-tr-"+hashlib.sha1(u.encode()).hexdigest()[:10]
            out.append((key,provider.replace("-"," ")+" (Transitous)",u,"https://transitous.org/sources/#australia",tzs[reg]))
        print("Public processed Australian feeds selected:",len(out),flush=True)
    except Exception as e:
        print("Transitous public catalogue unavailable:",str(e)[:160],flush=True)
    # Stable publicly documented endpoints as a small fallback if the catalogue cannot be loaded.
    confirmed=[("act","Transport-Canberra"),("sa","Adelaide-Metro"),("nsw","Transport-for-New-South-Wales-OSMBSC008"),("tas","Bruny-Island-Ferry"),("vic","Transport-Victoria-interstate")]
    seen={x[2] for x in out}
    for reg,provider in confirmed:
        if reg not in wanted and reg!="tas":continue
        u=f"https://api.transitous.org/gtfs/au-{reg}_{provider}.gtfs.zip"
        if u not in seen:
            key=f"{reg}-tr-"+hashlib.sha1(u.encode()).hexdigest()[:10]
            out.append((key,provider.replace("-"," ")+" (Transitous)",u,"https://transitous.org/sources/#australia",tzs[reg]))
    return out
def seconds(s):
    if not s:return None
    h,m,z=map(int,s.split(":"));return h*3600+m*60+z
def mode(t):
    t=int(t or 3)
    if t==2 or 100<=t<200:return "rail"
    if t==0 or 900<=t<1000:return "tram"
    if t==1 or 400<=t<500:return "metro"
    if t==4 or 1000<=t<1200:return "ferry"
    if t==3 or 200<=t<300 or 700<=t<900:return "bus"
    return "other"
SCO_CORRECTION_SOURCE="https://transportnsw.info/documents/timetables/93-SCO-South-Coast-Line-20270110.pdf"
# TfNSW published these permanent weekend changes from Jan 10, 2027.
# Only correct a matching stale four-stop GTFS pattern; do not override changed
# trackwork patterns, weekday services, cancellations, or already updated data.
SCO_CORRECTIONS=(
    (("Kiama", "Gerringong", "Berry", "Bomaderry"),
     ("09:56:00", "10:05:00", "10:14:00", "10:24:00"),
     ("09:52:00", "10:00:00", "10:09:00", "10:18:00")),
    (("Bomaderry", "Berry", "Gerringong", "Kiama"),
     ("10:31:00", "10:41:00", "10:50:00", "10:59:00"),
     ("10:23:00", "10:33:00", "10:42:00", "10:51:00")),
)
def corrected_sco_stops(code,route,date,ss,stops):
    if code!="nsw-tr-3431f95d3c" or route!="4T.T.SCO" or not dt.date(2027,1,10)<=date<=dt.date(2027,1,31) or date.weekday()<5:return ss
    names=tuple(stops[x[1]][0].split(" Station",1)[0] for x in ss)
    old=tuple(x[3] for x in ss)
    for expected_names,expected_times,new_times in SCO_CORRECTIONS:
        if names==expected_names and old==tuple(map(seconds,expected_times)):
            # Published times are timetable values; do not invent dwell seconds.
            return [(seq,sid,seconds(new),seconds(new)) for (seq,sid,_,_),new in zip(ss,new_times)]
    return ss
def parse(z,feed,sub,output,calendar_reports):
    code,name,url,website,default_tz=feed
    files={f.filename.rsplit("/",1)[-1]: f for f in z.infolist() if not f.is_dir()}
    if not {"stops.txt","trips.txt","routes.txt","stop_times.txt"}<=files.keys():return 0
    def rows(n):
        if n not in files:return
        if files[n].file_size>1_500_000_000:raise ValueError(n+" too large")
        with io.TextIOWrapper(z.open(files[n]),encoding="utf-8-sig",newline="") as fp:
            reader=csv.DictReader(fp,skipinitialspace=True)
            if reader.fieldnames:reader.fieldnames=[k.strip().lower().lstrip("\ufeff") for k in reader.fieldnames]
            for row in reader:yield {k:(v.strip() if isinstance(v,str) else v) for k,v in row.items() if k is not None}
    service=collections.defaultdict(set)
    for c in rows("calendar.txt"):
        for d in DATES:
            ds=d.strftime("%Y%m%d")
            if c["start_date"]<=ds<=c["end_date"] and c.get(WD[d.weekday()])=="1":service[c["service_id"]].add(d)
    dmap={d.strftime("%Y%m%d"):d for d in DATES}
    for c in rows("calendar_dates.txt"):
        d=dmap.get(c["date"])
        if d:
            if c["exception_type"]=="1":service[c["service_id"]].add(d)
            elif c["exception_type"]=="2":service[c["service_id"]].discard(d)
    agency={a.get("agency_id",""):(a["agency_name"],a.get("agency_timezone") or default_tz) for a in rows("agency.txt")}
    routes={}
    for r in rows("routes.txt"):
        op,tz=agency.get(r.get("agency_id",""),next(iter(agency.values()),(name,default_tz)))
        # GTFS stop times follow the agency timezone; stop_timezone may specify display zone.
        try:ZoneInfo(tz)
        except Exception:tz=default_tz
        routes[r["route_id"]]=[mode(r.get("route_type")),op,r.get("route_short_name") or r.get("route_long_name") or r["route_id"],tz]
    calendar_reports.append(calendar_audit(rows,set(routes),NOW.astimezone(ZoneInfo(default_tz)).date()))
    stops={}
    for s in rows("stops.txt"):
        try:
            lat,lon=float(s.get("stop_lat") or s.get("latitude") or s.get("lat") or ""),float(s.get("stop_lon") or s.get("longitude") or s.get("lon") or "")
            if not (-48<lat<-8 and 110<lon<160):continue
            stops[s["stop_id"]]=[s.get("stop_name",""),round(lat,6),round(lon,6),s.get("platform_code",""),s.get("stop_timezone","")]
        except (ValueError,TypeError):continue
    trips={t["trip_id"]:t for t in rows("trips.txt") if service.get(t["service_id"]) and t["route_id"] in routes}
    if not trips:return 0
    seq=collections.defaultdict(list)
    for s in rows("stop_times.txt"):
        tid=s["trip_id"];sid=s["stop_id"]
        if tid not in trips or sid not in stops:continue
        a,d=seconds(s.get("arrival_time")),seconds(s.get("departure_time"))
        if a is None:a=d
        if d is None:d=a
        seq[tid].append((int(s["stop_sequence"]),sid,a,d))
    freq=collections.defaultdict(list)
    for f in rows("frequencies.txt"):
        if f["trip_id"] in trips:
            start,end,head=seconds(f["start_time"]),seconds(f["end_time"]),int(f["headway_secs"])
            if start is not None and end is not None and head>=30:freq[f["trip_id"]].append((start,end,head))
    outcnt=0
    # Snapshots share stop metadata and trip records within UTC slots; each source has its own identity.
    tzbase={}
    for tid,t in trips.items():
        ss=sorted(seq.get(tid,[]));sidx=[i for i,x in enumerate(ss) if x[2] is not None]
        if len(sidx)<2:continue
        ss=ss[sidx[0]:sidx[-1]+1]
        for i,x in enumerate(ss):
            if x[2] is not None:continue
            p=i-1;q=i+1
            while q<len(ss) and ss[q][2] is None:q+=1
            val=round(ss[p][3]+(ss[q][2]-ss[p][3])/(q-p));ss[i]=(x[0],x[1],val,val)
        start,end=ss[0][3],ss[-1][2]
        if end<=start or end-start>3*DAY:continue
        offsets=[0] if tid not in freq else [v-start for s,e,h in freq[tid] for v in range(s,e,h)][:3000]
        m,op,line,tz=routes[t["route_id"]]
        for date in service[t["service_id"]]:
            key=(date,tz)
            if key not in tzbase:
                # GTFS day begins at local noon minus 12 hours, robust across DST.
                tzbase[key]=int(dt.datetime.combine(date,dt.time(12),ZoneInfo(tz)).timestamp())-43200
            base=tzbase[key]
            actual_ss=corrected_sco_stops(code,t["route_id"],date,ss,stops)
            actual_start,actual_end=actual_ss[0][3],actual_ss[-1][2]
            for off in offsets:
                absstart,absend=base+actual_start+off,base+actual_end+off
                for wd,slot,ts in WINDOWS:
                    if absstart>ts+STEP+3600 or absend<ts-1800:continue
                    target=output[(wd,slot)];idx=target["lookup"];data=target["stops"];st=[]
                    for _,sid,a,d in actual_ss:
                        sk=(sub,sid)
                        if sk not in idx:
                            idx[sk]=len(data)
                            name,lat,lon,platform,stz=stops[sid]
                            data.append([name,lat,lon,platform,stz or tz])
                        st.append([idx[sk],base+a+off-ts,base+d+off-ts])
                    id=code+":"+sub+":"+tid+":"+date.isoformat()+":"+str(off)
                    target["trips"].append([id,m,op,line,t.get("trip_headsign") or stops[ss[-1][1]][0],tid,t["route_id"],st])
                    outcnt+=1
    return outcnt
def load(feed,dst):
    code,name,url,website,tz=feed
    print("Loading",name,flush=True)
    windows={(d,s):{"stops":[],"trips":[],"lookup":{}} for d,s,_ in WINDOWS}
    with tempfile.TemporaryFile() as tmp:
        with request(url) as res:
            total=0
            while True:
                buf=res.read(1024*1024)
                if not buf:break
                total+=len(buf)
                if total>650_000_000:raise ValueError("archive too large")
                tmp.write(buf)
        tmp.seek(0)
        with zipfile.ZipFile(tmp) as z:
            children=[f for f in z.infolist() if f.filename.lower().endswith(".zip") and not f.is_dir()]
            count=0;calendar_reports=[]
            if children:
                for f in children:
                    if f.file_size>450_000_000:continue
                    with zipfile.ZipFile(io.BytesIO(z.read(f))) as zz:count+=parse(zz,feed,f.filename,windows,calendar_reports)
            else:count=parse(z,feed,"",windows,calendar_reports)
            calendar=combine_audits(calendar_reports)
            if not count:raise NoCurrentTrips("No current timed trips",calendar)
    source={"id":code,"name":name,"url":url,"website":website,"ok":True,"timezone":tz,"source_calendar":calendar}
    if code=="nsw-tr-3431f95d3c":source["calendar_correction"]={"source":SCO_CORRECTION_SOURCE,"scope":"Jan 10–31, 2027: exact matching two SCO weekend trips only"}
    # Each source/day/slot separate, so one national view can load only the available subsets.
    prefix=dst/code;prefix.mkdir(parents=True,exist_ok=True)
    keep=set()
    for wd,slot,ts in WINDOWS:
        target=windows[(wd,slot)];target.pop("lookup",None)
        target.update({"start":ts,"source":source})
        p=prefix/f"{wd.isoformat()}-{slot}.json"
        p.write_text(json.dumps(target,separators=(",",":"),ensure_ascii=False),encoding="utf-8");keep.add(p.name)
    for p in prefix.glob("20??-??-??-?.json"):
        if p.name not in keep:p.unlink()
    print(name,count,"window trip instances",flush=True)
    return source
def load_canberra_january(dst):
    """Official ordinary timetable timing points, retained only for January 2027.
    Geometry is from the ACT Government KML published 6 Nov 2026. Timing points
    not safely matched to an official stop are omitted; positions are estimates.
    """
    code="act-published-202701";name="Transport Canberra – regular Christmas/summer bus timetable (56 lines)";tz="Australia/Sydney"
    path=Path(__file__).with_name("canberra-january-regular.json.gz")
    with gzip.open(path,"rt",encoding="utf-8") as fp:raw=json.load(fp)
    stops=raw["stops"]
    first,last=dt.date.fromisoformat(raw["valid_from"]),dt.date.fromisoformat(raw["valid_through"])
    def daytype(d):
        return "Sunday" if d.weekday()==6 or d.day in (1,26) else "Saturday" if d.weekday()==5 else "Weekday"
    byday=collections.defaultdict(list)
    for i,(line,day,seq) in enumerate(raw["trips"]):
        if len(seq)<2 or seq[-1][1]<=seq[0][1] or any(a[1]>b[1] for a,b in zip(seq,seq[1:])):continue
        byday[day].append((i,line,seq))
    daily={};date=first
    while date<=last:
        daily[date.isoformat()]=len(byday[daytype(date)]);date+=dt.timedelta(days=1)
    calendar={"scope":"Published regular summer timetable timing points, January 2027; positions estimated, no GPS or reservations","horizon":last.isoformat(),"active_through":last.isoformat(),"daily_trip_templates":daily,"templates":sum(map(len,byday.values()))}
    source={"id":code,"name":name,"url":raw["source"],"website":raw["source"],"ok":True,"timezone":tz,"source_calendar":calendar,"attribution":raw["attribution"],"license":"https://creativecommons.org/licenses/by/4.0/","coordinate_source":raw["coordinates"]}
    if NOW.astimezone(ZoneInfo(tz)).date()>last:return {**source,"ok":False,"error":"Published January timetable ended; refresh required"}
    windows={(d,s):{"stops":[],"trips":[],"lookup":{}} for d,s,_ in WINDOWS}
    count=0
    for date in DATES:
        if not first<=date<=last:continue
        base=int(dt.datetime.combine(date,dt.time(12),ZoneInfo(tz)).timestamp())-43200
        for i,line,seq in byday[daytype(date)]:
            # Published specific temporary stop closures: leave these points out, not the whole bus.
            if line=="18" and 7<=date.day<=10:seq=[(sid,t) for sid,t in seq if "BIMBERI" not in stops[sid][0]]
            if line in ("74","75") and 4<=date.day<=22:seq=[(sid,t) for sid,t in seq if "LAURENS" not in stops[sid][0]]
            if len(seq)<2:continue
            start,end=base+seq[0][1],base+seq[-1][1]
            for day,slot,ts in WINDOWS:
                if start>ts+STEP+3600 or end<ts-1800:continue
                target=windows[(day,slot)];idx=target["lookup"];st=[]
                for sid,t in seq:
                    if sid not in idx:idx[sid]=len(target["stops"]);target["stops"].append(stops[sid])
                    st.append([idx[sid],base+t-ts,base+t-ts])
                tid=f"{code}:{line}:{i}:{date.isoformat()}"
                target["trips"].append([tid,"bus","Transport Canberra",line,stops[seq[-1][0]][0],tid,line,st]);count+=1
    if not count:return {**source,"ok":False,"error":"No January departures in current map windows"}
    prefix=dst/code;prefix.mkdir(parents=True,exist_ok=True);keep=set()
    for day,slot,ts in WINDOWS:
        target=windows[(day,slot)];target.pop("lookup");target.update({"start":ts,"source":source})
        p=prefix/f"{day.isoformat()}-{slot}.json";p.write_text(json.dumps(target,separators=(",",":"),ensure_ascii=False),encoding="utf-8");keep.add(p.name)
    for p in prefix.glob("20??-??-??-?.json"):
        if p.name not in keep:p.unlink()
    print(name,count,"window trip instances",flush=True)
    return source

def main():
    dst=Path(sys.argv[1] if len(sys.argv)>1 else "australie/data");dst.mkdir(parents=True,exist_ok=True)
    feeds=FEEDS+qld_regions();seen=set();feeds=[f for f in feeds if not(f[2] in seen or seen.add(f[2]))]
    status=[]
    # Only two publishers at once to limit resource usage.
    with ThreadPoolExecutor(max_workers=2) as ex:
        futures=[ex.submit(load,f,dst) for f in feeds]
        for f,job in zip(feeds,futures):
            try:status.append(job.result())
            except Exception as e:
                print(f[1],type(e).__name__,str(e)[:180],flush=True)
                status.append({"id":f[0],"name":f[1],"url":f[2],"website":f[3],"ok":False,"timezone":f[4],"error":str(e)[:180],**({"source_calendar":e.calendar} if isinstance(e,NoCurrentTrips) else {})})
    extra=transitous_feeds(status)
    with ThreadPoolExecutor(max_workers=2) as ex:
        for feed,job in zip(extra,[ex.submit(load,f,dst) for f in extra]):
            try:status.append(job.result())
            except Exception as e:
                print(feed[1],type(e).__name__,str(e)[:180],flush=True)
                status.append({"id":feed[0],"name":feed[1],"url":feed[2],"website":feed[3],"ok":False,"timezone":feed[4],"error":str(e)[:180],**({"source_calendar":e.calendar} if isinstance(e,NoCurrentTrips) else {})})
    # Keep the primary authenticated feed distinct from the January public-table fallback.
    if not any(x["id"]=="act-bus" and x["ok"] for x in status):
        try:status.append(load_canberra_january(dst))
        except Exception as e:print("Canberra January public timetables",type(e).__name__,str(e)[:180],flush=True)
    if not any(x["ok"] for x in status):raise SystemExit("No usable source; retaining previous snapshots")
    manifest={"generated":NOW.isoformat(),"sources":status,"days":[d.isoformat() for d in DATES[1:4]],"windowHours":4}
    (dst/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    print("Success",sum(s["ok"] for s in status),"of",len(status))
if __name__=="__main__":main()
