import csv, datetime as dt, gzip, io, json, os, urllib.request, zipfile
from collections import defaultdict
from zoneinfo import ZoneInfo

today=dt.datetime.now(ZoneInfo('America/Bogota')).date()
days=[today+dt.timedelta(days=i) for i in range(-1,101)]
keys=[d.strftime('%Y%m%d') for d in days]
keyset=set(keys)
weekdays=[d.strftime('%A').lower() for d in days]
import re
def request(url,timeout=90):
    return urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Matej public transit radar (GTFS cache)'}),timeout=timeout)
urls=['https://gtfs.transmilenio.gov.co/GTFS.zip']
try:
    with request('https://storage.googleapis.com/storage/v1/b/gtfs-estaticos/o?prefix=GTFS_',30) as r:
        obj=json.load(r)
    urls.extend('https://storage.googleapis.com/gtfs-estaticos/'+x['name'] for x in sorted(obj.get('items',[]),key=lambda x:x['name'],reverse=True)[:3])
except Exception as e: print('GCS listing:',e)
try:
    with request('https://datosabiertos.bogota.gov.co/api/3/action/package_show?id=especificacion-gtfs-general-transport-feed-specification-sitp',30) as r:
        o=json.load(r)
    urls.extend(x['url'] for x in o['result']['resources'] if x.get('format','').lower()=='zip')
except Exception as e: print('CKAN:',e)
urls+=['https://storage.googleapis.com/gtfs-estaticos/GTFS_20260929.zip']
z=None
for url in dict.fromkeys(urls):
    try:
        with request(url,180) as r,open('/tmp/bogota-gtfs.zip','wb') as f:
            while b:=r.read(1024*1024): f.write(b)
        candidate=zipfile.ZipFile('/tmp/bogota-gtfs.zip')
        nm={n.rsplit('/',1)[-1]:n for n in candidate.namelist()}
        current=False
        for n in ['calendar.txt','calendar_dates.txt']:
            if n not in nm: continue
            with candidate.open(nm[n]) as f:
                for x in csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig')):
                    if n=='calendar.txt' and x['start_date']<=keys[1]<=x['end_date'] or n=='calendar_dates.txt' and x['date'] in keys[:3] and x['exception_type']=='1':
                        current=True;break
        if not current: candidate.close();print('GTFS outside current validity:',url);continue
        z=candidate; print('Using',url);break
    except Exception as e:print(url,e)
if not z:raise RuntimeError('No valid current Bogotá static GTFS available')
names={n.rsplit('/',1)[-1]:n for n in z.namelist()}
def rows(name):
    if name not in names:return
    with z.open(names[name]) as f:
        yield from csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig',newline=''))
def sec(t):
    if not t:return None
    h,m,s=map(int,t.split(':'));return h*3600+m*60+s
services=defaultdict(set)
for x in rows('calendar.txt'):
    for weekday,key in zip(weekdays,keys):
        if x['start_date']<=key<=x['end_date'] and x.get(weekday)=='1': services[x['service_id']].add(key)
for x in rows('calendar_dates.txt'):
    if x['date'] not in keyset:continue
    if x['exception_type']=='1':services[x['service_id']].add(x['date'])
    else:services[x['service_id']].discard(x['date'])
agency={x.get('agency_id',''):[x.get('agency_name',''),''] for x in rows('agency.txt')}
routes={}
for x in rows('routes.txt'):
    t=int(x.get('route_type') or 3)
    if 1100<=t<1200:continue
    a=agency.get(x.get('agency_id',''),next(iter(agency.values()),['','']))
    routes[x['route_id']]=[x.get('route_short_name',''),x.get('route_long_name',''),t,*a,'']
trips={}
for x in rows('trips.txt'):
    ds=services.get(x['service_id'])
    if ds and x['route_id'] in routes:trips[x['trip_id']]=[x['route_id'],x.get('trip_short_name',''),x.get('trip_headsign',''),sorted(ds),[]]
