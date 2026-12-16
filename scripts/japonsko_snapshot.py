import csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, gzip, collections, concurrent.futures, tempfile, shutil, math, os
from zoneinfo import ZoneInfo
TZ=ZoneInfo('Asia/Tokyo')
today=dt.datetime.now(TZ).date()
days=[today+dt.timedelta(days=i) for i in range(-2,2)]
start=int(dt.datetime.combine(today,dt.time(),TZ).timestamp())
end=start+172800
BASE=pathlib.Path('japonsko-data')
CAT='https://raw.githubusercontent.com/transitland/transitland-atlas/main/feeds/gtfs-data-jp.dmfr.json'
def get(url,limit=100_000_000):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'JapanTransitRadar/1.0'}),timeout=45) as r:
        raw=r.read(limit+1)
        if len(raw)>limit:raise ValueError('file too large')
        return raw
cat=json.loads(get(CAT))
sources=[{'id':'tokyo-rail','name':'Tokyo Railways / Mini Tokyo 3D','url':'https://mkuran.pl/gtfs/tokyo/rail.zip','license':'MIT, Copyright (c) 2019-2025 Akihiko Kusanagi','rt':'https://mkuran.pl/gtfs/tokyo/rail_positions.pb'},
{'id':'toei-bus','name':'Toei Bus / Tokyo Metropolitan Government','url':'https://api-public.odpt.org/api/v4/files/Toei/data/ToeiBus-GTFS.zip','license':'Public Transportation Open Data Basic License / ODPT'}]
for f in cat['feeds']:
    lic=f.get('license',{})
    if f.get('spec')=='gtfs' and f.get('urls',{}).get('static_current') and lic.get('redistribution_allowed')=='yes' and lic.get('create_derived_product')=='yes' and lic.get('spdx_identifier') in ('CC0-1.0','CC-BY-4.0'):
        sources.append({'id':f['id'],'name':f.get('name',f['id']),'url':f['urls']['static_current'],'license':lic['spdx_identifier']})
def sec(s):
    try:
        h,m,z=map(int,s.split(':'))
        if h<0 or h>96 or not 0<=m<60 or not 0<=z<60:return None
        return h*3600+m*60+z
    except:return None
def mode(t):
    return 'tram' if t==0 or 900<=t<1000 else 'metro' if t==1 or 400<=t<500 else 'monorail' if t==12 or t in (405,406) else 'rail' if t==2 or 100<=t<200 else 'bus' if t in (3,11) or 200<=t<300 or 700<=t<900 else None
def process(src):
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
            if 20<=lat<=47 and 122<=lon<=154:stops[s['stop_id']]=[s.get('stop_name',''),round(lat,6),round(lon,6),s.get('platform_code','')]
        except (ValueError,TypeError):pass
    agencies={a.get('agency_id',''):a.get('agency_name','') for a in rows('agency')}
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
    trips={r['trip_id']:(r['route_id'],r.get('trip_headsign',''),r.get('trip_short_name',''),services[r['service_id']]) for r in rows('trips') if r['route_id'] in routes and any(services.get(r['service_id'],[]))}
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
    buckets=[[] for _ in range(48)]
    for k,(ri,head,short,mask) in trips.items():
        seq=sorted(calls.get(k,[]))
        if len(seq)<2 or seq[-1][2]<seq[0][3]:continue
        first,last=seq[0][3],seq[-1][2]
        shifts=[(0,False)] if k not in freq else [(x-first,not exact) for a,b,step,exact in freq[k] for x in range(a,b,step) if b-a<=172800 and step>=30]
        for i,yes in enumerate(mask):
            if not yes:continue
            midnight=int(dt.datetime.combine(days[i],dt.time(),TZ).timestamp())
            for shift,interval in shifts:
                begin,finish=midnight+first+shift,midnight+last+shift
                # Allow up to 30 minutes for live delays at the hour boundaries.
                lo=max(0,(begin-1800-start)//3600);hi=min(47,(finish+1800-start)//3600)
                if lo>hi:continue
                entry=[ri,head,short,k,dates[i],midnight+shift,interval,seq]
                for h in range(lo,hi+1):buckets[h].append(entry)
    result=[]
    for h,tt in enumerate(buckets):
        if not tt:continue
        ss=[];rr=[];sk={};rk={};out=[]
        for ri,head,short,k,date,base,interval,seq in tt:
            if ri not in rk:rk[ri]=len(rr);rr.append(routes[ri])
            cc=[]
            for order,s,a,d in seq:
                if s not in sk:sk[s]=len(ss);ss.append(stops[s])
                cc.append([sk[s],a,d,order,s])
            out.append([rk[ri],head,short,k,date,base,interval,cc])
        result.append((h,{'source':src['id'],'stops':ss,'routes':rr,'trips':out}))
    return result
def run():
    work=pathlib.Path(tempfile.mkdtemp(dir='.'))
    handles=[gzip.open(work/('%02d.jsonl.gz'%h),'wt',encoding='utf-8',compresslevel=5) for h in range(48)]
    ok=[];bad=[]
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            jobs={pool.submit(process,s):s for s in sources}
            for f in concurrent.futures.as_completed(jobs):
                s=jobs[f]
                try:
                    data=f.result()
                    if not data:raise ValueError('no active land trips in date window')
                    for h,row in data:handles[h].write(json.dumps(row,ensure_ascii=False,separators=(',',':'))+'\n')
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
