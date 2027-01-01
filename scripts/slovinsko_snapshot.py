import csv, io, json, zipfile, urllib.request, datetime, pathlib, collections
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit, write_calendar_index
BASE=pathlib.Path('slovinsko-data')
BASE.mkdir(exist_ok=True)
feeds=[
('ijpp','https://gitlab.com/api/v4/projects/derp-si%2Fgtfs-generators/packages/generic/IJPP/latest/ijpp_intl_gtfs.zip'),
('lpp','https://data.lpp.si/api/gtfs/feed.zip'),
('flix','https://gtfs.gis.flix.tech/gtfs_generic_eu.zip'),
('showmebus','https://showmebus.com/google-transit/gtfs.zip')]
today=datetime.datetime.now(ZoneInfo('Europe/Ljubljana')).date()
days=[today+datetime.timedelta(days=i) for i in range(-3,4)]
def seconds(s):
    try:
        h,m,z=map(int,s.split(':'));return h*3600+m*60+z
    except: return None
def process(key,url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'SloveniaTransitRadar/1.0'}),timeout=180) as r:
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
            t=int(r['route_type']);mode='rail' if t==2 or 100<=t<200 else 'bus' if t in (3,11) or 200<=t<300 or 700<=t<900 else 'other'
            routes[r['route_id']]=[r.get('route_short_name') or r.get('route_long_name') or r['route_id'],r.get('route_long_name',''),agency.get(r.get('agency_id',''),''),mode]
        dates=[d.strftime('%Y%m%d') for d in days]
        service={}
        for r in rows('calendar'):
            service[r['service_id']]=[int(r['start_date']<=d<=r['end_date'] and r[day.strftime('%A').lower()]=='1') for d,day in zip(dates,days)]
        for r in rows('calendar_dates'):
            if r['date'] in dates: service.setdefault(r['service_id'],[0]*len(days))[dates.index(r['date'])]=int(r['exception_type']=='1')
        trips={r['trip_id']:[r['route_id'],r.get('trip_headsign',''),r.get('trip_short_name',''),service[r['service_id']]] for r in rows('trips') if r['route_id'] in routes and any(service.get(r['service_id'],[]))}
        touched=None
        if key in ('flix','showmebus'):
            near={k for k,s in stops.items() if 45.4<=s[1]<=46.9 and 13.35<=s[2]<=16.65}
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
            seq=sorted(times.get(k,[]))
            if len(seq)<2 or seq[-1][2]<seq[0][3]:continue
            if t[0] not in rk:rk[t[0]]=len(rr);rr.append(routes[t[0]])
            calls=[]
            for order,s,a,d in seq:
                if s not in stopkeys:stopkeys[s]=len(ss);ss.append(stops[s])
                calls.append([stopkeys[s],a,d,order,s])
            tt.append([rk[t[0]],t[1],t[2],t[3],calls,freq.get(k,[]),k])
        if not tt:raise ValueError('No valid trips')
        data={'dates':dates,'zone':next((a.get('agency_timezone') for a in rows('agency') if a.get('agency_timezone')),'Europe/Ljubljana'),'stops':ss,'routes':rr,'trips':tt,'source':url}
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
    except Exception as e:print(key,str(e),flush=True)

write_calendar_index(BASE,refreshed)
