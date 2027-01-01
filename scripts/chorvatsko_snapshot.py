import csv, io, json, zipfile, urllib.request, datetime, pathlib, collections
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit, write_calendar_index
BASE=pathlib.Path('chorvatsko-data')
BASE.mkdir(exist_ok=True)
feeds=[["feed0","https://www.hzpp.hr/GTFS_files.zip"],["feed1","https://www.zet.hr/gtfs-scheduled/latest"],["feed2","https://gitlab.com/api/v4/projects/vekejsn%2Fgtfs-generators/packages/generic/split-gtfs/latest/split_gtfs.zip"],["feed3","https://gitlab.com/api/v4/projects/vekejsn%2Fgtfs-generators/packages/generic/libertas-gtfs/latest/libertas_gtfs.zip"],["feed4","https://gitlab.com/api/v4/projects/vekejsn%2Fgtfs-generators/packages/generic/rijeka-gtfs/latest/autotrolej_gtfs.zip"],["feed5","https://hoermalmeister.github.io/gtfs-rehost/slavonski_brod/slavonski_brod.zip"],["feed6","https://gitlab.com/api/v4/projects/vekejsn%2Fgtfs-generators/packages/generic/karlovac-gtfs/latest/karlovac_gtfs.zip"],["feed7","https://hoermalmeister.github.io/gtfs-rehost/opatija/opatija.zip"],["feed8","https://gitlab.com/api/v4/projects/vekejsn%2Fgtfs-generators/packages/generic/sisak-gtfs/latest/ap_sisak_gtfs.zip"],["feed9","https://gitlab.com/api/v4/projects/vekejsn%2Fgtfs-generators/packages/generic/zadar-gtfs/latest/zadar_gtfs.zip"],["feed10","https://hoermalmeister.github.io/gtfs-rehost/sveta_nedelja/sveta_nedelja.zip"],["feed11","https://www.gradski-parking.hr/upload/stranice/2022/08/2022-08-30/89/gtfs.zip"],["feed12","https://jbb.ghsq.de/gtfs/hr-osijekgpp.gtfs.zip"],["feed13","https://gitlab.com/api/v4/projects/vekejsn%2Fgtfs-generators/packages/generic/pula-gtfs/latest/pulapromet_gtfs.zip"],["feed14","https://gtfs.gis.flix.tech/gtfs_generic_eu.zip"],["feed15","https://jbb.ghsq.de/gtfs/hr-jl.gtfs.zip"],["feed16","https://hoermalmeister.github.io/gtfs-rehost/rapska_plovidba/rapska_plovidba.zip"],["feed17","https://www.tp-line.hr/gtfs/tp-line-gtfs.zip"]]
# Boundary source: geoBoundaries gbOpen HRV ADM0 (see provider metadata for licence).
from shapely.geometry import shape, Point
from shapely.ops import unary_union
from shapely.prepared import prep
from functools import lru_cache
boundary=None
try:
    meta=json.load(urllib.request.urlopen('https://www.geoboundaries.org/api/current/gbOpen/HRV/ADM0/',timeout=40))
    geo=json.load(urllib.request.urlopen(meta['gjDownloadURL'],timeout=60))
    boundary=prep(unary_union([shape(f['geometry']) for f in geo['features']]).buffer(0.001))
except Exception as e:
    print('Primary border unavailable:',e,flush=True)
    try:
        # Natural Earth public domain country boundaries, 1:10m.
        url='https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson'
        req=urllib.request.Request(url,headers={'User-Agent':'CroatiaTransitRadar/1.0'})
        geo=json.load(urllib.request.urlopen(req,timeout=90))
        parts=[shape(f['geometry']) for f in geo['features'] if f['properties'].get('ADM0_A3')=='HRV' or f['properties'].get('ISO_A3')=='HRV']
        if not parts: raise ValueError('HRV geometry absent')
        boundary=prep(unary_union(parts).buffer(0.001))
        print('Natural Earth HRV boundary loaded',flush=True)
    except Exception as e2: print('Border fallback unavailable:',e2,flush=True)
@lru_cache(maxsize=200000)
def in_hr(lat,lon):
    if not (42.30<=lat<=46.65 and 13.35<=lon<=19.55): return False
    return boundary.covers(Point(lon,lat)) if boundary is not None else None
today=datetime.datetime.now(ZoneInfo('Europe/Zagreb')).date()
days=[today+datetime.timedelta(days=i) for i in range(-3,4)]
def seconds(s):
    try:
        h,m,z=map(int,s.split(':'));return h*3600+m*60+z
    except: return None
