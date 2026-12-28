"""USA public, date-stamped booking itineraries. No account, purchase, or private API."""
import datetime as dt, json, pathlib, re, time, urllib.request, urllib.parse, urllib.robotparser, urllib.error, unicodedata, os
from zoneinfo import ZoneInfo
from bs4 import BeautifulSoup
ROOT=pathlib.Path(__file__).resolve().parents[1]/'usa-bookings'
UA='PublicTransportRadar/1.0 (+https://github.com/9s5s79bmjc-star/matej/issues)'
HOST='www.busbud.com'
TODAY=dt.datetime.now(ZoneInfo('America/New_York')).date()
MONTHS={m.lower():i for i,m in enumerate(['January','February','March','April','May','June','July','August','September','October','November','December'],1)}
DATE=re.compile(r'Next departures (?:for|from) .+? on (?:(?P<m1>[A-Za-z]+) (?P<d1>\d{1,2})|(?P<d2>\d{1,2}) (?P<m2>[A-Za-z]+))\b',re.I)
def date_label(s):
    m=DATE.search(s or '')
    if not m:return None
    month=MONTHS.get((m['m1'] or m['m2']).lower())
    if not month:return None
    for year in (TODAY.year,TODAY.year+1,TODAY.year-1):
        try:d=dt.date(year,month,int(m['d1'] or m['d2']))
        except ValueError:continue
        if TODAY-dt.timedelta(days=5)<=d<=TODAY+dt.timedelta(days=12):return d.isoformat()
def clock(s):
    m=re.fullmatch(r'(\d{1,2}):(\d{2})\s*(am|pm)?',s.strip().lower())
    if not m:return None
    h,n=int(m[1]),int(m[2])
    if m[3]:
        if not 1<=h<=12:return None
        h=h%12+(12 if m[3]=='pm' else 0)
    if 0<=h<24 and 0<=n<60:return f'{h:02d}:{n:02d}'
def duration(s):
    m=re.fullmatch(r'\s*(?:(\d+)\s*d(?:ays?)?)?\s*(?:(\d+)\s*h(?:rs?)?)?\s*(?:(\d+)\s*m(?:in)?)?\s*',s,re.I)
    if not m:return None
    t=int(m[1] or 0)*1440+int(m[2] or 0)*60+int(m[3] or 0)
    return t if 5<=t<=7200 else None
def dates(row,route,places):
    """Choose the calendar arrival date from local clocks plus published duration.
    Rounded multi-day durations may be off by less than an hour; never invent service dates."""
    try:
        da=dt.date.fromisoformat(row['date'])
        at=dt.time.fromisoformat(row['dep']);bt=dt.time.fromisoformat(row['arr'])
        a=dt.datetime.combine(da,at,ZoneInfo(places[route['a']][3])).timestamp()
        cand=[]
        for i in range(7):
            b=dt.datetime.combine(da+dt.timedelta(days=i),bt,ZoneInfo(places[route['b']][3])).timestamp()
            if b>a:cand.append((abs((b-a)/60-row['duration']),b))
        err,b=min(cand)
        if err>65 or not 300<=b-a<=432000:return None
        return dict(row,departureEpoch=int(a),arrivalEpoch=int(b))
    except (ValueError,TypeError,KeyError):return None
def normal(s):
    return re.sub(r'[^a-z0-9]','',unicodedata.normalize('NFKD',s).encode('ascii','ignore').decode().lower())
def parse(body,route,url,places):
    soup=BeautifulSoup(body,'html.parser');out=[]
    title=' '.join(x.get_text(' ',strip=True) for x in soup.select('title,h1'))
    a,b=places[route['a']],places[route['b']]
    # Verify both intended cities on the retrieved route page. Planet-wide name
    # collisions cannot become estimates without matching city geohashes in the URL.
    for place in (a,b):
        base=place[5].replace('-',' ')
        if normal(base) not in normal(title) and not (base=='new york city' and 'newyork' in normal(title)):return []
    for table in soup.select('table'):
        heads=[x.get_text(' ',strip=True) for x in table.select('caption,thead')]
        prev=table.find_previous(string=DATE)
        if prev:heads.append(str(prev))
        day=next((v for v in map(date_label,heads) if v),None)
        if not day:continue
        header=' '.join(x.get_text(' ',strip=True).lower() for x in table.select('th'))
        if not all(x in header for x in ('departure time','arrival time','trip duration')):continue
        for tr in table.select('tr'):
            cells=tr.find_all('td',recursive=False)
            if len(cells)<7:continue
            val=[c.get_text(' ',strip=True) for c in cells]
            op=val[0] or ' '.join(x.get('alt','') for x in cells[0].select('img[alt]'))
            if not op or '+' in op or len(op)>100:continue
            vehicle=(' '.join([val[1]]+[str(x.get('alt') or x.get('title') or x.get('aria-label') or '') for x in cells[1].select('img,[title],[aria-label]')])).lower()
            if any(x in vehicle for x in ('carpool','flight','plane','transfer')):continue
            if route['kind']=='rail' and ('bus' in vehicle or 'ferry' in vehicle or ('train' not in vehicle and 'amtrak' not in op.lower())):continue
            if route['kind']=='bus' and ('train' in vehicle or 'ferry' in vehicle or ('amtrak' in op.lower() and 'bus' not in vehicle)):continue
            dep,arr,length=clock(val[2]),clock(val[5]),duration(val[4])
            if not dep or not arr or not length or not val[3] or not val[6]:continue
            row=dates(dict(route=route['id'],date=day,operator=op,dep=dep,arr=arr,duration=length,from_=val[3][:200],to=val[6][:200],url=url,observed=TODAY.isoformat(),snapshot=False),route,places)
            if row:
                row['from']=row.pop('from_')
                out.append(row)
    return out
