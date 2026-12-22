import csv, datetime as dt, gzip, io, json, os, urllib.request, zipfile
from collections import defaultdict
from zoneinfo import ZoneInfo
URL='https://storage.googleapis.com/marduk-production/outbound/gtfs/rb_norway-aggregated-gtfs.zip'
today=dt.datetime.now(ZoneInfo('Europe/Oslo')).date()
days=[today+dt.timedelta(days=i) for i in range(-1,4)]
keys=[d.strftime('%Y%m%d') for d in days]
req=urllib.request.Request(URL,headers={'User-Agent':'Matej Norway transport radar (daily GTFS cache)'})
with urllib.request.urlopen(req,timeout=300) as r, open('/tmp/norway-gtfs.zip','wb') as f:
    while b:=r.read(1024*1024): f.write(b)
z=zipfile.ZipFile('/tmp/norway-gtfs.zip')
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
    for day,key in zip(days,keys):
        if x['start_date']<=key<=x['end_date'] and x.get(day.strftime('%A').lower())=='1': services[x['service_id']].add(key)
for x in rows('calendar_dates.txt'):
    if x['date'] not in keys:continue
    if x['exception_type']=='1':services[x['service_id']].add(x['date'])
    else:services[x['service_id']].discard(x['date'])
agency={x.get('agency_id',''):[x.get('agency_name',''),x.get('agency_url','')] for x in rows('agency.txt')}
routes={}
for x in rows('routes.txt'):
    t=int(x.get('route_type') or 3)
    if 1100<=t<1200:continue
    a=agency.get(x.get('agency_id',''),next(iter(agency.values()),['','']))
    routes[x['route_id']]=[x.get('route_short_name',''),x.get('route_long_name',''),t,*a,x.get('route_url','')]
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
    if x['stop_id'] in seen:stops[x['stop_id']]=[x.get('stop_name',''),round(lat,6),round(lon,6),x.get('platform_code',''),x.get('parent_station','')]
for k in list(trips):
    t=trips[k]
    t[4]=[[v[1],v[2],v[3],v[4],v[5],v[6],v[7]] for v in sorted(t[4]) if v[1] in stops]
    if len(t[4])<2:del trips[k]
rules={x['booking_rule_id']:x for x in rows('booking_rules.txt') if x.get('booking_rule_id')}
assert trips and stops and routes, 'Empty data; retain previous cache'
os.makedirs('norsko-data',exist_ok=True)
with gzip.open('norsko-data/timetable.json.gz','wt',encoding='utf-8',compresslevel=6) as f:json.dump({'dates':keys,'generated':dt.datetime.now(dt.timezone.utc).isoformat(),'stops':stops,'routes':routes,'trips':[[k,*v] for k,v in trips.items()],'booking':rules},f,ensure_ascii=False,separators=(',',':'))
print('GTFS:',len(trips),'trips',len(stops),'stops',len(routes),'lines',len(rules),'booking rules; bytes:',os.path.getsize('norsko-data/timetable.json.gz'))
assert os.path.getsize('norsko-data/timetable.json.gz')<95_000_000
