"""Import real GTFS Flex service areas and on-request stops, never vehicle locations."""
import collections, concurrent.futures, csv, datetime as dt, gzip, io, json, pathlib, re, urllib.request, zipfile
from zoneinfo import ZoneInfo
from urllib.parse import urlparse
ROOT=pathlib.Path('usa-data')
LIMIT=45_000_000
def val(r,k): return str(r.get(k) or '').strip()
def datekey(d): return d.strftime('%Y%m%d')
def http(u,limit=LIMIT):
    with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'Public transit GTFS Flex map/1.0'}),timeout=23) as r:
        raw=r.read(limit+1)
        if len(raw)>limit: raise ValueError('download size limit')
        return raw
def safeurl(u):
    p=urlparse(u)
    return u if p.scheme in ('https','http') and p.netloc else ''
def geom_ok(g):
    if not isinstance(g,dict): return False
    def point(p):
        return isinstance(p,list) and len(p)>=2 and all(isinstance(x,(int,float)) for x in p[:2]) and -180<=p[0]<=180 and -90<=p[1]<=90
    def ring(r):return isinstance(r,list) and 4<=len(r)<=60_000 and all(point(p) for p in r) and r[0][:2]==r[-1][:2]
    def polygon(p):return isinstance(p,list) and bool(p) and all(ring(r) for r in p)
    cs=g.get('coordinates')
    if g.get('type')=='Point': return point(cs)
    if g.get('type')=='Polygon': return polygon(cs)
    if g.get('type')=='MultiPolygon': return isinstance(cs,list) and bool(cs) and all(polygon(p) for p in cs)
    return False
