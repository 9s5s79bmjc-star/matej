import json, pathlib, urllib.request, urllib.parse, datetime, time, re, collections
from html.parser import HTMLParser
from zoneinfo import ZoneInfo
root=pathlib.Path('toledo-data')
date=datetime.datetime.now(ZoneInfo('Europe/Madrid')).date().isoformat()
net=json.loads((root/'network.json').read_text())
trips=json.loads((root/(date+'.json')).read_text())
counts=collections.Counter(s[0] for t in trips for s in t[4])
ids=list(dict.fromkeys(['25','172','1']+[k for k,_ in counts.most_common(12)]))[:12]
class Table(HTMLParser):
    def __init__(self):
        super().__init__();self.row=None;self.cell=None;self.rows=[];self.visible=[];self.skip=0
    def handle_starttag(self,t,a):
        if t in ('style','script'): self.skip+=1
        if t=='tr':self.row=[]
        if t in ('td','th') and self.row is not None:self.cell=[]
    def handle_endtag(self,t):
        if t in ('style','script'):self.skip=max(0,self.skip-1)
        if t in ('td','th') and self.cell is not None:
            self.row.append(' '.join(self.cell).strip());self.cell=None
        if t=='tr' and self.row is not None:self.rows.append(self.row);self.row=None
    def handle_data(self,d):
        if self.skip:return
        if self.cell is not None:self.cell.append(d.strip())
        if d.strip():self.visible.append(d.strip())
def stamp():return datetime.datetime.now(datetime.timezone.utc).isoformat()
out={}
for sid in ids:
    if sid not in net['stops']:continue
    try:
        u='https://www.toledo.es/lineas-bus-mapa/?'+urllib.parse.urlencode({'idparada':sid})
        req=urllib.request.Request(u,headers={'User-Agent':'Toledo public transit timetable reader/1.0'})
        with urllib.request.urlopen(req,timeout=12) as r:h=r.read(500000).decode('utf-8','replace')
        p=Table();p.feed(h);rows=[]
        for row in p.rows:
            if len(row)<2:continue
            line=row[0].strip();m=re.fullmatch(r'(\d+)\s*minutos?',row[1].strip(),re.I)
            if re.fullmatch(r'L[A-Z]?\d+[A-Z]?',line,re.I) and m:rows.append({'line':line,'minutes':int(m.group(1))})
        status='ok' if rows else 'over40' if re.search(r'superior a 40 minutos',' '.join(p.visible),re.I) else 'unavailable'
        out[sid]={'at':stamp(),'status':status,'arrivals':rows}
    except Exception as e:
        print(sid,type(e).__name__);out[sid]={'at':stamp(),'status':'unavailable','arrivals':[]}
        if getattr(e,'code',None) in (403,429):break
    time.sleep(1.5)
print('Stops checked:',len(out),'with arrivals:',sum(bool(v['arrivals']) for v in out.values()))
if not any(v['status'] in ('ok','over40') for v in out.values()):raise RuntimeError('No verified arrival results')
(root/'realtime.json').write_text(json.dumps({'source':'https://www.toledo.es/lineas-bus-mapa/','updated':stamp(),'stops':out},ensure_ascii=False,separators=(',',':')),encoding='utf-8')
