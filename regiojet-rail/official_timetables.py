"""The public RegioJet WEB line timetable is a separately published schedule.
Apply its explicit dated exceptions only; extend verified international routes,
and introduce distinct foreign departures missing from national GTFS feeds.
Never infer recurrence from a single booking response.
"""
from pathlib import Path
import urllib.request,json,time
from collections import defaultdict
from datetime import date as calendar_date,timedelta
from enrich import station_map,point,normalize,dist
BASE="https://brn-ybus-pubapi.sa.cz/restapi/consts"
# Exact public WEB line numbers identified in the operator's station catalog.
HUBS=(372825000,3741302011,5404232005,7998876003,5990046024)
NAMES={260,2600,2700,2701,2702,270,271,272,11755}
# These annual R9 rows were also verified in direct city-to-city booking
# responses for multiple weekday/weekend dates, unlike calendar discrepancies.
REGIONAL_CONFIRMED={8944787273:"R 1401",8944787277:"R 1421",8944787284:"R 1425",8944787303:"R 1412"}
# These foreign-only / international trains are explicitly published even where
# the national CZ feed has no train. Other unmatched schedules are not invented.
ALLOW_NEW={"RJ 1065","RJ 1068","RJ 1005","RJ 1014"}
ALIAS={"RJ 1005/1028":"RJ 1005","RJ 1029/1014":"RJ 1014"}
def get(path,cache=None):
    f=Path(cache)/("timetable-"+path.replace("/","-")+".json") if cache else None
    if f and f.exists():return json.loads(f.read_text())
    time.sleep(.8)
    q=urllib.request.Request(BASE+"/timetables/"+path,headers={"Accept":"application/json","X-Lang":"cs","X-Application-Origin":"WEB","User-Agent":"RegioJet timetable map/1.1"})
    with urllib.request.urlopen(q,timeout=22) as z:d=json.load(z)
    if f:f.write_text(json.dumps(d,ensure_ascii=False))
    return d
def download(cache=None):
    groups={};failed=[]
    for number in sorted(NAMES):
        try:
            rows=get("WEB/"+str(number),cache)
            for tid in {r["timetableId"] for r in rows}:
                codes=get(str(tid)+"/time-codes",cache)
                groups[(number,tid)]=([r for r in rows if r["timetableId"]==tid],codes)
        except Exception as e:failed.append((number,str(e)[:120]))
    return groups,failed
