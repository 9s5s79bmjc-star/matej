import gzip
import csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, collections, re, tempfile
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit
OUT=pathlib.Path("andorra-data")
OUT.mkdir(exist_ok=True)
today=dt.datetime.now(ZoneInfo("Europe/Andorra")).date()
dates=[today+dt.timedelta(days=i) for i in range(-1,3)]
feeds=[("Andorra Bus","https://hoermalmeister.github.io/andorra_gtfs/andorra_gtfs.zip"),("SNCF","https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip"),("liO","https://app.mecatran.com/utw/ws/gtfsfeed/static/lio?apiKey=2b160d626f783808095373766f18714901325e45&type=gtfs_lio"),("Catalunya","https://analisi.transparenciacatalunya.cat/download/bca2-b4i3/application/zip"),("Renfe Cercanías","https://ssl.renfe.com/ftransit/Fichero_CER_FOMENTO/fomento_transit.zip"),("Renfe MD/LD","https://ssl.renfe.com/gtransit/Fichero_AV_LD/google_transit.zip"),("FGC","https://www.fgc.cat/google/google_transit.zip"),("ALSA","https://files.mobilitydatabase.org/mdb-2825/latest.zip"),("FlixBus","https://gtfs.gis.flix.tech/gtfs_generic_eu.zip"),("BlaBlaCar Bus","https://drive.google.com/uc?export=download&id=1VXd01yQl2Mb67C9bkrx0P8sqNIL532_o")]
def rows(z,n):
    name=next((x for x in z.namelist() if x.rsplit("/",1)[-1].lower()==n),None)
    if name is None:return
    with z.open(name) as f:
        reader=csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig"))
        if reader.fieldnames is not None:
            reader.fieldnames=[k.strip() for k in reader.fieldnames]
        for row in reader:
            yield {k:(v.strip() if isinstance(v,str) else v) for k,v in row.items() if k is not None}
def secs(t):
    try:
        h,m,s=map(int,t.split(":"));return h*3600+m*60+s
    except (ValueError,AttributeError):return None
def mode(t,agency,feed):
    try:t=int(t)
    except:return None
    if t in (4,1000,1200) or 1000<=t<1200 or 1200<=t<1300: return None
    if feed in ("ALSA","FlixBus","BlaBlaCar Bus") and (t==3 or 200<=t<300 or 700<=t<800):return "coach"
    if t in (5,6,7) or 1300<=t<1400:return None
    if t==1 or 400<=t<500:return None
    if t==0 or 900<=t<1000:return "tram"
    if t==2 or 100<=t<200:return "rail"
    if t==3 or t==11 or 200<=t<300 or 700<=t<800:return "coach" if 200<=t<300 or any(x in agency.lower() for x in ("andbus","directbus","alsa","flixbus","hife","blablacar")) else "bus"
    return None
def inside(p,feed):
    # Dense local networks remain focused on the Pyrenees; additional national
    # and European feeds include major gateways Barcelona, Lleida, Toulouse.
    if feed=="FGC":return 41.55<=p[0]<=42.45 and 0.35<=p[1]<=1.3
    if feed in ("Renfe Cercanías","Renfe MD/LD","ALSA","FlixBus","BlaBlaCar Bus"):
        return 41.1<=p[0]<=43.75 and 0.25<=p[1]<=3.25
    return 41.75<=p[0]<=43.35 and 0.65<=p[1]<=2.65
def canonical(agency,feed):
    a=agency.lower()
    for tokens,label in [(("renfe",),"renfe"),(("ferrocarrils","fgc"),"fgc"),(("alsina","alsa"),"alsa"),(("monbus","igualadina"),"monbus"),(("hife",),"hife"),(("andbus","novatel"),"andbus"),(("flix",),"flixbus"),(("blablacar",),"blablacar")]:
        if any(t in a for t in tokens):return label
    return a.strip() or feed.lower()
def coords_key(st,stops):
    return tuple((round(stops[s][1],3),round(stops[s][2],3),a,d) for s,a,d in st)
