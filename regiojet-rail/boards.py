"""Public RegioJet station departure/arrival boards (read-only GET)."""
import json, urllib.request, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from enrich import station_map, point, event_time, normalize, dist
URL="https://brn-ybus-pubapi.sa.cz/restapi/routes"
HUBS=[372825000,3088864001,372825008,372825005,3741302011,1763018007,1841058000,5404232005,7998876003,6135257001]
def download(cache=None,locations=None):
    if cache and (cache/"boards.json").exists():
        return json.loads((cache/"boards.json").read_text())
    def board(item):
        sid,mode=item
        try:
            time.sleep(.8)
            request=urllib.request.Request(f"{URL}/{sid}/{mode}?limit=50",headers={"User-Agent":"RegioJet timetable map/1.0","Accept":"application/json"})
            with urllib.request.urlopen(request,timeout=25) as f: rows=json.load(f)
            return {"station":sid,"mode":mode,"observed":int(time.time()),"rows":rows}
        except Exception as e:
            return {"station":sid,"mode":mode,"error":str(e)[:120]}
    ids=sorted(k for k,s in station_map(locations).items() if "TRAIN_STATION" in s.get("stationsTypes",[])) if locations else HUBS
    with ThreadPoolExecutor(max_workers=2) as pool:
        out=list(pool.map(board,[(s,"departures") for s in ids]+[(s,"arrivals") for s in HUBS]))
    if cache:
        (cache/"boards.json").write_text(json.dumps(out,ensure_ascii=False))
    return out

def patterns(boards,loc):
    stations=station_map(loc); out={}
    for b in boards:
        for r in b.get("rows",[]):
            if not isinstance(r,dict) or r.get("type") not in ("RJ","R","Os","Sp","IC","EC","Ex") or not r.get("number") or not r.get("connectionStations") or not str(r.get("vehicleStandard","")).startswith("YELLOW"):continue
            stops=[]
            for s in r["connectionStations"]:
                a,d=event_time(s.get("arrival")),event_time(s.get("departure"))
                a=a if a is not None else d; d=d if d is not None else a
                if a is None or d is None or d<a:continue
                station=stations.get(s["stationId"],{})
                stops.append([station.get("fullname") or station.get("name") or f"Stanice {s['stationId']}",a,d,point(station),s.get("platform") or "",None])
            if len(stops)<2 or stops[0][1]>=stops[-1][2]:continue
            # A board can contain a future trip or zero default; use only positive
            # delay observations and never display them after freshness expires.
            name=f"{r.get('type','RJ')} {r['number']}"
            key=(normalize(name),stops[0][1]); delay=r.get("delay")
            previous=out.get(key)
            p={"name":name,"stops":stops,"observed":b["observed"],"delay":delay if isinstance(delay,(int,float)) and 0<delay<=720 else None}
            if previous:
                for s,t in zip(p["stops"],previous["stops"]):
                    if s[1]==t[1] and not s[4]:s[4]=t[4]
                if previous["delay"] is not None and (p["delay"] is None or previous["observed"]>p["observed"]):
                    p["delay"],p["observed"]=previous["delay"],previous["observed"]
            out[key]=p
    return list(out.values())

