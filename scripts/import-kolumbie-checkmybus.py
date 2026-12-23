"""Import public date-specific bus timetables only, respecting access restrictions."""
import datetime as dt, json, os, re, time, unicodedata, urllib.request, urllib.robotparser, urllib.error
from bs4 import BeautifulSoup
from zoneinfo import ZoneInfo
DIR='kolumbie-data'
TODAY=dt.datetime.now(ZoneInfo('America/Bogota')).date()
AGENT='PublicTransitRadar/1.0 (public timetable reader)'
BASE='https://www.checkmybus.co'
rp=urllib.robotparser.RobotFileParser(BASE+'/robots.txt')
try: rp.read()
except Exception as e: print('CheckMyBus robots unavailable',e);raise SystemExit(0)
def norm(s):
    return re.sub(r'[^a-z0-9]+','-', ''.join(ch for ch in unicodedata.normalize('NFD',s.lower()) if unicodedata.category(ch)!='Mn')).strip('-')
cities=json.load(open(DIR+'/reservation-cities.json'))
codes={norm(v):k for k,v in cities.items()}
def city_code(s):
    parts=[norm(x) for x in s.split(',')]
    for part in reversed(parts):
        if part in codes:return codes[part]
    q=norm(s)
    for k in sorted(codes,key=len,reverse=True):
        if q==k or q.endswith('-'+k):return codes[k]
def stamp(day,month,year,hour,minute,ap):
    return dt.datetime(int(year),int(month),int(day),int(hour)%12+(12 if ap.lower()=='p' else 0),int(minute))
pattern=re.compile(r'Un Bus de ([^\n]+?) sale de ([^\n]+?) \(Colombia\) a las (\d{1,2})/(\d{1,2})/(\d{4}) (\d{1,2}):(\d\d):\d\d\s*([ap])\.\s*m\.\s*hacia ([^\n]+?) \(Colombia\) llegando a las (\d{1,2})/(\d{1,2})/(\d{4}) (\d{1,2}):(\d\d):\d\d\s*([ap])\.\s*m\.',re.I)
paths=json.load(open(DIR+'/checkmybus-paths.json'))
existing=[]
try:existing=json.load(open(DIR+'/reservations.json'))
except Exception:pass
new=[]
for url in paths[:42]:
    if not url.startswith(BASE+'/') or not rp.can_fetch(AGENT,url):continue
    try:
        req=urllib.request.Request(url,headers={'User-Agent':AGENT,'Accept-Language':'es-CO,es;q=0.9'})
        with urllib.request.urlopen(req,timeout=18) as r:
            soup=BeautifulSoup(r.read(),'html.parser')
    except urllib.error.HTTPError as e:
        print(url,e)
        if e.code in (401,403,429):
            print('Source declined automated access; no further requests this run.');break
        continue
    except Exception as e:print(url,e);continue
    txt=' '.join(soup.stripped_strings)
    for m in pattern.finditer(txt):
        op,fr,*_=m.groups()
        a,b=city_code(m[2]),city_code(m[9])
        if not a or not b or a==b:continue
        try:d=stamp(*m.groups()[2:8]);e=stamp(*m.groups()[9:15])
        except ValueError:continue
        n=round((e-d).total_seconds()/60)
        if not TODAY-dt.timedelta(days=2)<=d.date()<=TODAY+dt.timedelta(days=10) or not 0<n<=2880:continue
        new.append({'a':a,'b':b,'day':d.strftime('%Y%m%d'),'operator':op,'dep':d.strftime('%H:%M'),'arr':e.strftime('%H:%M'),'from':fr,'to':m[9],'duration':f'{n//60}h {n%60}m','path':url,'source':'CheckMyBus'})
    time.sleep(1.0)
key=lambda x:tuple(x.get(k,'') for k in ['a','b','day','operator','dep','arr'])
if new:
    out=list({key(x):x for x in existing+new if (TODAY-dt.timedelta(days=2)).strftime('%Y%m%d')<=x.get('day','')<=(TODAY+dt.timedelta(days=10)).strftime('%Y%m%d')}.values())
    with open(DIR+'/reservations.json.tmp','w',encoding='utf-8') as f:json.dump(out,f,ensure_ascii=False,separators=(',',':'))
    os.replace(DIR+'/reservations.json.tmp',DIR+'/reservations.json')
print('CheckMyBus dated public departures:',len(new))
