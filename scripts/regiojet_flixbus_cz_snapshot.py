import re, csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, gzip, collections, concurrent.futures, tempfile, shutil, math, os
from zoneinfo import ZoneInfo
TZ=dt.timezone.utc
today=dt.datetime.now(TZ).date()
days=[today+dt.timedelta(days=i) for i in range(-2,3)]
start=int(dt.datetime.combine(today,dt.time(),TZ).timestamp())
end=start+172800
BASE=pathlib.Path('regiojet-flixbus-cz-data')
CAT='https://github.com/public-transport/transitous/tree/main/feeds'
def get(url,limit=150_000_000):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'PublicTransitRadar/1.0'}),timeout=45) as r:
        raw=r.read(limit+1)
        if len(raw)>limit:raise ValueError('file too large')
        return raw
sources=json.loads("[{\"id\":\"cz-rj-rail\",\"name\":\"Oběhy / CZPTT – vlaky RegioJet\",\"url\":\"https://motis.obehy.cz/get-feeds/cz-czptt-gtfs.zip\",\"zone\":\"Europe/Prague\",\"license\":\"CC0-1.0; výřez dat CIS JŘ / Správa železnic, Oběhy / JrUtil\",\"large\":true,\"brand\":\"rj\",\"mode\":\"rail\"},{\"id\":\"cz-rj-bus\",\"name\":\"Oběhy / CIS JŘ – RegioJet / Student Agency\",\"url\":\"https://motis.obehy.cz/get-feeds/cz-jdf-filtered-gtfs.zip\",\"zone\":\"Europe/Prague\",\"license\":\"CC0-1.0; výřez Oběhy / CIS JŘ\",\"large\":true,\"brand\":\"rj\",\"mode\":\"bus\"},{\"id\":\"cz-flix\",\"name\":\"FlixBus – oficiální evropské GTFS, výřez ČR\",\"url\":\"https://gtfs.gis.flix.tech/gtfs_generic_eu.zip\",\"zone\":\"Europe/Prague\",\"license\":\"ODbL-1.0; FlixBus; výřez jízdních řádů a geometrie\",\"large\":true,\"brand\":\"flix\",\"mode\":\"bus\",\"officialFlix\":true},{\"id\":\"cz-rj-sk-bus\",\"name\":\"Slovenský GTFS RegioJet – doplňkové mezinárodní autobusy\",\"url\":\"https://transiq.xhyrom.dev/gtfs/sk/regiojet-as.zip\",\"zone\":\"Europe/Bratislava\",\"license\":\"Veřejný zdroj TransIQ; podmínky vydavatele\",\"brand\":\"rj\",\"mode\":\"bus\",\"supplement\":true},{\"id\":\"cz-rj-rail-backup\",\"name\":\"JrUtil / CZPTT – železniční záložní zdroj\",\"url\":\"https://data.jr.ggu.cz/results/latest/CZPTT_GTFS.zip\",\"zone\":\"Europe/Prague\",\"license\":\"Data CIS JŘ / SŽ, převod JrUtil\",\"large\":true,\"brand\":\"rj\",\"mode\":\"rail\",\"fallback\":\"cz-rj-rail\"},{\"id\":\"cz-rj-bus-backup\",\"name\":\"JrUtil / JDF – autobusový záložní zdroj\",\"url\":\"https://data.jr.ggu.cz/results/latest/JDF_merged_GTFS.zip\",\"zone\":\"Europe/Prague\",\"license\":\"Data CIS JŘ, převod JrUtil\",\"large\":true,\"brand\":\"rj\",\"mode\":\"bus\",\"fallback\":\"cz-rj-bus\"},{\"id\":\"cz-flix-backup\",\"name\":\"JrUtil / JDF – záložní FlixBus\",\"url\":\"https://data.jr.ggu.cz/results/latest/JDF_merged_GTFS.zip\",\"zone\":\"Europe/Prague\",\"license\":\"Data CIS JŘ, převod JrUtil\",\"large\":true,\"brand\":\"flix\",\"mode\":\"bus\",\"fallback\":\"cz-flix\"}]")
from shapely.geometry import shape, Point, LineString
from shapely.ops import unary_union
from shapely.prepared import prep
from functools import lru_cache
geo=json.loads(get('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson'))
borders={code:prep(unary_union([shape(f['geometry']) for f in geo['features'] if f['properties'].get('ADM0_A3')==code]).buffer(0.001)) for code in ('CZE',)}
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
    return 'tram' if t==0 or 900<=t<1000 else 'monorail' if t==12 or t==405 else 'metro' if t==1 or 400<=t<500 else 'rail' if t==2 or 100<=t<200 or 300<=t<400 else 'trolley' if t==11 or 800<=t<900 else 'bus' if t==3 or 200<=t<300 or 700<=t<800 else None
