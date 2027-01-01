import csv, io, json, zipfile, urllib.request, datetime, collections, pathlib, re, concurrent.futures, tempfile, shutil, os
from urllib.parse import urlparse
from bisect import bisect_left, bisect_right
from zoneinfo import ZoneInfo
root=pathlib.Path('spain-data');root.mkdir(exist_ok=True)
now=datetime.datetime.now(datetime.timezone.utc)
today=now.astimezone(ZoneInfo('Europe/Madrid')).date()
# Rolling 93-day horizon; never end before 31 March 2027. Source calendars still control every trip.
horizon=max(today+datetime.timedelta(days=93),datetime.date(2027,3,31))
days=[today+datetime.timedelta(days=i) for i in range(-1,(horizon-today).days+1)]
date_keys=[d.strftime('%Y%m%d') for d in days]
date_index={key:i for i,key in enumerate(date_keys)}
week_names=['monday','tuesday','wednesday','thursday','friday','saturday','sunday']
weekday_masks=[sum(1<<i for i,d in enumerate(days) if d.weekday()==w) for w in range(7)]
def mask_value(mask):
    return int(mask,0) if isinstance(mask,str) else mask
def wire_mask(mask):
    # JSON numbers and JavaScript bitwise operations cannot preserve a >32-bit mask.
    return mask if mask<(1<<31) else hex(mask)
def fetch(u,limit):
    with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'Spain public transport timetable importer/1.0'}),timeout=35) as r:
        b=r.read(limit+1)
        if len(b)>limit:raise ValueError('download size limit')
        return b
def get(r,*keys):
    for k in keys:
        for alt in (k,k.replace('.','_')):
            if r.get(alt):return r[alt].strip()
    return ''
