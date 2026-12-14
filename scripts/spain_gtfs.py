import csv, io, json, zipfile, urllib.request, datetime, collections, pathlib, re, concurrent.futures
from urllib.parse import urlparse
from zoneinfo import ZoneInfo
root=pathlib.Path('spain-data');root.mkdir(exist_ok=True)
now=datetime.datetime.now(datetime.timezone.utc)
days=[(now.astimezone(ZoneInfo('Europe/Madrid')).date()+datetime.timedelta(days=i)) for i in range(-1,3)]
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
    if n==2 or 100<=n<200 or 300<=n<400:return 'rail'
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
feeds.sort(key=priority)
def convert(f):
    z=zipfile.ZipFile(io.BytesIO(fetch(f['url'],65000000)))
    if sum(x.file_size for x in z.infolist())>300000000:raise ValueError('unpacked size limit')
    names={x.rsplit('/',1)[-1]:x for x in z.namelist() if not x.endswith('/')}
    def rows(n):
        if n not in names:return iter(())
        return csv.DictReader(io.TextIOWrapper(z.open(names[n]),encoding='utf-8-sig',errors='replace'))
    agencies=list(rows('agency.txt'));tz=next((x.get('agency_timezone') for x in agencies if x.get('agency_timezone')), 'Europe/Madrid')
    if tz not in ('Europe/Madrid','Atlantic/Canary','Africa/Ceuta','Europe/Paris','Europe/Lisbon'):tz='Europe/Madrid'
    masks=collections.defaultdict(int)
    for r in rows('calendar.txt'):
        for i,d in enumerate(days):
            key=d.strftime('%Y%m%d')
            if r['start_date']<=key<=r['end_date'] and r[d.strftime('%A').lower()]=='1':masks[r['service_id']]|=1<<i
    for r in rows('calendar_dates.txt'):
        for i,d in enumerate(days):
            if r['date']==d.strftime('%Y%m%d'):
                if r['exception_type']=='1':masks[r['service_id']]|=1<<i
                elif r['exception_type']=='2':masks[r['service_id']] &= ~(1<<i)
    if not any(masks.values()):raise ValueError('no valid calendar')
    an={a.get('agency_id',''):a.get('agency_name','') for a in agencies}
    rr={};routes=[]
    for r in rows('routes.txt'):
        m=mode(r.get('route_type'))
        if not m:continue
        rr[r['route_id']]=len(routes);routes.append([r.get('route_short_name') or r['route_id'],r.get('route_long_name',''),m,an.get(r.get('agency_id','')) or (agencies[0].get('agency_name','') if agencies else f['provider'])])
    ss={};stops=[]
    for s in rows('stops.txt'):
        try:lat,lon=float(s['stop_lat']),float(s['stop_lon'])
        except:continue
        if not (27<=lat<=44.8 and -19<=lon<=5):continue
        ss[s['stop_id']]=len(stops);stops.append([s.get('stop_name',''),round(lat,5),round(lon,5)])
    trips={}
    for t in rows('trips.txt'):
        mask=masks[t['service_id']]
        if mask and t['route_id'] in rr:trips[t['trip_id']]=[rr[t['route_id']],mask,t.get('trip_headsign',''),[]]
    for s in rows('stop_times.txt'):
        t=trips.get(s['trip_id'])
        if not t or s['stop_id'] not in ss:continue
        a,b=secs(s.get('arrival_time','')),secs(s.get('departure_time',''))
        if a is None or b is None:continue
        t[3].append([int(s['stop_sequence']),ss[s['stop_id']],a,b])
    # Deduplicate identical stop and relative time patterns; retain dated departures.
    patterns=[];pidx={};departures=[];dedup=set()
    for r,mask,head,seq in trips.values():
        if len(seq)<2:continue
        seq.sort();start=seq[0][2]
        rel=tuple((s[1],s[2]-start,s[3]-start) for s in seq)
        if any(s[1]>s[2] for s in rel) or any(rel[i][1]<rel[i-1][2] for i in range(1,len(rel))):continue
        key=(r,head,rel)
        if key not in pidx:pidx[key]=len(patterns);patterns.append([r,head,rel])
        dep=(pidx[key],start,mask)
        if dep not in dedup:dedup.add(dep);departures.append(dep)
    if not departures or not stops:raise ValueError('no current scheduled services')
    data={'dates':[d.isoformat() for d in days],'tz':tz,'stops':stops,'routes':routes,'patterns':patterns,'departures':departures}
    blob=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode()
    if len(blob)>12000000:raise ValueError('feed output exceeds 12 MB')
    bounds=[min(s[1] for s in stops),min(s[2] for s in stops),max(s[1] for s in stops),max(s[2] for s in stops)]
    return blob,dict(f,bounds=bounds,stops=len(stops),routes=len(routes),trips=len(departures),bytes=len(blob),status='ok')
def task(f):
    try:return f,convert(f),None
    except Exception as e:return f,None,str(e)[:160]
index=[];total=0
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    for f,result,error in pool.map(task,feeds):
        if error:
            index.append(dict(f,status='unavailable',reason=error));print(f['id'],error,flush=True);continue
        blob,item=result
        if total+len(blob)>65000000:
            index.append(dict(f,status='unavailable',reason='total storage limit'));continue
        total+=len(blob);(root/(f['id']+'.json')).write_bytes(blob);index.append(item)
        print(f['id'],item['name'],item['trips'],flush=True)
ok=[x for x in index if x['status']=='ok']
if not ok:raise RuntimeError('No verified feed imported')
write(root/'index.json',{'updated':now.isoformat(),'feeds':index,'dates':[d.isoformat() for d in days],'source':'Mobility Database / original publishers; Spanish NAP Powered by MITRAMS'})
for p in root.glob('*.json'):
    if p.name!='index.json' and p.stem not in {x['id'] for x in ok}:p.unlink()
print('Imported',len(ok),'of',len(index),'feeds; bytes',total)
