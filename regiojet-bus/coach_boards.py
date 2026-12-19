"""Reconcile official public RegioJet coach departure boards with dated GTFS.
The public boards contain other brands; only RegioJet FUN_RELAX coaches qualify.
A near match needs identical ordered endpoints and a consistent dated itinerary.
"""
import json,urllib.request,time,hashlib
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from enrich import station_map,point,event_time,dist
BASE="https://brn-ybus-pubapi.sa.cz/restapi/routes"
TERMINALS=[10204003,10204002,17902007,17902006,17902017,17902022,17902024,372825005,10204055,17655001,10204001,4218903000,10204076,1084372004,17552003,372825007,721181002,1603795000,214017000,1742370001,10204068,1084372001,5228194003,1303394003,2147908003,4201640000,10204051,10204090,4201640002,8302809007,10204086,10204071,8949685001,8949685002,8949685003,8949685004,8949685005]
BRANDS={"FUN_RELAX_PLUS","FUN_RELAX_SELF_SERVICE"}
def download(cache=None,locations=None,full=False):
    def one(sid):
        p=Path(cache)/f"bus-audit-{sid}.json" if cache else None
        try:
            if p and p.exists():return sid,json.loads(p.read_text()),int(p.stat().st_mtime)
            time.sleep(.8)
            req=urllib.request.Request(f"{BASE}/{sid}/departures?limit=50",headers={"User-Agent":"RegioJet personal timetable map/1.0","Accept":"application/json"})
            with urllib.request.urlopen(req,timeout=22) as f:rows=json.load(f)
            return sid,rows,int(time.time())
        except Exception as e:
            print("coach board",sid,"unavailable",str(e)[:100]);return sid,None,0
    ids=list(TERMINALS)
    if full and locations:
        ids=sorted({k for k,s in station_map(locations).items() if "BUS_STATION" in s.get("stationsTypes",[])})
    with ThreadPoolExecutor(max_workers=2) as pool:return list(pool.map(one,ids))
def merge(dataset,boards,locations):
    stations=station_map(locations);starts=dataset["starts"];originals=dataset["trips"]
    records={}
    for sid,rows,observed in boards:
        for r in rows or []:
            if r.get("type") is not None or r.get("vehicleStandard") not in BRANDS:continue
            ss=[]
            for s in r.get("connectionStations",[]):
                a,d=event_time(s.get("arrival")),event_time(s.get("departure"))
                st=stations.get(s.get("stationId"),{});xy=point(st)
                if (a is None and d is None) or not xy:continue
                ss.append([st.get("fullname") or st.get("name"),a if a is not None else d,d if d is not None else a,xy,s.get("platform") or "",None])
            if len(ss)<2 or ss[-1][1]<=ss[0][2] or any(s[1]>s[2] for s in ss):continue
            key=(tuple(round(v,4) for v in ss[0][3]),tuple(round(v,4) for v in ss[-1][3]),ss[0][2])
            previous=records.get(key)
            if previous is None or len(ss)>len(previous[0]):records[key]=(ss,r,observed)
            elif r.get("delay",0)>0 and observed>=previous[2]:records[key]=(previous[0],r,observed)
    candidates=[]
    times=[s[1] for ss,_,_ in records.values() for s in ss]
    lo=min(times,default=0)-172800;hi=max(times,default=0)+86400
    for i,t in enumerate(originals):
        if t["type"]!="bus":continue
        for day in t["days"]:
            if lo<=starts[day]<=hi:candidates.append((i,day,t))
    patched={};new=[];matched=corrected=added=ambiguous=platforms=0
    for ss,r,observed in records.values():
        lo,hi=ss[0][2],ss[-1][1];options=[];near=False
        for i,day,t0 in candidates:
            t=patched.get((i,day),t0);st=starts[day];old=t["stops"]
            if st+old[0][1]>hi+2700 or st+old[-1][2]<lo-2700:continue
            pairs=[];elapsed=[];after=-1
            for z in ss:
                opts=[]
                for k,s in enumerate(old):
                    if k<=after or dist(z[3],s[3])>1.5:continue
                    delta=min(abs(z[1]-st-s[1]),abs(z[2]-st-s[2]))
                    if delta<=2700:opts.append((delta,k))
                if opts:
                    delta,k=min(opts);pairs.append((z,k));elapsed.append(delta);after=k
            if len(pairs)>=2:near=True
            # A full endpoint match is required for changing scheduled times.
            # Two matching intermediate stops alone could be a different bus.
            full=(len(pairs)==len(ss) and pairs[0][1]==0 and pairs[-1][1]==len(old)-1)
            exact=sum(x<=480 for x in elapsed)
            if full:options.append((1,exact,len(pairs),-sum(elapsed),i,day,t,pairs))
            elif exact>=2:options.append((0,exact,len(pairs),-sum(elapsed),i,day,t,pairs))
        options.sort(key=lambda x:x[:4],reverse=True)
        if options:
            best=options[0]
            if len(options)>1 and best[:4]==options[1][:4]:ambiguous+=1;continue
            full,_,_,_,i,day,t,pairs=best;st=starts[day];matched+=1
            old=[x[:] for x in t["stops"]];newst=[x[:] for x in old];changed_times=False;changed_platform=False
            for z,k in pairs:
                if full:
                    a,d=z[1]-st,z[2]-st
                    if a!=newst[k][1] or d!=newst[k][2]:newst[k][1:3]=[a,d];changed_times=True
                if z[4] and z[4].strip() not in ("-","-/-") and z[4]!=newst[k][4]:
                    newst[k][4]=z[4];platforms+=1;changed_platform=True
            if changed_times and any(a[2]>b[1] for a,b in zip(newst,newst[1:])):
                # Preserve published earlier schedule if a technical checkpoint
                # makes the revised stop sequence internally inconsistent.
                for k,s in enumerate(newst):s[1:3]=old[k][1:3]
                changed_times=False
            if changed_times:corrected+=1
            if changed_times or changed_platform:
                patched[i,day]=dict(t,days=[day],stops=newst,board_verified=True)
            continue
        if near:ambiguous+=1;continue
        # A previously absent branded coach in the operator's official complete
        # departure board is a dated scheduled service, not a recurrent guess.
        # Avoid partial/incomplete station sequences or possible overlaps.
        if len(ss)!=len(r.get("connectionStations",[])):ambiguous+=1;continue
        day=max((i for i,st in enumerate(starts) if st<=lo),default=-1)
        if day<0 or lo-starts[day]>90000:continue
        st=starts[day]
        k=hashlib.sha256(json.dumps([lo,ss[0][3],ss[-1][3]]).encode()).hexdigest()[:20]
        t={"type":"bus","name":"RegioJet BUS","id":"RJBOARD-"+k,"source":"coach_boards","days":[day],"stops":[[s[0],s[1]-st,s[2]-st,s[3],s[4],None] for s in ss],"shape":[],"dest":ss[-1][0],"board_verified":True}
        new.append(t);candidates.append((len(originals)+len(new)-1,day,t));added+=1
    out=[]
    for i,t in enumerate(originals+new):
        days=[d for d in t["days"] if (i,d) not in patched]
        if days:out.append(dict(t,days=days))
        out.extend(patched[i,d] for d in t["days"] if (i,d) in patched)
    dataset["trips"]=out
    return {"boards_ok":sum(rows is not None for _,rows,_ in boards),"boards_total":len(boards),"board_patterns":len(records),"matched":matched,"corrected_times":corrected,"additional":added,"ambiguous":ambiguous,"platforms":platforms}
