import csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, gzip, collections, concurrent.futures, tempfile, shutil, math, os
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit
TZ=dt.timezone.utc
today=dt.datetime.now(TZ).date()
days=[today+dt.timedelta(days=i) for i in range(-2,3)]
start=int(dt.datetime.combine(today,dt.time(),TZ).timestamp())
end=start+172800
BASE=pathlib.Path('rumunsko-data')
CAT='https://github.com/public-transport/transitous/tree/main/feeds'
def get(url,limit=150_000_000):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'PublicTransitRadar/1.0'}),timeout=45) as r:
        raw=r.read(limit+1)
        if len(raw)>limit:raise ValueError('file too large')
        return raw
sources=json.loads("[{\"id\":\"ro-mdb-3236\",\"name\":\"Rumunské železnice — Informatică Feroviară a dopravci, převod Jonah Brüchert\",\"url\":\"https://jbb.ghsq.de/gtfs/ro-railway.gtfs.zip\",\"zone\":\"Europe/Bucharest\",\"license\":\"https://data.gov.ro/base/images/logoinst/OGL-ROU-1.0.pdf · Conține informații publice în baza Licenței pentru Guvernare Deschisă v1.0\",\"mdb\":\"mdb-3236\",\"direct\":true},{\"id\":\"ro-mdb-2143\",\"name\":\"Brasov\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-2143\",\"zone\":\"Europe/Bucharest\",\"license\":\"ODbL-1.0\",\"mdb\":\"mdb-2143\"},{\"id\":\"ro-mdb-2098\",\"name\":\"Bucuresti-Ilfov\",\"url\":\"https://gtfs.tpbi.ro/regional/BUCHAREST-REGION.zip\",\"zone\":\"Europe/Bucharest\",\"license\":\"CC0-1.0\",\"mdb\":\"mdb-2098\",\"direct\":true},{\"id\":\"ro-mdb-2121\",\"name\":\"Cluj-Napoca\",\"url\":\"https://external.gtfs.ro/cluj/CLUJ.zip\",\"zone\":\"Europe/Bucharest\",\"license\":\"CC-BY-SA-4.0\",\"mdb\":\"mdb-2121\",\"direct\":true},{\"id\":\"ro-mdb-1984\",\"name\":\"Consiliul-Judetean-Vrancea\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-1984\",\"zone\":\"Europe/Bucharest\",\"license\":\"CC0-1.0\",\"mdb\":\"mdb-1984\"},{\"id\":\"ro-mdb-2100\",\"name\":\"Constanta\",\"url\":\"https://external.gtfs.ro/constanta/CONSTANTA.zip\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-2100\",\"direct\":true},{\"id\":\"ro-mdb-2115\",\"name\":\"Craiova\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-2115\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-2115\"},{\"id\":\"ro-Galati-Transurb\",\"name\":\"Galati-Transurb\",\"url\":\"https://codeberg.org/rapiteanu/public-transport/releases/download/gtfs-transurb/gtfs-transurb.zip\",\"zone\":\"Europe/Bucharest\",\"license\":\"CC-BY-4.0 · https://codeberg.org/rapiteanu/public-transport/raw/branch/main/LICENSE · rapiteanu\",\"direct\":true},{\"id\":\"ro-Galati-Tegaltrans\",\"name\":\"Galati-Tegaltrans\",\"url\":\"https://codeberg.org/rapiteanu/public-transport/releases/download/gtfs-tegaltrans/gtfs-tegaltrans.zip\",\"zone\":\"Europe/Bucharest\",\"license\":\"CC-BY-4.0 · https://codeberg.org/rapiteanu/public-transport/raw/branch/main/LICENSE · rapiteanu\",\"direct\":true},{\"id\":\"ro-mdb-2116\",\"name\":\"Iași\",\"url\":\"https://external.gtfs.ro/iasi/IASI.zip\",\"zone\":\"Europe/Bucharest\",\"license\":\"CC-BY-SA-4.0\",\"mdb\":\"mdb-2116\",\"direct\":true},{\"id\":\"ro-mdb-2101\",\"name\":\"Oradea\",\"url\":\"https://external.gtfs.ro/oradea/ORADEA.zip\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-2101\",\"direct\":true},{\"id\":\"ro-mdb-2108\",\"name\":\"Ploiești\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-2108\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-2108\"},{\"id\":\"ro-mdb-2114\",\"name\":\"Sinaia\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-2114\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-2114\"},{\"id\":\"ro-mdb-2106\",\"name\":\"Transbus-Buzău\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-2106\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-2106\"},{\"id\":\"ro-mdb-2099\",\"name\":\"Tursib\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-2099\",\"zone\":\"Europe/Bucharest\",\"license\":\"CC-BY-SA-4.0\",\"mdb\":\"mdb-2099\"},{\"id\":\"ro-mdb-2107\",\"name\":\"Târgoviște\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-2107\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-2107\"},{\"id\":\"ro-mdb-2102\",\"name\":\"Zalău\",\"url\":\"https://external.gtfs.ro/zalau/ZALAU.zip\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-2102\",\"direct\":true},{\"id\":\"ro-mdb-2868\",\"name\":\"Timișoara\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-2868\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-2868\"},{\"id\":\"ro-mdb-3179\",\"name\":\"Consiliul-Județean-Buzău-Transport-județean\",\"url\":\"https://github.com/Andrei7506238/Buzau-Transit-Open-GTFS/releases/download/gtfs-latest/buzau-gtfs.zip\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3179\",\"direct\":true},{\"id\":\"ro-mdb-3599\",\"name\":\"Focșani – SC Transport Public SA\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3599\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3599\"},{\"id\":\"ro-mdb-3591\",\"name\":\"Transurban-Satu-Mare\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3591\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3591\"},{\"id\":\"ro-mdb-3592\",\"name\":\"Braicar-Brăila\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3592\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3592\"},{\"id\":\"ro-mdb-3593\",\"name\":\"Transurb-Dej\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3593\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3593\"},{\"id\":\"ro-mdb-3594\",\"name\":\"Transport-Public-Tulcea\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3594\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3594\"},{\"id\":\"ro-mdb-3595\",\"name\":\"Compania-de-Transport-Public-Arad\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3595\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3595\"},{\"id\":\"ro-mdb-3596\",\"name\":\"Ali-Trans-Com-Călărași\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3596\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3596\"},{\"id\":\"ro-mdb-3597\",\"name\":\"Transmixt-Bistrița-Exmitiani-Ani-Tour-Năsăud\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3597\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3597\"},{\"id\":\"ro-mdb-3598\",\"name\":\"Meditur-Mediaș\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3598\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3598\"},{\"id\":\"ro-mdb-3600\",\"name\":\"Transport-Urban-Reșița\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3600\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3600\"},{\"id\":\"ro-mdb-3601\",\"name\":\"Transport-Public-Local-Suceava\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3601\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3601\"},{\"id\":\"ro-mdb-3602\",\"name\":\"Transport-Urban-de-Călători-Râmnicu-Sărat\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3602\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3602\"},{\"id\":\"ro-mdb-3603\",\"name\":\"Urbana-Odorheiu-Secuiesc\",\"url\":\"https://mobilitydatabase.org/feeds/gtfs/mdb-3603\",\"zone\":\"Europe/Bucharest\",\"license\":\"Podmínky vydavatele (viz katalog)\",\"mdb\":\"mdb-3603\"},{\"id\":\"ro-flix\",\"name\":\"FlixBus / FlixTrain – rumunské spoje\",\"url\":\"https://gtfs.gis.flix.tech/gtfs_generic_eu.zip\",\"zone\":\"Europe/Bucharest\",\"license\":\"ODbL-1.0\",\"large\":true,\"direct\":true}]")
# Resolve current feed endpoints from the official Mobility Database CSV.
def resolve_catalog():
    try:
        table=list(csv.DictReader(io.StringIO(get('https://files.mobilitydatabase.org/feeds_v2.csv',50_000_000).decode('utf-8-sig'))))
        byid={r.get('id'):r for r in table if r.get('data_type')=='gtfs'}
        for s in sources:
            if not s.get('mdb'):continue
            r=byid.get(s['mdb'],{})
            if not r:continue
            if r.get('status') in ('deprecated','inactive','development','future'):
                if not s.get('direct'):s['unavailable']='Catalogue status: '+r['status']
                continue
            url=r.get('urls.latest') or r.get('latest') or r.get('latest_url') or r.get('urls.direct_download') or r.get('urls.direct_download_url') or r.get('direct_download_url')
            if url and url.startswith('https://'):
                s['catalog_url']=url
                if not s.get('direct'):s['url']=url
            lic=r.get('urls.license') or r.get('license_url') or r.get('urls.license_url')
            if lic and s['license'].startswith('Podmínky'):s['license']=lic
    except Exception as e:
        print('Catalogue unavailable:',str(e)[:160],flush=True)


