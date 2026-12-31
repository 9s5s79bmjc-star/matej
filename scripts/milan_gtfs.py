"""Build date-validated Milan and Lombardy GTFS through March 2027; no synthetic trips."""
import collections, csv, datetime as dt, gzip, html.parser, io, json, math, pathlib, re, shutil, tempfile, urllib.request, urllib.parse, zipfile
from zoneinfo import ZoneInfo
BASE=pathlib.Path(__file__).resolve().parents[1]
OUT=BASE/"milan-data"
LIST="https://api.transitous.org/gtfs/"

UA="MilanTransportRadar/2.0 (+https://github.com/9s5s79bmjc-star/matej/issues)"
T=ZoneInfo("Europe/Rome")
TODAY=dt.datetime.now(T).date()
# Retain exactly published service days through the requested quarter.
# After March, resume the ordinary rolling four-day horizon automatically.
TARGET=dt.date(2027,3,31)
HORIZON=max(TODAY+dt.timedelta(days=2),TARGET)
DAYS=[TODAY+dt.timedelta(days=i) for i in range(-1,(HORIZON-TODAY).days+1)]
DATES=[d.strftime("%Y%m%d") for d in DAYS]
EPOCH=[int(dt.datetime.combine(d,dt.time(12),T).timestamp())-43200 for d in DAYS]
def get(url):
    headers={"User-Agent":UA,"Accept":"*/*"}
    if urllib.parse.urlparse(url).hostname=="proxy.busone.app":
        headers.update({"X-BusOne-Client":"Milan transport radar; https://github.com/9s5s79bmjc-star/matej/issues","X-BusOne-Use":"personal"})
    return urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=90)
class Links(html.parser.HTMLParser):
    def __init__(self): super().__init__(); self.href=[]
    def handle_starttag(self,tag,attrs):
        if tag=="a":
            href=dict(attrs).get("href")
            if href:self.href.append(href)
def rows(z,name):
    names={pathlib.PurePosixPath(x).name:x for x in z.namelist()}
    if name not in names:return iter(())
    return csv.DictReader(io.TextIOWrapper(z.open(names[name]),encoding="utf-8-sig",newline=""))
def sec(s):
    try:
        h,m,v=map(int,s.split(":"));return h*3600+m*60+v
    except (ValueError,AttributeError):return None
def near(p):return 44.75<=p[0]<=46.65 and 8.25<=p[1]<=11.05
def number(x):
    try:
        f=float(x);return f if math.isfinite(f) else None
    except (TypeError,ValueError):return None
def mode(x):
    try:x=int(x)
    except (TypeError,ValueError):return "OTHER"
    if x==0 or 900<=x<1000:return "TRAM"
    if x==1 or 400<=x<500:return "SUBWAY"
    if x==2 or 100<=x<200:return "NIGHT_RAIL" if x==105 else "SUBURBAN" if x==109 else "HIGHSPEED_RAIL" if x==101 else "REGIONAL_RAIL" if x in (106,107) else "RAIL"
    if x==11 or 800<=x<900:return "TROLLEY"
    if x==3 or 700<=x<800:return "BUS"
    if x in (5,6,7,12) or 1300<=x<1500:return "CABLE"
    if 200<=x<300:return "COACH"
    if x==4 or 1000<=x<1100:return "FERRY"
    if 1100<=x<1200:return "AIRPLANE"
    return "OTHER"
