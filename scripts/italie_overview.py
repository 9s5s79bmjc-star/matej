"""Build small hourly, nationwide timetable-position samples from cached public GTFS.
No telemetry is fabricated: nationwide overview holds the last scheduled stop; detailed map uses validated published shapes.
Reservation data remains in its separate dated cache.
"""
import datetime as dt, json, gzip, pathlib, tempfile, shutil, math, sys
from bisect import bisect_left, bisect_right
from zoneinfo import ZoneInfo
ROOT=pathlib.Path('italie-data')
UTC=dt.timezone.utc
MODES=['rail','coach','bus','metro','tram','trolley','ferry','cable','unknown']
MIRROR={'mdb-2666':'it-atm','mdb-895':'it-arst','mdb-2373':'it-palermo','mdb-2008':'it-aspo','mdb-855':'it-trenord','mdb-1294':'it-roma','mdb-3718':'it-trenitalia','mdb-3719':'it-italo','mdb-1047':'it-sard-mare','mdb-3779':'it-messina','mdb-3791':'it-catania','tld-47':'mdb-893','mdb-3740':'mdb-893'}
def stamp(date,tz):return int(dt.datetime.combine(dt.date.fromisoformat(date),dt.time(),tzinfo=tz).timestamp())
def valid(s):return len(s)>2 and isinstance(s[1],(int,float)) and isinstance(s[2],(int,float)) and math.isfinite(s[1]) and math.isfinite(s[2]) and abs(s[1])<=90 and abs(s[2])<=180
def sample(d,p,start,begin,end):
    seq=p[2]
    first=start+seq[0][2];last=start+seq[-1][1]
    lo=max(begin,first);hi=min(end,last)
    if lo>=hi:return None
    # Keep actual arrival/departure knots within the window; interpolate only at boundaries.
    knots=[]
    for i,arr,dep in seq:
        stop=d['stops'][i]
        if not valid(stop):return None
        lat,lon=round(stop[1]*10000),round(stop[2]*10000)
        if not knots or start+arr>knots[-1][0]:knots.append((start+arr,lat,lon))
        if dep>arr:knots.append((start+dep,lat,lon))
    if len(knots)<2:return None
    def at(t):
        for a,b in zip(knots,knots[1:]):
            if a[0]<=t<=b[0]:
                p=b if t==b[0] else a
                return [int(t-begin),p[1],p[2]]
        return None
    a,b=at(lo),at(hi)
    if a is None or b is None:return None
    pts=a[:]
    for t,lat,lon in knots:
        if lo<t<hi:pts.extend([int(t-begin),lat,lon])
    pts.extend(b)
    return pts
def main():
    ix=json.loads((ROOT/'index.json').read_text())
    feeds=[f for f in ix['feeds'] if f.get('status')=='ok']
    byid={f['id']:f for f in feeds}
    feeds=[f for f in feeds if not (MIRROR.get(f['id']) in byid and all(f.get(k)==byid[MIRROR[f['id']]].get(k) for k in ('stops','routes','trips','bounds')))]
    start=int(dt.datetime.now(UTC).replace(hour=0,minute=0,second=0,microsecond=0).timestamp())
    if len(sys.argv)>1:start=int(dt.datetime.fromisoformat(sys.argv[1]).replace(tzinfo=UTC).timestamp())
    count=36;end=start+count*3600
    temp=pathlib.Path(tempfile.mkdtemp(dir=ROOT)); handles=[gzip.open(temp/(str(start+i*3600)+'.jsonl.gz'),'wt',encoding='utf8',compresslevel=5) for i in range(count)]
    sources=[];rows_count=[0]*count;failed=[]
    try:
        for f in feeds:
            try:
                d=json.loads((ROOT/(f['id']+'.json')).read_text());source_index=len(sources)
                tz=ZoneInfo(d.get('tz') or 'Europe/Rome')
                days=[stamp(date,tz) for date in d['dates']]
                buckets=[[] for i in range(count)]
                for di,dep in enumerate(d['departures']):
                    pi,offset,mask=dep[:3];mask=int(mask,0) if isinstance(mask,str) else mask;p=d['patterns'][pi];seq=p[2]
                    if len(seq)<2 or seq[-1][1]<=seq[0][2]:continue
                    r=d['routes'][p[0]];mode=MODES.index(r[2]) if r[2] in MODES else 8
                    lo_day=bisect_right(days,start-offset-seq[-1][1]);hi_day=bisect_left(days,end-offset-seq[0][2])
                    for day in range(lo_day,hi_day):
                        mid=days[day]
                        if not mask&(1<<day):continue
                        base=mid+offset;first=base+seq[0][2];last=base+seq[-1][1]
                        if first>=end or last<=start:continue
                        lo=max(0,(first-start)//3600);hi=min(count-1,(last-1-start)//3600)
                        for hour in range(lo,hi+1):
                            begin=start+hour*3600
                            pts=sample(d,p,base,begin,begin+3600)
                            if pts:buckets[hour].append([di,day,pi,offset,mode,pts])
                sources.append({'id':f['id'],'name':f['name'],'provider':f.get('provider'),'dates':d['dates']})
                for hour,rows in enumerate(buckets):
                    if rows:
                        handles[hour].write(json.dumps([source_index,rows],separators=(',',':'))+'\n')
                        rows_count[hour]+=len(rows)
                print(f['id'],sum(map(len,buckets)),flush=True)
            except Exception as e:failed.append({'id':f['id'],'error':str(e)[:150]});print(f['id'],str(e),flush=True)
    finally:
        for h in handles:h.close()
    if not sources:raise RuntimeError('No valid feeds')
    manifest={'positionMode':'last_stop','dataUpdated':ix.get('updated'),'generated':dt.datetime.now(UTC).isoformat(),'sources':sources,'failed':failed,'modes':MODES,'hours':{str(start+i*3600):{'file':str(start+i*3600)+'.jsonl.gz','rows':rows_count[i]} for i in range(count)}}
    (temp/'index.json').write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':')),encoding='utf8')
    dest=ROOT/'overview';dest.mkdir(exist_ok=True)
    for p in temp.iterdir():shutil.move(p,dest/p.name)
    temp.rmdir()
    keep={x['file'] for x in manifest['hours'].values()}
    for p in dest.glob('*.jsonl.gz'):
        if p.name not in keep:p.unlink()
    print('Overview:',len(sources),'sources,',sum(rows_count),'hourly trip entries,',sum(p.stat().st_size for p in dest.glob('*.gz')),'compressed bytes',flush=True)
if __name__=='__main__':main()
