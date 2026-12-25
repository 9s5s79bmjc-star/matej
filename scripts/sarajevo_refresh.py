"""Refresh only public factual schedules, stops and dated offers. No logins or bookings."""
import csv, io, json, pathlib, time, urllib.request, urllib.parse, urllib.robotparser, urllib.error, zipfile, datetime as dt
from public_booking_departures import parse, fetch as booking_fetch, UA
ROOT=pathlib.Path(__file__).resolve().parents[1]/'sarajevo-data'
FEEDS={
 'msks':'https://gitlab.com/api/v4/projects/vekejsn%2Fgtfs-generators/packages/generic/sarajevo-gtfs/latest/sarajevo_gtfs.zip',
 'centrotrans':'https://gitlab.com/api/v4/projects/vekejsn%2Fgtfs-generators/packages/generic/centrotrans-gtfs/latest/centrotrans_gtfs.zip'}
FIELDS={
 'agency':'agency_id agency_name agency_timezone',
 'routes':'route_id agency_id route_short_name route_long_name route_type',
 'stops':'stop_id stop_name stop_lat stop_lon platform_code',
 'calendar':'service_id monday tuesday wednesday thursday friday saturday sunday start_date end_date',
 'calendar_dates':'service_id date exception_type',
 'trips':'route_id service_id trip_id trip_headsign shape_id',
 'stop_times':'trip_id arrival_time departure_time stop_id stop_sequence shape_dist_traveled',
 'shapes':'shape_id shape_pt_lat shape_pt_lon shape_pt_sequence shape_dist_traveled',
 'frequencies':'trip_id start_time end_time headway_secs exact_times'}
def read(url,limit=35_000_000):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':UA,'Accept':'*/*'}),timeout=45) as r:
        out=r.read(limit+1)
        if len(out)>limit: raise ValueError('response too large')
        return out
def robot(url):
    p=urllib.parse.urlsplit(url)
    rp=urllib.robotparser.RobotFileParser(p.scheme+'://'+p.netloc+'/robots.txt')
    try:rp.parse(read(rp.url,500000).decode('utf-8','replace').splitlines())
    except urllib.error.HTTPError as e:
        if e.code==404:rp.allow_all=True
        else:raise
    return rp
def write(path,data):
    if path.exists() and path.read_bytes()==data:return
    tmp=path.with_suffix('.tmp');tmp.write_bytes(data);tmp.replace(path)
def dump(path,obj):
    write(path,(json.dumps(obj,ensure_ascii=False,separators=(',',':'))+'\n').encode())
def stops():
    url='https://javniprevozks.ba/api/public/lines/stations/locations/list'
    if not robot(url).can_fetch(UA,url):return
    rows=[]
    for x in json.loads(read(url,5_000_000)):
        try:
            a,b=float(x['latitude']),float(x['longitude'])
            if 42<a<45 and 16<b<20:rows.append([x['id'],x['name'],a,b])
        except (ValueError,TypeError,KeyError):continue
    if len(rows)>100:dump(ROOT/'stops.json',rows)
    print('Official stops',len(rows))
def feed(name,url):
    if not robot(url).can_fetch(UA,url):
        print(name,'robots disallows');return
    raw=read(url)
    src=zipfile.ZipFile(io.BytesIO(raw));out=io.BytesIO()
    names={x.filename.rsplit('/',1)[-1]:x for x in src.infolist()}
    if not all(x+'.txt' in names for x in ['stops','routes','trips','stop_times']):raise ValueError('missing GTFS files')
    with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for name2,fields in FIELDS.items():
            n=name2+'.txt'
            if n not in names:continue
            if names[n].file_size>150_000_000:raise ValueError('oversized GTFS table')
            inp=io.TextIOWrapper(src.open(names[n]),encoding='utf-8-sig',newline='')
            reader=csv.DictReader(inp);fields=fields.split()
            buffer=io.StringIO();writer=csv.DictWriter(buffer,fieldnames=fields,extrasaction='ignore');writer.writeheader()
            for row in reader:writer.writerow(row)
            info=zipfile.ZipInfo(n,date_time=(2020,1,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED
            z.writestr(info,buffer.getvalue().encode())
    if len(out.getvalue())>40_000_000:raise ValueError('cache too large')
    write(ROOT/(name+'.zip'),out.getvalue());print(name,'GTFS cached',len(out.getvalue()))
def booking():
    path=ROOT/'bookings.json';doc=json.loads(path.read_text())
    rp=robot('https://www.busbud.com/');wait=max(2,rp.crawl_delay(UA) or rp.crawl_delay('*') or 0)
    if wait>60:return
    rows=[]
    for item in doc['importCatalog']:
        url=item['url']
        if not rp.can_fetch(UA,url):continue
        try:
            found=parse(booking_fetch(url),item)
            for x in found:
                if x['kind']!='bus':continue
                rows.append(dict(date=x['date'],operator=x['operator'],dep=x['dep'],arr=x['arr'],duration=x['duration'],url=url,source='Busbud – veřejná nabídka',fromStop=x['from'],toStop=x['to'],**{'from':item['from'],'to':item['to']}))
            print(url,len(found),flush=True)
        except urllib.error.HTTPError as e:
            print(e)
            if e.code in (401,403,429):break
        except Exception as e:print(str(e)[:200])
        time.sleep(wait)
    if not rows:return
    today=dt.date.today().isoformat()
    key=lambda r:tuple(r.get(k,'') for k in ('date','from','to','operator','dep','arr','fromStop','toStop'))
    doc['rows']=sorted({key(r):r for r in doc['rows']+rows if r['date']>=today}.values(),key=lambda r:(r['date'],r['dep']))
    doc['verifiedAt']=today;dump(path,doc)
if __name__=='__main__':
    for fn in [stops]+[(lambda key=k,url=v:feed(key,url)) for k,v in FEEDS.items()]+[booking]:
        try:fn()
        except Exception as e:print(type(e).__name__,str(e)[:250],flush=True)