def fetch(url,max_bytes=4500000):
    p=urllib.parse.urlsplit(url)
    if p.scheme!='https' or p.hostname!=HOST:raise ValueError('non-approved host')
    req=urllib.request.Request(url,headers={'User-Agent':UA,'Accept-Language':'en-US,en;q=0.8','Accept':'text/html'})
    with urllib.request.urlopen(req,timeout=22) as r:
        if urllib.parse.urlsplit(r.geturl()).hostname!=HOST:raise ValueError('unexpected redirect')
        b=r.read(max_bytes+1)
        if len(b)>max_bytes:raise ValueError('response too large')
        return b.decode(r.headers.get_content_charset() or 'utf-8','replace')
def main():
    cat=json.loads((ROOT/'catalog.json').read_text());routes={r['id']:r for r in cat['routes']};places=cat['places']
    output=ROOT/'rows.json'
    try:old=json.loads(output.read_text())
    except Exception:old={'rows':[]}
    # This host returned 403 to the public importer. Do not retry automatically.
    # Retain publicly observed dated rows; enable network only with provider authorization.
    if os.environ.get('USA_BOOKING_AUTHORIZED')!='1':
        now=dt.datetime.now(dt.timezone.utc).timestamp()
        retained=[]
        for row in old.get('rows',[]):
            route=routes.get(row.get('route'))
            r=dates(row,route,places) if route else None
            if r and r['arrivalEpoch']>=now-86400 and r['departureEpoch']<=now+12*86400:retained.append(r)
        if retained!=old.get('rows',[]):
            tmp=output.with_suffix('.tmp');tmp.write_text(json.dumps({'updated':old.get('updated',TODAY.isoformat()),'rows':retained},ensure_ascii=False,separators=(',',':'))+'\n');tmp.replace(output)
        print('Booking provider denied automated access; retained indexed/public snapshots:',len(retained))
        return
    rp=urllib.robotparser.RobotFileParser('https://'+HOST+'/robots.txt')
    try:rp.parse(fetch(rp.url,500000).splitlines())
    except urllib.error.HTTPError as e:
        if e.code==404:rp.allow_all=True
        else:print('robots unavailable:',e);return
    except Exception as e:print('robots unavailable:',e);return
    wait=max(3,rp.crawl_delay(UA) or rp.crawl_delay('*') or 0)
    if wait>60:print('crawl delay too high');return
    priorities=[r for r in routes.values() if r['priority']==1];other=[r for r in routes.values() if r['priority']!=1]
    slot=TODAY.toordinal()*4+dt.datetime.now(dt.timezone.utc).hour//6
    def select(group,n):
        if not group:return []
        i=(slot*n)%len(group)
        return (group+group)[i:i+min(n,len(group))]
    selected=select(priorities,20)+select(other,24);fresh=[];stop=False
    for route in selected:
        for url in route['urls'][:2]:
            if not rp.can_fetch(UA,url):print('robots excludes',route['id']);continue
            try:
                found=parse(fetch(url),route,url,places)
                print(route['id'],len(found),'dated itineraries',flush=True)
                if found:fresh.extend(found);time.sleep(wait);break
            except urllib.error.HTTPError as e:
                print(route['id'],e.code,flush=True)
                if e.code in (401,403,429):stop=True;break
            except Exception as e:print(route['id'],str(e)[:150],flush=True)
            time.sleep(wait)
        if stop:break
    now=dt.datetime.now(dt.timezone.utc).timestamp()
    key=lambda r:tuple(r.get(k,'') for k in ('route','date','operator','dep','arr','from','to'))
    merged={}
    for row in old.get('rows',[])+fresh:
        route=routes.get(row.get('route'))
        if not route:continue
        r=dates(row,route,places)
        if r and r['arrivalEpoch']>=now-86400 and r['departureEpoch']<=now+12*86400:merged[key(r)]=r
    if fresh or len(merged)!=len(old.get('rows',[])):
        tmp=output.with_suffix('.tmp');tmp.write_text(json.dumps({'updated':dt.datetime.now(dt.timezone.utc).isoformat(),'rows':list(merged.values())},ensure_ascii=False,separators=(',',':'))+'\n');tmp.replace(output)
    print('Fresh:',len(fresh),'Retained:',len(merged))
if __name__=='__main__':main()
