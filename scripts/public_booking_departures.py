"""Read explicitly dated public departure tables. Never book, authenticate or evade access restrictions."""
import datetime as dt, json, pathlib, re, time, urllib.request, urllib.parse, urllib.robotparser, urllib.error
from bs4 import BeautifulSoup
from zoneinfo import ZoneInfo
ROOT=pathlib.Path(__file__).resolve().parents[1]/'booking-data'
TODAY=dt.date.today()
QUARTER_END=dt.date(2027,3,31)
# Keep the normal rolling horizon after the requested quarter ends.
HORIZON=max(TODAY+dt.timedelta(days=10),QUARTER_END)
UA='PublicTransportRadar/1.0 (+https://github.com/9s5s79bmjc-star/matej/issues)'
HOST='www.busbud.com'
MONTHS={m.lower():i for i,m in enumerate(['January','February','March','April','May','June','July','August','September','October','November','December'],1)}
DATE=re.compile(r'Next (?:bus |train |ferry )?departures (?:for|from) .+? on (?:(?P<m1>[A-Za-z]+) (?P<d1>\d{1,2})|(?P<d2>\d{1,2}) (?P<m2>[A-Za-z]+))\b(?:,?\s+(?P<year>20\d{2})\b)?',re.I)
def date_label(s):
    m=DATE.search(s or '')
    if not m:return None
    month=MONTHS.get((m['m1'] or m['m2']).lower())
    if not month:return None
    explicit_year=m['year']
    years=(int(explicit_year),) if explicit_year else (TODAY.year,TODAY.year+1,TODAY.year-1)
    # Distant dates require an explicit year. Never attach a speculative year
    # to an undated public marketing timetable.
    limit=HORIZON if explicit_year else TODAY+dt.timedelta(days=10)
    for year in years:
        try:d=dt.date(year,month,int(m['d1'] or m['d2']))
        except ValueError:continue
        if TODAY-dt.timedelta(days=1)<=d<=limit:return d.isoformat()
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
    return t if 5<=t<=4320 else None
def parse(body,item):
    soup=BeautifulSoup(body,'html.parser');out=[]
    for table in soup.select('table'):
        # Historical search examples are not current reservation offers, even if they contain a date.
        section=table.find_previous('h2')
        if section and re.search(r'previously seen|past searches|previous journeys|historical',section.get_text(' ',strip=True),re.I):continue
        heads=[x.get_text(' ',strip=True) for x in table.select('caption,thead')]
        if table.find_previous(string=DATE):heads.append(str(table.find_previous(string=DATE)))
        day=next((v for v in map(date_label,heads) if v),None)
        if not day:continue
        header=' '.join(x.get_text(' ',strip=True).lower() for x in table.select('th'))
        if 'departure time' not in header or 'arrival time' not in header or 'trip duration' not in header:continue
        for tr in table.select('tr'):
            cells=tr.find_all('td',recursive=False)
            if len(cells)<7:continue
            val=[c.get_text(' ',strip=True) for c in cells]
            op=val[0] or ' '.join(x.get('alt','') for x in cells[0].select('img[alt]'))
            if not op or '+' in op or len(op)>100:continue
            mode=val[1].lower()
            if any(x in mode for x in ('carpool','flight','plane','transfer')):continue
            # A Busbud bus route may leave the icon-only vehicle cell blank. Never infer mode on mixed train routes.
            kind='bus' if 'bus' in mode or ('/bus-' in item['url'] and 'train' not in mode and 'ferry' not in mode) else 'train' if 'train' in mode else 'ferry' if 'ferry' in mode else None
            if not kind or 'train' in mode and 'bus' in mode:continue
            a,b=clock(val[2]),clock(val[5]);length=duration(val[4])
            if not a or not b or not length or not val[3] or not val[6]:continue
            if item.get('tz') and item.get('arrivalTz'):
                try:
                    start=dt.datetime.fromisoformat(day+'T'+a).replace(tzinfo=ZoneInfo(item['tz']))
                    end=(start.astimezone(dt.timezone.utc)+dt.timedelta(minutes=length)).astimezone(ZoneInfo(item['arrivalTz']))
                    if end.strftime('%H:%M')!=b:continue
                except (ValueError,KeyError):continue
            out.append(dict(item,date=day,operator=op,dep=a,arr=b,from_=val[3][:200],to=val[6][:200],duration=length,kind=kind,seen=TODAY.isoformat()))
    for r in out:r['from']=r.pop('from_')
    return out