def process(key,url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'CroatiaTransitRadar/1.0'}),timeout=180) as r:
        raw=r.read()
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        def rows(n):
            f=next((x for x in z.namelist() if x.rsplit('/',1)[-1]==n+'.txt'),None)
            if f:
                with z.open(f) as a:
                    yield from csv.DictReader(io.TextIOWrapper(a,encoding='utf-8-sig',newline=''))
        stops={}
        for s in rows('stops'):
            try: stops[s['stop_id']]=[s.get('stop_name',''),float(s['stop_lat']),float(s['stop_lon']),s.get('platform_code','')]
            except (ValueError,TypeError): pass
        agency={a.get('agency_id',''):a.get('agency_name','') for a in rows('agency')}
        routes={}
        for r in rows('routes'):
            t=int(r['route_type']);mode='rail' if t==2 or 100<=t<200 else 'bus' if t in (3,11) or 200<=t<300 or 700<=t<900 else 'tram' if t==0 or 900<=t<1000 else 'ferry' if t==4 or 1000<=t<1100 or t==1200 else 'other'
            routes[r['route_id']]=[r.get('route_short_name') or r.get('route_long_name') or r['route_id'],r.get('route_long_name',''),agency.get(r.get('agency_id',''),''),mode]
        dates=[d.strftime('%Y%m%d') for d in days]
        service={}
        for r in rows('calendar'):
            service[r['service_id']]=[int(r['start_date']<=d<=r['end_date'] and r[day.strftime('%A').lower()]=='1') for d,day in zip(dates,days)]
        for r in rows('calendar_dates'):
            if r['date'] in dates: service.setdefault(r['service_id'],[0]*len(days))[dates.index(r['date'])]=int(r['exception_type']=='1')
        trips={r['trip_id']:[r['route_id'],r.get('trip_headsign',''),r.get('trip_short_name',''),service[r['service_id']]] for r in rows('trips') if r['route_id'] in routes and any(service.get(r['service_id'],[]))}
        touched=None
        if key=='feed14':
            if boundary is None: raise ValueError('Country boundary unavailable; refusing unfiltered European trips')
            near={k for k,s in stops.items() if in_hr(s[1],s[2]) is True}
            touched={r['trip_id'] for r in rows('stop_times') if r['stop_id'] in near}
            trips={k:v for k,v in trips.items() if k in touched}
        times=collections.defaultdict(list)
        for r in rows('stop_times'):
            k=r['trip_id'];s=r['stop_id']
            if k not in trips or s not in stops:continue
            a=seconds(r.get('arrival_time',''));d=seconds(r.get('departure_time',''))
            if a is None:a=d
            if d is None:d=a
            if a is not None:times[k].append([int(r['stop_sequence']),s,a,d])
        freq=collections.defaultdict(list)
        for r in rows('frequencies'):
            if r['trip_id'] in trips:
                a=seconds(r['start_time']);b=seconds(r['end_time']);step=int(r['headway_secs'])
                if a is not None and b is not None and step>0:freq[r['trip_id']].append([a,b,step,r.get('exact_times')=='1'])
        stopkeys={}; ss=[]; rk={};rr=[]; tt=[]
        for k,t in trips.items():
            if routes[t[0]][3] not in ('rail','bus','tram','ferry'):continue
            seq=sorted(times.get(k,[]))
            if len(seq)<2 or seq[-1][2]<seq[0][3]:continue
            if t[0] not in rk:rk[t[0]]=len(rr);rr.append(routes[t[0]])
            calls=[]
            for order,s,a,d in seq:
                if s not in stopkeys:stopkeys[s]=len(ss);ss.append(stops[s])
                calls.append([stopkeys[s],a,d,order,s])
            flags={in_hr(stops[s][1],stops[s][2]) for _,s,a,d in seq}
            intl=bool(key in ('feed0','feed14','feed15') and True in flags and False in flags)
            if key=='feed15' and routes[t[0]][0]=='310': intl=False
            tt.append([rk[t[0]],t[1],t[2],t[3],calls,freq.get(k,[]),k,intl])
        if not tt:raise ValueError('No valid trips')
        data={'dates':dates,'zone':next((a.get('agency_timezone') for a in rows('agency') if a.get('agency_timezone')),'Europe/Zagreb'),'stops':ss,'routes':rr,'trips':tt,'source':url}
        target=BASE/(key+'.json');tmp=target.with_suffix('.tmp')
        tmp.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
        if tmp.stat().st_size>95_000_000:tmp.unlink();raise ValueError('snapshot too large')
        tmp.replace(target)
        audit=calendar_audit(lambda n: rows(n.removesuffix('.txt')), {k for k,v in routes.items() if v[3] in ('rail','bus','tram','ferry')},today,touched)
        side=BASE/(key+'-calendar.json');temp=side.with_suffix('.tmp')
        temp.write_text(json.dumps({'generated':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sources':[{'id':key,'url':url,'status':'ok','source_calendar':audit}]},separators=(',',':')),encoding='utf-8');temp.replace(side)
        print(key,len(tt),target.stat().st_size,flush=True)
refreshed=set()
for key,url in feeds:
    try:process(key,url);refreshed.add(key)
    except Exception as e:
        print(key,str(e),flush=True)
        if key=='feed15':
            try:process(key,'https://b2b.promet-info.hr/dc/b2b.gtfs.jl');refreshed.add(key)
            except Exception as e2:print(key,'fallback',str(e2),flush=True)

write_calendar_index(BASE,refreshed)