def parse(raw,f,source,now=None):
    now=now or dt.datetime.now(dt.timezone.utc)
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names={pathlib.PurePosixPath(n).name.lower():n for n in z.namelist()}
        def read(n):
            key=names.get(n)
            if not key:return b''
            if z.getinfo(key).file_size>120_000_000:raise ValueError('file size limit '+n)
            return z.read(key)
        def rows(n):
            key=names.get(n)
            if not key:return
            limit=(2_000_000_000 if f.get('large') else 1_100_000_000) if n=='stop_times.txt' else 120_000_000
            if z.getinfo(key).file_size>limit:raise ValueError('file size limit '+n)
            with z.open(key) as raw:
                with io.TextIOWrapper(raw,encoding='utf-8-sig',newline='') as stream:
                    yield from csv.DictReader(stream)
        agency=list(rows('agency.txt'))
        if not agency:raise ValueError('no agency')
        tz=agency[0].get('agency_timezone','')
        tz={'US/Mountain':'America/Denver','US/Pacific':'America/Los_Angeles','US/Central':'America/Chicago','US/Eastern':'America/New_York','US/Arizona':'America/Phoenix','US/Alaska':'America/Anchorage','US/Hawaii':'Pacific/Honolulu','US/Aleutian':'America/Adak','US/Michigan':'America/Detroit','US/East-Indiana':'America/Indiana/Indianapolis'}.get(tz,tz)
        today=now.astimezone(ZoneInfo(tz)).date()
        days=[today+dt.timedelta(days=i) for i in range(91)]
        active=collections.defaultdict(set)
        for r in rows('calendar.txt'):
            for d in days:
                k=datekey(d)
                if val(r,'start_date')<=k<=val(r,'end_date') and val(r,d.strftime('%A').lower())=='1':active[val(r,'service_id')].add(d.isoformat())
        for r in rows('calendar_dates.txt'):
            k=val(r,'date')
            if not datekey(days[0])<=k<=datekey(days[-1]):continue
            try:d=dt.datetime.strptime(k,'%Y%m%d').date().isoformat()
            except ValueError:continue
            if val(r,'exception_type')=='1':active[val(r,'service_id')].add(d)
            elif val(r,'exception_type')=='2':active[val(r,'service_id')].discard(d)
        routes={}
        for r in rows('routes.txt'):
            try:t=int(val(r,'route_type'))
            except ValueError:continue
            if t==3 or 200<=t<300 or 700<=t<800 or t==1500:
                routes[val(r,'route_id')]=' · '.join(dict.fromkeys(x for x in [val(r,'route_short_name'),val(r,'route_long_name')] if x)) or val(r,'route_id')
        trips={val(r,'trip_id'):(val(r,'route_id'),val(r,'service_id')) for r in rows('trips.txt') if val(r,'route_id') in routes and active.get(val(r,'service_id'))}
        geo={}
        rawgeo=read('locations.geojson')
        if rawgeo:
            for ftr in json.loads(rawgeo).get('features',[]):
                i=str(ftr.get('id') or '')
                p=ftr.get('properties') or {};g=ftr.get('geometry')
                if i and geom_ok(g):geo['area:'+i]=(str(p.get('stop_name') or i),str(p.get('stop_desc') or p.get('stop_description') or ''),g)
        for row in rows('stops.txt'):
            try:g={'type':'Point','coordinates':[float(val(row,'stop_lon')),float(val(row,'stop_lat'))]}
            except ValueError:continue
            if geom_ok(g):geo['stop:'+val(row,'stop_id')]=(val(row,'stop_name') or val(row,'stop_id'),val(row,'stop_desc'),g)
        groups=collections.defaultdict(list)
        for row in rows('location_group_stops.txt'):
            sid='stop:'+val(row,'stop_id')
            if sid in geo:groups[val(row,'location_group_id')].append(sid)
        rules={}
        for r in rows('booking_rules.txt'):
            k=val(r,'booking_rule_id')
            rules[k]={x:val(r,x) for x in ('booking_type','prior_notice_duration_min','prior_notice_duration_max','prior_notice_last_day','prior_notice_last_time','message','pickup_message','drop_off_message','phone_number','info_url','booking_url') if val(r,x)}
        services=collections.defaultdict(dict)
        for r in rows('stop_times.txt'):
            trip=trips.get(val(r,'trip_id'))
            if not trip:continue
            a,b=val(r,'start_pickup_drop_off_window'),val(r,'end_pickup_drop_off_window')
            loc,group,stop=val(r,'location_id'),val(r,'location_group_id'),val(r,'stop_id')
            pick,drop=val(r,'pickup_type'),val(r,'drop_off_type')
            pr,dr=val(r,'pickup_booking_rule_id'),val(r,'drop_off_booking_rule_id')
            # Only actual Flex references, windows, booking rules or explicitly on-request stops.
            if not (loc or group or (a and b) or pr or dr or pick in ('2','3') or drop in ('2','3')):continue
            if pick=='1' and drop=='1':continue
            # PID regular request stops (signal to driver) are not bookable services.
            if f.get('bookingOnly') and not (loc or group or (a and b) or pr or dr or pick=='2' or drop=='2' or (f['id']=='cz-pid-check' and routes[trip[0]].split(' · ')[0] in ('886','887','888','889'))):continue
            ids=['area:'+loc] if loc else groups.get(group,[]) if group else ['stop:'+stop]
            route,service=trip
            k=(routes[route],a,b,pick,drop,pr,dr,val(r,'arrival_time') if not a else '',val(r,'departure_time') if not a else '')
            for i in ids:
                if i in geo:
                    services[i].setdefault(k,set()).update(active[service])
        features=[]
        for i,entries in services.items():
            name,desc,g=geo[i];out=[]
            for (route,a,b,pick,drop,pr,dr,arr,dep),dates in sorted(entries.items()):
                out.append(dict(route=route,start=a,end=b,pickup=pick,dropoff=drop,pickupRule=pr,dropoffRule=dr,arrival=arr,departure=dep,dates=sorted(dates)))
            features.append(dict(type='Feature',id=i,geometry=g,properties=dict(name=name,description=desc,services=out)))
        if not features:raise ValueError('no dated Flex areas or on-request stops with valid geometry')
        dates=sorted({d for ftr in features for item in ftr['properties']['services'] for d in item['dates']})
        result=dict(id=f['id'],provider=f['provider'],region=f.get('region',''),timezone=tz,source=source,license=f.get('license',''),website=safeurl(agency[0].get('agency_url','')),phone=val(agency[0],'agency_phone'),updated=now.isoformat(),validFrom=dates[0],validTo=dates[-1],rules=rules,features=features)
        if f.get('compactBeforeLimit'):result=compact(result)
        if len(json.dumps(result,ensure_ascii=False,separators=(',',':')).encode())>f.get('resultLimit',12_000_000):raise ValueError('Flex result size limit (after calendar deduplication)' if f.get('compactBeforeLimit') else 'Flex result size limit')
        return result