def extract(z,key,source):
    services=collections.defaultdict(set)
    for r in rows(z,"calendar.txt"):
        for i,d in enumerate(DAYS):
            if r.get("start_date","")<=DATES[i]<=r.get("end_date","") and r.get(("monday","tuesday","wednesday","thursday","friday","saturday","sunday")[d.weekday()])=="1":
                services[r["service_id"]].add(i)
    for r in rows(z,"calendar_dates.txt"):
        if r.get("date") not in DATES:continue
        i=DATES.index(r["date"])
        if r.get("exception_type")=="1":services[r["service_id"]].add(i)
        elif r.get("exception_type")=="2":services[r["service_id"]].discard(i)
    # Reuse each service's immutable list across trips (important on national feeds).
    services={key:sorted(days) for key,days in services.items()}
    agency={r.get("agency_id",""):r.get("agency_name","") for r in rows(z,"agency.txt")}
    routes={}
    for r in rows(z,"routes.txt"):
        m=mode(r.get("route_type"))
        if m=="AIRPLANE":continue
        routes[r["route_id"]]=[r.get("route_short_name") or r.get("route_long_name") or r["route_id"],agency.get(r.get("agency_id",""),next(iter(agency.values()),key)),m]
    allstops={}
    local=set()
    for r in rows(z,"stops.txt"):
        lat,lon=number(r.get("stop_lat")),number(r.get("stop_lon"))
        if lat is None or lon is None or abs(lat)>90 or abs(lon)>180:continue
        p=[round(lat,6),round(lon,6)]
        allstops[r["stop_id"]]=[r.get("stop_name",""),*p,r.get("platform_code") or "",r.get("stop_code") or ""]
        if near(p):local.add(r["stop_id"])
    trips={}
    for r in rows(z,"trips.txt"):
        days=services.get(r.get("service_id"))
        route=routes.get(r.get("route_id"))
        if days and route:trips[r["trip_id"]]=[route,days,r.get("shape_id",""),r.get("trip_headsign",""),r.get("trip_short_name","")]
    if not trips or not local:raise ValueError(f"{key}: no valid schedules in {DATES}")
    times=collections.defaultdict(list)
    touches=set()
    # Restrict nationwide feeds before allocating stop-time records.
    for r in rows(z,"stop_times.txt"):
        if r.get("stop_id") in local and r.get("trip_id") in trips:touches.add(r["trip_id"])
    for r in rows(z,"stop_times.txt"):
        tid,sid=r.get("trip_id"),r.get("stop_id")
        if tid not in touches or sid not in allstops:continue
        a,d=sec(r.get("arrival_time")),sec(r.get("departure_time"))
        if a is None and d is None:continue
        if a is None:a=d
        if d is None:d=a
        if a>d:continue
        try: seq=int(r.get("stop_sequence",""))
        except (ValueError,TypeError):continue
        times[tid].append([seq,sid,a,d,number(r.get("shape_dist_traveled"))])
    freq=collections.defaultdict(list)
    for r in rows(z,"frequencies.txt"):
        a,b=sec(r.get("start_time")),sec(r.get("end_time"))
        try:h=int(r["headway_secs"])
        except (ValueError,KeyError):continue
        if a is not None and b is not None and h>0 and b>a:freq[r["trip_id"]].append([a,b,h,r.get("exact_times")=="1"])
    result=[];used_stops={};stop_list=[];used_shapes=set()
    for tid in sorted(touches):
        ss=sorted(times[tid])
        if len(ss)<2 or ss[-1][2]<ss[0][3]:continue
        if any(b[2]<a[3] for a,b in zip(ss,ss[1:])):continue
        route,days,shape,head,short=trips[tid]
        st=[]
        for _,sid,a,d,dist in ss:
            if sid not in used_stops:used_stops[sid]=len(stop_list);stop_list.append(allstops[sid])
            st.append([used_stops[sid],a,d,dist])
        if shape:used_shapes.add(shape)
        # Use trip/service number for trains where it is supplied and meaningful.
        name=short if route[2] in ("RAIL","NIGHT_RAIL","HIGHSPEED_RAIL","REGIONAL_RAIL") and short else route[0]
        result.append([tid,name,route[1],route[2],days,shape,st,freq.get(tid,[]),head, [x[0] for x in ss], [x[1] for x in ss]])
    shape_rows=collections.defaultdict(list)
    for r in rows(z,"shapes.txt"):
        sid=r.get("shape_id")
        if sid not in used_shapes:continue
        lat,lon,dist=number(r.get("shape_pt_lat")),number(r.get("shape_pt_lon")),number(r.get("shape_dist_traveled"))
        try: seq=int(r["shape_pt_sequence"])
        except (ValueError,KeyError):continue
        if lat is not None and lon is not None and abs(lat)<=90 and abs(lon)<=180:shape_rows[sid].append([seq,round(lat,5),round(lon,5),round(dist,3) if dist is not None else None])
    # Use shape distances where both stops and shape provide them. Otherwise snap
    # stops to ordered shape vertices (within 500m); unmatched trips stay explicitly
    # approximate. Distances are cumulative kilometres, independent of GTFS units.
    shapes={}; shape_info={}
    for sid,pts in shape_rows.items():
        pts.sort()
        if len(pts)<2:continue
        p=[v[1:] for v in pts]
        have=all(v[2] is not None for v in p) and p[-1][2]>p[0][2] and all(b[2]>=a[2] for a,b in zip(p,p[1:]))
        cumulative=0.0; path=[]
        for i,v in enumerate(p):
            if i:
                a=p[i-1]; cumulative+=math.hypot((v[0]-a[0])*111.2,(v[1]-a[1])*111.2*math.cos(math.radians(v[0])))
            path.append([v[0],v[1],round(cumulative,5)])
        shape_info[sid]=(p,path,have)
    import bisect
    cache={}
    for t in result:
        sh=t[5]; st=t[6]
        if sh not in shape_info:t[5]="";continue
        orig,path,have=shape_info[sh]
        if have and all(x[3] is not None for x in st) and all(b[3]>=a[3] for a,b in zip(st,st[1:])) and orig[0][2]<=st[0][3]<=st[-1][3]<=orig[-1][2]:
            source_dist=[v[2] for v in orig]
            def translate(d):
                i=max(0,min(len(path)-2,bisect.bisect_right(source_dist,d)-1))
                a,b=source_dist[i:i+2];q=(d-a)/(b-a) if b>a else 0
                return path[i][2]+q*(path[i+1][2]-path[i][2])
            for x in st:x[3]=round(translate(x[3]),5)
            if st[-1][3]<=st[0][3]:t[5]="";continue
        else:
            k=(sh,tuple(v[0] for v in st))
            if k not in cache:
                idx=0; snapped=[]
                for si,_,_,_ in st:
                    p=stop_list[si]
                    def distance(j):
                        v=path[j];return (v[0]-p[1])**2+((v[1]-p[2])*math.cos(math.radians(p[1])))**2
                    idx=min(range(idx,len(path)),key=distance)
                    if distance(idx)>.0045**2:snapped=[];break
                    snapped.append(path[idx][2])
                cache[k]=snapped if len(snapped)==len(st) and snapped[-1]>snapped[0] else None
            if cache[k] is None:t[5]="";continue
            for x,d in zip(st,cache[k]):x[3]=d
        if sh not in shapes:
            step=max(1,len(path)//1800)
            shapes[sh]=path[::step]+([path[-1]] if (len(path)-1)%step else [])
    if not result:raise ValueError(f"{key}: no Milan-area trips")
    return {"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"key":key,"source":source,"dates":DATES,"starts":EPOCH,"stops":stop_list,"trips":result,"shapes":shapes}
def build(key,urls,source):
    for url in urls:
        try:
            print("Fetching",key,url,flush=True)
            with tempfile.TemporaryDirectory() as d:
                p=pathlib.Path(d)/"input.zip"
                with get(url) as f,p.open("wb") as w:
                    total=0
                    while chunk:=f.read(1024*1024):
                        total+=len(chunk)
                        if total>350_000_000:raise ValueError("feed exceeds limit")
                        w.write(chunk)
                actual_source=("BusOne (https://busone.app) + "+{"trenitalia":"Trenitalia","italo":"Italo / official NeTEx · OSM","flix":"FlixBus","star":"STAR Mobility"}.get(key,source)) if urllib.parse.urlparse(url).hostname=="proxy.busone.app" else ("Transitous + "+source if url.startswith(LIST) else source)
                with zipfile.ZipFile(p) as z:data=extract(z,key,actual_source)
                if key=="atm":
                    import milan_atm_geometry
                    index=milan_atm_geometry.download_index()
                    if index: milan_atm_geometry.supplement(data,index)
                if not any(DATES.index(TODAY.strftime("%Y%m%d")) in t[4] or any(DATES[i]>TODAY.strftime("%Y%m%d") for i in t[4]) for t in data["trips"]):raise ValueError("all service dates already expired")
                data["source_url"]=url
                OUT.mkdir(exist_ok=True)
                target=OUT/(key+".json.gz");temp=OUT/(key+".tmp.gz")
                with gzip.open(temp,"wt",encoding="utf8",compresslevel=6) as f:json.dump(data,f,ensure_ascii=False,separators=(",",":"))
                if temp.stat().st_size>40_000_000:temp.unlink();raise ValueError("fallback exceeds reasonable size")
                temp.replace(target)
                print(key,len(data["stops"]),len(data["trips"]),len(data["shapes"]),"stops/trips/shapes",flush=True)
                counts=collections.Counter(DATES[i] for t in data["trips"] for i in t[4])
                return {"trip_templates":len(data["trips"]), "last_service":max(counts,default=None), "endpoint_counts":{d:counts[d] for d in ("20270101","20270131","20270228","20270331") if d in DATES}}
        except Exception as e:print("Failed",key,type(e).__name__,str(e)[:250],flush=True)
    return None

# Direct official datasets and date-validated supplements.
TPL="https://www.agenziatpl.it/open-data/gtfs"
def tpl_links():
    # The provider changes its Nextcloud share URLs with timetable updates.
    with get(TPL) as r: html=r.read(3_000_000).decode("utf-8","replace")
    found={}
    for key,label in (("airpullman","AIRPULLMAN"),("movibus","MOVIBUS"),("star","STAR Mobility"),("stav","STAV"),("net","NET Nord Est Trasporti")):
        for match in re.finditer(re.escape(label),html,re.I):
            block=html[match.end():match.end()+1000]
            block=re.split(r"</(?:p|li|tr)>",block,maxsplit=1,flags=re.I)[0]
            m=re.search(r'href\s*=\s*["\']([^"\']*usbshare\.agenziatpl\.it[^"\']*)["\']',block,re.I)
            if m:
                from html import unescape
                u=unescape(m.group(1)).rstrip("/")
                if "/download" not in u:u+="/download"
                if urllib.parse.urlparse(u).hostname=="usbshare.agenziatpl.it":found[key]=u;break
    return found
FEEDS=[
("atm","ATM / AMAT / Comune di Milano · CC BY 4.0",["https://dati.comune.milano.it/gtfs.zip","https://dati.comune.milano.it/dataset/ae3f3db9-de61-45b7-94e7-9395c0e3ef53/resource/6251f156-4c74-4a0b-904e-01bcb701a686/download/gtfs.zip"]),
("trenord","Trenord / Regione Lombardia · CC BY 4.0 · Malpensa Express",["https://www.dati.lombardia.it/download/3z4k-mxz9/application/zip","https://www.dati.lombardia.it/download/3z4k-mxz9/application%2Fzip"]),
("trenitalia","Trenitalia / Regione Toscana · CC BY 4.0",["https://dati.toscana.it/dataset/8bb8f8fe-fe7d-41d0-90dc-49f2456180d1/resource/4f85393b-357d-443d-8378-65de4198505f/download/trenitalia.gtfs","http://www.sardegnamobilita.it/opendata/dati_trenitalia.zip"]),
("italo","Italo open NeTEx, GTFS conversion © Clément Desouche (deryclem) CC BY 4.0 · OSM",["https://raw.githubusercontent.com/deryclem/italo-gtfs/main/gtfs-italo.zip"]),
("airpullman","AirPullman / Agenzia TPL · CC BY 4.0",["https://usbshare.agenziatpl.it/index.php/s/dtBsk3WDE7NSFXb/download"]),
("movibus","Movibus / Agenzia TPL · CC BY 4.0",["https://usbshare.agenziatpl.it/index.php/s/jYyMt4YGDtdwfRp/download"]),
("star","STAR Mobility / Agenzia TPL · CC BY 4.0",["https://usbshare.agenziatpl.it/index.php/s/7PrFyAHRrqnxKFj/download/2024-02-14_PMT.zip"]),
("stav","STAV / Agenzia TPL · CC BY 4.0",["https://usbshare.agenziatpl.it/index.php/s/dBEqMy7skGYZawS/download"]),
("net","NET Nord Est Trasporti / Agenzia TPL · CC BY 4.0",["https://usbshare.agenziatpl.it/index.php/s/m7xRwZY5mG2wpfx/download"]),
("varesine","Autolinee Varesine / Castano Turismo",["http://www.ctpi.it/Google_Transit/google_transit.zip"]),
("flix","FlixBus public European GTFS",["https://gtfs.gis.flix.tech/gtfs_generic_eu.zip"])
]
# Each BusOne feed is a documented public personal-use source. Only observed
# providers will be used for live location; simulated rail providers supply delays.
BUSONE={"trenitalia":"trenitalia","italo":"italo","flix":"flixbus","star":"starmobility",
        "arriva":"arriva","autoguidovie":"autoguidovie","brescia":"brescia","asf":"asf",
        "piemonte":"piemonte","setapc":"seta-pc",
        "tep":"tep","atv":"atv","db":"deutschebahn","trentino":"trentino","sta":"sta"}
FEEDS += [
    ("arriva","Arriva Italia Lombardia",[]),
    ("autoguidovie","Autoguidovie Lombardia / Pavia",[]),
    ("brescia","Brescia Trasporti",[]),
    ("asf","ASF Autolinee Como",[]),
    ("piemonte","Regione Piemonte TPL BIP / regional operators",[]),
    ("setapc","SETA Piacenza",[]),
    ("blabla","BlaBlaCar Bus · Open Database License (ODbL) 1.0",["https://drive.google.com/uc?export=download&id=1VXd01yQl2Mb67C9bkrx0P8sqNIL532_o","https://bus-api.blablacar.com/gtfs.zip"]),
    ("sncf","SNCF Voyageurs · French national transport open data",["https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip"]),
    ("thello","Trenitalia France · Licence Ouverte",["https://thello.axelor.com/public/gtfs/gtfs.zip","https://transport-data-gouv-fr-resource-history-prod.cellar-c2.services.clever-cloud.com/81653/81653.20261222.182039.715042.zip","https://transport-data-gouv-fr-resource-history-prod.cellar-c2.services.clever-cloud.com/81653/81653.20261220.181121.492090.zip"]),
    ("swiss","Swiss public transport / SKI SBB CFF FFS · timetable 2027",["https://data.opentransportdata.swiss/en/dataset/timetable-2027-gtfs2020/permalink","https://data.opentransportdata.swiss/dataset/10155d9d-5625-43a4-988c-88a69b3874ac/resource/2804b0d3-76d4-4533-bee9-5d8259c5cafd/download/gtfs_fp2027_20261219.zip"]),
    ("tep","TEP Parma",[]),
    ("atv","ATV Verona / Lake Garda",[]),
    ("db","Deutsche Bahn international rail",[]),
    ("trentino","Trentino Trasporti",[]),
    ("sta","STA / Südtirolmobil",[]),
]
MIRROR={"atm":"ATM","trenord":"Trenord","airpullman":"AirPullman","movibus":"Movibus","net":"NET","star":"STAR","stav":"STAV","varesine":"Autolinee-Varesine"}
def mirrors():
    with get(LIST) as r: h=r.read(8_000_000).decode("utf-8","replace")
    p=Links();p.feed(h)
    out={}
    for href in p.href:
        url=urllib.parse.urljoin(LIST,href)
        if not url.startswith(LIST):continue
        name=urllib.parse.unquote(pathlib.PurePosixPath(urllib.parse.urlparse(url).path).name).lower()
        for key,label in MIRROR.items():
            stem=("it-Lombardia-"+label).lower()
            if name in (stem+".zip",stem+".gtfs.zip",stem+"-gtfs.zip"):out[key]=url
    return out
def swiss_urls():
    with get("https://data.opentransportdata.swiss/api/3/action/package_show?id=timetable-2027-gtfs2020") as r: data=json.load(r)
    resources=data.get("result",{}).get("resources",[])
    eligible=[]
    for x in resources:
        url=x.get("url","")
        m=re.search(r"gtfs_fp2027_(\d{8})\.zip",url,re.I)
        if m and urllib.parse.urlparse(url).hostname=="data.opentransportdata.swiss":eligible.append((m.group(1),url))
    return [u for _,u in sorted(eligible,reverse=True)[:2]]
def main():
    import concurrent.futures
    OUT.mkdir(exist_ok=True)
    try: dynamic=tpl_links()
    except Exception as e: print("TPL index unavailable",str(e));dynamic={}
    try: mirror=mirrors()
    except Exception as e: print("Transitous mirror index unavailable",str(e));mirror={}
    try: sw=swiss_urls()
    except Exception as e: print("Swiss index unavailable",str(e));sw=[]
    def one(feed):
        key,source,urls=feed
        preferred=["https://proxy.busone.app/"+BUSONE[key]+"/gtfs.zip"] if key in BUSONE else []
        if key=="swiss":preferred+=sw
        urls=list(dict.fromkeys(preferred+([dynamic[key]] if key in dynamic else [])+urls+([mirror[key]] if key in mirror else [])))
        coverage=build(key,urls,source)
        return {"key":key,"source":source,"status":"ok" if coverage else "unavailable","file":key+".json.gz","urls":urls,**(coverage or {})}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        result=list(pool.map(one,FEEDS))
    manifest={"checked":dt.datetime.now(dt.timezone.utc).isoformat(),"sources":result,"dates":DATES}
    temp=OUT/"manifest.tmp"
    temp.write_text(json.dumps(manifest,ensure_ascii=False,indent=2))
    temp.replace(OUT/"manifest.json")
    print("Successful feeds:",sum(x["status"]=="ok" for x in result),"/",len(result))
if __name__=="__main__":main()