shards=collections.defaultdict(list);counts=collections.Counter();operator_counts=collections.Counter();errors=[];success=[];calendar_sources=[]
for feed,url in feeds:
    try:
        print("Downloading",feed,flush=True)
        with tempfile.TemporaryFile() as tmp:
            with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Andorra personal timetable map"}),timeout=120) as f:
                while chunk:=f.read(1024*1024):
                    tmp.write(chunk)
                    if tmp.tell()>250*1024*1024:raise ValueError("Feed exceeds 250 MiB limit")
            tmp.seek(0)
            with zipfile.ZipFile(tmp) as z:
                agencies={r.get("agency_id",""):r.get("agency_name","") for r in rows(z,"agency.txt")}
                routes={}
                for r in rows(z,"routes.txt"):
                    agency=agencies.get(r.get("agency_id"),"") or (next(iter(agencies.values()),"") if len(agencies)==1 else feed)
                    m=mode(r.get("route_type"),agency,feed)
                    if m:routes[r["route_id"]]=(r.get("route_short_name") or r.get("route_long_name") or r["route_id"],m,agency)
                stops={}
                local=set();near_hife=set()
                for r in rows(z,"stops.txt"):
                    try:p=[float(r["stop_lat"]),float(r["stop_lon"])]
                    except:continue
                    if not (35<=p[0]<=55 and -12<=p[1]<=12):continue
                    k=r["stop_id"];stops[k]=[r.get("stop_name",""),round(p[0],5),round(p[1],5)]
                    if inside(p,feed):local.add(k)
                    if 39.4<=p[0]<=43.35 and -1.05<=p[1]<=3.25:near_hife.add(k)
                cal={r["service_id"]:r for r in rows(z,"calendar.txt")}
                ex=collections.defaultdict(dict)
                for r in rows(z,"calendar_dates.txt"):ex[r["service_id"]][r["date"]]=r["exception_type"]
                def active(s,d):
                    ds=d.strftime("%Y%m%d");e=ex.get(s,{}).get(ds);c=cal.get(s,{})
                    return e=="1" or (e!="2" and c.get("start_date","")<=ds<=c.get("end_date","") and c.get(d.strftime("%A").lower())=="1")
                svc={s:[d for d in dates if active(s,d)] for s in set(cal)|set(ex)}
                trips={r["trip_id"]:(routes[r["route_id"]],svc[r["service_id"]],r.get("shape_id","")) for r in rows(z,"trips.txt") if r.get("route_id") in routes and svc.get(r.get("service_id"))}
                localtrips=set();calendar_touches=set()
                hife_trips={k for k,((name,m,agency),days,shape) in trips.items() if feed=="Catalunya" and canonical(agency,feed)=="hife"}
                for r in rows(z,"stop_times.txt"):
                    k=r["trip_id"];sid=r["stop_id"]
                    if sid in local:calendar_touches.add(k)
                    if k in trips and (sid in local or (k in hife_trips and sid in near_hife)):localtrips.add(k)
                seq=collections.defaultdict(list)
                for r in rows(z,"stop_times.txt"):
                    k=r["trip_id"]
                    if k not in localtrips or r["stop_id"] not in stops:continue
                    a,d=secs(r.get("arrival_time")),secs(r.get("departure_time"))
                    if a is None:a=d
                    if d is None:d=a
                    if a is None:continue
                    try:q=int(r["stop_sequence"])
                    except:continue
                    seq[k].append((q,r["stop_id"],a,d))
                shape_ids={trips[k][2] for k in seq if trips[k][2]}
                shapes=collections.defaultdict(list)
                for r in rows(z,"shapes.txt"):
                    sid=r.get("shape_id")
                    if sid not in shape_ids:continue
                    try:
                        q=int(r["shape_pt_sequence"]);lat=round(float(r["shape_pt_lat"]),5);lon=round(float(r["shape_pt_lon"]),5)
                        if not (-90<=lat<=90 and -180<=lon<=180):continue
                    except (ValueError,TypeError,KeyError):continue
                    shapes[sid].append((q,lat,lon))
                for sid,pts in list(shapes.items()):
                    coords=[]
                    for _,lat,lon in sorted(pts):
                        p=[lat,lon]
                        if not coords or p!=coords[-1]:coords.append(p)
                    if len(coords)>=2:shapes[sid]=coords
                    else:del shapes[sid]
                print(feed,"usable shapes",len(shapes),flush=True)
                usable=0
                for k,st in seq.items():
                    st.sort()
                    if len(st)<2:continue
                    (name,m,agency),days,shape=trips[k]
                    if st[-1][2]<st[0][3]:continue
                    # Include only chunks where a trip is near Andorra; retain full stops for detail.
                    windows=set()
                    for i,(_,sid,a,d) in enumerate(st):
                        if sid in local or (k in hife_trips and sid in near_hife):
                            lo=st[max(i-1,0)][3];hi=st[min(i+1,len(st)-1)][2]
                            if hi>=lo:windows.update(range(max(0,lo//10800),min(16,hi//10800)+1))
                    if not windows:continue
                    record=[name,m,agency,[[sid,a,d] for _,sid,a,d in st],shape if shape in shapes else ""]
                    for day in days:
                        for w in windows:
                            actual=day+dt.timedelta(days=w//8)
                            if actual<today or actual>today+dt.timedelta(days=2):continue
                            key=(actual.isoformat(),w%8)
                            shards[key].append((day.isoformat(),record,stops,feed,shapes))
                    counts[m]+=1;operator_counts[canonical(agency,feed)]+=1;usable+=1
                if not usable: raise ValueError('No active trips in regional extract')
                audit=calendar_audit(lambda n: rows(z,n),routes,today,calendar_touches)
                calendar_sources.append({"id":feed,"name":feed,"url":url,"status":"ok","source_calendar":audit})
                success.append(feed)
                print(feed,"done",len(seq),flush=True)
    except Exception as e:
        errors.append(feed+": "+str(e));print(errors[-1],flush=True)
if not success or not shards:raise SystemExit("No usable source")
files=[]
for (date,w),trips in shards.items():
    stations={};items=[];seen=set();geometries={}
    # Prefer dedicated sources for equivalent trips and actual geometry.
    preferred={"FGC":0,"Renfe Cercanías":0,"Renfe MD/LD":0,"ALSA":0,"FlixBus":0,"BlaBlaCar Bus":0}
    trips.sort(key=lambda t:(preferred.get(t[3],1),not bool(t[1][4])))
    for service,record,stops,feed,shapes in trips:
        n,m,agency,st,shape=record
        key=(service,"road" if m in ("bus","coach") else m,canonical(agency,feed),coords_key(st,stops))
        if key in seen:continue
        seen.add(key)
        for sid,a,d in st:stations[feed+":"+sid]=stops[sid]
        shape_key=feed+":"+shape if shape else ""
        if shape_key:geometries[shape_key]=shapes[shape]
        items.append([service,n,m,agency,[[feed+":"+sid,a,d] for sid,a,d in st],shape_key,feed])

    filename=f"{date}-{w}.json.gz"
    with gzip.open(OUT/filename,"wt",encoding="utf-8",compresslevel=5) as f:
        json.dump({"stops":stations,"trips":items,"shapes":geometries},f,ensure_ascii=False,separators=(",",":"))
    files.append(filename)
(OUT/"index.json").write_text(json.dumps({"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"sources":success,"calendar_sources":calendar_sources,"errors":errors,"counts":dict(counts),"operator_counts":dict(operator_counts),"files":files,"geometry_version":1,"licences":{"Andorra Bus":"Petr Novak, CC BY-NC-SA 4.0, https://github.com/hoermalmeister/andorra_gtfs","SNCF":"SNCF Voyageurs, ODbL 1.0, https://transport.data.gouv.fr/datasets/horaires-sncf","liO":"Région Occitanie, ODbL 1.0, https://transport.data.gouv.fr/datasets/reseau-lio-occitanie","Catalunya":"Generalitat de Catalunya, https://analisi.transparenciacatalunya.cat/ca/Transport/Xarxa-de-transport-per-carretera-parades-l-nies-i-/bca2-b4i3","Renfe Cercanías":"Renfe, CC BY 4.0, https://datos.gob.es/es/catalogo/ea0003337-horarios-de-cercanias","Renfe MD/LD":"Renfe, CC BY 4.0, https://datos.gob.es/es/catalogo/ea0003337-horarios-de-alta-velocidad-larga-distancia-y-media-distancia1","FGC":"Ferrocarrils de la Generalitat de Catalunya, https://administraciodigital.gencat.cat/ca/dades/dades-obertes/informacio-practica/llicencies/","ALSA":"Powered by MITRAMS, https://www.transportes.gob.es/ ; https://nap.transportes.gob.es/licencia-datos","FlixBus":"FlixBus France, ODbL 1.0, https://transport.data.gouv.fr/datasets/flixbus-horaires-theoriques-du-reseau-europeen-1","BlaBlaCar Bus":"BlaBlaCar Bus, ODbL 1.0, https://transport.data.gouv.fr/datasets/blablacar-bus-horaires-theoriques-et-temps-reel-du-reseau-europeen"}}),encoding="utf-8")
for pattern in ("????-??-??-?.json","????-??-??-?.json.gz"):
    for p in OUT.glob(pattern):
        if p.name not in files:p.unlink()
print(counts,errors,flush=True)