def write(p,x):
    p.write_text(json.dumps(x,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
def secs(t):
    try:
        h,m,s=map(int,t.split(':'));return h*3600+m*60+s
    except:return None
def mode(t):
    try:n=int(t)
    except:return None
    if n==0 or 900<=n<1000:return 'tram'
    if n==1 or 400<=n<500:return 'metro'
    if n in (5,6,7) or 1300<=n<1500:return 'cable'
    if n==2 or 100<=n<200 or 300<=n<400:return 'rail'
    if n==4 or 1000<=n<1100 or 1200<=n<1300:return 'ferry'
    if n==11 or n==800:return 'trolley'
    if n==3 or 200<=n<300 or 700<=n<800:return 'bus'
    return None
catalog=list(csv.DictReader(io.StringIO(fetch('https://files.mobilitydatabase.org/feeds_v2.csv',30000000).decode('utf-8-sig'))))
feeds=[];seen=set()
for r in catalog:
    country=get(r,'location.country_code','country_code')
    if 'ES' not in re.split(r'[|,; ]+',country.upper()) or get(r,'data_type')!='gtfs':continue
    status=get(r,'status')
    if status in ('deprecated','inactive','development','future'):continue
    fid=get(r,'id');provider=get(r,'provider');name=get(r,'name') or provider
    if not re.fullmatch(r'[A-Za-z0-9_-]+',fid) or fid in seen:continue
    seen.add(fid)
    if 'unauto' in (provider+' '+name).lower():continue # separately integrated, avoid duplicate
    url=get(r,'urls.latest','latest','latest_dataset_url')
    if not url:
        for k,v in r.items():
            if v and 'latest' in k.lower() and urlparse(v).hostname in ('files.mobilitydatabase.org','storage.googleapis.com'):
                url=v;break
    if not url and fid.startswith('mdb-'):url='https://files.mobilitydatabase.org/'+fid+'/latest.zip'
    if urlparse(url).hostname not in ('files.mobilitydatabase.org','storage.googleapis.com'):continue
    feeds.append({'id':fid,'name':name,'provider':provider,'url':url,'license':get(r,'urls.license','license_url'),'region':get(r,'location.subdivision_name','subdivision_name'),'city':get(r,'location.municipality','municipality')})
def priority(f):
    n=(f['name']+' '+f['provider']+' '+f['region']).lower()
    return (0 if re.search(r'alsa|renfe|madrid|barcelona|valencia|sevilla|mallorca|tenerife|gran canaria|flixbus|catalu|bilbao|málaga|malaga|iryo|ouigo',n) else 1,f['id'])
# Add long-distance sources that are missing from the country catalog.
# Public source URLs, not booking inventory.
extra=[
 ('es-renfe-ld','Renfe AVE / Alvia / Avant / Media y Larga Distancia','https://ssl.renfe.com/gtransit/Fichero_AV_LD/google_transit.zip','https://data.renfe.com/'),
 ('es-ouigo','OUIGO España','https://gtfs-source-feeds.transit.land/es-nap-1766.zip','https://nap.transportes.gob.es/licencia-datos'),
 ('es-flixbus','FlixBus Europe – services touching Spain','https://gtfs.gis.flix.tech/gtfs_generic_eu.zip','https://transport.data.gouv.fr/datasets/flixbus-horaires-theoriques-du-reseau-europeen-1'),
 ('es-metro-madrid','Metro de Madrid / CRTM','https://gtfs-source-feeds.transit.land/es-nap-1134.zip','https://nap.transportes.gob.es/licencia-datos'),
 ('mdb-1135','Bizkaibus Bilbao – Diputación Foral de Bizkaia','https://baliabideak.bizkaia.eus/Bizkaibus/GTFS/Bizkaibus.zip','CC BY 4.0 · Data source: www.opendatabizkaia.eus'),
]
for fid,name,url,license in extra:
    if fid not in seen:feeds.append({'id':fid,'name':name,'provider':name,'url':url,'license':license,'region':'Spain','city':''})
feeds.sort(key=priority)
ALTERNATES={
 # Current official producer ZIPs, not the expired regional mirrors.
 'mdb-1135':['https://baliabideak.bizkaia.eus/Bizkaibus/GTFS/Bizkaibus.zip'],
 'mdb-3052':['https://cms.metrobilbao.eus/es/get/open_data/horarios/es'],
 # Official regional GTFS index: https://opendata.euskadi.eus/transport/moveuskadi/data-index-gtfs.json
 'mdb-2725':['https://opendata.euskadi.eus/transport/moveuskadi/oiartzun/gtfs_xorrola_oiartzun.zip'],
 'mdb-2728':['https://opendata.euskadi.eus/transport/moveuskadi/zarauzko_hiribusa/gtfs_zarauzko_hiribusa.zip'],
 'mdb-2733':['https://opendata.euskadi.eus/transport/moveuskadi/arrasate/gtfs_arrasate.zip'],
 'mdb-2734':['https://opendata.euskadi.eus/transport/moveuskadi/hernaniko_hiribusa/gtfs_hernaniko_hiribusa.zip'],
 'mdb-2735':['https://opendata.euskadi.eus/transport/moveuskadi/eibar/gtfs_udalbus_eibar.zip'],
 'mdb-2758':['https://opendata.euskadi.eus/transport/moveuskadi/lurraldebus/tolosa/gtfs_tolosa.zip'],
 'mdb-2759':['https://opendata.euskadi.eus/transport/moveuskadi/errenteria/gtfs_errenteriako_urbanoa.zip'],
 'mdb-2788':['https://opendata.euskadi.eus/transport/moveuskadi/kbus/gtfs_kbus.zip'],
 'mdb-2791':['https://opendata.euskadi.eus/transport/moveuskadi/lejoan_busa/gtfs_lejoan_busa.zip'],
 'mdb-2793':['https://opendata.euskadi.eus/transport/moveuskadi/erandio_busa/gtfs_erandio_busa.zip'],
 'mdb-2799':['https://opendata.euskadi.eus/transport/moveuskadi/bermibusa/gtfs_bermibusa.zip'],
 'es-metro-madrid':['https://crtm.maps.arcgis.com/sharing/rest/content/items/5c7f2951962540d69ffe8f640d94c246/data','https://files.mobilitydatabase.org/mdb-794/latest.zip','https://gtfs-source-feeds.transit.land/es-nap-1134.zip'],
 'es-renfe-ld':['https://gtfs-source-feeds.transit.land/es-nap-1098.zip'],
 'es-flixbus':['https://transport.beta.gouv.fr/resources/11681/download'],
 'mdb-2825':['https://gtfs-source-feeds.transit.land/es-nap-1133.zip'],
 'mdb-2653':['https://ssl.renfe.com/ftransit/Fichero_CER_FOMENTO/fomento_transit.zip'],
 'mdb-3455':['https://api.arroyobus.net/riobus-4d55e050cef1/gtfs.zip'],
 'mdb-2779':['https://gtfs-source-feeds.transit.land/es-nap-2160.zip'],
 'mdb-3081':['https://api.sparelabs.com/v1/gtfs/generate/organization/78112279-c065-4987-be69-bc18ab604142'],
 'mdb-2795':['https://gtfs-source-feeds.transit.land/es-nap-2071.zip'],
 'mdb-2807':['https://gtfs-source-feeds.transit.land/es-nap-1913.zip','https://gtfs-source-feeds.transit.land/es-nap-2554.zip'],
 'mdb-2785':['https://gtfs-source-feeds.transit.land/es-nap-1766.zip'],
}
# Official NAP sources. Use the documented ApiKey header only when the repository owner
# has configured a key. Never publish credentials or forward them on redirects.
NAP_API_KEY=os.environ.get('SPAIN_NAP_API_KEY','').strip()
NAP_FALLBACK_IDS={
 # Exact source IDs from Mobility Database's current official-direct-download catalog.
 'mdb-2725':('1232',),
 'mdb-2728':('1237',),
 'mdb-2733':('1198',),
 'mdb-2734':('1230',),
 'mdb-2735':('1200',),
 'mdb-2758':('2067',),
 'mdb-2759':('1234',),
 'mdb-2763':('1363',),
 'mdb-2764':('1576',),
 'mdb-2772':('1170',),
 'mdb-2774':('1169',),
 'mdb-2777':('1694',),
 'mdb-2778':('2074',),
 'mdb-2779':('1171',),
 'mdb-2782':('1495',),
 'mdb-2786':('2073',),
 'mdb-2787':('2070',),
 'mdb-2788':('2068',),
 'mdb-2791':('2061',),
 'mdb-2793':('2066',),
 'mdb-2797':('1273',),
 'mdb-2799':('2063',),
 'mdb-2806':('1969',),
 'mdb-2818':('1174',),
 'mdb-2829':('1167',),
 'es-metro-madrid':('1134',),
 'es-ouigo':('1766',),
 'mdb-2785':('1766',),
 'mdb-2795':('2071',),
 'mdb-2807':('1913','2554'),
 'mdb-2814':('1527',),
}
RT_TRIPS={'es-renfe-ld','mdb-2653','mdb-2720','es-ouigo','es-flixbus','tdg-82386','mdb-2212','mdb-2400','mdb-3508','mdb-3052','mdb-2681','mdb-2713','mdb-892','mdb-2682','mdb-797','mdb-2715','mdb-2732','mdb-2731','mdb-2736','mdb-2776'}
def convert(f):
    # Spool large archives to disk instead of keeping the compressed archive in RAM.
    with tempfile.TemporaryFile() as tmp:
        req=urllib.request.Request(f['url'],headers={'User-Agent':'Spain public transport timetable importer/1.0'})
        if NAP_API_KEY and urlparse(f['url']).scheme=='https' and urlparse(f['url']).netloc=='nap.transportes.gob.es':
            req.add_unredirected_header('ApiKey',NAP_API_KEY)
        with urllib.request.urlopen(req,timeout=90) as r:
            total=0
            while True:
                chunk=r.read(1024*1024)
                if not chunk:break
                total+=len(chunk)
                if total>250000000:raise ValueError('download exceeds 250 MB')
                tmp.write(chunk)
        tmp.seek(0)
        with zipfile.ZipFile(tmp) as z:return convert_zip(f,z)
def convert_zip(f,z):
    if sum(x.file_size for x in z.infolist() if x.filename.rsplit('/',1)[-1] in ('agency.txt','routes.txt','stops.txt','trips.txt','stop_times.txt','calendar.txt','calendar_dates.txt'))>1800000000:raise ValueError('required tables exceed 1.8 GB')
    names={x.rsplit('/',1)[-1]:x for x in z.namelist() if not x.endswith('/')}
    def rows(n):
        if n not in names:return iter(())
        f=io.TextIOWrapper(z.open(names[n]),encoding='utf-8-sig',errors='replace',newline='')
        first=f.readline()
        if not first:return iter(())
        delim=';' if first.count(';')>first.count(',') else ','
        headers=[x.strip().strip('\ufeff').lower() for x in next(csv.reader([first],delimiter=delim))]
        if n.startswith('calendar'):print('Calendar headers',n,headers,flush=True)
        return ({k:(v.strip() if isinstance(v,str) else v) for k,v in row.items()} for row in csv.DictReader(f,fieldnames=headers,delimiter=delim))
    agencies=list(rows('agency.txt'));tz=next((x.get('agency_timezone') for x in agencies if x.get('agency_timezone')), 'Europe/Madrid')
    if tz not in ('Europe/Madrid','Atlantic/Canary','Africa/Ceuta','Europe/Paris','Europe/Lisbon'):tz='Europe/Madrid'
    masks=collections.defaultdict(int)
    for r in rows('calendar.txt'):
        a=(r.get('start_date') or '').strip().replace('-','');b=(r.get('end_date') or '').strip().replace('-','')
        if not re.fullmatch(r'\d{8}',a) or not re.fullmatch(r'\d{8}',b) or a>b:continue
        lo=bisect_left(date_keys,a);hi=bisect_right(date_keys,b)
        if lo>=hi:continue
        week=0
        for w,name in enumerate(week_names):
            if (r.get(name) or '').strip()=='1':week|=weekday_masks[w]
        masks[r['service_id'].strip()]|=week&((1<<hi)-(1<<lo))
    for r in rows('calendar_dates.txt'):
        i=date_index.get((r.get('date') or '').strip().replace('-',''))
        if i is None:continue
        if (r.get('exception_type') or '').strip()=='1':masks[r['service_id'].strip()]|=1<<i
        elif (r.get('exception_type') or '').strip()=='2':masks[r['service_id'].strip()] &= ~(1<<i)
    if not any(masks.values()):raise ValueError('no valid calendar for '+days[0].isoformat()+' to '+days[-1].isoformat())
    an={a.get('agency_id',''):a.get('agency_name','') for a in agencies}
    rr={};routes=[]
    for r in rows('routes.txt'):
        m=mode(r.get('route_type'))
        if not m:continue
        operator=an.get(r.get('agency_id','')) or (agencies[0].get('agency_name','') if agencies else f['provider'])
        # Aragón-wide fallback is accepted only for the Albarracín/T10 operator.
        if f['id']=='mdb-2807' and ('2554' in f['url']) and not re.search(r'albarrac[ií]n|serran[ií]a de albarrac|\bT10\b',operator,re.I):continue
        if f['id']=='es-metro-madrid' and m!='metro':continue
        if f['id']=='mdb-2814' and m!='ferry':continue
        rr[r['route_id']]=len(routes);routes.append([r.get('route_short_name') or r['route_id'],r.get('route_long_name',''),m,operator])
    # Retain foreign stops of Spain-touching international journeys. For the
    # pan-European feed first identify trips with at least one Iberian stop.
    international=f['id'] in ('es-flixbus','es-renfe-ld','tdg-82386')
    ss={};stops=[];local_stops=set()
    for s in rows('stops.txt'):
        try:lat,lon=float(s['stop_lat']),float(s['stop_lon'])
        except:continue
        local=27<=lat<=44.8 and -19<=lon<=5
        if not local and not (international and 20<=lat<=72 and -30<=lon<=45):continue
        ss[s['stop_id']]=len(stops)
        if local:local_stops.add(len(stops))
        stops.append([s.get('stop_name',''),round(lat,5),round(lon,5),s.get('platform_code',''),s['stop_id']])
    trips={}
    for t in rows('trips.txt'):
        mask=masks[t['service_id'].strip()]
        if mask and t['route_id'] in rr:trips[t['trip_id']]=[rr[t['route_id']],mask,t.get('trip_headsign',''),[]]
    for s in rows('stop_times.txt'):
        t=trips.get(s['trip_id'])
        if not t or s['stop_id'] not in ss:continue
        a,b=secs(s.get('arrival_time','')),secs(s.get('departure_time',''))
        if a is None:a=b
        if b is None:b=a
        if a is None or b is None:continue
        t[3].append([int(s['stop_sequence']),ss[s['stop_id']],a,b])
    # Deduplicate identical stop and relative time patterns; retain dated departures.
    patterns=[];pidx={};departures=[];dedup=set()
    for tripid,(r,mask,head,seq) in trips.items():
        if len(seq)<2 or (international and not any(s[1] in local_stops for s in seq)):continue
        seq.sort();start=seq[0][2]
        rel=tuple((s[1],s[2]-start,s[3]-start) for s in seq)
        if any(s[1]>s[2] for s in rel) or any(rel[i][1]<rel[i-1][2] for i in range(1,len(rel))):continue
        key=(r,head,rel)
        if key not in pidx:pidx[key]=len(patterns);patterns.append([r,head,rel])
        dep=(pidx[key],start,mask)
        if dep not in dedup:dedup.add(dep);departures.append((*dep,tripid) if f['id'] in RT_TRIPS else dep)
    if not departures or not stops:raise ValueError('no current scheduled services; stops='+str(len(stops))+' routes='+str(len(routes))+' trips='+str(len(trips))+' with times='+str(sum(bool(t[3]) for t in trips.values())))
    if international:
        used=sorted({s[0] for p in patterns for s in p[2]})
        remap={s:i for i,s in enumerate(used)}
        stops=[stops[s] for s in used]
        patterns=[[r,head,[(remap[s],a,b) for s,a,b in seq]] for r,head,seq in patterns]
    # Coverage is based on actual imported departures, not the requested horizon.
    active_mask=0
    for dep in departures:active_mask|=dep[2]
    active_dates=[d.isoformat() for i,d in enumerate(days) if active_mask&(1<<i)]
    if not active_dates:raise ValueError('no active imported departures')
    departures=[(dep[0],dep[1],wire_mask(dep[2]),*dep[3:]) for dep in departures]
    data={'dates':[d.isoformat() for d in days],'tz':tz,'stops':stops,'routes':routes,'patterns':patterns,'departures':departures}
    blob=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode()
    if len(blob)>35000000:raise ValueError('feed output exceeds 35 MB')
    bounds=[min(s[1] for s in stops),min(s[2] for s in stops),max(s[1] for s in stops),max(s[2] for s in stops)]
    return blob,dict(f,bounds=bounds,stops=len(stops),routes=len(routes),trips=len(departures),active_from=active_dates[0],active_through=active_dates[-1],active_days=len(active_dates),active_dates=active_dates,bytes=len(blob),hasTripIds=f['id'] in RT_TRIPS,status='ok')
def task(f):
    try:
        if 'AECFA' in f['provider']:raise ValueError('air transport excluded from ground transport radar')
        errors=[]
        # Prefer dedicated government data when credentials are available, otherwise
        # try the public mirrors; all sources still require valid dated calendars.
        nap_urls=['https://nap.transportes.gob.es/api/Fichero/download/'+i for i in NAP_FALLBACK_IDS.get(f['id'],())] if NAP_API_KEY else []
        urls=nap_urls+ALTERNATES.get(f['id'],[])+[f['url']]
        # A ZIP may be readable yet cover only yesterday or the next few days.
        # Compare actual converted calendars of the interchangeable sources before
        # giving up. Never add or extend dates that are absent from the source.
        best=None
        cutoff=(today+datetime.timedelta(days=7)).isoformat()
        def coverage(result):
            meta=result[1]
            return (meta['active_through'],meta['active_days'],meta['trips'])
        for url in list(dict.fromkeys(urls)):
            try:
                item=dict(f,url=url)
                if urlparse(url).hostname=='opendata.euskadi.eus':
                    item.update(license='https://opendata.euskadi.eus/general/-/informacion-legal-opendata/',
                                attribution='Moveuskadi – Eusko Jaurlaritza / Gobierno Vasco',
                                source_catalog='https://opendata.euskadi.eus/transport/moveuskadi/data-index-gtfs.json')
                if f['id']=='mdb-1135' and urlparse(url).hostname=='baliabideak.bizkaia.eus':
                    item.update(license='CC BY 4.0 · Data source: www.opendatabizkaia.eus', attribution='Diputación Foral de Bizkaia', source_catalog='https://www.opendatabizkaia.eus/es/catalogo/bizkaibus')
                if f['id']=='mdb-3052' and urlparse(url).hostname=='cms.metrobilbao.eus':
                    item.update(license='https://nap.transportes.gob.es/licencia-datos', attribution='Metro Bilbao', source_catalog='https://www.metrobilbao.eus/es/open-data/dataset/horarios')
                result=convert(item)
                if best is None or coverage(result)>coverage(best):
                    best=result
                if best[1]['active_through']>cutoff:
                    return f,best,None
            except Exception as e:
                errors.append(str(e));print(f['id'],url,str(e),flush=True)
        if best is not None:
            return f,best,None
        if f['id'] in NAP_FALLBACK_IDS and not NAP_API_KEY:errors.append('official NAP API key not configured')
        raise ValueError(' / '.join(errors))
    except Exception as e:return f,None,str(e)[:160]
index=[];total=0
# Reuse successful feeds during retries on the same calendar days.
try:old=json.loads((root/'index.json').read_text())
except Exception:old={}
# Retry expiring sources even on the same calendar day. A short cooldown prevents
# the core/full stages of a single run from downloading the same feed twice.
def refresh_due(item):
    if (item.get('active_through') or '')>(today+datetime.timedelta(days=7)).isoformat():
        return False
    try:
        last=datetime.datetime.fromisoformat(item.get('last_checked_at',''))
        if last.tzinfo is not None and datetime.timedelta(0)<=now-last<datetime.timedelta(minutes=20):
            return False
    except (ValueError,TypeError):
        pass
    return True
keep={x['id']:x for x in old.get('feeds',[]) if x.get('status')=='ok' and not refresh_due(x) and (x['id']!='mdb-3052' or urlparse(x.get('url','')).hostname=='cms.metrobilbao.eus') and (x['id']!='mdb-1135' or urlparse(x.get('url','')).hostname=='baliabideak.bizkaia.eus') and (x['id'] not in RT_TRIPS or x.get('hasTripIds')) and x.get('cache_dates',old.get('dates'))==[d.isoformat() for d in days] and (root/(x['id']+'.json')).exists()}
old_by_id={x['id']:x for x in old.get('feeds',[]) if x.get('status')=='ok'}
for f in feeds:
    if f['id'] in keep:
        index.append(keep[f['id']]);total+=keep[f['id']]['bytes']
retry=[f for f in feeds if f['id'] not in keep]
print('Preserving',len(keep),'feeds; retrying',len(retry),flush=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    for f,result,error in pool.map(task,retry):
        if error:
            previous=old_by_id.get(f['id'])
            previous_dates=previous.get('cache_dates',old.get('dates',[])) if previous else []
            if previous and today.isoformat() in previous_dates and previous.get('active_through','')>=today.isoformat() and (root/(f['id']+'.json')).exists() and total+previous['bytes']<=160000000:
                index.append(dict(previous,cache_dates=previous_dates,refresh_error=error,last_checked_at=now.isoformat()));total+=previous['bytes'];print(f['id'],'retaining still-valid timetable:',error,flush=True);continue
            index.append(dict(f,status='unavailable',reason=error));print(f['id'],error,flush=True);continue
        blob,item=result
        if total+len(blob)>160000000:
            index.append(dict(f,status='unavailable',reason='total storage limit'));continue
        total+=len(blob);(root/(f['id']+'.json')).write_bytes(blob);item['cache_dates']=[d.isoformat() for d in days];item['last_checked_at']=now.isoformat();index.append(item)
        print(f['id'],item['name'],item['trips'],flush=True)
ok=[x for x in index if x['status']=='ok']
if not ok:raise RuntimeError('No verified feed imported')
# Verify whether individual operators are already present in regional combined datasets.
targets={'es-ouigo':r'ouigo','es-metro-madrid':r'metro de madrid','mdb-2795':r'ancebus','mdb-2779':r'autocorb','mdb-3081':r'reus transport|transport.*reus','mdb-2807':r'albarrac[ií]n|serran[ií]a de albarrac','mdb-2785':r'ouigo','mdb-2765':r'iberconsa|\baisa\b','mdb-2814':r'bale[aàá]ria'}
for f in index:
    if f.get('status')!='ok' and f['id'] in targets:
        matches=[]
        for item in ok:
            p=root/(item['id']+'.json')
            data=json.loads(p.read_text())
            routeids={i for i,r in enumerate(data['routes']) if re.search(targets[f['id']],r[3],re.I)}
            if f['id']=='es-metro-madrid':routeids={i for i in routeids if data['routes'][i][2]=='metro'}
            if f['id']=='mdb-2765':
                # AISA elsewhere does not establish Ciudad Real urban coverage.
                routeids={i for i in routeids if re.search(r'ciudad real|seseña|sesena',data['routes'][i][1],re.I)}
            if not routeids:continue
            pids={i for i,patt in enumerate(data['patterns']) if patt[0] in routeids}
            todaybit=1<<data['dates'].index(days[1].isoformat()) if days[1].isoformat() in data['dates'] else 0
            active=[dep for dep in data['departures'] if dep[0] in pids and mask_value(dep[2])&todaybit]
            if active:matches.append({'id':item['id'],'today':len(active),'operators':sorted({data['routes'][i][3] for i in routeids})})
        if matches:
            f['covered_by']=matches
            print('COVERED ELSEWHERE',f['id'],matches,flush=True)
write(root/'index.json',{'updated':now.isoformat(),'feeds':index,'dates':[d.isoformat() for d in days],'requested_through':horizon.isoformat(),'source':'Mobility Database / original publishers; Spanish NAP Powered by MITRAMS'})
for p in root.glob('*.json'):
    if p.name!='index.json' and p.stem not in {x['id'] for x in ok}:p.unlink()
print('Imported',len(ok),'of',len(index),'feeds; bytes',total)
