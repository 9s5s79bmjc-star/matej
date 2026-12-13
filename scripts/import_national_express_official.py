"""Import published National Express timetable tables, preserving day groups.
Do not infer missing dates, times or route directions. Keep an audit of skipped pages.
"""
import datetime as dt, hashlib, json, re, time, urllib.parse, urllib.request, urllib.robotparser, urllib.error
from pathlib import Path
from bs4 import BeautifulSoup
from zoneinfo import ZoneInfo
BASE='https://timetables.nationalexpress.com'
INDEX=BASE+'/routes'
UA='PersonalTimetableBoard/1.0 (scheduled passenger information)'
today=dt.datetime.now(ZoneInfo('Europe/London')).date()
days=[today+dt.timedelta(days=i) for i in range(-1,8)]
last_request=0
def request(url):
    global last_request
    time.sleep(max(0,1.3-(time.monotonic()-last_request)))
    last_request=time.monotonic()
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':UA,'Accept':'text/html'}),timeout=20) as r:
        if urllib.parse.urlparse(r.geturl()).hostname!='timetables.nationalexpress.com':
            raise ValueError('Unexpected redirect')
        return r.read()
rp=urllib.robotparser.RobotFileParser(BASE+'/robots.txt')
try:
    rp.parse(request(BASE+'/robots.txt').decode('utf-8','replace').splitlines())
except urllib.error.HTTPError as e:
    if e.code not in (404,410):raise
    rp.parse([])
def page(url):
    if not rp.can_fetch(UA,url):raise PermissionError('robots.txt disallows this page')
    return BeautifulSoup(request(url),'html.parser')
def clean(s):return ' '.join(s.split())
def text(e):return clean(e.get_text(' ',strip=True))
names=['mon','tue','wed','thu','fri','sat','sun']
daytoken=r'(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)'
def dayset(label):
    label=clean(label.lower().replace('–','-').replace('—','-'))
    if label in ('daily','every day','mon-sun','monday-sunday'):return set(range(7))
    if label=='weekdays':return set(range(5))
    if label=='weekends':return {5,6}
    # The site sometimes includes duplicated desktop/mobile tab labels.
    for sep in (' ',):
        for i in range(1,len(label)):
            if label[i:i+1]==sep and label[:i]==label[i+1:]:
                label=label[:i];break
    if not re.fullmatch(daytoken+r'(?:\s*(?:-|to|,|/|&|and)\s*'+daytoken+r')*',label):return None
    out=set()
    for part in re.split(r'\s*(?:,|/|&|\band\b)\s*',label):
        parts=re.split(r'\s*(?:-|\bto\b)\s*',part)
        idx=[names.index(x[:3]) for x in parts]
        if len(idx)==1:out.add(idx[0])
        elif len(idx)==2 and idx[1]>=idx[0]:out.update(range(idx[0],idx[1]+1))
        else:return None
    return out or None
clock=r'(?<!\d)(?:[01]?\d|2[0-3]):[0-5]\d(?!\d)'
def cell_times(s):
    if re.fullmatch(r'[\s–—-]*',s):return []
    times=re.findall(clock,s)
    if not 1<=len(times)<=2:return None
    if re.sub(clock,'',s).strip():return None
    return [int(h)*3600+int(m)*60 for h,m in (v.split(':') for v in times)]
def getrows(table):
    rows=[]
    for tr in table.find_all('tr'):
        if tr.find_parent('table') is not table:continue
        cells=tr.find_all(['td','th'],recursive=False)
        if len(cells)<2:continue
        name=text(cells[0])
        values=[cell_times(text(c)) for c in cells[1:]]
        if not name or not any(v for v in values):continue
        if any(v is None for v in values):raise ValueError('Unrecognized timetable cell: '+repr([text(c) for c,v in zip(cells[1:],values) if v is None][:3]))
        if any(int(c.get('colspan',1))!=1 or int(c.get('rowspan',1))!=1 for c in cells):
            raise ValueError('Merged timetable cells')
        rows.append((name,values))
    if len(rows)<2:return None
    if len({len(v) for _,v in rows})!=1:raise ValueError('Unequal timetable columns')
    return rows
def parse_date(s):
    m=re.search(r'valid from\s+(?:\w+\s+)?(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})',s,re.I)
    if not m:return None
    for fmt in ('%d %B %Y','%d %b %Y'):
        try:return dt.datetime.strptime(' '.join(m.groups()),fmt).date()
        except ValueError:pass
    return None
def groups(soup,tables):
    # First prefer explicit tab-panel identifiers, then exact ordered day tab labels.
    tabs=[]
    for e in soup.find_all(['a','button','li','label']):
        d=dayset(text(e))
        if not d:continue
        if any(dayset(text(c))==d for c in e.find_all(['a','button','li','label'])):continue
        target=e.get('aria-controls') or e.get('data-bs-target') or e.get('data-target') or e.get('href','')
        tabs.append((d,str(target).lstrip('#')))
    mapped=[]
    for table in tables:
        parents=[table,*table.parents]
        ids={e.get('id') for e in parents if hasattr(e,'get')}
        matches={tuple(sorted(d)) for d,target in tabs if target and target in ids}
        mapped.append(set(next(iter(matches))) if len(matches)==1 else None)
    if all(mapped):sets=mapped
    else:
        sets=[]
        for d,_ in tabs:
            if not sets or d!=sets[-1]:sets.append(d)
        # Repeated complete lists can occur for different screen sizes.
        if len(sets)==2*len(tables) and sets[:len(tables)]==sets[len(tables):]:sets=sets[:len(tables)]
        if len(sets)!=len(tables):raise ValueError('Day groups not matched to tables')
    if sum(map(len,sets))!=len(set().union(*sets)):
        raise ValueError('Overlapping day groups')
    return sets
