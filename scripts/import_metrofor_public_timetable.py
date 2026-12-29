#!/usr/bin/env python3
"""Convert the independently published, CC BY 4.0 METROFOR timetable to a GTFS-like cache.
Only displayed trips, stop coordinates, times and published dates are used.
This is a derivative schedule, not the original GTFS archive nor real-time GPS.
"""
import csv
import datetime as dt
import io
import json
import pathlib
import re
import urllib.parse as up
import urllib.request as ur
import urllib.error
import urllib.robotparser
import zipfile
from lxml import html

def content(e):
    return ' '.join(' '.join(e.itertext()).split())

def find(e, expr):
    matches=e.xpath(expr)
    if not matches:
        raise ValueError('Missing expected element: '+expr)
    return matches[0]

ROOT = 'https://sites.gtfs.zone/metrofor/'
UA = 'MatejPublicTransitTimetable/1.0'
DEST = pathlib.Path('public-extra-gtfs')

def fetch(url):
    with ur.urlopen(ur.Request(url, headers={'User-Agent': UA}), timeout=35) as r:
        if up.urlparse(r.url).netloc != 'sites.gtfs.zone':
            raise ValueError('Unexpected redirect')
        b = r.read(5_000_001)
    if len(b) > 5_000_000:
        raise ValueError('Unexpectedly large timetable')
    return b

def date(s):
    return dt.datetime.strptime(s, '%b %d, %Y').date()

def format_time(m):
    return f'{m//60:02d}:{m%60:02d}:00'

def time_min(s):
    m = re.fullmatch(r'(\d{1,2}):([0-5]\d)', s)
    if not m or int(m[1]) > 47:
        raise ValueError('Unrecognized published time: '+s)
    return int(m[1])*60 + int(m[2])

def import_tables(get, today):
    root = html.fromstring(get(ROOT))
    text = content(root)
    dates = re.search(r'Timetables valid from ([A-Za-z]{3} \d{1,2}, \d{4}) to ([A-Za-z]{3} \d{1,2}, \d{4})', text)
    if not dates:
        raise ValueError('No published validity dates')
    start, end = map(date, dates.groups())
    if not start <= today <= end:
        raise ValueError('Published timetable is not current')
    urls = sorted({up.urljoin(ROOT,a.get('href')) for a in root.xpath('//a[@href]')
                   if (u:=up.urlparse(up.urljoin(ROOT,a.get('href')))).netloc=='sites.gtfs.zone'
                   and re.fullmatch(r'/metrofor/[a-z0-9-]+/',u.path) and not u.query and not u.fragment})
    if len(urls) != 7:
        raise ValueError('Route list changed; review before importing')
    routes, trips, stops, times, calendars, by_route = [], [], {}, [], [], {}
    for url in urls:
        route = up.urlparse(url).path.strip('/').split('/')[-1]
        soup = html.fromstring(get(url))
        heading=find(soup,'//h1')
        name=content(heading)
        routes.append([route,'metrofor',name,name,'0',url])
        n=0
        for group, details in enumerate(soup.xpath('//details')):
            summary=find(details,'./summary')
            label=content(summary)
            match=re.fullmatch(r'Daily\s+(\d+)\s+trips', label)
            if not match:
                raise ValueError(f'Unsupported calendar {route}: {label}')
            valid=re.search(r'Valid until ([A-Za-z]{3} \d{1,2}, \d{4})',content(details))
            if not valid:
                raise ValueError('Missing source expiration')
            until=min(end,date(valid[1]))
            if until<today:
                raise ValueError('Expired route')
            service=f'{route}-{group}'
            calendars.append([service,1,1,1,1,1,1,1,start.strftime('%Y%m%d'),until.strftime('%Y%m%d')])
            count=0
            tables=details.xpath('.//table[contains(concat(" ",normalize-space(@class)," ")," timetable ")]')
            if len(tables)!=2:
                raise ValueError('Unexpected direction count')
            for direction,table in enumerate(tables):
                rows=[]
                for idx,tr in enumerate(table.xpath('.//tbody/tr')):
                    stop=find(tr,'./th//*[contains(concat(" ",normalize-space(@class)," ")," stop ")]')
                    a=find(stop,'.//a[@href]')
                    coords=up.parse_qs(up.urlparse(a.get('href')).query).get('query',[''])[0].split(',')
                    lat,lon=map(float,coords)
                    if not (-12<lat<0 and -45<lon<-30):
                        raise ValueError('Unexpected coordinates')
                    stop_name=content(a)
                    code=stop.xpath('.//small[contains(concat(" ",normalize-space(@class)," ")," code ")]')
                    code=content(code[0]) if code else stop_name
                    sid=f'{route}:{code}:{lat:.5f}:{lon:.5f}'
                    stops[sid]=[sid,stop_name,lat,lon]
                    cells=[content(td) for td in tr.xpath('./td')]
                    rows.append((sid,stop_name,cells,'0' if 'approx' in tr.get('class','').split() else '1'))
                if len(rows)<2 or not rows[0][2] or len({len(r[2]) for r in rows})!=1:
                    raise ValueError('Malformed timetable')
                for t in range(len(rows[0][2])):
                    trip=f'{service}-{direction}-{t}'
                    last=-1
                    points=[]
                    for seq,(sid,stop_name,cells,approx) in enumerate(rows,1):
                        val=cells[t]
                        if val in ('','—','–','-'):
                            continue
                        m=time_min(val)
                        while m<last-720:
                            m+=1440
                        if m<last:
                            raise ValueError(f'Nonmonotonic timetable {trip}: {val}')
                        last=m
                        points.append([trip,format_time(m),format_time(m),sid,seq,approx])
                    if len(points)<2:
                        raise ValueError('Trip with fewer than two published times')
                    trips.append([route,service,trip,rows[-1][1],direction])
                    times.extend(points)
                    count+=1
            if count!=int(match[1]):
                raise ValueError(f'Published trip count mismatch {route}: {count} vs {match[1]}')
            n+=count
        if n<1:
            raise ValueError('Empty route')
        by_route[name]=n
    return (start,end,routes,trips,list(stops.values()),times,calendars,by_route)