def merge_boards(dataset,boards,loc):
    from train_merge import absolute, same_stop, hits
    from collections import defaultdict
    starts=dataset["starts"];originals=dataset["trips"];byname=defaultdict(list)
    for i,t in enumerate(originals):
        if t["type"]=="train":
            for day in t["days"]:byname[normalize(t["name"])].append((i,day,t))
    patched={};new=[];added=0;matched=0;extended=0;platforms=0;delays=0
    data=patterns(boards,loc)
    for b in data:
        ps=b["stops"];lo,hi=ps[0][1],ps[-1][2]; options=[]; overlap=False
        for i,day,t in byname.get(normalize(b["name"]),[]):
            if starts[day]>hi+360 or starts[day]<lo-259200:continue
            t=patched.get((i,day),t); ss=absolute(t,day,starts)
            if ss[0][1]>hi+360 or ss[-1][2]<lo-360:continue
            overlap=True
            n=hits(ps,ss)
            if n>=2: options.append((n,len(ss),i,day,t,ss))
        if options:
            _,_,i,day,t,ss=max(options,key=lambda x:(x[0],x[1])); ss=[x[:] for x in ss];extra=[]
            for s in ps:
                match=next((x for x in ss if same_stop(s,x)),None)
                if match:
                    if s[4] and match[4]!=s[4]:match[4]=s[4];platforms+=1
                    if not match[3] and s[3]:match[3]=s[3]
                elif s[3] and not any(min(abs(s[1]-x[1]),abs(s[2]-x[2]))<=120 and dist(s[3],x[3])<=3 for x in ss):
                    extra.append(s[:])
            merged=sorted(ss+extra,key=lambda x:x[1])
            q=dict(t,days=[day],stops=[[s[0],s[1]-starts[day],s[2]-starts[day],s[3],s[4],s[5] if not extra else None] for s in merged],board=True)
            if extra:q.update(shape=[],pid_geometry=False,dest=merged[-1][0]);extended+=1
            if b["delay"] is not None:q.update(delaySeconds=round(b["delay"]*60),delayObserved=b["observed"]);delays+=1
            patched[i,day]=q;matched+=1
        elif not overlap and all(s[3] for s in ps):
            day=max((i for i,start in enumerate(starts) if start<=lo),default=-1)
            if day<0 or lo-starts[day]>90000:continue
            q={"name":b["name"],"type":"train","id":"RJBOARD-"+normalize(b["name"])+"-"+str(lo),"source":"boards","days":[day],"stops":[[s[0],s[1]-starts[day],s[2]-starts[day],s[3],s[4],None] for s in ps],"shape":[],"dest":ps[-1][0],"board":True}
            if b["delay"] is not None:q.update(delaySeconds=round(b["delay"]*60),delayObserved=b["observed"]);delays+=1
            new.append(q);added+=1
    # Arrival boards omit the departure time and train category prefix. They
    # can safely enrich a dated match, but must never create a new train.
    arrivals=0
    stations=station_map(loc)
    for board in boards:
        for record in board.get("rows",[]):
            if record.get("vehicleCategory")!="RAIL_CAR" or record.get("support") or not record.get("stations"):continue
            number=str(record.get("number",""))
            points=[]
            for s in record["stations"]:
                stamp=event_time(s.get("arrival"));st=stations.get(s["stationId"],{})
                if stamp is not None and point(st):points.append([st.get("fullname") or st.get("name"),stamp,stamp,point(st),s.get("platform") or "",None])
            if len(points)<2:continue
            choices=[]
            for code,entries in byname.items():
                if code not in {normalize(prefix+" "+number) for prefix in ("RJ","R","Os","Sp","IC","EC","Ex")}:continue
                for i,day,t in entries:
                    if starts[day]>points[-1][2]+360 or starts[day]<points[0][1]-259200:continue
                    t=patched.get((i,day),t);ss=absolute(t,day,starts)
                    if ss[-1][2]<points[0][1]-360 or ss[0][1]>points[-1][2]+360:continue
                    n=hits(points,ss)
                    if n>=2:choices.append((n,len(ss),i,day,t,ss))
            if not choices:continue
            _,_,i,day,t,ss=max(choices,key=lambda x:(x[0],x[1]));ss=[x[:] for x in ss]
            q=dict(t,days=[day],board=True);changed=False
            for s in points:
                match=next((x for x in ss if same_stop(s,x)),None)
                if match and s[4] and s[4].replace("/","").replace("-","").strip() and match[4]!=s[4]:
                    match[4]=s[4];platforms+=1;changed=True
            if changed:q["stops"]=[[s[0],s[1]-starts[day],s[2]-starts[day],s[3],s[4],s[5]] for s in ss]
            delay=record.get("delay")
            if isinstance(delay,(int,float)) and 0<delay<=720 and board["observed"]>=q.get("delayObserved",0):
                if not q.get("delaySeconds"):delays+=1
                q.update(delaySeconds=round(delay*60),delayObserved=board["observed"]);changed=True
            if changed:patched[i,day]=q;arrivals+=1
    ret=[]
    for i,t in enumerate(originals):
        days=[d for d in t["days"] if (i,d) not in patched]
        if days:ret.append(dict(t,days=days))
        ret.extend(patched[i,d] for d in t["days"] if (i,d) in patched)
    dataset["trips"]=ret+new
    return {"boards_ok":sum("rows" in b for b in boards),"boards_total":len(boards),"board_patterns":len(data),"board_matched":matched,"board_additional":added,"board_extended":extended,"board_platforms":platforms,"board_delay_observations":delays,"arrival_matches_updated":arrivals}
