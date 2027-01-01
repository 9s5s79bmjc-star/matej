import csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, gzip, collections, concurrent.futures, tempfile, shutil, math, os
from zoneinfo import ZoneInfo
from functools import lru_cache
from shapely.geometry import LineString, Point
from gtfs_calendar_audit import calendar_audit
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
# The current feed normally changes automatically on the effective date, but the
# documented next endpoint supplies already published upcoming airport schedules.
for source in sources:
    if source['id']=='f-towadakankodentetsu~toutetsu~airport~line':
        source['next_url']=source['url']+'?rid=next'
def sec(s):
    try:
        h,m,z=map(int,s.split(':'))
        if h<0 or h>96 or not 0<=m<60 or not 0<=z<60:return None
        return h*3600+m*60+z
    except:return None
def mode(t):
    return 'tram' if t==0 or 900<=t<1000 else 'monorail' if t==12 or t==405 else 'metro' if t==1 or 400<=t<500 else 'rail' if t==2 or 100<=t<200 else 'bus' if t in (3,11) or 200<=t<300 or 700<=t<900 else None
def process_version(src):
    z=zipfile.ZipFile(io.BytesIO(get(src['url'])))
    if sum(f.file_size for f in z.infolist())>650_000_000:raise ValueError('expanded feed too large')
    def rows(name):
        p=next((x for ext in ('.txt','.csv') for x in z.namelist() if x.rsplit('/',1)[-1].lower()==name.lower()+ext),None)
        if p:
            with z.open(p) as f:yield from csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig',errors='replace',newline=''))
    stops={}
    for s in rows('stops'):
        try:
            lat,lon=float(s['stop_lat']),float(s['stop_lon'])
            if 20<=lat<=47 and 122<=lon<=154:stops[s['stop_id']]=[s.get('stop_name',''),round(lat,6),round(lon,6),s.get('platform_code','')]
        except (ValueError,TypeError):pass
    # Optional English stop-name translations from the original GTFS feed.
    for tr in rows('translations'):
        if tr.get('table_name')=='stops' and tr.get('field_name')=='stop_name' and tr.get('language','').lower().split('-')[0]=='en':
            sid=tr.get('record_id','')
            if sid in stops and tr.get('translation'):
                if len(stops[sid])==4:stops[sid].append(tr['translation'])
    agencies={a.get('agency_id',''):a.get('agency_name','') for a in rows('agency')}
    routes={}
    for r in rows('routes'):
        try:m=mode(int(r['route_type']))
        except:continue
        if m:routes[r['route_id']]=[r.get('route_short_name') or r.get('route_long_name') or r['route_id'],r.get('route_long_name',''),agencies.get(r.get('agency_id',''),next(iter(agencies.values()),src['name'])),m]
    audit=calendar_audit(lambda n: rows(n.removesuffix('.txt')), set(routes), today)
    dates=[d.strftime('%Y%m%d') for d in days]
    services={}
    for r in rows('calendar'):
        services[r['service_id']]=[r['start_date']<=d<=r['end_date'] and r[day.strftime('%A').lower()]=='1' for d,day in zip(dates,days)]
    for r in rows('calendar_dates'):
        if r['date'] in dates:services.setdefault(r['service_id'],[False]*len(days))[dates.index(r['date'])]=r['exception_type']=='1'
    trips={r['trip_id']:(r['route_id'],r.get('trip_headsign',''),r.get('trip_short_name',''),services[r['service_id']],r.get('shape_id','')) for r in rows('trips') if r['route_id'] in routes and any(services.get(r['service_id'],[]))}
    # Geometry is used only when supplied in the licensed source and all scheduled stops fit it.
    shapeids={x[4] for x in trips.values() if x[4]}
    shape_points=collections.defaultdict(list)
    if shapeids:
        for x in rows('shapes'):
            sid=x.get('shape_id','')
            if sid not in shapeids:continue
            try:
                la,lo=float(x['shape_pt_lat']),float(x['shape_pt_lon'])
                if 20<=la<=47 and 122<=lo<=154:shape_points[sid].append((int(x['shape_pt_sequence']),lo,la))
            except (ValueError,TypeError,KeyError):pass
    lines={};geometry={}
    for sid,pp in shape_points.items():
        try:
            if len(pp)<2:continue
            line=LineString([(x[1],x[2]) for x in sorted(pp)]).simplify(.000035,preserve_topology=False)
            if line.length==0 or len(line.coords)>2500:continue
            lines[sid]=line
            geometry[sid]=[[round(la,6),round(lo,6)] for lo,la in line.coords]
        except Exception:continue
    del shape_points
    @lru_cache(maxsize=40000)
    def projections(sid,ids):
        line=lines.get(sid)
        if line is None:return None
        dist=[]
        for i,k in enumerate(ids):
            pt=Point(stops[k][2],stops[k][1])
            if line.distance(pt)>.0014:return None
            v=line.project(pt,normalized=True)
            if dist and v<dist[-1]-.00001:return None
            dist.append(max(v,dist[-1]) if dist else v)
        if not dist or dist[-1]-dist[0]<.00001:return None
        return [round(x,7) for x in dist]
    calls=collections.defaultdict(list)
    for r in rows('stop_times'):
        k,s=r.get('trip_id'),r.get('stop_id')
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
    for k,(ri,head,short,mask,sid) in trips.items():
        seq=sorted(calls.get(k,[]))
        if len(seq)<2 or seq[-1][2]<seq[0][3]:continue
        first,last=seq[0][3],seq[-1][2]
        ds=projections(sid,tuple(x[1] for x in seq)) if sid else None
        shifts=[(0,False)] if k not in freq else [(x-first,not exact) for a,b,step,exact in freq[k] for x in range(a,b,step) if b-a<=172800 and step>=30]
        for i,yes in enumerate(mask):
            if not yes:continue
            midnight=int(dt.datetime.combine(days[i],dt.time(),TZ).timestamp())
            for shift,interval in shifts:
                begin,finish=midnight+first+shift,midnight+last+shift
                # Allow up to 30 minutes for live delays at the hour boundaries.
                lo=max(0,(begin-1800-start)//3600);hi=min(47,(finish+1800-start)//3600)
                if lo>hi:continue
                entry=[ri,head,short,k,dates[i],midnight+shift,interval,seq,sid if ds else '',ds]
                for h in range(lo,hi+1):buckets[h].append(entry)
    result=[]
    for h,tt in enumerate(buckets):
        if not tt:continue
        ss=[];rr=[];sk={};rk={};out=[];gg=[];gk={}
        for ri,head,short,k,date,base,interval,seq,sid,ds in tt:
            if ri not in rk:rk[ri]=len(rr);rr.append(routes[ri])
            cc=[]
            for order,s,a,d in seq:
                if s not in sk:sk[s]=len(ss);ss.append(stops[s])
                cc.append([sk[s],a,d,order,s])
            gi=-1
            if ds and sid in geometry:
                if sid not in gk:gk[sid]=len(gg);gg.append(geometry[sid])
                gi=gk[sid]
            out.append([rk[ri],head,short,k,date,base,interval,cc,gi,ds])
        item={'source':src['id'],'stops':ss,'routes':rr,'trips':out}
        if gg:item['shapes']=gg
        result.append((h,item))
    return result,audit
def process(src):
    """Keep the live timetable and append only dates beyond its verified end."""
    current,audit=process_version(src)
    next_url=src.get('next_url')
    if not next_url:return current,audit
    try:
        extra,next_audit=process_version(dict(src,url=next_url))
    except Exception as e:
        print(src['id'],'next version unavailable:',str(e)[:120],flush=True)
        return current,audit
    cutoff=audit.get('active_through') or '0000-00-00'
    new_days={d:n for d,n in next_audit['daily_trip_templates'].items() if d>cutoff and n>0}
    if not new_days:return current,audit
    eligible={d.replace('-','') for d in new_days}
    for hour,item in extra:
        # Keep each version's own stop and route tables; no overlap or duplicate vehicles.
        item['trips']=[trip for trip in item['trips'] if trip[4] in eligible]
        if item['trips']:current.append((hour,item))
    merged=dict(audit)
    merged['daily_trip_templates']={**audit['daily_trip_templates'],**new_days}
    merged['active_through']=max(new_days)
    merged['horizon']=max(audit['horizon'],next_audit['horizon'])
    merged['templates']=audit['templates']+next_audit['templates']
    merged['scope']='published service dates for eligible current and next GTFS version templates; no extrapolation or bookings'
    merged['next_version']={'source':next_url,'from':min(new_days),'through':max(new_days)}
    return current,merged
def run():
    work=pathlib.Path(tempfile.mkdtemp(dir='.'))
    handles=[gzip.open(work/('%02d.jsonl.gz'%h),'wt',encoding='utf-8',compresslevel=5) for h in range(48)]
    ok=[];bad=[];no_current=[]
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            jobs={pool.submit(process,s):s for s in sources}
            for f in concurrent.futures.as_completed(jobs):
                s=jobs.pop(f)
                try:
                    data,audit=f.result()
                    audited=dict(s,source_calendar=audit)
                    if not data:
                        no_current.append(dict(audited,status='no-materialized-trips',reason='No usable trips in current 48-hour map window'))
                        print(s['id'],'No current trips; calendar audited',flush=True);continue
                    for h,row in data:handles[h].write(json.dumps(row,ensure_ascii=False,separators=(',',':'))+'\n')
                    ok.append(audited);print(s['id'],'OK',flush=True)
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
    manifest={'generated':dt.datetime.now(TZ).isoformat(),'hours':hours,'sources':ok,'failed':bad,'no_current':no_current,'total':len(sources),'catalog':CAT}
    (BASE/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    for p in BASE.glob('*.jsonl.gz'):
        if p.name not in hours.values():p.unlink()
    shutil.rmtree(work)
    print('Processed',len(ok),'of',len(sources),flush=True)
if __name__=='__main__':run()
