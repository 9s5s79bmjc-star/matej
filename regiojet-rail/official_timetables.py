"""The public RegioJet WEB line timetable is a separately published schedule.
Apply its explicit dated exceptions only; extend verified international routes,
and introduce distinct foreign departures missing from national GTFS feeds.
Never infer recurrence from a single booking response.
"""
from pathlib import Path
import urllib.request,json,time
from collections import defaultdict
from enrich import station_map,point,normalize,dist
BASE="https://brn-ybus-pubapi.sa.cz/restapi/consts"
# Exact public WEB line numbers identified in the operator's station catalog.
HUBS=(372825000,3741302011,5404232005,7998876003,5990046024)
NAMES={260,2600,2701,11755}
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
def valid_day(date,row,codes):
    if not row.get("validFrom","")<=date<=row.get("validTo",""):return False
    # Public API uses finite inclusive date ranges. ONLY these verified codes
    # are used for independent trains; skip unknown weekday/exception semantics.
    for mark in row.get("timeCodes",[]):
        items=codes.get(mark)
        if items is None:return False
        if any(x.get("type") not in {"INCLUDING","EXCLUDING"} or not x.get("from") or not x.get("to") for x in items):return False
        includes=[x for x in items if x["type"]=="INCLUDING"]
        if includes and not any(x["from"]<=date<=x["to"] for x in includes):return False
        if any(x["type"]=="EXCLUDING" and x["from"]<=date<=x["to"] for x in items):return False
    return True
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
        if not t["name"].startswith("RJ "):continue
        for day in t["days"]:index[(normalize(t["name"]),day)].append(i)
    patched={};new=[];extended=added=matched=unmatched=0;patterns=0
    for (number,tid),(rows,code_rows) in groups.items():
        codes={c["mark"]:c.get("items",[]) for c in code_rows}
        for row in rows:
            if row.get("carrierId") not in owned:continue
            name=ALIAS.get(row.get("connectionCode"),row.get("connectionCode"))
            if not name or not name.startswith("RJ "):continue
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
                    if extra:
                        out=sorted(ts+extra,key=lambda x:x[1])
                        if not any(a[2]>b[1] for a,b in zip(out,out[1:])):
                            nt=dict(t,days=[d],stops=out,shape=[],dest=out[-1][0],official_timetable=True);nt.pop("shapeRef",None)
                            patched[i,d]=nt;extended+=1
                    matched+=1;continue
                if any_on_day or name not in ALLOW_NEW:
                    unmatched+=1;continue
                t={"id":"RJWEB-"+str(row["connectionId"]),"name":name,"type":"train","source":"official_timetable","days":[day],"stops":[x[:] for x in ss],"shape":[],"dest":ss[-1][0],"official_timetable":True}
                i=len(trips)+len(new);new.append(t);index[(normalize(name),day)].append(i);added+=1
    out=[]
    for i,t in enumerate(trips+new):
        days=[d for d in t["days"] if (i,d) not in patched]
        if days:out.append(dict(t,days=days))
        out.extend(patched[i,d] for d in t["days"] if (i,d) in patched)
    dataset["trips"]=out
    return {"patterns":patterns,"calendar_groups":len(groups),"matched":matched,"extended":extended,"added":added,"unmatched":unmatched}
