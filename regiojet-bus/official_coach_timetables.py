"""Public RegioJet WEB/WEB1 coach timetables, explicit date calendars.
Compare with the national dated schedules; never add a possible duplicate.
"""
import json,re,time,urllib.request
from datetime import date,timedelta
from pathlib import Path
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from enrich import station_map,point,dist,bus_line,event_time
BASE="https://brn-ybus-pubapi.sa.cz/restapi/consts"
# The official web catalog is discovered from bus stations and checked each update.
HUBS=[10204003,10204002,17902002,17902007,17902006,17902017,17902022,17902024,372825005,10204055,17655001,10204001,4218903000,10204076,1084372004,17552003,372825007,721181002,1603795000,214017000,1742370001,10204068,1084372001,5228194003,1303394003,2147908003,4201640000,10204051,10204090,4201640002,8302809007,10204086,10204071,8949685001,8949685002,8949685003,8949685004,8949685005]
# Known official aliases between public WEB line numbers and CIS nationwide IDs.
ALIASES={209:{202,249}}
def fetch(url,cachefile=None):
    if cachefile and cachefile.exists():return json.loads(cachefile.read_text())
    time.sleep(.8)
    q=urllib.request.Request(url,headers={"Accept":"application/json","X-Lang":"cs","X-Application-Origin":"WEB","User-Agent":"RegioJet timetable map/1.1"})
    with urllib.request.urlopen(q,timeout=22) as z:d=json.load(z)
    if not isinstance(d,list):raise ValueError("unexpected official timetable response")
    if cachefile:cachefile.write_text(json.dumps(d,ensure_ascii=False))
    return d
def download(locations,cache=None,full=False):
    st=station_map(locations);r=Path(cache) if cache else None
    ids=sorted(k for k,s in st.items() if "BUS_STATION" in s.get("stationsTypes",[])) if full else [k for k in HUBS if k in st]
    errors=[];meta={}
    def one(sid):
        try:return sid,fetch(BASE+"/lines/"+str(sid),r/f"official-lines-{sid}.json" if r else None),None
        except Exception as e:return sid,[],str(e)[:100]
    with ThreadPoolExecutor(max_workers=2) as pool:
        for sid,rows,error in pool.map(one,ids):
            if error:errors.append(("station",sid,error))
            for x in rows:
                if x.get("lineGroupCode") in ("WEB","WEB1") and str(x.get("name","")).lower().startswith("autobus"):
                    meta[x["lineGroupCode"],x["lineNumber"],x["timeTable"]]=x
    groups={}
    def one_group(item):
        g,n=item
        try:
            rows=fetch(f"{BASE}/timetables/{g}/{n}",r/f"timetable-{g}-{n}.json" if r else None)
            out=[]
            for tid in {x["timetableId"] for x in rows if (g,n,x["timetableId"]) in meta}:
                codes=fetch(f"{BASE}/timetables/{tid}/time-codes",r/f"timetable-{tid}-time-codes.json" if r else None)
                out.append(((g,n,tid),([x for x in rows if x["timetableId"]==tid],codes)))
            return out,None
        except Exception as e:return [],(g,n,str(e)[:100])
    with ThreadPoolExecutor(max_workers=2) as pool:
        for rows,err in pool.map(one_group,sorted({(g,n) for g,n,t in meta})):
            if err:errors.append(err)
            groups.update(rows)
    return groups,errors,len(ids)
def cached_groups(cache):
    r=Path(cache);lines=json.loads((r/"bus-official-lines.json").read_text());groups={};errors=[]
    for name,g,n,tid,_,_ in lines:
        if not name.lower().startswith("autobus"):continue
        try:
            rows=json.loads((r/f"timetable-{g}-{n}.json").read_text());codes=json.loads((r/f"timetable-{tid}-time-codes.json").read_text())
            groups[g,n,tid]=([x for x in rows if x["timetableId"]==tid],codes)
        except Exception as e:errors.append((g,n,tid,str(e)[:100]))
    return groups,errors
