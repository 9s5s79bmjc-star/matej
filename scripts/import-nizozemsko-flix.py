import datetime as dt,gzip,json,os
from zoneinfo import ZoneInfo
from collections import Counter
from pathlib import Path
src=Path('flixbus/data-eu.js').read_text(encoding='utf-8')
prefix='window.FLIX_DATA.push('
assert src.startswith(prefix), 'Unexpected published Flix data format'
body=json.loads(src[len(prefix):].strip().removesuffix(');'))
assert body['region']=='eu'
today=dt.datetime.now(ZoneInfo('Europe/Amsterdam')).date()
keys={(today+dt.timedelta(days=i)).strftime('%Y%m%d') for i in range(-2,15)}
# NL stop-timezone is preferred. Some feeds omit it; use an approximate Dutch
# geographic outline to retain border-region services without inventing stops.
outline=[(3.35,51.25),(3.85,51.19),(4.20,51.37),(4.39,51.46),(4.78,51.42),(5.14,51.44),(5.83,51.25),(5.70,50.75),(6.09,50.76),(6.29,51.36),(6.20,51.86),(6.85,52.07),(7.13,52.21),(7.04,52.63),(7.22,53.27),(6.91,53.47),(6.19,53.60),(5.63,53.53),(4.69,53.22),(4.14,52.70),(3.80,52.01),(3.35,51.50)]
def inside(lon,lat):
    c=False
    for (x,y),(xx,yy) in zip(outline,outline[1:]+outline[:1]):
        if (y>lat)!=(yy>lat) and lon<(xx-x)*(lat-y)/(yy-y)+x:c=not c
    return c
def nl(s):
    return s[4]=='Europe/Amsterdam' or inside(s[2],s[1])
stops={};routes={};trips=[];counts=Counter()
for tid,label,tz,dk,ss in body['trips']:
    if not any(nl(body['stops'][x[1]]) for x in ss if x[1] in body['stops']):continue
    shifts={}
    for d,epoch in body['days'][dk]:
        if d not in keys:continue
        stamp=dt.datetime.fromtimestamp(epoch,ZoneInfo('Europe/Amsterdam'))
        base=dt.datetime.strptime(d,'%Y%m%d').replace(tzinfo=ZoneInfo('Europe/Amsterdam'))
        shift=round((stamp-base).total_seconds())
        shifts.setdefault(shift,[]).append(d)
    if not shifts:continue
    rid='FLIX:'+label
    routes[rid]=[label,'FlixBus',3,'FlixBus','https://www.flixbus.nl/','https://www.flixbus.nl/']
    dest=body['stops'][ss[-1][1]][0]
    for shift,dates in shifts.items():
        out=[]
        for seq,sid,a,b,*rest in ss:
            st=body['stops'][sid];key='FLIX:'+sid
            stops[key]=[st[0],st[1],st[2],st[3],'']
            out.append([key,a+shift,b+shift,'','','','',seq])
        if len(out)>=2:
            trips.append(['FLIX:'+tid+(f':{shift}' if shift else ''),rid,label,dest,sorted(dates),out])
            counts.update(dates)
assert trips, 'No valid FlixBus trips for NL'
os.makedirs('nizozemsko-data',exist_ok=True)
with gzip.open('nizozemsko-data/flixbus.json.gz','wt',encoding='utf-8') as f:json.dump({'source':body['source'],'generated':body['generated'],'dates':sorted(counts),'stops':stops,'routes':routes,'trips':trips,'booking':{},'license':'ODbL 1.0; FlixMobility Tech GmbH'},f,separators=(',',':'),ensure_ascii=False)
print('FLIX NL:',len(trips),'templates',len(stops),'stops',len(routes),'lines', 'dated services',sum(counts.values()),'dates',dict(sorted(counts.items())))