def process(src):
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
    agencytext={a.get('agency_id',''):' '.join([a.get('agency_name',''),a.get('agency_url',''),a.get('agency_id','')]) for a in agency_rows}
    try: tz=ZoneInfo(next((a.get('agency_timezone') for a in agency_rows if a.get('agency_timezone')),src['zone']))
    except: tz=ZoneInfo(src['zone'])
    attribution=[{k:v for k,v in a.items() if k in ('organization_name','attribution_url','attribution_email')} for a in rows('attributions')]
    src['attribution']=list({json.dumps(x,sort_keys=True):x for x in attribution}.values())
    routes={}
    for r in rows('routes'):
        try:m=mode(int(r['route_type']))
        except:continue
        
        aid=r.get('agency_id','')
        agency=agencytext.get(aid,next(iter(agencytext.values()),'') if len(agencytext)==1 else '')
        if m!=src['mode']:continue
        if not src.get('officialFlix') and not re.search(r'regio\s*jet|student\s*agency' if src['brand']=='rj' else r'flix\s*bus|flixbus',agency,re.I):continue
        if m:routes[r['route_id']]=[r.get('route_short_name') or r.get('route_long_name') or r['route_id'],r.get('route_long_name',''),agencies.get(r.get('agency_id',''),next(iter(agencies.values()),src['name'])),m]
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
    # Retain only trips which actually have a stop within the Czech Republic.
    # This avoids importing unrelated European journeys and their shape geometry.
    relevant={k for k,cc in calls.items() if any(country(stops[s][1],stops[s][2])=='CZE' for _,s,a,d in cc)}
    if src.get('supplement'):
        # The Slovak operator feed only supplements genuinely international trips.
        relevant={k for k in relevant if any(country(stops[s][1],stops[s][2])!='CZE' for _,s,a,d in calls[k])}
    calls={k:cc for k,cc in calls.items() if k in relevant}
    trips={k:t for k,t in trips.items() if k in relevant}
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
            pp=sorted(pp)
            if any(math.hypot(a[1]-b[1],a[2]-b[2])>0.045 for a,b in zip(pp,pp[1:])):continue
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
        if len(seq)<2 or any(a>d or (i and a<seq[i-1][3]) for i,(_,s,a,d) in enumerate(seq)):continue
        countries={country(stops[s][1],stops[s][2]) for _,s,a,d in seq}
        if 'CZE' not in countries:continue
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
    return result
def run():
    work=pathlib.Path(tempfile.mkdtemp(dir='.'))
    handles=[gzip.open(work/('%02d.jsonl.gz'%h),'wt',encoding='utf-8',compresslevel=5) for h in range(48)]
    ok=[];bad=[]
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            jobs={pool.submit(process,s):s for s in sources if not s.get('fallback')}
            for f in concurrent.futures.as_completed(jobs):
                s=jobs.pop(f)
                try:
                    data=f.result()
                    if not data:raise ValueError('no active land trips in date window')
                    for h,row in data:handles[h].write(json.dumps(row,ensure_ascii=False,separators=(',',':'))+'\n')
                    ok.append(s);print(s['id'],'OK',flush=True)
                except Exception as e:bad.append({'id':s['id'],'name':s['name'],'error':str(e)[:160]});print(s['id'],str(e)[:120],flush=True)
        for s in sources:
            if not s.get('fallback'):continue
            if any(x['id']==s['fallback'] for x in ok):
                bad.append({'id':s['id'],'name':s['name'],'error':'Záloha není potřebná'});continue
            try:
                data=process(s)
                if not data:raise ValueError('no active land trips in date window')
                for h,row in data:handles[h].write(json.dumps(row,ensure_ascii=False,separators=(',',':'))+'\n')
                ok.append(s)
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
    manifest={'generated':dt.datetime.now(TZ).isoformat(),'hours':hours,'sources':ok,'failed':bad,'total':len(sources),'catalog':CAT}
    (BASE/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    for p in BASE.glob('*.jsonl.gz'):
        if p.name not in hours.values():p.unlink()
    shutil.rmtree(work)
    print('Processed',len(ok),'of',len(sources),flush=True)
if __name__=='__main__':run()