def easter(y):
    a=y%19;b=y//100;c=y%100;d=b//4;e=b%4;f=(b+8)//25;g=(b-f+1)//3;h=(19*a+b-d-g+15)%30;i=c//4;k=c%4;l=(32+2*e+2*i-h-k)%7;m=(a+11*h+22*l)//451;x=h+l-7*m+114
    return date(y,x//31,x%31+1)
def holiday(d):
    fixed={(1,1),(5,1),(5,8),(7,5),(7,6),(9,28),(10,28),(11,17),(12,24),(12,25),(12,26)}
    return (d.month,d.day) in fixed or d in (easter(d.year)-timedelta(days=2),easter(d.year)+timedelta(days=1))
def valid_day(day,row,codes):
    if not row.get("validFrom","")<=day<=row.get("validTo",""):return False
    d=date.fromisoformat(day);h=holiday(d);w=d.isoweekday();symbols=set(row.get("symbols",[]))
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
def stops(row,st):
    ss=[];last=-1;offset=0
    def parse(s):
        if not s:return None
        try:
            h,m,x=s.split(":");return int(h)*3600+int(m)*60+int(float(x))
        except (ValueError,TypeError):return None
    for s in sorted(row["stations"],key=lambda x:x["index"]):
        a,b=parse(s.get("arrival")),parse(s.get("departure"))
        if a is None and b is None:continue
        if a is None:a=b
        if b is None:b=a
        # The public timetable labels UK station times in UK local time.
        f=st.get(s["stationId"],{})
        correction=3600 if f.get("stationTimeZoneCode")=="Europe/London" else 0
        a+=offset+correction;b+=offset+correction
        while a<last:a+=86400;b+=86400;offset+=86400
        if b<a:b+=86400;offset+=86400
        p=point(f)
        if not p:return []
        ss.append([f.get("fullname") or f.get("name"),a,b,p,"",None]);last=b
    return ss
def match_patterns(ss,ts,shift):
    # Compare ordered stops at their actual published local-clock schedule times.
    hits=[];last=-1
    for a in ss:
        opts=[]
        for j,b in enumerate(ts):
            if j<=last:continue
            delta=min(abs(a[1]-b[1]-shift),abs(a[2]-b[2]-shift),abs(a[1]-b[2]-shift),abs(a[2]-b[1]-shift))
            if delta<=600 and dist(a[3],b[3])<=1.5:opts.append((delta,j))
        if opts:
            delta,last=min(opts);hits.append(delta)
    return len(hits),sum(hits)
def merge(dataset,groups,locations,owned,confirmed_sections=()):
    st=station_map(locations);starts=dataset["starts"];dates=dataset["dates"];trips=dataset["trips"]
    patterns=0;matched=extended=added=ambiguous=unknown=0;misses=[];patched={};new=[];dropped=defaultdict(set);merged_legs=0;through_journeys=0
    known=defaultdict(list)
    for q in confirmed_sections:
        if q.get("vehicleType")!="BUS" or q.get("support") or q.get("carrierId") not in owned:continue
        a,b=event_time(q.get("departureTime")),event_time(q.get("arrivalTime"));x,y=point(st.get(q.get("departureStationId"),{})),point(st.get(q.get("arrivalStationId"),{}))
        if a is not None and b is not None and x and y:known[q.get("line",{}).get("lineNumber")].append((a,b,x,y))
    line_patterns=defaultdict(list)
    for i,t in enumerate(trips):
        line_patterns[bus_line(t["name"])].append(i)
    for (g,n,tid),(rows,code_rows) in groups.items():
        codes={c["mark"]:c.get("items",[]) for c in code_rows}
        for row in rows:
            if row.get("carrierId") not in owned:continue
            ss=stops(row,st)
            if len(ss)<2:unknown+=1;continue
            patterns+=1
            applicable=[d for d,day in enumerate(dates) if valid_day(day,row,codes)]
            if not applicable:continue
            # Find all plausible existing patterns before expanding dates.
            # Same-number and geographically overlapping aliases are accepted.
            opts=[];near=[]
            numbers={n}|ALIASES.get(n,set())
            for i,t in enumerate(trips):
                ts=t["stops"];same=bus_line(t["name"]) in numbers
                # A line without usable named endpoints is not a valid match.
                if not ts[0][3] or not ts[-1][3]:continue
                da=dist(ss[0][3],ts[0][3]);db=dist(ss[-1][3],ts[-1][3])
                if not same and da>2 and db>2:continue
                for shiftday in (-1,0,1):
                    shift=shiftday*86400
                    if ts[0][1]+shift>ss[-1][2]+1800 or ts[-1][2]+shift<ss[0][1]-1800:continue
                    endpoint_match=da<=1.5 and db<=1.5
                    hits,delta=match_patterns(ss,ts,shift)
                    if hits>=2:opts.append((int(endpoint_match),hits,int(same),-delta,i,-shiftday))
                    elif endpoint_match and abs(ss[0][2]-ts[0][2]-shift)<=1800:near.append((i,-shiftday))
            for d in applicable:
                choices=[x for x in opts if d-x[5] in trips[x[4]]["days"]]
                if choices:
                    # A published through timetable can overlap multiple national
                    # fragments. Preserve the existing fragments instead of
                    # extending them into duplicate physical coaches.
                    if n==209:
                        matched+=1;continue
                    chosen=max(choices,key=lambda x:x[:4]);_,_,_,_,i,shiftday=chosen;day=d-shiftday;start=starts[day];t=patched.get((i,day),trips[i]);ts=t["stops"]
                    lo,hi=ts[0][1],ts[-1][2];extra=[]
                    for q in ss:
                        x=[q[0],q[1]+starts[d]-start,q[2]+starts[d]-start,q[3],"",None]
                        if x[2]<lo-60 or x[1]>hi+60:
                            if not any(dist(a[3],x[3])<=1.5 and min(abs(a[1]-x[1]),abs(a[2]-x[2]))<=1800 for a in ts):extra.append(x)
                    if extra:
                        out=sorted(ts+extra,key=lambda x:x[1])
                        if not any(a[2]>b[1] for a,b in zip(out,out[1:])):
                            nt=dict(t,days=[day],stops=out,shape=[],dest=out[-1][0],official_timetable=True);nt.pop("shapeRef",None);nt.pop("road_estimate",None)
                            patched[i,day]=nt;extended+=1
                    matched+=1;continue
                if any(d-off in trips[i]["days"] for i,off in near):
                    ambiguous+=1;continue
                # A missing national date is added only when exact own-company direct
                # bookings corroborate the published full itinerary and date.
                start=starts[d]
                if any(abs(a-start-ss[0][2])<=180 and abs(b-start-ss[-1][1])<=180 and dist(x,ss[0][3])<=1.5 and dist(y,ss[-1][3])<=1.5 for a,b,x,y in known[n]):
                    new.append({"id":"RJWEB-"+str(row["connectionId"]),"name":"RegioJet BUS "+str(n),"type":"bus","source":"official_timetable","days":[d],"stops":[x[:] for x in ss],"shape":[],"dest":ss[-1][0],"official_timetable":True,"reservation":True})
                    added+=1;continue
                misses.append({"group":g,"line":n,"tid":tid,"id":row["connectionId"],"date":dates[d],"route":[ss[0][0],ss[-1][0]],"times":[ss[0][2],ss[-1][1]],"matches_on_other_days":len(opts),"symbols":row.get("symbols"),"timeCodes":row.get("timeCodes")})
                # No addition until an explicit reviewed policy is supplied;
                # the audit exposes dates that could be missing in national data.
    out=[]
    for i,t in enumerate(trips):
        days=[d for d in t["days"] if (i,d) not in patched and d not in dropped[i]]
        if days:out.append(dict(t,days=days))
        out.extend(patched[i,d] for d in t["days"] if (i,d) in patched and d not in dropped[i])
    dataset["trips"]=out+new
    return {"patterns":patterns,"calendar_groups":len(groups),"matched":matched,"extended":extended,"added":added,"ambiguous":ambiguous,"unknown":unknown,"unmatched":len(misses),"merged_legs":merged_legs,"through_journeys":through_journeys},misses

def canonical209(d,groups,loc,owned):
 """Reconstruct the dated through coach only when all known passenger stop times
 and both published endpoints match one or more CIS fragments.
 """
 st=station_map(loc);dates=d['dates'];starts=d['starts'];ts=d['trips'];rows=[];used=set();new=[];unresolved=[]
 for (g,n,t),(rr,codes) in groups.items():
  if n!=209:continue
  cc={c['mark']:c.get('items',[]) for c in codes}
  for row in rr:
   if row['carrierId'] not in owned:continue
   ss=stops(row,st)
   if len(ss)<2:continue
   for day,date in enumerate(dates):
    if valid_day(date,row,cc):rows.append((day,row,ss))
 for day,row,ss in rows:
  start=starts[day]
  candidates=[]
  for i,t in enumerate(ts):
   if bus_line(t['name']) not in {202,249}:continue
   for td in range(max(0,day-1),min(len(dates),day+3)):
    if td not in t['days']:continue
    shift=starts[td]-start
    # Keep passenger stops only (CIS border crossing entries are not boarding stops).
    ps=[s for s in t['stops'] if not any(k in s[0].upper() for k in ('CLO','ZOLL','ŠT.HR','ST.HR'))]
    if len(ps)<2 or any(not s[3] for s in ps):continue
    hits=[];last=-1
    for p in ps:
     opts=[(min(abs(p[1]+shift-q[1]),abs(p[2]+shift-q[2])),j) for j,q in enumerate(ss) if j>last and dist(p[3],q[3])<=1.5 and min(abs(p[1]+shift-q[1]),abs(p[2]+shift-q[2]))<=300]
     if opts:
      _,last=min(opts);hits.append((p,last))
    if len(hits)==len(ps):candidates.append((i,td,hits))
  # Both scheduled endpoints must be corroborated. Do not lose any incomplete fragment.
  covered={j for i,td,h in candidates for p,j in h}
  if 0 not in covered or len(ss)-1 not in covered:
   unresolved.append((dates[day],row['connectionId'],len(ss),sorted(covered)));continue
  if any((i,td) in used for i,td,h in candidates):
   unresolved.append((dates[day],row['connectionId'],len(ss),sorted(covered)));continue
  for i,td,h in candidates:used.add((i,td))
  snew=[list(s) for s in ss]
  for i,td,h in candidates:
   for p,j in h:
    if p[4]:snew[j][4]=p[4]
  new.append({'id':'RJ209-'+str(row['connectionId']),'name':'RegioJet BUS 209','source':'official_timetable','type':'bus','days':[day],'stops':snew,'dest':snew[-1][0],'shape':[],'official_timetable':True})
 out=[]
 for i,t in enumerate(ts):
  days=[v for v in t['days'] if (i,v) not in used]
  if days:out.append(dict(t,days=days))
 d['trips']=out+new
 return dict(official_rows=len(rows),reconciled=len(new),fragments_removed=len(used),unresolved=len(unresolved)),unresolved

def supplement_platforms(dataset,sections,locations,owned):
    """Update a boarding platform only for an unambiguous dated exact stop pair.
    Booked intermediate legs must not create additional coach markers.
    """
    st=station_map(locations);starts=dataset["starts"];trips=dataset["trips"]
    seen=set();patches=defaultdict(dict);conflicts=set();matched=ambiguous=missing=0
    byday=defaultdict(list)
    for i,t in enumerate(trips):
        for day in t["days"]:byday[day].append((i,t))
    for q in sections:
        if q.get("vehicleType")!="BUS" or q.get("support") or q.get("carrierId") not in owned:continue
        identity=(q.get("id"),q.get("departureStationId"),q.get("arrivalStationId"))
        if identity in seen:continue
        seen.add(identity)
        a,b=event_time(q.get("departureTime")),event_time(q.get("arrivalTime"))
        pa,pb=point(st.get(q.get("departureStationId"),{})),point(st.get(q.get("arrivalStationId"),{}))
        if a is None or b is None or not pa or not pb:missing+=1;continue
        found=[]
        for day,shift in enumerate(starts):
            if shift>a+86400 or shift<b-3*86400:continue
            for i,t in byday[day]:
                ss=t["stops"]
                if shift+ss[0][1]>a+480 or shift+ss[-1][2]<b-480:continue
                ha=[(j,abs(shift+s[2]-a)) for j,s in enumerate(ss) if abs(shift+s[2]-a)<=480 and dist(s[3],pa)<=1.5]
                hb=[(j,abs(shift+s[1]-b)) for j,s in enumerate(ss) if abs(shift+s[1]-b)<=480 and dist(s[3],pb)<=1.5]
                opts=[(da+db,j,k) for j,da in ha for k,db in hb if j<k]
                if opts:
                    delta,j,k=min(opts);found.append((delta,i,day,j,k))
        if not found:missing+=1;continue
        found.sort()
        if len(found)>1 and found[1][0]==found[0][0]:ambiguous+=1;continue
        _,i,day,j,k=found[0];matched+=1
        for direction,idx in [("departure",j),("arrival",k)]:
            v=q.get(direction+"Platform")
            if not v or trips[i]["stops"][idx][4]:continue
            key=(i,day,idx)
            if idx in patches[i,day] and patches[i,day][idx]!=v:conflicts.add(key)
            patches[i,day][idx]=v
    for i,day,idx in conflicts:patches[i,day].pop(idx,None)
    out=[];added=0
    for i,t in enumerate(trips):
        days=[day for day in t["days"] if not patches.get((i,day))]
        if days:out.append(dict(t,days=days))
        for day in t["days"]:
            p=patches.get((i,day))
            if not p:continue
            ss=[list(s) for s in t["stops"]]
            for j,v in p.items():ss[j][4]=v;added+=1
            out.append(dict(t,days=[day],stops=ss))
    dataset["trips"]=out
    return {"sections":len(seen),"matched":matched,"ambiguous":ambiguous,"unmatched":missing,"platforms_added":added,"conflicts":len(conflicts)}