def main():
    rp=urllib.robotparser.RobotFileParser()
    rp.set_url('https://sites.gtfs.zone/robots.txt')
    try:
        rp.parse(fetch(rp.url).decode('utf-8').splitlines())
    except urllib.error.HTTPError as e:
        if e.code!=404:
            raise
        rp.parse(['User-agent: *','Allow: /'])
    def permitted(url):
        if not rp.can_fetch(UA,url):
            raise ValueError('Robots policy disallows timetable retrieval')
        return fetch(url)
    start,end,routes,trips,stops,times,calendars,by_route=import_tables(permitted,dt.date.today())
    if not trips or not stops:
        raise ValueError('Empty timetable')
    files={
        'agency.txt':(['agency_id','agency_name','agency_url','agency_timezone'],[['metrofor','METROFOR','https://www.metrofor.ce.gov.br/','America/Fortaleza']]),
        'routes.txt':(['route_id','agency_id','route_short_name','route_long_name','route_type','route_url'],routes),
        'trips.txt':(['route_id','service_id','trip_id','trip_headsign','direction_id'],trips),
        'stops.txt':(['stop_id','stop_name','stop_lat','stop_lon'],stops),
        'stop_times.txt':(['trip_id','arrival_time','departure_time','stop_id','stop_sequence','timepoint'],times),
        'calendar.txt':(['service_id','monday','tuesday','wednesday','thursday','friday','saturday','sunday','start_date','end_date'],calendars),
        'feed_info.txt':(['feed_publisher_name','feed_publisher_url','feed_lang','feed_start_date','feed_end_date','feed_version'],[['METROFOR – timetable derivative via sites.gtfs.zone',ROOT,'pt',start.strftime('%Y%m%d'),end.strftime('%Y%m%d'),'public-timetable']])
    }
    out=io.BytesIO()
    with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
        for name,(header,rows) in files.items():
            f=io.StringIO()
            w=csv.writer(f,lineterminator='\n')
            w.writerow(header)
            w.writerows(rows)
            z.writestr(zipfile.ZipInfo(name,date_time=(1980,1,1,0,0,0)),f.getvalue().encode('utf-8'),compress_type=zipfile.ZIP_DEFLATED)
        z.writestr(zipfile.ZipInfo('SOURCE.txt',date_time=(1980,1,1,0,0,0)),'METROFOR timetable data (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/); reproduced from '+ROOT+'. Converted displayed times and stop coordinates into a derived schedule archive. Times marked approximate by the publisher are retained as timepoint=0. Not GPS, not the original GTFS archive.')
    DEST.mkdir(exist_ok=True)
    (DEST/'brazil-metrofor.zip').write_bytes(out.getvalue())
    metadata={'source':ROOT,'publisher':'METROFOR','license':'https://creativecommons.org/licenses/by/4.0/','derived':True,'position':'schedule estimate only','start':start.isoformat(),'end':end.isoformat(),'routes':by_route,'trips':len(trips),'stop_records':len(stops)}
    (DEST/'brazil-metrofor-source.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(metadata,ensure_ascii=False))

if __name__=='__main__':
    main()