from shapely.geometry import shape, Point, LineString
from shapely.ops import unary_union
from shapely.prepared import prep
from functools import lru_cache
geo=json.loads(get('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson'))
borders={code:prep(unary_union([shape(f['geometry']) for f in geo['features'] if f['properties'].get('ADM0_A3')==code]).buffer(0.001)) for code in ('ROU',)}
@lru_cache(maxsize=300000)
def country(lat,lon):
    pt=Point(lon,lat)
    return next((c for c,b in borders.items() if b.covers(pt)),'other')
def sec(s):
    try:
        h,m,z=map(int,s.split(':'))
        if h<0 or h>96 or not 0<=m<60 or not 0<=z<60:return None
        return h*3600+m*60+z
    except:return None
def mode(t):
    return 'tram' if t==0 or 900<=t<1000 else 'monorail' if t==12 or t==405 else 'metro' if t==1 or 400<=t<500 else 'rail' if t==2 or 100<=t<200 else 'trolley' if t==11 or 800<=t<900 else 'bus' if t==3 or 200<=t<300 or 700<=t<800 else None
def process(src):
    if src.get('unavailable'):raise ValueError(src['unavailable'])
    if src.get('mdb') and not src.get('direct') and not src.get('catalog_url'):raise ValueError('No verified feed endpoint in current catalogue')
    # Large nationwide train feeds must be downloaded to a temporary disk file.
    # CSV members are streamed, not extracted or loaded into RAM.
    if src.get('large'):
        archive=tempfile.TemporaryFile()
        with urllib.request.urlopen(urllib.request.Request(src['url'],headers={'User-Agent':'PublicTransitRadar/1.0'}),timeout=120) as response:
            size=0
            while True:
                block=response.read(1024*1024)
                if not block:break
                size+=len(block)
                if size>2_000_000_000:raise ValueError('rail archive exceeds disk safety limit')
                archive.write(block)
        archive.seek(0)
        z=zipfile.ZipFile(archive)
        if sum(f.file_size for f in z.infolist())>20_000_000_000:raise ValueError('rail expanded safety limit')
    else:
        try:
            payload=get(src['url'])
            z=zipfile.ZipFile(io.BytesIO(payload))
        except Exception:
            if not src.get('catalog_url') or src['catalog_url']==src['url']:raise
            src['url']=src['catalog_url']
            z=zipfile.ZipFile(io.BytesIO(get(src['url'])))
        if sum(f.file_size for f in z.infolist())>650_000_000:raise ValueError('expanded feed too large')
    def rows(name):
        p=next((x for x in z.namelist() if x.rsplit('/',1)[-1]==name+'.txt'),None)
        if p:
            with z.open(p) as f:yield from csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig',errors='replace',newline=''))
    stops={}
    for s in rows('stops'):
        try:
            lat,lon=float(s['stop_lat']),float(s['stop_lon'])
            if -90<=lat<=90 and -180<=lon<=180:stops[s['stop_id']]=[s.get('stop_name',''),round(lat,6),round(lon,6),s.get('platform_code','')]
        except (ValueError,TypeError,KeyError):pass
    # Prefer official English GTFS stop-name translations when supplied.
    by_name=collections.defaultdict(list)
    for sid,s in stops.items():by_name[s[0]].append(sid)
    for r in rows('translations'):
        if r.get('table_name')!='stops' or r.get('field_name')!='stop_name' or r.get('language','').lower().split('-')[0]!='en':continue
        name=r.get('translation','').strip()
        if not name:continue
        ids=[r['record_id']] if r.get('record_id') else by_name.get(r.get('field_value',''),[])
        for sid in ids:
            if sid in stops and len(stops[sid])==4:stops[sid].append(name)
    agency_rows=list(rows('agency'))
    agencies={a.get('agency_id',''):a.get('agency_name','') for a in agency_rows}
    try: tz=ZoneInfo(next((a.get('agency_timezone') for a in agency_rows if a.get('agency_timezone')),src['zone']))
    except: tz=ZoneInfo(src['zone'])
    attribution=[{k:v for k,v in a.items() if k in ('organization_name','attribution_url','attribution_email')} for a in rows('attributions')]
    src['attribution']=list({json.dumps(x,sort_keys=True):x for x in attribution}.values())
    routes={}
    for r in rows('routes'):
        try:m=mode(int(r['route_type']))
        except:continue
        if src['id'].startswith('de-') and src['id'] in ('de-fv','de-rv','de-nv') and 'flix' in agencies.get(r.get('agency_id',''),'').lower():continue
        if m:routes[r['route_id']]=[r.get('route_short_name') or r.get('route_long_name') or r['route_id'],r.get('route_long_name',''),agencies.get(r.get('agency_id',''),next(iter(agencies.values()),src['name'])),m]
    # Audit the licensed source calendar independently of the 48-hour map cache.
    # An audit failure cannot invalidate otherwise usable current trips.
    try:audit=calendar_audit(lambda n: rows(n.removesuffix('.txt')), set(routes), today)
    except Exception as e:
        audit=None
        print(src['id'],'calendar audit unavailable:',str(e)[:160],flush=True)
    dates=[d.strftime('%Y%m%d') for d in days]
    services={}
    for r in rows('calendar'):
        services[r['service_id']]=[r['start_date']<=d<=r['end_date'] and r[day.strftime('%A').lower()]=='1' for d,day in zip(dates,days)]
    for r in rows('calendar_dates'):
        if r['date'] in dates:services.setdefault(r['service_id'],[False]*len(days))[dates.index(r['date'])]=r['exception_type']=='1'
    trips={r['trip_id']:(r['route_id'],r.get('trip_headsign',''),r.get('trip_short_name',''),services[r['service_id']],r.get('shape_id','')) for r in rows('trips') if r['route_id'] in routes and any(services.get(r['service_id'],[]))}
    calls=collections.defaultdict(list)
    for r in rows('stop_times'):
        k,s=r['trip_id'],r['stop_id']
        if k not in trips or s not in stops:continue
        a,d=sec(r.get('arrival_time','')),sec(r.get('departure_time',''))
        if a is None:a=d
        if d is None:d=a
        if a is not None:
            try:calls[k].append([int(r['stop_sequence']),s,a,d])
            except:pass
    freq=collections.defaultdict(list)
    for r in rows('frequencies'):
        if r['trip_id'] in trips:
            a,b=sec(r['start_time']),sec(r['end_time'])
            try:step=int(r['headway_secs'])
            except:continue
            if a is not None and b is not None and step>0:freq[r['trip_id']].append((a,b,step,r.get('exact_times')=='1'))
    # Retain actual published shape geometry only; never synthesize straight stop connections.
    used={t[4] for t in trips.values() if t[4]}
    points=collections.defaultdict(list)
    for r in rows('shapes'):
        if r.get('shape_id') not in used:continue
        try:
            lat,lon=float(r['shape_pt_lat']),float(r['shape_pt_lon'])
            if -90<=lat<=90 and -180<=lon<=180:points[r['shape_id']].append((int(r['shape_pt_sequence']),round(lon,6),round(lat,6)))
        except (ValueError,TypeError,KeyError):pass
    shapes={}
    for sid,pp in points.items():
        try:
            if len(pp)<3:continue
            ln=LineString([(x,y) for _,x,y in sorted(pp)]).simplify(0.000035,preserve_topology=False)
            if len(ln.coords)>=3 and ln.length>0:shapes[sid]=ln
        except Exception:continue
    del points
    @lru_cache(maxsize=50000)
    def projections(sid,ids):
        ln=shapes.get(sid)
        if ln is None:return None
        distances=[]
        for sid2 in ids:
            s=stops[sid2];pt=Point(s[2],s[1])
            if ln.distance(pt)>0.0015:return None
            d=ln.project(pt)
            if distances and d+0.00001<distances[-1]:return None
            distances.append(round(d,7))
        return distances
    buckets=[[] for _ in range(48)]
    for k,(ri,head,short,mask,shapeid) in trips.items():
        seq=sorted(calls.get(k,[]))
        if len(seq)<2 or seq[-1][2]<seq[0][3]:continue
        countries={country(stops[s][1],stops[s][2]) for _,s,a,d in seq}
        if 'ROU' not in countries:continue
        cross='intl' if 'other' in countries or len(countries)>1 else ''
        dist=projections(shapeid,tuple(s for _,s,a,d in seq)) if shapeid else None
        if dist is None:shapeid=''
        first,last=seq[0][3],seq[-1][2]
        shifts=[(0,False)] if k not in freq else [(x-first,not exact) for a,b,step,exact in freq[k] for x in range(a,b,step) if b-a<=172800 and step>=30]
        for i,yes in enumerate(mask):
            if not yes:continue
            midnight=int(dt.datetime.combine(days[i],dt.time(),tz).timestamp())
            for shift,interval in shifts:
                begin,finish=midnight+first+shift,midnight+last+shift
                # Allow up to 30 minutes for live delays at the hour boundaries.
                lo=max(0,(begin-1800-start)//3600);hi=min(47,(finish+1800-start)//3600)
                if lo>hi:continue
                entry=[ri,head,short,k,dates[i],midnight+shift,interval,seq,cross,str(tz),shapeid,dist]
                for h in range(lo,hi+1):buckets[h].append(entry)
    result=[]
    for h,tt in enumerate(buckets):
        if not tt:continue
        ss=[];rr=[];sk={};rk={};out=[];gg=[];gk={}
        for ri,head,short,k,date,base,interval,seq,cross,zone,shapeid,dist in tt:
            if ri not in rk:rk[ri]=len(rr);rr.append(routes[ri])
            cc=[]
            for order,s,a,d in seq:
                if s not in sk:sk[s]=len(ss);ss.append(stops[s])
                cc.append([sk[s],a,d,order,s])
            gi=-1
            if shapeid:
                if shapeid not in gk:
                    gk[shapeid]=len(gg);gg.append([[round(y,6),round(x,6)] for x,y in shapes[shapeid].coords])
                gi=gk[shapeid]
            out.append([rk[ri],head,short,k,date,base,interval,cc,cross,zone,gi,dist])
        result.append((h,{'source':src['id'],'stops':ss,'routes':rr,'trips':out,'shapes':gg}))
    z.close()
    if src.get('large'):archive.close()
    return result,audit
def run():
    resolve_catalog()
    work=pathlib.Path(tempfile.mkdtemp(dir='.'))
    handles=[gzip.open(work/('%02d.jsonl.gz'%h),'wt',encoding='utf-8',compresslevel=5) for h in range(48)]
    ok=[];bad=[];no_current=[]
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            jobs={pool.submit(process,s):s for s in sources if not s.get('fallback')}
            for f in concurrent.futures.as_completed(jobs):
                s=jobs.pop(f)
                try:
                    data,audit=f.result()
                    audited=dict(s,source_calendar=audit) if audit is not None else s
                    if not data:
                        if audit is None:raise ValueError('no active land trips in date window')
                        no_current.append(dict(audited,status='no-materialized-trips',reason='No usable trips in current map window'));continue
                    for h,row in data:handles[h].write(json.dumps(row,ensure_ascii=False,separators=(',',':'))+'\n')
                    ok.append(audited);print(s['id'],'OK',flush=True)
                except Exception as e:bad.append({'id':s['id'],'name':s['name'],'error':str(e)[:160]});print(s['id'],str(e)[:120],flush=True)
        for s in sources:
            if not s.get('fallback'):continue
            if any(x['id']==s['fallback'] for x in ok):
                bad.append({'id':s['id'],'name':s['name'],'error':'Záloha není potřebná'});continue
            try:
                data,audit=process(s)
                audited=dict(s,source_calendar=audit) if audit is not None else s
                if not data:
                    if audit is None:raise ValueError('no active land trips in date window')
                    no_current.append(dict(audited,status='no-materialized-trips',reason='No usable trips in current map window'));continue
                for h,row in data:handles[h].write(json.dumps(row,ensure_ascii=False,separators=(',',':'))+'\n')
                ok.append(audited)
            except Exception as e:bad.append({'id':s['id'],'name':s['name'],'error':str(e)[:160]})
    finally:
        for h in handles:h.close()
    if not ok:raise RuntimeError('No valid feeds')
    # Stable date-based names; do not remove the last usable files until new data exist.
    BASE.mkdir(exist_ok=True)
    hours={}
    for h in range(48):
        key=dt.datetime.fromtimestamp(start+h*3600,TZ).strftime('%Y%m%d-%H')
        p=work/('%02d.jsonl.gz'%h)
        if p.stat().st_size>45_000_000:raise ValueError('Hour file exceeds limit')
        name=key+'.jsonl.gz';shutil.move(p,BASE/name);hours[key]=name
    manifest={'generated':dt.datetime.now(TZ).isoformat(),'hours':hours,'sources':ok,'failed':bad,'no_current':no_current,'total':len(sources),'catalog':CAT}
    (BASE/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    for p in BASE.glob('*.jsonl.gz'):
        if p.name not in hours.values():p.unlink()
    shutil.rmtree(work)
    print('Processed',len(ok),'of',len(sources),flush=True)
if __name__=='__main__':run()
