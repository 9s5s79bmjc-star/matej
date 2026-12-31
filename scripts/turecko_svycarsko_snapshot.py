import csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, gzip, collections, concurrent.futures, tempfile, shutil, math, os
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit
TZ=dt.timezone.utc
today=dt.datetime.now(TZ).date()
days=[today+dt.timedelta(days=i) for i in range(-2,3)]
start=int(dt.datetime.combine(today,dt.time(),TZ).timestamp())
end=start+172800
BASE=pathlib.Path('turecko-svycarsko-data')
CAT='https://github.com/public-transport/transitous/tree/main/feeds'
def get(url,limit=150_000_000):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'TurkeySwissTransitRadar/1.0'}),timeout=45) as r:
        raw=r.read(limit+1)
        if len(raw)>limit:raise ValueError('file too large')
        return raw
sources=json.loads("[{\"id\":\"ch-national\",\"name\":\"Švýcarsko – OpenTransportData 2027\",\"url\":\"https://data.opentransportdata.swiss/de/dataset/timetable-2027-gtfs2020/permalink\",\"license\":\"https://opentransportdata.swiss/en/terms-of-use/\",\"zone\":\"Europe/Zurich\"},{\"id\":\"tr-izmir-eshot\",\"name\":\"İzmir ESHOT – oficiální městský zdroj\",\"url\":\"https://www.eshot.gov.tr/gtfs/bus-eshot-gtfs.zip\",\"license\":\"İzmir Metropolitan Municipality Open Data License\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-izmir-metro\",\"name\":\"Türkiye – izmir-metro\",\"url\":\"https://www.izmirmetro.com.tr/gtfs/rail-metro-gtfs.zip\",\"license\":\"Veřejný GTFS; podmínky původního zdroje\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-izmir-tram\",\"name\":\"Türkiye – izmir-tram\",\"url\":\"https://www.tramizmir.com/gtfs/rail-tramizmir-gtfs.zip\",\"license\":\"Veřejný GTFS; podmínky původního zdroje\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-istanbul-iett\",\"name\":\"Türkiye – istanbul-iett\",\"url\":\"https://jbb.ghsq.de/gtfs/tr-istanbul.gtfs.zip\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-konya\",\"name\":\"Türkiye – konya\",\"url\":\"https://dl.dropbox.com/scl/fi/zhu6iewp6xd8u5kp85m28/konya.zip?rlkey=4ev61metqou3vduiy17u8xaee\",\"license\":\"Veřejný GTFS; podmínky původního zdroje\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-kocaeli\",\"name\":\"Türkiye – kocaeli\",\"url\":\"https://dl.dropboxusercontent.com/scl/fi/2x02vtnwmtfmloygeuc3y/kocaeli.zip?rlkey=jarn6ofb7gu5g9gdeopkcbw5k\",\"license\":\"Veřejný GTFS; podmínky původního zdroje\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-ankara\",\"name\":\"Türkiye – ankara\",\"url\":\"https://dl.dropboxusercontent.com/scl/fi/d7u3d00gd85w2qbzedze6/ankara.zip?rlkey=4x8oz2sby5vvqgf1iuaeit70l\",\"license\":\"Veřejný GTFS; podmínky původního zdroje\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-antalya\",\"name\":\"Türkiye – antalya\",\"url\":\"https://dl.dropboxusercontent.com/scl/fi/3wsws4ukgdi3uio68cvu4/antalya.zip?rlkey=nafdcydx4pvbuz908luhk6i9x\",\"license\":\"Veřejný GTFS; podmínky původního zdroje\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-gaziantep\",\"name\":\"Türkiye – gaziantep\",\"url\":\"https://acikveri.gaziantep.bel.tr/dataset/12d26c98-edc5-4be3-8988-c753764b84f4/resource/b3254aa0-359e-4b7c-87a3-d5d56ad27353/download/attached_gtfs.zip\",\"license\":\"Veřejný GTFS; podmínky původního zdroje\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-flixbus\",\"name\":\"FlixBus / Kamil Koç – Turkey\",\"url\":\"https://gtfs.gis.flix.tech/gtfs_generic_turkey.zip\",\"license\":\"ODbL-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-nigde\",\"name\":\"Türkiye – nigde\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/nigde.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-adana\",\"name\":\"Türkiye – adana\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/adana.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-burdur\",\"name\":\"Türkiye – burdur\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/burdur.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-canakkale\",\"name\":\"Türkiye – canakkale\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/canakkale.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-duzce\",\"name\":\"Türkiye – duzce\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/duzce.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-erzurum\",\"name\":\"Türkiye – erzurum\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/erzurum.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-kastamonu\",\"name\":\"Türkiye – kastamonu\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/kastamonu.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-kirklareli\",\"name\":\"Türkiye – kirklareli\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/kirklareli.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-luleburgaz\",\"name\":\"Türkiye – luleburgaz\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/luleburgaz.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-mardin\",\"name\":\"Türkiye – mardin\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/mardin.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-mugla\",\"name\":\"Türkiye – mugla\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/mugla.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-ordu\",\"name\":\"Türkiye – ordu\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/ordu.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-osmaniye\",\"name\":\"Türkiye – osmaniye\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/osmaniye.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-safranbolu\",\"name\":\"Türkiye – safranbolu\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/safranbolu.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-tokat\",\"name\":\"Türkiye – tokat\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/tokat.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-tcdd\",\"name\":\"TCDD – Yasin Karaaslan\",\"url\":\"https://github.com/yasinkaraaslan/tcdd-gtfs/raw/main/output/tcdd.zip\",\"license\":\"MIT\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"ch-flix\",\"name\":\"FlixBus / FlixTrain – spoje se zastávkou ve Švýcarsku\",\"url\":\"https://gtfs.gis.flix.tech/gtfs_generic_eu.zip\",\"license\":\"ODbL-1.0\",\"zone\":\"Europe/Zurich\"},{\"id\":\"tr-duguncubasi\",\"name\":\"Düğüncübaşı–Lüleburgaz (24 Nolu Kooperatif)\",\"url\":\"https://raw.githubusercontent.com/duguncubasihaber/duguncubasi-gtfs/main/google_transit.zip\",\"license\":\"Veřejný GTFS; podmínky vydavatele\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-izban\",\"name\":\"İZBAN – příměstská železnice İzmir\",\"url\":\"https://www.izban.com.tr/gtfs/rail-izban-gtfs.zip\",\"license\":\"İzmir Metropolitan Municipality Open Data License\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-civril\",\"name\":\"Türkiye – Çivril (komunitní GTFS)\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/civril.zip\",\"license\":\"CC0-1.0; podmínky původního zdroje, mezilehlé časy odvozeny\",\"zone\":\"Europe/Istanbul\"},{\"id\":\"tr-eregli\",\"name\":\"Türkiye – Ereğli (komunitní GTFS)\",\"url\":\"https://github.com/Egezenn/kk-gtfs/raw/main/data/eregli.zip\",\"license\":\"CC0-1.0; podmínky původního zdroje, mezilehlé časy odvozeny\",\"zone\":\"Europe/Istanbul\"}]")
sources.append({'id':'cz-rail','name':'České železniční jízdní řády – přeshraniční spoje (JrUtil / CIS JŘ)','url':'https://data.jr.ggu.cz/results/latest/CZPTT_GTFS.zip','license':'CC0-1.0','zone':'Europe/Prague'})
sources.append({'id':'tr-izban-api','name':'İZBAN – oficiální API, přímé vlaky Tepeköy–Selçuk','url':'https://openapi.izmir.bel.tr/api/izban/istasyonlar','license':'İzmir Metropolitan Municipality Open Data License','zone':'Europe/Istanbul','note':'Denní plánované časy z API, nikoli GPS. Pouze ověřitelné přímé spoje.'})
sources.append(json.loads("{\"id\":\"ch-blablabus\",\"name\":\"BlaBlaCar Bus – evropská síť, spoje se zastávkou ve Švýcarsku\",\"url\":\"https://www.data.gouv.fr/api/1/datasets/r/fd54f81f-4389-4e73-be75-491133d011c3\",\"license\":\"ODbL-1.0; BlaBlaCar Bus\",\"zone\":\"Europe/Zurich\"}"))
sources.append(json.loads("{\"id\":\"ch-cz-coach\",\"name\":\"CIS JŘ / Oběhy – mezinárodní autobusy RegioJet, Student Agency a další české linky do Švýcarska\",\"url\":\"https://motis.obehy.cz/get-feeds/cz-jdf-filtered-gtfs.zip\",\"license\":\"CIS JŘ / Oběhy, CC0-1.0\",\"zone\":\"Europe/Prague\",\"large\":true,\"coach_filter\":true}"))
# Additional Turkish maritime and rail sources: valid service calendar required.
sources.extend([
    {'id':'tr-izdeniz','name':'İZDENİZ – trajekty İzmir','url':'https://www.izdeniz.com.tr/gtfs/ship-izdeniz-gtfs.zip','license':'İzmir Metropolitan Municipality Open Data License','zone':'Europe/Istanbul'},
    {'id':'tr-rayatlas','name':'Ray Atlas – Türkiye Demiryollar (komunitní GTFS)','url':'https://ttezer.github.io/tr-railways/gtfs/latest.zip','license':'Podmínky vydavatele a původních zdrojů','zone':'Europe/Istanbul'}
])
from shapely.geometry import shape, Point, LineString
from shapely.ops import unary_union
from shapely.prepared import prep
from functools import lru_cache
geo=json.loads(get('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson'))
borders={code:prep(unary_union([shape(f['geometry']) for f in geo['features'] if f['properties'].get('ADM0_A3')==code]).buffer(0.001)) for code in ('CHE','TUR')}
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
def izban_api(src):
    # The official OD service supplies no trip identifier and may include journeys
    # with transfers. Restrict to the known direct four-station shuttle.
    api='https://openapi.izmir.bel.tr/api/izban/'
    def read(endpoint):
        data=json.loads(get(api+endpoint,2_000_000))
        if isinstance(data,dict):
            data=data.get('SeferSaatleri',data.get('Istasyonlar'))
        if not isinstance(data,list):raise ValueError('IZBAN API: unexpected response')
        return data
    stations={}
    for s in read('istasyonlar'):
        k=int(s['IstasyonId']);lat=float(s['Enlem']);lon=float(s['Boylam'])
        if 37<lat<40 and 26<lon<29:stations[k]=[str(s['IstasyonAdi']),lat,lon,'']
    chain=[45,47,50,48]
    if not all(k in stations for k in chain):raise ValueError('IZBAN API: shuttle stations absent')
    tz=ZoneInfo('Europe/Istanbul')
    localday=dt.datetime.now(tz).date()
    midnight=int(dt.datetime.combine(localday,dt.time(),tz).timestamp())
    def clock(value):
        import re
        m=re.fullmatch(r'(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?',str(value))
        if not m:return None
        h,mn,s=map(int,(m[1],m[2],m[3] or 0))
        return h*3600+mn*60+s if h<24 and mn<60 and s<60 else None
    def times(a,b):
        result=collections.defaultdict(set)
        for v in read('sefersaatleri/%s/%s'%(a,b)):
            if str(v.get('HareketIstasyonId'))!=str(a) or str(v.get('VarisIstasyonId'))!=str(b):continue
            dep,arr=clock(v.get('HareketSaati')),clock(v.get('VarisSaati'))
            if dep is None or arr is None:continue
            if arr<dep:arr+=86400
            if 0<arr-dep<=2700:result[dep].add(arr)
        return result
    ss=[stations[k] for k in chain];idx={k:i for i,k in enumerate(chain)}
    rr=[];buckets=[[] for _ in range(48)]
    for route in [chain,chain[::-1]]:
        a,b=route[0],route[-1];rr.append(['İZBAN',stations[a][0]+' – '+stations[b][0],'İZBAN','rail']);ri=len(rr)-1
        tables=[times(a,k) for k in route[1:]]
        for dep,arrs in tables[-1].items():
            options=[t.get(dep,set()) for t in tables]
            if any(len(x)!=1 for x in options):continue
            clocktimes=[dep]+[next(iter(x)) for x in options]
            if not all(x<y for x,y in zip(clocktimes,clocktimes[1:])):continue
            if clocktimes[-1]-dep<600:continue
            calls=[[idx[k],t,t,i+1,str(k)] for i,(k,t) in enumerate(zip(route,clocktimes))]
            # Only the day fetched; no assumed recurring service calendar.
            trip=[ri,stations[b][0],'','izban-api-%s-%s-%s'%(a,b,dep),localday.strftime('%Y%m%d'),midnight,False,calls,'',str(tz),-1,None]
            lo=max(0,(midnight+dep-start)//3600);hi=min(47,(midnight+clocktimes[-1]-start)//3600)
            for h in range(lo,hi+1):buckets[h].append(trip)
    if not any(buckets):raise ValueError('IZBAN API: no uniquely matched direct shuttle times')
    return [(h,{'source':src['id'],'stops':ss,'routes':rr,'trips':tt,'shapes':[]}) for h,tt in enumerate(buckets) if tt]

def process(src):
    if src['id']=='tr-izban-api':return izban_api(src),None
    # Large nationwide train feeds must be downloaded to a temporary disk file.
    # CSV members are streamed, not extracted or loaded into RAM.
    if src['id'] in ('ch-national','ch-flix') or src.get('large'):
        archive=tempfile.TemporaryFile()
        with urllib.request.urlopen(urllib.request.Request(src['url'],headers={'User-Agent':'TurkeySwissTransitRadar/1.0'}),timeout=120) as response:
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
        try:
            route_type=int(r['route_type'])
            m='ferry' if src['id'].startswith('tr-') and (route_type==4 or 1000<=route_type<1100 or 1200<=route_type<1300) else mode(route_type)
        except:continue
        if m:
            agency=agencies.get(r.get('agency_id',''),next(iter(agencies.values()),src['name']))
            label=r.get('route_short_name') or r.get('route_long_name') or r['route_id']
            if src.get('coach_filter'):
                import re
                # Avoid duplicates already ingested from the primary Swiss and Flix/BlaBla feeds.
                if m!='bus' or re.search(r'flixbus|flixtrain|blablacar|bla.?bla.?bus',agency+' '+label,re.I):continue
            if src['id']=='ch-blablabus' and m!='bus':continue
            routes[r['route_id']]=[label,r.get('route_long_name',''),agency,m]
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
    if src.get('coach_filter'):
        swiss_stops={sid for sid,s in stops.items() if 45.7<=s[1]<=47.9 and 5.8<=s[2]<=10.7 and country(s[1],s[2])=='CHE'}
        relevant={r['trip_id'] for r in rows('stop_times') if r['stop_id'] in swiss_stops and r['trip_id'] in trips}
        trips={k:t for k,t in trips.items() if k in relevant}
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
    bus_coverage=collections.defaultdict(set)
    for k,(ri,head,short,mask,shapeid) in trips.items():
        seq=sorted(calls.get(k,[]))
        if len(seq)<2 or seq[-1][2]<seq[0][3]:continue
        countries={country(stops[s][1],stops[s][2]) for _,s,a,d in seq}
        if not countries.intersection(('CHE','TUR')):continue
        if src['id'].startswith('ch-') and 'CHE' not in countries:continue
        if src.get('coach_filter') and 'other' not in countries:continue
        if src['id']=='tr-izban' and routes[ri][3]!='rail':continue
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
                if src['id'].startswith('ch-') and routes[ri][3] in ('bus','trolley'):
                    bus_coverage[routes[ri][2]].add(ri)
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
    if src['id'].startswith('ch-'):
        src['bus_coverage']={a:len(rr) for a,rr in sorted(bus_coverage.items())}
    z.close()
    if src['id'] in ('ch-national','ch-flix') or src.get('large'):archive.close()
    return result,audit
def run():
    work=pathlib.Path(tempfile.mkdtemp(dir='.'))
    handles=[gzip.open(work/('%02d.jsonl.gz'%h),'wt',encoding='utf-8',compresslevel=5) for h in range(48)]
    coach_handles=[gzip.open(work/('coach-%02d.jsonl.gz'%h),'wt',encoding='utf-8',compresslevel=5) for h in range(48)]
    coach_sources={'ch-flix','ch-blablabus','ch-cz-coach'}
    ok=[];bad=[];no_current=[]
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            jobs={pool.submit(process,s):s for s in sources}
            for f in concurrent.futures.as_completed(jobs):
                s=jobs.pop(f)
                try:
                    data,audit=f.result()
                    audited=dict(s,source_calendar=audit) if audit is not None else s
                    if not data:
                        if audit is None:raise ValueError('no active land trips in date window')
                        no_current.append(dict(audited,status='no-materialized-trips',reason='No usable trips in current map window'));continue
                    for h,row in data:
                        if s['id'] in coach_sources:
                            line=json.dumps(row,ensure_ascii=False,separators=(',',':'))+'\n'
                            coach_handles[h].write(line)
                            handles[h].write(line)
                        else:
                            handles[h].write(json.dumps(row,ensure_ascii=False,separators=(',',':'))+'\n')
                    ok.append(audited);print(s['id'],'OK',flush=True)
                except Exception as e:bad.append({'id':s['id'],'name':s['name'],'error':str(e)[:160]});print(s['id'],str(e)[:120],flush=True)
    finally:
        for h in handles+coach_handles:h.close()
    if not ok:raise RuntimeError('No valid feeds')
    # Stable date-based names; do not remove the last usable files until new data exist.
    BASE.mkdir(exist_ok=True)
    hours={};coach_hours={}
    coach_dir=BASE/'coaches';coach_dir.mkdir(exist_ok=True)
    for h in range(48):
        key=dt.datetime.fromtimestamp(start+h*3600,TZ).strftime('%Y%m%d-%H')
        p=work/('%02d.jsonl.gz'%h)
        if p.stat().st_size>45_000_000:raise ValueError('Hour file exceeds limit')
        name=key+'.jsonl.gz';shutil.move(p,BASE/name);hours[key]=name
        shutil.move(work/('coach-%02d.jsonl.gz'%h),coach_dir/name);coach_hours[key]='coaches/'+name
    manifest={'generated':dt.datetime.now(TZ).isoformat(),'hours':hours,'coachHours':coach_hours,'sources':ok,'failed':bad,'no_current':no_current,'total':len(sources),'catalog':CAT}
    (BASE/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    for p in BASE.glob('*.jsonl.gz'):
        if p.name not in hours.values():p.unlink()
    for p in coach_dir.glob('*.jsonl.gz'):
        if 'coaches/'+p.name not in coach_hours.values():p.unlink()
    shutil.rmtree(work)
    print('Processed',len(ok),'of',len(sources),flush=True)
if __name__=='__main__':run()