def stable(s):return hashlib.sha256(s.encode()).hexdigest()[:20]
def parse_route(url):
    soup=page(url)
    route=urllib.parse.unquote(urllib.parse.urlparse(url).path.split('/')[3])
    headers=[text(e) for e in soup.find_all(['h1','h2','h3','h4','h5','h6']) if 'valid from' in text(e).lower()]
    current={parse_date(h) for h in headers if 'current timetable' in h.lower()}
    current.discard(None)
    if len(current)!=1:raise ValueError('Current validity date not unambiguous')
    valid=next(iter(current))
    later={parse_date(h) for h in headers if 'current timetable' not in h.lower()}
    later.discard(None)
    if later:raise ValueError('Multiple timetable validity periods; manual check needed')
    tables=[];matrix=[]
    for table in soup.find_all('table'):
        r=getrows(table)
        if r:tables.append(table);matrix.append(r)
    if not tables:raise ValueError('No timetable tables')
    labels=groups(soup,tables)
    stops={};trips=[]
    for rows,weekdays in zip(matrix,labels):
        for col in range(len(rows[0][1])):
            st=[];prev=-1
            for j,(name,values) in enumerate(rows):
                v=values[col]
                if not v:continue
                sid='nx:'+stable(name.casefold())
                stops[sid]={'id':sid,'n':name}
                times=[]
                for x in v:
                    if prev>=86400:x+=(prev//86400)*86400
                    if x<prev:
                        # Only accept a normal midnight rollover, not a backwards daytime schedule.
                        if prev%86400<18*3600 or x%86400>6*3600:raise ValueError('Non-monotonic times')
                        x+=86400
                    prev=x;times.append(x)
                st.append({'sid':sid,'a':times[0],'d':times[-1],'q':j,'singleTime':len(times)==1})
            if len(st)<2:continue
            if st[-1]['a']-st[0]['d']>36*3600:raise ValueError('Unreasonable journey duration')
            for day in days:
                if day<valid or day.weekday() not in weekdays:continue
                ds=day.strftime('%Y%m%d')
                trips.append({'id':stable(url+'|'+ds+'|'+str(sorted(weekdays))+'|'+str(col)),'route':route,'service':'official-'+ds,'officialDate':ds,'sourceUrl':url,'st':st})
    if not trips:raise ValueError('No published services in date window')
    return route,stops,trips
soup=page(INDEX)
urls=sorted({urllib.parse.urljoin(BASE,a['href']).split('?')[0] for a in soup.select('a[href]') if re.fullmatch(r'/routes/NX/[^/]+/[^/]+/[IO]/?',urllib.parse.urlparse(urllib.parse.urljoin(BASE,a['href'])).path) and urllib.parse.urlparse(urllib.parse.urljoin(BASE,a['href'])).hostname=='timetables.nationalexpress.com'})
if not urls:raise SystemExit('No operator route links')
print('Official NX direction pages:',len(urls),flush=True)
stops={};trips=[];errors=[];success=[]
for i,url in enumerate(urls):
    try:
        route,ss,tt=parse_route(url);stops.update(ss);trips.extend(tt);success.append(url)
        print(i+1,route,len(tt),'journeys',flush=True)
    except Exception as e:
        errors.append({'url':url,'error':str(e)})
        print(i+1,url,str(e),flush=True)
    if len(errors)>=24 and not success:break
if not trips:raise SystemExit('No safely parsed route pages; previous board untouched')
seen=set();unique=[]
for t in trips:
    k=(t['route'],t['officialDate'],tuple((x['sid'],x['a'],x['d']) for x in t['st']))
    if k not in seen:seen.add(k);unique.append(t)
trips=unique
# Known test case: on 13 December 2026 the 13:30 London–Liverpool 541 arrives 20:25.
if dt.date(2026,12,13) in days:
    expected=[t for t in trips if t['route']=='541' and t['officialDate']=='20261213' and t['st'][0]['d']==48600 and 'victoria' in stops[t['st'][0]['sid']]['n'].lower() and 'liverpool' in stops[t['st'][-1]['sid']]['n'].lower() and t['st'][-1]['a']==73500]
    if not expected:raise SystemExit('Known 541 reference journey did not validate; previous board untouched')
out={'generated':dt.datetime.now(dt.timezone.utc).isoformat(),'source':INDEX,'coverage':{'discovered':len(urls),'parsed':len(success),'routes':len({t['route'] for t in trips}),'from':days[0].isoformat(),'through':days[-1].isoformat()},'errors':errors,'models':[{'key':'NX-official','stops':stops,'trips':trips,'cal':{},'ex':{}}]}
Path('national-express-official.json').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
print('Coverage',out['coverage'],flush=True)