def fetch(url,max_bytes=3_500_000):
    p=urllib.parse.urlsplit(url)
    if p.scheme!='https' or p.hostname!=HOST:raise ValueError('unapproved host')
    req=urllib.request.Request(url,headers={'User-Agent':UA,'Accept-Language':'en-GB,en;q=0.9','Accept':'text/html'})
    with urllib.request.urlopen(req,timeout=22) as r:
        if urllib.parse.urlsplit(r.geturl()).hostname!=HOST:raise ValueError('unexpected redirect')
        b=r.read(max_bytes+1)
        if len(b)>max_bytes:raise ValueError('response too large')
        return b.decode(r.headers.get_content_charset() or 'utf-8','replace')
def main():
    catalog=json.loads((ROOT/'catalog.json').read_text())
    output=ROOT/'rows.json'
    old=json.loads(output.read_text()) if output.exists() else {'rows':[]}
    blocked=old.get('blocked_until','')
    now_utc=dt.datetime.now(dt.timezone.utc)
    if blocked and blocked>now_utc.isoformat():
        print('Provider cooldown until',blocked);return
    blocked=''
    rp=urllib.robotparser.RobotFileParser('https://'+HOST+'/robots.txt')
    try:rp.parse(fetch(rp.url,500000).splitlines())
    except urllib.error.HTTPError as e:
        if e.code==404:rp.allow_all=True
        else:print('robots unavailable:',e);return
    except Exception as e:print('robots unavailable:',e);return
    # Visit newly registered routes first, then the least recently attempted routes.
    # Keep the existing per-run request bound; record failed attempts so one bad route cannot starve the rest.
    # Other operators' hand-verified snapshots expire naturally. This importer is for Busbud only.
    catalog=[x for x in catalog if not x.get('manualOnly') and urllib.parse.urlsplit(x.get('url','')).hostname==HOST]
    core=[x for x in catalog if x['area'] in ('coach','uk','pl')]
    extra=[x for x in catalog if x['area'] not in ('coach','uk','pl')]
    checks=dict(old.get('checks',{}))
    seen={}
    for r in old.get('rows',[]):
        url=r.get('url','');seen[url]=max(seen.get(url,''),r.get('seen',''))
    def priority(item):
        url=item['url'];last=checks.get(url,{}).get('checked','')
        return (0 if item.get('added') and not last else 1,last or seen.get(url,''),url)
    chosen=core+sorted(extra,key=priority)[:48]
    fresh=[];wait=max(2,rp.crawl_delay(UA) or rp.crawl_delay('*') or 0)
    if wait>60:print('crawl delay too high for batch');return
    for item in chosen:
        url=item['url']
        attempt=dt.datetime.now(dt.timezone.utc).isoformat()
        if not rp.can_fetch(UA,url):
            checks[url]={'checked':attempt,'status':'robots-disallowed','count':0}
            print('robots disallows',url);continue
        try:
            found=parse(fetch(url),item)
            fresh.extend(found)
            checks[url]={'checked':attempt,'status':'ok' if found else 'no-dated-offers','count':len(found)}
            print(url,len(found),'dated departures',flush=True)
        except urllib.error.HTTPError as e:
            checks[url]={'checked':attempt,'status':'http-error','http':e.code,'count':0}
            print(url,e,flush=True)
            if e.code in (401,403,429):
                blocked=(dt.datetime.now(dt.timezone.utc)+dt.timedelta(hours=24)).isoformat()
                print('Provider blocks requests; pausing this host for 24 hours',flush=True)
                break
        except Exception as e:
            checks[url]={'checked':attempt,'status':'source-error','count':0}
            print(url,str(e)[:160],flush=True)
        time.sleep(wait)
    lo=(TODAY-dt.timedelta(days=2)).isoformat();hi=HORIZON.isoformat() # Preserve explicitly dated future offers through March.
    key=lambda r:tuple(r.get(k,'') for k in ('a','b','date','operator','dep','arr','from','to','checkIn'))
    refreshed={(r['a'],r['b'],r['date']) for r in fresh}
    retained=[r for r in old.get('rows',[]) if r.get('manualOnly') or (r.get('a'),r.get('b'),r.get('date')) not in refreshed]
    merged=list({key(r):r for r in retained+fresh if lo<=r.get('date','')<=hi}.values())
    now=dt.datetime.now(dt.timezone.utc).isoformat()
    if fresh or len(merged)!=len(old.get('rows',[])) or checks!=old.get('checks',{}) or blocked!=old.get('blocked_until',''):
        updated=now if fresh else old.get('updated',now)
        tmp=output.with_suffix('.tmp');tmp.write_text(json.dumps({'updated':updated,'checked':now,'checks':checks,'blocked_until':blocked,'rows':merged},ensure_ascii=False,separators=(',',':'))+'\n');tmp.replace(output)
    print('Fresh:',len(fresh),'Retained:',len(merged))
if __name__=='__main__':main()
