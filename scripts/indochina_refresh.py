#!/usr/bin/env python3
"""Refresh the three radar layers from dated public Baolau timetable pages.
No authentication, booking, guessed services, or bypass of access restrictions.
"""
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
import json, re, time, urllib.request, urllib.error, urllib.robotparser
from pathlib import Path

UA = 'MatTransportRadar/1.0 (public timetable refresh)'
BASE = 'https://www.baolau.com'
ROUTES = {
    'laos-extra-v10-20261219.js': [
        ('Vientiane','Luang Prabang','train'), ('Luang Prabang','Vientiane','train'),
        ('Vientiane','Luang Prabang','bus'), ('Vientiane','Pakse','bus')],
    'cambodia-extra-v29-20261219.js': [
        ('Siem Reap','Phnom Penh','bus'), ('Phnom Penh','Siem Reap','bus'),
        ('Phnom Penh','Sihanoukville','train'), ('Sihanoukville','Phnom Penh','train'),
        ('Phnom Penh','Sihanoukville','bus'), ('Phnom Penh','Battambang','train'), ('Battambang','Phnom Penh','train')],
    'vietnam-extra-v12-20261219.js': [
        ('Hanoi','Lao Cai','train'), ('Lao Cai','Hanoi','train'),
        ('Hanoi','Da Nang','train'), ('Da Nang','Hanoi','train'),
        ('Hanoi','Ha Giang','bus'), ('Ho Chi Minh','Da Lat','bus'), ('Da Nang','Ho Chi Minh','train'), ('Ho Chi Minh','Da Nang','train'), ('Hanoi','Hue','train'), ('Hue','Hanoi','train'), ('Ho Chi Minh','Nha Trang','train'), ('Hanoi','Hai Phong','train'), ('Hanoi','Ho Chi Minh','train'), ('Hai Phong','Hanoi','train'), ('Hue','Da Nang','train'), ('Da Nang','Hue','train'), ('Ho Chi Minh','Phan Thiet','train'), ('Phan Thiet','Ho Chi Minh','train'), ('Nha Trang','Ho Chi Minh','train')]
}
MARK = re.compile(r'(/\*INDO_REFRESH_BEGIN\*/)(.*?)(/\*INDO_REFRESH_END\*/)', re.S)
class Rows(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows=[]; self.row=None; self.cell=None; self.head=False; self.headings=[]
    def handle_starttag(self, tag, attrs):
        a=dict(attrs)
        if tag=='h1': self.head=True; self.headings.append('')
        if tag=='tr':
            if self.row is None and {'result','direct'} <= set(a.get('class','').split()):
                self.row={'classes':a.get('class','').split(),'cells':[],'op':''}
        if self.row is not None:
            if tag=='td':
                self.cell=''; 
            elif tag=='img' and self.cell is not None and not self.row['cells'] and not self.row['op']:
                self.row['op']=a.get('alt','').strip()
    def handle_endtag(self, tag):
        if tag=='h1': self.head=False
        if tag=='td' and self.row is not None and self.cell is not None:
            self.row['cells'].append(' '.join(self.cell.split())); self.cell=None
        if tag=='tr' and self.row is not None:
            self.rows.append(self.row); self.row=None; self.cell=None
    def handle_data(self, data):
        if self.head: self.headings[-1]+=' '+data
        if self.cell is not None: self.cell+=' '+data
TIME=re.compile(r'(?<!\d)([01]?\d|2[0-3]):([0-5]\d)\s+[A-Za-z]{2},?\s+(\d{1,2})/(\d{1,2})(?!\d)')
def minutes(s, day, arrival=False):
    m=TIME.search(s)
    if not m: return None
    h,mi,d,mo=map(int,m.groups())
    for k in range(4 if arrival else 1):
        cand=day+timedelta(days=k)
        if (d,mo)==(cand.day,cand.month): return h*60+mi+k*1440
    return None

def parse(body, day, a, b, mode, url):
    p=Rows(); p.feed(body)
    expected=day.strftime('%d %B %Y')
    if not any('Results from' in h and expected in ' '.join(h.split()) for h in p.headings):
        return []
    out=[]
    for row in p.rows:
        cells=row['cells']; op=row['op']
        if mode not in row['classes'] or len(cells)<6 or not op: continue
        dep=minutes(cells[1],day); arr=minutes(cells[2],day,True)
        if dep is None or arr is None or not 0<arr-dep<=4320: continue
        duration=re.search(r'(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?$',cells[3])
        if not duration or not any(duration.groups()): continue
        planned=int(duration[1] or 0)*60+int(duration[2] or 0)
        if abs(planned-(arr-dep))>5: continue
        text=cells[5].lower()
        status='not-open' if 'not yet open' in text else 'sold-out' if 'sold out' in text else 'listed' if re.search(r'\d',text) else ''
        if not status: continue
        code=''; kind='bus'
        if mode=='train':
            m=re.search(r'\b(?:[A-Z]{1,3}\d{1,4}|[A-Z]{2,4}-[A-Z]{2,4})\b',cells[0])
            if not m: continue
            code=m[0]; kind='sleeperRail' if code.startswith('SP') else 'rail'
        elif re.search(r'sleeper|hotel bus',cells[0]+' '+cells[4],re.I): kind='sleeperBus'
        elif re.search(r'minivan|limousine|mini van',cells[0]+' '+cells[4],re.I): kind='van'
        def stop(s):
            m=TIME.search(s)
            return s[m.end():].strip() if m else ''
        out.append(dict(date=day.isoformat(),a=a,b=b,mode=kind,op=op,code=code,dep=dep,arr=arr,
                        status=status,price=cells[5] if status=='listed' else '',url=url,pickup=stop(cells[1]),dropoff=stop(cells[2])))
    return out

def request(url):
    req=urllib.request.Request(url,headers={'User-Agent':UA,'Accept':'text/html, text/plain;q=0.9'})
    with urllib.request.urlopen(req,timeout=18) as r:
        if not r.geturl().startswith(BASE+'/'): raise ValueError('unexpected redirect')
        return r.read(4_000_000).decode('utf-8','replace')
def key(r):
    return tuple(r[k] for k in ('date','a','b','op','code','dep','arr'))
def main():
    today=datetime.now(timezone(timedelta(hours=7))).date()
    robot=urllib.robotparser.RobotFileParser()
    try: robot.parse(request(BASE+'/robots.txt').splitlines())
    except Exception as e:
        print('Cannot check access rules; retaining existing data:',e); return
    delay=max(2,robot.crawl_delay(UA) or 0)
    stop=False
    for filename,routes in ROUTES.items():
        path=Path(filename); original=path.read_text(); m=MARK.search(original)
        if not m: raise ValueError('missing refresh block '+filename)
        old=json.loads(m[2]); data={key(r):r for r in old if r['date']>=(today-timedelta(days=3)).isoformat()}
        verified=0
        # Keep normal near-term refresh, add one rotating future date and the March target.
        target=(datetime(2027,3,31).date()-today).days
        far=target if target>7 and today.toordinal()%2==0 else 8+today.toordinal()%85
        for offset in sorted(set((0,3,7,far))):
            day=today+timedelta(days=offset)
            for a,b,mode in routes:
                if stop: break
                slug=lambda s:s.lower().replace(' ','-')
                url=f'{BASE}/en/s/{slug(a)}/{slug(b)}/{mode}/{day}/'
                if not robot.can_fetch(UA,url): print('Not allowed by robots:',url); continue
                try:
                    time.sleep(delay); found=parse(request(url),day,a,b,mode,url)
                    for r in found: data[key(r)]=r
                    verified+=len(found); print(day,a,b,mode,len(found))
                except urllib.error.HTTPError as e:
                    print('Source HTTP',e.code,url)
                    if e.code in (401,403,429): stop=True
                except Exception as e: print('Source unavailable',url,type(e).__name__)
        if not verified:
            print(filename,'no verified new rows; unchanged'); continue
        value=json.dumps(sorted(data.values(),key=key),ensure_ascii=False,separators=(',',':'))
        path.write_text(original[:m.start(2)]+value+original[m.end(2):])
        print(filename,verified,'verified dated rows')
if __name__=='__main__': main()
