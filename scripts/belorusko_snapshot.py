import csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, gzip, collections, concurrent.futures, tempfile, shutil, math, os
from zoneinfo import ZoneInfo
TZ=dt.timezone.utc
today=dt.datetime.now(TZ).date()
days=[today+dt.timedelta(days=i) for i in range(-2,3)]
start=int(dt.datetime.combine(today,dt.time(),TZ).timestamp())
end=start+172800
BASE=pathlib.Path('belorusko-data')
CAT='https://github.com/public-transport/transitous/tree/main/feeds'
def get(url,limit=150_000_000):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'BelarusTransitRadar/1.0'}),timeout=45) as r:
        raw=r.read(limit+1)
        if len(raw)>limit:raise ValueError('file too large')
        return raw
sources=json.loads("[{\"id\":\"by-transit\",\"name\":\"Bělorusko – by-zippybus-gtfs / Jonah Brüchert\",\"url\":\"https://jbb.ghsq.de/gtfs/by-transit.gtfs.zip\",\"license\":\"Veřejná kompilace GTFS; licence v katalogu neuvedena\",\"zone\":\"Europe/Minsk\"},{\"id\":\"polish-trains\",\"name\":\"Polish-Trains – pouze spoje s běloruskou zastávkou\",\"url\":\"https://gtfs.kasznia.net/static/polish-trains.zip\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"ltg\",\"name\":\"LTG Link – pouze spoje s běloruskou zastávkou\",\"url\":\"https://jbb.ghsq.de/gtfs/lt-ltglink.gtfs.zip\",\"license\":\"Veřejná kompilace GTFS\",\"zone\":\"Europe/Vilnius\"},{\"id\":\"flix\",\"name\":\"FlixBus / FlixTrain – pouze spoje s běloruskou zastávkou\",\"url\":\"https://gtfs.gis.flix.tech/gtfs_generic_eu.zip\",\"license\":\"ODbL-1.0\",\"zone\":\"Europe/Berlin\"}]")
sources.append({'id':'minsk-metro','name':'Minsk Metro – intervalový odhad podle oficiálního zimního JŘ','url':'https://metropoliten.by/information/schedule/','license':'Veřejné provozní intervaly; souřadnice Citylines / OpenStreetMap','zone':'Europe/Minsk'})
sources.extend([
    {'id':'lt-national-bus','name':'Visimarsrutai – litevské veřejné jízdní řády, pouze autobusy s běloruskou zastávkou','url':'https://www.visimarsrutai.lt/gtfs/gtfs_all.zip','license':'Veřejná data NAP Litva','zone':'Europe/Vilnius'},
    {'id':'lt-kautra','name':'Kautra – pouze autobusy s běloruskou zastávkou','url':'https://www.stops.lt/kautra/kautra/gtfs.zip','license':'Veřejný GTFS Kautra','zone':'Europe/Vilnius'},
    {'id':'lv-atd','name':'Lotyšsko ATD / Mobility Database – archiv 21.10.2026, pouze autobusy s běloruskou zastávkou','url':'https://files.mobilitydatabase.org/mdb-992/mdb-992-202610210125/mdb-992-202610210125.zip','license':'CC0 1.0; ATD / data.gov.lv; veřejná kopie Mobility Database','zone':'Europe/Riga'}
])
sources.extend([
    {'id':'baltics-bus','name':'Pieturas / Baltics – mezistátní autobusy s běloruskou zastávkou','url':'https://gsvalbe.id.lv/pieturas/dati/baltics.zip','license':'Použití s uvedením zdroje: https://pieturas.lv / https://gsvalbe.id.lv','zone':'Europe/Riga'},
    {'id':'ee-international-bus','name':'Estonsko – mezinárodní dálkové autobusy s běloruskou zastávkou','url':'https://eu-gtfs.remix.com/kaugliinid_rahvusvaheline.zip','license':'Veřejný GTFS; zdroj https://gsvalbe.id.lv/pieturas/avoti.html','zone':'Europe/Tallinn'}
])
BUS_FEEDS={'lt-national-bus','lt-kautra','lv-atd','baltics-bus','ee-international-bus'}
LARGE_FEEDS={'polish-trains','cz-rail','lt-national-bus','baltics-bus'}
from shapely.geometry import shape, Point, LineString
from shapely.ops import unary_union
from shapely.prepared import prep
from functools import lru_cache
geo=json.loads(get('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson'))
borders={code:prep(unary_union([shape(f['geometry']) for f in geo['features'] if f['properties'].get('ADM0_A3')==code]).buffer(0.001)) for code in ('BLR',)}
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