seen=set()
for x in rows('stop_times.txt'):
    t=trips.get(x['trip_id'])
    if t is None:continue
    a,d=sec(x.get('arrival_time','')),sec(x.get('departure_time',''))
    if a is None and d is None:continue
    a=d if a is None else a;d=a if d is None else d
    s=x['stop_id'];seen.add(s)
    t[4].append([int(x['stop_sequence']),s,a,d,x.get('pickup_type',''),x.get('drop_off_type',''),x.get('pickup_booking_rule_id',''),x.get('drop_off_booking_rule_id','')])
stops={}
for x in rows('stops.txt'):
    try:lat,lon=float(x['stop_lat']),float(x['stop_lon'])
    except (ValueError,TypeError):continue
    if x['stop_id'] in seen and 4.2<=lat<=5.1 and -74.5<=lon<=-73.8:stops[x['stop_id']]=[x.get('stop_name',''),round(lat,6),round(lon,6),x.get('platform_code',''),x.get('parent_station','')]
for k in list(trips):
    t=trips[k]
    t[4]=[[v[1],v[2],v[3],v[4],v[5],v[6],v[7],v[0]] for v in sorted(t[4]) if v[1] in stops]
    if len(t[4])<2:del trips[k]
# Expand headway-based trips; label interval-based departures honestly.
freqs=defaultdict(list)
for x in rows('frequencies.txt'):
    if x['trip_id'] in trips:freqs[x['trip_id']].append(x)
for k,fs in freqs.items():
    t=trips.pop(k,None)
    if not t:continue
    for fr in fs:
        try:start,end,step=sec(fr['start_time']),sec(fr['end_time']),int(fr['headway_secs'])
        except Exception:continue
        if step<30:continue
        for n in range(start,end,step):
            shift=n-t[4][0][2]
            st=[[s[0],s[1]+shift,s[2]+shift,*s[3:]] for s in t[4]]
            trips[('freq:' if fr.get('exact_times')!='1' else 'fixed:')+k+':'+str(n)]=[*t[:4],st]
rules={x['booking_rule_id']:x for x in rows('booking_rules.txt') if x.get('booking_rule_id')}
assert trips and stops and routes, 'Empty data; retain previous cache'
# Keep real service dates, including calendar exceptions. Never extend a source calendar artificially.
os.makedirs('kolumbie-data',exist_ok=True)
generated=dt.datetime.now(dt.timezone.utc).isoformat()
def coverage(items):
    counts=defaultdict(int)
    march_rows=0
    for v in items.values():
        for d in v[3]: counts[d]+=1
        march_rows+=any(d.startswith('202703') for d in v[3])
    return {'active_dates':sorted(counts), 'active_through':max(counts,default=None),
            'march_trip_records':march_rows,'march_departures':sum(n for d,n in counts.items() if d.startswith('202703')),
            'trip_records':len(items),'departures_by_day':dict(sorted(counts.items()))}
full=coverage(trips)
path='kolumbie-data/timetable.json.gz'
tmp=path+'.tmp'
def write_cache(items,stats):
    with gzip.open(tmp,'wt',encoding='utf-8',compresslevel=6) as f:
        json.dump({'dates':stats['active_dates'],'generated':generated,'stops':stops,'routes':routes,'trips':[[k,*v] for k,v in items.items()],'booking':rules},f,ensure_ascii=False,separators=(',',':'))
write_cache(trips,full)
cache=full
if os.path.getsize(tmp)>=95_000_000:
    near=set(keys[:5])
    short={k:[*v[:3],[d for d in v[3] if d in near],v[4]] for k,v in trips.items() if near.intersection(v[3])}
    cache=coverage(short)
    assert short, 'No usable near-term timetable'
    write_cache(short,cache)
assert os.path.getsize(tmp)<95_000_000, 'Cache too large; retain previous version'
os.replace(tmp,path)
meta={'generated':generated,'requested_through':keys[-1],'source':url,'source_calendar':full,'radar_cache':cache}
with open('kolumbie-data/calendar-coverage.json.tmp','w',encoding='utf-8') as f:json.dump(meta,f,ensure_ascii=False,separators=(',',':'))
os.replace('kolumbie-data/calendar-coverage.json.tmp','kolumbie-data/calendar-coverage.json')
print('GTFS calendar:',full['active_through'],full['march_trip_records'],'March trip records; cache:',cache['active_through'],cache['march_trip_records'],'March trip records; bytes:',os.path.getsize(path))
