import csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, gzip, collections, concurrent.futures, tempfile, shutil, math, os
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit
TZ=dt.timezone.utc
today=dt.datetime.now(TZ).date()
days=[today+dt.timedelta(days=i) for i in range(-2,3)]
start=int(dt.datetime.combine(today,dt.time(),TZ).timestamp())
end=start+172800
BASE=pathlib.Path('slovensko-data')
CAT='https://github.com/public-transport/transitous/tree/main/feeds'
def get(url,limit=150_000_000):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'PublicTransitRadar/1.0'}),timeout=45) as r:
        raw=r.read(limit+1)
        if len(raw)>limit:raise ValueError('file too large')
        return raw
sources=json.loads("[{\"id\":\"sk-zsr\",\"name\":\"ŽSR – osobní železniční doprava\",\"url\":\"https://data.slovensko.sk/datasety/ebeeedf1-aca2-451a-bdc0-35d536714888\",\"zone\":\"Europe/Bratislava\",\"license\":\"CC-BY-1.0\",\"zsk\":true,\"large\":true},{\"id\":\"sk-bratislava\",\"name\":\"Bratislava\",\"url\":\"https://www.arcgis.com/sharing/rest/content/items/aba12fd2cbac4843bc7406151bc66106/data\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-dpmp\",\"name\":\"dpmp\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/dpmp.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-idsbk-regional-buses\",\"name\":\"idsbk-regional-buses\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/ids-bk_regional.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-a-express\",\"name\":\"A-Express\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/a-express-sro.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-arriva-liorbus\",\"name\":\"ARRIVA-Liorbus\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/arriva-liorbus-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-arriva-michalovce\",\"name\":\"ARRIVA-Michalovce\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/arriva-michalovce-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-arriva-nitra\",\"name\":\"ARRIVA-Nitra\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/arriva-nitra-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-arriva-nove-zamky\",\"name\":\"ARRIVA-Nove-zamky\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/arriva-nove-zamky-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-arriva-trnava\",\"name\":\"ARRIVA-Trnava\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/arriva-trnava-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-daka\",\"name\":\"DAKA\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/cestovna-kancelaria-daka.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-regiojet\",\"name\":\"Regiojet\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/regiojet-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-sad-dunajska-streda\",\"name\":\"SAD-Dunajska-streda\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/sad-dunajska-streda-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-sad-humenne\",\"name\":\"SAD-Humenne\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/sad-humenne-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-sad-lucenec\",\"name\":\"SAD-Lucenec\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/sad-lucenec-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-sad-poprad\",\"name\":\"SAD-Poprad\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/sad-poprad-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-sad-presov\",\"name\":\"SAD-Presov\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/sad-presov-sk.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-sad-prievidza\",\"name\":\"SAD-Prievidza\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/sad-prievidza-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-sad-trencin\",\"name\":\"SAD-Trencin\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/sad-trencin-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-sad-zilina\",\"name\":\"SAD-Zilina\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/sad-zilina-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-sad-zvolen\",\"name\":\"SAD-Zvolen\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/sad-zvolen-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-slovak-lines-express\",\"name\":\"Slovak-Lines-Express\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/slovak-lines-express-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj; podmínky vydavatele\"},{\"id\":\"sk-detska-zeleznica-kosice\",\"name\":\"Detska-zeleznica-Kosice\",\"url\":\"https://github.gtfs.sk/mirror-dzk/gtfs.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"CC-BY-4.0\"},{\"id\":\"sk-flix\",\"name\":\"FlixBus / FlixTrain – Slovensko\",\"url\":\"https://gtfs.gis.flix.tech/gtfs_generic_eu.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"ODbL-1.0\",\"large\":true},{\"id\":\"sk-cz-rail\",\"name\":\"České přeshraniční železniční spoje (záložní zdroj)\",\"url\":\"https://data.jr.ggu.cz/results/latest/CZPTT_GTFS.zip\",\"zone\":\"Europe/Prague\",\"license\":\"CC0-1.0\",\"large\":true,\"fallback\":\"sk-zsr\"},{\"id\":\"sk-at-rail\",\"name\":\"Mobilitätsverbünde Österreich OG – přeshraniční vlaky (data.mobilitaetsverbuende.at)\",\"url\":\"https://gtfs-source-feeds.transit.land/at-mvo-66.zip\",\"zone\":\"Europe/Vienna\",\"license\":\"https://mobilitaetsverbuende.atlassian.net/wiki/spaces/DBP/pages/185237505/Terms+of+Use\",\"large\":true,\"fallback\":\"sk-zsr\"},{\"id\":\"sk-hu-mav\",\"name\":\"MÁV – vlaky se zastávkou na Slovensku\",\"url\":\"https://jbb.ghsq.de/gtfs/hu-m%C3%A1v_szem%C3%A9lysz%C3%A1ll%C3%ADt%C3%A1si_zrt..gtfs.zip\",\"zone\":\"Europe/Budapest\",\"license\":\"Veřejný zdroj; podmínky vydavatele\",\"large\":true,\"fallback\":\"sk-zsr\"},{\"id\":\"sk-idsjmk\",\"name\":\"KORDIS IDS JMK – přeshraniční spoje\",\"url\":\"https://kordis-jmk.cz/gtfs/gtfs.zip\",\"zone\":\"Europe/Prague\",\"license\":\"Veřejná data IDS JMK; KORDIS\",\"large\":true}]")
from shapely.geometry import shape, Point, LineString
from shapely.ops import unary_union
from shapely.prepared import prep
from functools import lru_cache
geo=json.loads(get('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson'))
borders={code:prep(unary_union([shape(f['geometry']) for f in geo['features'] if f['properties'].get('ADM0_A3')==code]).buffer(0.001)) for code in ('SVK',)}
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
    src=dict(src)
    if src.get('zsk'):
        payload={'language':'sk','page':1,'pageSize':1,'filters':{'id':['ebeeedf1-aca2-451a-bdc0-35d536714888']},'requiredFacets':[]}
        req=urllib.request.Request('https://data.slovensko.sk/datasets/search',data=json.dumps(payload).encode('utf-8'),headers={'Content-Type':'application/json','Accept':'application/json','User-Agent':'PublicTransitRadar/1.0'})
        with urllib.request.urlopen(req,timeout=60) as response:
            meta=json.load(response)
        items=meta.get('items',[])
        if not items:raise ValueError('ŽSR: dataset not found in national catalogue')
        distributions=[d for d in items[0].get('distributions',[]) if d.get('downloadUrl','').startswith('https://')]
        if not distributions:raise ValueError('ŽSR: no downloadable resource in catalogue')
        distributions.sort(key=lambda d: (d.get('modified') or d.get('issued') or '', '.zip' in d['downloadUrl'].lower()),reverse=True)
        src['url']=distributions[0]['downloadUrl']
        print('ŽSR catalogue resource:',src['url'],flush=True)

    if src.get('ckan'):
        package=json.loads(get(src['url'],10_000_000))
        resources=package.get('result',{}).get('resources',[])
        candidates=[r for r in resources if ('zip' in str(r.get('format','')).lower() or '.zip' in str(r.get('url','')).lower() or 'gtfs' in str(r.get('format','')).lower()) and r.get('url')]
        if not candidates:raise ValueError('No published GTFS ZIP in catalog')
        candidates.sort(key=lambda r:r.get('last_modified') or r.get('created') or '',reverse=True)
        src['url']=candidates[0]['url']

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
        if not countries.intersection(('SVK',)):continue
        if src['id'] in ('sk-at-rail','sk-hu-mav','sk-idsjmk') and 'other' not in countries:continue
        if src['id'] in ('sk-at-rail','sk-hu-mav') and routes[ri][3]!='rail':continue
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
    work=pathlib.Path(tempfile.mkdtemp(dir='.'))
    handles=[gzip.open(work/('%02d.jsonl.gz'%h),'wt',encoding='utf-8',compresslevel=5) for h in range(48)]
    ok=[];bad=[];no_current=[]
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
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