def candidates(catalog):
    return [f for f in catalog['static'] if re.search(r'flex|on.demand|dial.a.ride', ' '.join([f.get('name',''),f.get('provider',''),f.get('url',''),*f.get('alternates',[])]),re.I)]
def get(f):
    errors=[]
    urls=list(dict.fromkeys([f['url'],*f.get('alternates',[])]))
    urls.sort(key=lambda u:('flex' not in u.lower(),'files.mobilitydatabase.org' in u))
    for url in urls:
        if not url.startswith('https://'):continue
        try:return f,parse(http(url),f,url),None
        except Exception as e:errors.append(str(e)[:140])
    return f,None,' / '.join(errors)
def compact(source):
    if 'calendars' in source:return source
    calendars=[];indices={}
    for feature in source['features']:
        for entry in feature['properties']['services']:
            dates=tuple(entry.pop('dates'))
            if dates not in indices:
                indices[dates]=len(calendars);calendars.append(dates)
            entry['calendar']=indices[dates]
    source['calendars']=calendars
    return source
def main():
    catalog=json.loads((ROOT/'catalog.json').read_text())
    target=ROOT/'flex.json'
    try:old={s['id']:s for s in json.loads(target.read_text()).get('sources',[])}
    except (OSError,ValueError):old={}
    feeds=candidates(catalog);out=[];fail=[];verified=0
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for f,v,error in pool.map(get,feeds):
            if v:out.append(v);verified+=1;print('FLEX',f['id'],len(v['features']),flush=True)
            else:
                e=old.get(f['id'])
                if e and e.get('validTo','')>=dt.datetime.now(dt.timezone.utc).astimezone(ZoneInfo(e['timezone'])).date().isoformat():
                    out.append(e)
                fail.append(dict(id=f['id'],provider=f['provider'],reason=error))
                print('Not imported',f['id'],error,flush=True)
    out=[compact(s) for s in out]
    data=dict(schema=2,updated=dt.datetime.now(dt.timezone.utc).isoformat(),attempted=len(feeds),verified=verified,sources=out,failures=fail)
    b=json.dumps(data,ensure_ascii=False,separators=(',',':'))
    if len(b.encode())>48_000_000:raise ValueError('combined Flex file exceeds 48 MB')
    tmp=target.with_suffix('.tmp');tmp.write_text(b);tmp.replace(target)
    packed=target.with_suffix('.json.gz')
    tempgz=packed.with_suffix('.tmp');tempgz.write_bytes(gzip.compress(b.encode(),compresslevel=5,mtime=0));tempgz.replace(packed)
    summary=dict(updated=data['updated'],attempted=len(feeds),verified=verified,available=len(out),features=sum(len(x['features']) for x in out),bytes=len(b.encode()),compressedBytes=packed.stat().st_size,sources=[dict(id=x['id'],provider=x['provider'],features=len(x['features']),validFrom=x['validFrom'],validTo=x['validTo'],updated=x['updated']) for x in out],failures=fail)
    (ROOT/'flex-status.json').write_text(json.dumps(summary,ensure_ascii=False,separators=(',',':')))
    print('FLEX SUMMARY',verified,'verified',len(out),'available',sum(len(x['features']) for x in out),'features',flush=True)
if __name__=='__main__':main()