def easter(y):
    a=y%19;b=y//100;c=y%100;d=b//4;e=b%4;f=(b+8)//25;g=(b-f+1)//3;h=(19*a+b-d-g+15)%30;i=c//4;k=c%4;l=(32+2*e+2*i-h-k)%7;m=(a+11*h+22*l)//451;x=h+l-7*m+114
    return calendar_date(y,x//31,x%31+1)
def holiday(d):
    fixed={(1,1),(5,1),(5,8),(7,5),(7,6),(9,28),(10,28),(11,17),(12,24),(12,25),(12,26)}
    return (d.month,d.day) in fixed or d in (easter(d.year)-timedelta(days=2),easter(d.year)+timedelta(days=1))
def valid_day(day,row,codes):
    if not row.get("validFrom","")<=day<=row.get("validTo",""):return False
    d=calendar_date.fromisoformat(day);h=holiday(d);w=d.isoweekday();symbols=set(row.get("symbols",[]))
    if symbols-{"x","+","1","2","3","4","5","6","7"}:return None
    normal=not symbols or str(w) in symbols or ("x" in symbols and w<=5 and not h) or ("+" in symbols and (w==7 or h))
    also=False
    for mark in row.get("timeCodes",[]):
        items=codes.get(mark)
        if items is None:return None
        if any(x.get("type") not in {"INCLUDING","EXCLUDING","INCLUDING_ALSO"} or not x.get("from") or not x.get("to") for x in items):return None
        includes=[x for x in items if x["type"]=="INCLUDING"]
        if includes and not any(x["from"]<=day<=x["to"] for x in includes):return False
        if any(x["type"]=="EXCLUDING" and x["from"]<=day<=x["to"] for x in items):return False
        also|=any(x["type"]=="INCLUDING_ALSO" and x["from"]<=day<=x["to"] for x in items)
    return normal or also
def stops(row,stations):
    ss=[];last=-1;offset=0
    def parse(s):
        if not s:return None
        try:
            h,m,sec=s.split(":");return int(h)*3600+int(m)*60+int(float(sec))
        except (ValueError,TypeError):return None
    for s in sorted(row["stations"],key=lambda x:x["index"]):
        a,b=parse(s.get("arrival")),parse(s.get("departure"))
        if a is None and b is None:continue
        if a is None:a=b
        if b is None:b=a
        a+=offset;b+=offset
        while a<last:a+=86400;b+=86400;offset+=86400
        if b<a:b+=86400;offset+=86400
        st=stations.get(s["stationId"],{});p=point(st)
        if not p:return []
        ss.append([st.get("fullname") or st.get("name"),a,b,p,"",None]);last=b
    return ss
def match(a,b,base,other):
    return min(abs(base+a[1]-other-b[1]),abs(base+a[2]-other-b[2]),abs(base+a[1]-other-b[2]),abs(base+a[2]-other-b[1]))<=600 and dist(a[3],b[3])<=1.5
def merge(dataset,groups,locations,owned):
    station=station_map(locations);starts=dataset["starts"];dates=dataset["dates"];trips=dataset["trips"]
    index=defaultdict(list)
    for i,t in enumerate(trips):
        if not t["name"].startswith(("RJ ","R ")):continue
        for day in t["days"]:index[(normalize(t["name"]),day)].append(i)
    patched={};new=[];extended=added=matched=unmatched=0;patterns=0
    added_by_name=defaultdict(int);unmatched_by_name=defaultdict(int)
    daily=defaultdict(list)
    for i,t in enumerate(trips):
        for day in t["days"]:daily[day].append(i)
    for (number,tid),(rows,code_rows) in groups.items():
        codes={c["mark"]:c.get("items",[]) for c in code_rows}
        for row in rows:
            if row.get("carrierId") not in owned:continue
            name=ALIAS.get(row.get("connectionCode"),row.get("connectionCode"))
            if not name or not name.startswith(("RJ ","R ")):continue
            ss=stops(row,station)
            if len(ss)<2:continue
            patterns+=1
            for day,date in enumerate(dates):
                if not valid_day(date,row,codes):continue
                start=starts[day];opts=[];any_on_day=False
                for d in range(max(0,day-1),min(len(dates),day+2)):
                    for i in index[(normalize(name),d)]:
                        t=patched.get((i,d),trips[i] if i<len(trips) else new[i-len(trips)])
                        ts=t["stops"];st=starts[d]
                        if st+ts[-1][2]<start+ss[0][1]-1200 or st+ts[0][1]>start+ss[-1][2]+1200:continue
                        any_on_day=True
                        count=sum(any(match(s,q,st,start) for s in ts) for q in ss)
                        if count>=2:opts.append((count,len(ts),i,d,t))
                if opts:
                    _,_,i,d,t=max(opts,key=lambda x:(x[0],x[1]));st=starts[d];ts=t["stops"]
                    lo,hi=ts[0][1],ts[-1][2]
                    extra=[]
                    for q in ss:
                        x=[q[0],q[1]+start-st,q[2]+start-st,q[3],"",None]
                        if x[2]<lo-60 or x[1]>hi+60:
                            if not any(dist(a[3],x[3])<=1.5 and min(abs(a[1]-x[1]),abs(a[2]-x[2]))<=1200 for a in ts):
                                extra.append(x)
                    if extra and number!=2702 and (number not in (270,271,272) or (number==272 and REGIONAL_CONFIRMED.get(row.get("connectionId"))==name and t["source"] in ("pid","boards","reservation","official_timetable"))):
                        out=sorted(ts+extra,key=lambda x:x[1])
                        if not any(a[2]>b[1] for a,b in zip(out,out[1:])):
                            nt=dict(t,days=[d],stops=out,shape=[],dest=out[-1][0],official_timetable=True);nt.pop("shapeRef",None)
                            patched[i,d]=nt;extended+=1
                    matched+=1;continue
                regional_new=(number==272 and REGIONAL_CONFIRMED.get(row.get("connectionId"))==name)
                if any_on_day or not (name in ALLOW_NEW or regional_new):
                    unmatched+=1;unmatched_by_name[name]+=1;continue
                if regional_new:
                    # Check alternate train identifiers by full line match,
                    # so a differently numbered copy cannot create another marker.
                    duplicate=False
                    for d in range(max(0,day-1),min(len(dates),day+2)):
                        for i in daily[d]:
                            t=patched.get((i,d),trips[i] if i<len(trips) else new[i-len(trips)])
                            ts=t["stops"];st=starts[d]
                            if st+ts[-1][2]<start+ss[0][1]-1200 or st+ts[0][1]>start+ss[-1][2]+1200:continue
                            if not match(ss[0],ts[0],start,st) or not match(ss[-1],ts[-1],start,st):continue
                            if sum(any(match(q,x,start,st) for x in ts) for q in ss)>=max(3,len(ss)*0.75):
                                duplicate=True;break
                        if duplicate:break
                    if duplicate:
                        matched+=1;continue
                t={"id":"RJWEB-"+str(row["connectionId"]),"name":name,"type":"train","source":"official_timetable","days":[day],"stops":[x[:] for x in ss],"shape":[],"dest":ss[-1][0],"official_timetable":True}
                i=len(trips)+len(new);new.append(t);index[(normalize(name),day)].append(i);daily[day].append(i);added+=1;added_by_name[name]+=1
    out=[]
    for i,t in enumerate(trips+new):
        days=[d for d in t["days"] if (i,d) not in patched]
        if days:out.append(dict(t,days=days))
        out.extend(patched[i,d] for d in t["days"] if (i,d) in patched)
    dataset["trips"]=out
    return {"patterns":patterns,"calendar_groups":len(groups),"matched":matched,"extended":extended,"added":added,"unmatched":unmatched,"added_by_name":dict(added_by_name),"unmatched_by_name":dict(unmatched_by_name)}
