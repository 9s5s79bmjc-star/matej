import datetime as dt, json, os, re, time, urllib.parse, urllib.request, urllib.robotparser, urllib.error
from zoneinfo import ZoneInfo
from bs4 import BeautifulSoup
from concurrent.futures import ThreadPoolExecutor
TODAY=dt.datetime.now(ZoneInfo('America/Bogota')).date()
DIR='kolumbie-data'
agent='PublicTransitRadar/1.0 (public timetable reader)'
base='https://www.busbud.com'
rp=urllib.robotparser.RobotFileParser(base+'/robots.txt')
try: rp.read()
except Exception as e: print('robots unavailable:',e);raise SystemExit(0)
def get(url):
    if not rp.can_fetch(agent,url):return None
    try:
        req=urllib.request.Request(url,headers={'User-Agent':agent,'Accept-Language':'es-CO,es;q=0.9'})
        with urllib.request.urlopen(req,timeout=22) as r:
            return BeautifulSoup(r.read(),'html.parser')
    except urllib.error.HTTPError as e:
        print(url,e)
        if e.code in (401,403,429): raise SystemExit('Busbud does not permit this automated request; no further attempts in this run')
        return None
    except Exception as e:print(url,str(e)[:160]);return None
def route_links(soup):
    if not soup:return []
    out=[]
    for a in soup.select('a[href]'):
        p=urllib.parse.urljoin(base,a['href']).split('?')[0]
        if re.fullmatch(r'https://www\.busbud\.com/es(?:-419|-co|-us)?/autobus-[^/]+/r/[0-9a-z]+-[0-9a-z]+',p):
            out.append(re.sub(r'/es(?:-co|-us)?/','/es-419/',p))
    return out
paths=json.load(open(DIR+'/reservation-paths.json'))
country=get(base+'/es-419/country/co')
paths+=route_links(country)
cities=[]
if country:
    for a in country.select('a[href]'):
        p=urllib.parse.urljoin(base,a['href']).split('?')[0]
        if re.fullmatch(r'https://www\.busbud\.com/es-419/autobus-[^/]+/c/[0-9a-z]+',p):cities.append(p)
for p in list(dict.fromkeys(cities))[:24]:
    paths+=route_links(get(p));time.sleep(.4)
paths=list(dict.fromkeys(paths))[:72]
months={m:i for i,m in enumerate('enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(),1)}
def getdate(text):
    m=re.search(r'(?:el|del)\s+(\d{1,2})\s+de\s+('+'|'.join(months)+r')',text.lower())
    if not m:return None
    for year in [TODAY.year,TODAY.year+1,TODAY.year-1]:
        try:d=dt.date(year,months[m[2]],int(m[1]))
        except ValueError:continue
        if TODAY-dt.timedelta(days=2)<=d<=TODAY+dt.timedelta(days=10):return d.strftime('%Y%m%d')
def parse(url):
    soup=get(url)
    if not soup:return []
    a,b=url.rsplit('/',1)[1].split('-')
    out=[]
    for table in soup.select('table'):
        heads=table.find_previous(['h2','h3','h4','h5','caption'])
        day=getdate(heads.get_text(' ',strip=True)) if heads else None
        if not day:
            caption=table.find('caption')
            if caption:day=getdate(caption.get_text(' ',strip=True))
        if not day:continue
        for tr in table.select('tr'):
            cells=tr.find_all('td',recursive=False)
            if len(cells)<7:continue
            val=[c.get_text(' ',strip=True) for c in cells]
            op=val[0] or ' '.join(x.get('alt','') for x in cells[0].select('img[alt]'))
            if not op or '+' in op or 'autob' not in val[1].lower():continue
            if not all(re.fullmatch(r'\d{1,2}:\d\d',val[i]) for i in [2,5]):continue
            out.append(dict(a=a,b=b,day=day,operator=op,dep=val[2],arr=val[5],from_=val[3],to=val[6],duration=val[4],path=url))
    for x in out:x['from']=x.pop('from_')
    print(url,len(out))
    return out
old=[]
try:old=json.load(open(DIR+'/reservations.json'))
except Exception:pass
with ThreadPoolExecutor(max_workers=3) as pool:
    new=[x for batch in pool.map(parse,paths) for x in batch]
key=lambda x:tuple(x.get(k,'') for k in ['a','b','day','operator','dep','arr'])
valid=lambda x:(TODAY-dt.timedelta(days=2)).strftime('%Y%m%d')<=x.get('day','')<=(TODAY+dt.timedelta(days=10)).strftime('%Y%m%d')
merged=list({key(x):x for x in old+new if valid(x)}.values())
if new:
    with open(DIR+'/reservations.json.tmp','w') as f:json.dump(merged,f,ensure_ascii=False,separators=(',',':'))
    os.replace(DIR+'/reservations.json.tmp',DIR+'/reservations.json')
print('New published dated departures:',len(new),'retained:',len(merged))