# Published hourly frequency ranges (midpoints below), winter schedule effective 2026-08-24.
# Each dot is a theoretical interval service at its last estimated station, not an observed train.
def minsk_metro(src):
    geo=json.loads(get('https://www.citylines.co/api/minsk/raw_source/stations',5_000_000))
    groups={1:{},2:{},3:{}}
    names3=['Слуцкі Гасцінец','Немаршанскі Сад','Аэрадромная','Кавальская Слабада','Вакзальная','Плошча Францішка Багушэвіча','Юбілейная плошча']
    en=[
    ['Malinovka','Petrovshchina','Mikhalovo','Grushevka','Institut Kultury','Ploshchad Lenina','Oktyabrskaya','Ploshchad Pobedy','Ploshchad Yakuba Kolasa','Akademiya Nauk','Park Chelyuskintsev','Moskovskaya','Vostok','Borisovsky Trakt','Uruchye'],
    ['Mogilevskaya','Avtozavodskaya','Partizanskaya','Traktorny Zavod','Proletarskaya','Pervomayskaya','Kupalovskaya','Nemiga','Frunzenskaya','Molodezhnaya','Pushkinskaya','Sportivnaya','Kuntsevshchina','Kamennaya Gorka'],
    ['Slutsky Gostinets','Nemorshansky Sad','Aerodromnaya','Kovalskaya Sloboda','Vokzalnaya','Ploshchad Frantishka Bogushevicha','Yubileynaya Ploshchad']]
    def norm(s):return ''.join(c for c in s.casefold() if c.isalnum())
    for f in geo.get('features',[]):
        p=f.get('properties',{}); lines=p.get('lines',[])
        if not lines or f.get('geometry',{}).get('type')!='Point':continue
        try:line=int(lines[0]['line'].split(' ')[0]); lon,lat=f['geometry']['coordinates'][:2]
        except:continue
        if line not in groups or not 53.75<lat<54.05 or not 27.3<lon<27.9:continue
        tags=json.loads(p.get('osm_tags') or '{}')
        if line in (1,2):
            try:idx=int(tags.get('ref',''))-(110 if line==1 else 210)
            except:continue
        else:
            opts=[norm(p.get('name','')),norm(tags.get('name:be',''))]
            idx=next((i for i,n in enumerate(names3) if norm(n) in opts),-1)
            if idx<0:
                try:idx=int(tags.get('ref',''))-310
                except:continue
        if 0<=idx<len(en[line-1]):groups[line][idx]=[en[line-1][idx],lat,lon,'']
    # Stop on missing data rather than generating invented station locations.
    ss=[];rr=[];buckets=[[] for _ in range(48)]
    tables=[
    [[7.75,4.5,2,2,3.25,4.75,5,5,5,5,4.75,3.5,2.5,2.5,3.75,5.75,8.25,11,12.5,14],
     [7.75,4.5,2,2,3.25,4.75,5,5,5,4.5,3.25,2.5,2.5,3.25,4.5,5.75,8.25,11,12.5,14],
     [8.75,6.75,6,6,6,5.5,5.5,5.5,5.5,5.5,5.5,5.5,5.5,5.5,5.5,6,7.25,10.25,13,15]],
    [[7.5,4.5,2,2.5,4,6,6,6,5.5,4.75,3.75,2.75,2.5,2.75,3.75,6,8,9.5,12,12.5],
     [7.5,4.5,2,2.5,4,5.5,6,6,5.25,3.75,2.75,2.5,2.5,3,4.75,6.5,8.5,10.5,12,12.5],
     [8.5,6.5,6,6,6,6,6,6,6,6,6,6,6,6,6.25,7.25,9,9.75,11,14.5]],
    [[9.5,6,5,5,6,7,7,7,7,7,7,6,5,5,7,8.5,10,12,14,16],
     [9.5,6,5,5,6,7,7,7,7,7,7,6,5,5,7,8.5,10,12,14,16],
     [9.5,7,7,7,7,7,7,7,7,7,7,7,7,7,7.5,8,9,11,14,16.5]]]
    for line in (1,2,3):
        group=groups[line]; count=len(en[line-1])
        if len(group)!=count:
            print('Minsk metro incomplete station coordinates M'+str(line),len(group),flush=True);continue
        ids=list(range(len(ss),len(ss)+count));ss.extend(group[i] for i in range(count))
        duration=[1680,1620,750][line-1]
        for direction in (0,1):
            order=ids if direction==0 else ids[::-1]
            ri=len(rr);rr.append(['M'+str(line),ss[order[-1]][0],'Minsk Metro (interval estimate)','metro'])
            # Intermediate times are distance-weighted estimates of the published end-to-end time.
            dist=[0.]
            for a,b in zip(order,order[1:]):
                dist.append(dist[-1]+math.hypot((ss[b][2]-ss[a][2])*math.cos(math.radians(53.9)),ss[b][1]-ss[a][1]))
            if not dist[-1]:continue
            offsets=[round(duration*d/dist[-1]) for d in dist]
            for day in days:
                if day<dt.date(2026,8,24):continue
                kind=2 if day.weekday()>=5 else 1 if day.weekday()==4 else 0
                midnight=int(dt.datetime.combine(day,dt.time(),ZoneInfo('Europe/Minsk')).timestamp())
                first=[332,333,333][line-1]*60
                last=(24*60+([45,44 if direction==0 else 45,42][line-1]))*60
                departures=[];t=first
                while t<last:
                    departures.append(t)
                    slot=max(0,min(19,t//3600-5))
                    t+=round(tables[line-1][kind][slot]*60)
                departures.append(last)
                for dep in departures:
                    calls=[[sid,dep+offsets[i],dep+offsets[i],i,str(sid)] for i,sid in enumerate(order)]
                    lo=max(0,(midnight+dep-start)//3600);hi=min(47,(midnight+dep+duration-start)//3600)
                    trip=[ri,ss[order[-1]][0],'','M'+str(line)+'-'+str(direction)+'-'+str(dep),day.strftime('%Y%m%d'),midnight,True,calls,'','Europe/Minsk',-1,None]
                    for h in range(lo,hi+1):buckets[h].append(trip)
    if not rr:raise ValueError('No complete metro lines from station source')
    src['attribution']=[{'organization_name':'Minsk Metro – official winter hourly intervals; estimated departures and intermediate times','attribution_url':'https://metropoliten.by/information/schedule/'},{'organization_name':'Citylines / OpenStreetMap contributors – station coordinates','attribution_url':'https://www.citylines.co/data'}]
    src['lines']=len(rr)//2
    return [(h,{'source':src['id'],'stops':ss,'routes':rr,'trips':tt,'shapes':[]}) for h,tt in enumerate(buckets) if tt]

def process(src):
    if src['id']=='minsk-metro':return minsk_metro(src)
    # Large nationwide train feeds must be downloaded to a temporary disk file.
    # CSV members are streamed, not extracted or loaded into RAM.
    if src['id'] in LARGE_FEEDS:
        archive=tempfile.TemporaryFile()
        with urllib.request.urlopen(urllib.request.Request(src['url'],headers={'User-Agent':'BelarusTransitRadar/1.0'}),timeout=120) as response:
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
            with z.open(p) as f:
                stream=io.TextIOWrapper(f,encoding='utf-8-sig',errors='replace',newline='')
                if src['id']!='lv-atd':
                    yield from csv.DictReader(stream)
                    return
                # Some archived GTFS exports use semicolons, tabs or padded headers.
                # Select only a delimiter whose headers match this actual GTFS table.
                required={'stops':{'stop_id','stop_name','stop_lat','stop_lon'},'routes':{'route_id','route_type'},'trips':{'route_id','service_id','trip_id'},'stop_times':{'trip_id','stop_id','stop_sequence'},'calendar':{'service_id','start_date','end_date'},'calendar_dates':{'service_id','date','exception_type'}}.get(name,set())
                header=stream.readline()
                if not header: return
                def clean(k):return k.strip().strip('\ufeff').strip().lower()
                choices=[]
                for delim in (',',';','\t','|'):
                    fields=[clean(k) for k in next(csv.reader([header],delimiter=delim,skipinitialspace=True),[])]
                    choices.append((len(required.intersection(fields)),len(fields),delim,fields))
                _,_,delim,fields=max(choices,key=lambda a:(a[0],a[1]))
                if not required.issubset(fields):
                    raise ValueError('ATD '+name+' missing '+str(sorted(required-set(fields)))+'; headers '+repr(fields)[:100])
                for row in csv.DictReader(stream,fieldnames=fields,delimiter=delim,skipinitialspace=True):
                    yield {k:(v.strip() if isinstance(v,str) else v) for k,v in row.items() if k is not None}
    stops={}
    for s in rows('stops'):
        try:
            lat,lon=float(s['stop_lat']),float(s['stop_lon'])
            if -90<=lat<=90 and -180<=lon<=180:stops[s['stop_id']]=[s.get('stop_name',''),round(lat,6),round(lon,6),s.get('platform_code','')]
        except (ValueError,TypeError):pass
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
    if src['id']=='lv-atd':
        attribution.append({'organization_name':'ATD / Mobility Database – archive 2026-10-21','attribution_url':'https://mobilitydatabase.org/feeds/gtfs/mdb-992'})
    src['attribution']=list({json.dumps(x,sort_keys=True):x for x in attribution}.values())
    routes={}
    for r in rows('routes'):
        try:m=mode(int(r['route_type']))
        except:continue
        if m:routes[r['route_id']]=[r.get('route_short_name') or r.get('route_long_name') or r['route_id'],r.get('route_long_name',''),agencies.get(r.get('agency_id',''),next(iter(agencies.values()),src['name'])),m]
    dates=[d.strftime('%Y%m%d') for d in days]
    services={}
    for r in rows('calendar'):
        services[r['service_id']]=[r['start_date']<=d<=r['end_date'] and r[day.strftime('%A').lower()]=='1' for d,day in zip(dates,days)]
    for r in rows('calendar_dates'):
        if r['date'] in dates:services.setdefault(r['service_id'],[False]*len(days))[dates.index(r['date'])]=r['exception_type']=='1'
    trips={r['trip_id']:(r['route_id'],r.get('trip_headsign',''),r.get('trip_short_name',''),services[r['service_id']],r.get('shape_id','')) for r in rows('trips') if r['route_id'] in routes and any(services.get(r['service_id'],[]))}
    if src['id'] in BUS_FEEDS:
        local_stops={sid for sid,s in stops.items() if country(s[1],s[2])=='BLR'}
        if not local_stops:
            z.close()
            if src['id'] in LARGE_FEEDS:archive.close()
            return []
        matching={r['trip_id'] for r in rows('stop_times') if r['stop_id'] in local_stops and r['trip_id'] in trips and routes[trips[r['trip_id']][0]][3]=='bus'}
        trips={k:t for k,t in trips.items() if k in matching}
        if src['id']=='baltics-bus':
            src['attribution'].append({'organization_name':'Pieturas / G. Svalbe','attribution_url':'https://gsvalbe.id.lv/pieturas/avoti.html'})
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
        if not countries.intersection(('BLR',)):continue
        if src['id'] in BUS_FEEDS and routes[ri][3]!='bus':continue
        cross='intl' if 'other' in countries else ''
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
    if src['id'] in LARGE_FEEDS:archive.close()
    return result
def run():
    work=pathlib.Path(tempfile.mkdtemp(dir='.'))
    handles=[gzip.open(work/('%02d.jsonl.gz'%h),'wt',encoding='utf-8',compresslevel=5) for h in range(48)]
    ok=[];bad=[]
    seen=[{} for _ in range(48)]
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            jobs={pool.submit(process,s):s for s in sources}
            for f in concurrent.futures.as_completed(jobs):
                s=jobs.pop(f)
                try:
                    data=f.result()
                    if not data:raise ValueError('no active land trips in date window')
                    for h,row in data:
                        # Conservative duplicate check only across different sources.
                        kept=[]
                        for t in row['trips']:
                            r=row['routes'][t[0]]
                            if t[8]=='intl' and r[3]=='bus':
                                first,last=t[7][0],t[7][-1]
                                a,b=row['stops'][first[0]],row['stops'][last[0]]
                                key=(str(r[0]).strip().casefold(),round(a[1],3),round(a[2],3),round(b[1],3),round(b[2],3),(t[5]+first[2])//60,(t[5]+last[1])//60)
                                prior=seen[h].get(key)
                                if prior is not None and prior!=row['source']:continue
                                seen[h][key]=row['source']
                            kept.append(t)
                        row['trips']=kept
                        if kept:handles[h].write(json.dumps(row,ensure_ascii=False,separators=(',',':'))+'\n')
                    ok.append(s);print(s['id'],'OK',flush=True)
                except Exception as e:bad.append({'id':s['id'],'name':s['name'],'error':str(e)[:160]});print(s['id'],str(e)[:120],flush=True)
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
