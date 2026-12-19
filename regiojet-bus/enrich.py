"""Merge verified coordinates and selected official booking sections into GTFS data."""
from collections import defaultdict
from datetime import datetime
import json, math, re, unicodedata
from pathlib import Path
BASE=Path(__file__).resolve().parent

def normalize(s):
    return re.sub(r"[^a-z0-9]", "",unicodedata.normalize("NFKD",str(s).lower()).encode("ascii","ignore").decode())

def station_map(locations):
    out={}
    for country in locations:
        for city in country.get("cities",[]):
            for station in city.get("stations",[]):
                s=dict(station);s["city"]=city["name"];out[s["id"]]=s
    return out

def point(station):
    try:
        lat,lon=float(station["latitude"]),float(station["longitude"])
        if 30<=lat<=75 and -20<=lon<=50:return [round(lat,5),round(lon,5)]
    except (ValueError,TypeError,KeyError):pass
    return None

def fill_coordinates(dataset,locations):
    stations=station_map(locations)
    overrides={normalize(k):v for k,v in json.loads((BASE/"station_overrides.json").read_text()).items()}
    matches={}
    for sid,s in stations.items():
        p=point(s)
        if p:
            variants=[s.get("fullname",""),s["city"]+", "+s["name"]]
            for n in variants:
                if n:matches.setdefault(normalize(n),[]).append(p)
    fixed=0
    for t in dataset["trips"]:
        for s in t["stops"]:
            if s[3]:continue
            if normalize(s[0]) in overrides:
                p=point(stations.get(overrides[normalize(s[0])],{}))
            else:
                opts=matches.get(normalize(s[0]),[])
                p=opts[0] if opts and all(x==opts[0] for x in opts) else None
            if p:s[3]=p;fixed+=1
    return fixed

def dist(a,b):
    if not a or not b:return float("inf")
    return math.hypot((a[0]-b[0])*111,(a[1]-b[1])*111*math.cos(math.radians((a[0]+b[0])/2)))

def event_time(s):
    try:return int(datetime.fromisoformat(s).timestamp())
    except (ValueError,TypeError):return None

def booking_groups(sections,locations,kind="train"):
    stations=station_map(locations); groups={}
    for s in sections:
        if s.get("vehicleType")!=kind.upper() or s.get("support"):continue
        name=(s.get("line",{}).get("code") or "") if kind=="train" else ("Bus "+str(s.get("line",{}).get("lineNumber") or ""))
        if not name:continue
        g=groups.setdefault(str(s["id"]),{"name":name,"id":str(s["id"]),"points":{},"line":s.get("line",{}),"classes":set()})
        g["classes"].update(s.get("seatClassKeys",[]))
        for prefix,event_kind in [("departure","d"),("arrival","a")]:
            sid=s.get(prefix+"StationId"); ts=event_time(s.get(prefix+"Time"))
            if not sid or ts is None:continue
            st=stations.get(sid,{}); loc=point(st)
            stopname=st.get("fullname") or (s.get(prefix+"CityName","")+" - "+s.get(prefix+"StationName","")).strip(" -")
            e=g["points"].setdefault(sid,{"name":stopname,"coord":loc,"platform":s.get(prefix+"Platform") or ""})
            e[event_kind]=ts
            if s.get(prefix+"Platform"):e["platform"]=s[prefix+"Platform"]
    result=[]
    for g in groups.values():
        ps=[]
        for e in g["points"].values():
            a=e.get("a",e.get("d"));d=e.get("d",a)
            if a is None or d is None:continue
            if d<a:a=d
            ps.append([e["name"],a,d,e["coord"],e["platform"],None])
        ps.sort(key=lambda x:x[1]);g["points"]=ps
        if len(ps)>=2 and ps[0][1]<ps[-1][1]:result.append(g)
    return result

def extend_trips(dataset,sections,locations):
    """Match by train code, dated stop-time and coordinates; never add a duplicate segment
    when an existing timetable trip already covers the reservation's interval."""
    starts=dataset["starts"]; originals=dataset["trips"]; byname=defaultdict(list)
    for i,t in enumerate(originals):
        if t["type"]=="train":byname[normalize(t["name"])].append((i,t))
    patched={}; new=[]; extensions=0; observed=0
    for g in booking_groups(sections,locations):
        points=g["points"];name=g["name"];lo,hi=points[0][1],points[-1][2]
        candidates=[]
        for i,t in byname.get(normalize(name),[]):
            for day in t["days"]:
                start=starts[day]; base=patched.get((i,day),t)["stops"]
                if start+base[-1][2]<lo-360 or start+base[0][1]>hi+360:continue
                hits=0
                for p in points:
                    if any(min(abs(start+q[1]-p[1]),abs(start+q[2]-p[2]))<=360 and dist(q[3],p[3])<=3 for q in base):hits+=1
                if hits:candidates.append((hits,len(base),i,day,t))
        if candidates:
            hits,_,i,day,t=max(candidates,key=lambda x:(x[0],x[1])); start=starts[day]
            current=patched.get((i,day),dict(t,days=[day],stops=[s[:] for s in t["stops"]]))
            ss=current["stops"];oldlo,oldhi=ss[0][1],ss[-1][2]; additions=[]
            for p in points:
                q=[p[0],p[1]-start,p[2]-start,p[3],p[4],None]
                # Add points outside original bounds only; keep authoritative GTFS intermediate stops.
                if q[2]<oldlo-60 or q[1]>oldhi+60:additions.append(q)
            if any("COUCHETTE" in c for c in g["classes"]):
                current["couchette"]=True
                patched[i,day]=current
            if additions:
                current["stops"]=sorted(ss+additions,key=lambda x:x[1]);current["reservation"]=True
                current["shape"]=[] # extended trip no longer follows original shape
                current["pid_geometry"]=False
                current["dest"]=current["stops"][-1][0];extensions+=1
                patched[i,day]=current
            observed+=1
        else:
            # If matching a GTFS train by code and time but no exact stop, avoid a possible double.
            overlap=any(start+ t["stops"][-1][2]>=lo and start+t["stops"][0][1]<=hi
                        for i,t in byname.get(normalize(name),[]) for day in t["days"] for start in [starts[day]])
            if overlap: continue
            day=max((i for i,start in enumerate(starts) if start<=lo),default=-1)
            if day<0 or lo-starts[day]>90000:continue
            start=starts[day]
            n={"id":"RJBOOK-"+g["id"],"name":name,"type":"train","source":"reservation","days":[day],"dest":points[-1][0],"shape":[],"stops":[[p[0],p[1]-start,p[2]-start,p[3],p[4],None] for p in points],"reservation":True,"couchette":any("COUCHETTE" in c for c in g["classes"])}
            new.append(n);byname[normalize(name)].append((len(originals)+len(new)-1,n))
    result=[]
    for i,t in enumerate(originals):
        remain=[day for day in t["days"] if (i,day) not in patched]
        if remain:result.append(dict(t,days=remain))
        result.extend(patched[i,day] for day in t["days"] if (i,day) in patched)
    for i,t in enumerate(new,start=len(originals)):
        result.append(patched.get((i,t["days"][0]),t))
    dataset["trips"]=result
    return {"extended":extensions,"additional":len(new),"matched":observed,"booking_patterns":len(booking_groups(sections,locations))}

def retain_recent(dataset,previous,today):
    """Preserve already verified international stops for overnight/earlier departures.
    Only exact trip ID + service date and overlapping current timetable qualify."""
    if not previous:return 0
    prev_by_id=defaultdict(list)
    for t in previous.get("trips",[]):
        if t["type"]!="train" or not t.get("reservation") or t["source"]=="reservation":continue
        for day in t["days"]:
            date=previous["dates"][day]
            if date<=today.isoformat() and (today-datetime.fromisoformat(date).date()).days<=1:
                prev_by_id[t["source"],t["id"],date].append(t)
    ret=[];n=0
    for t in dataset["trips"]:
        remain=[]
        for day in t["days"]:
            candidates=prev_by_id.get((t["source"],t["id"],dataset["dates"][day]),[])
            old=next((x for x in candidates if any(abs(a[1]-b[1])<=180 and dist(a[3],b[3])<=3 for a in x["stops"] for b in (t["stops"][0],t["stops"][-1]))),None)
            if not old:remain.append(day);continue
            lo,hi=t["stops"][0][1],t["stops"][-1][2]
            extra=[s for s in old["stops"] if s[2]<lo-60 or s[1]>hi+60]
            if extra:
                ss=sorted(t["stops"]+extra,key=lambda x:x[1]);ret.append(dict(t,days=[day],stops=ss,shape=[],dest=ss[-1][0],reservation=True));n+=1
            else:remain.append(day)
        if remain:ret.append(dict(t,days=remain))
    dataset["trips"]=ret
    return n

def bus_line(s):
    m=re.search(r"\d+",s)
    return int(m.group()) if m else None

def extend_buses(dataset,sections,locations):
    """Match independently sourced coach schedules by route, date, place and time.
    The booking API can describe a portion of the vehicle run, so treat unconfirmed
    intermediate stops as absent rather than manufacturing them."""
    starts=dataset["starts"];originals=dataset["trips"];candidates=[]
    groups=booking_groups(sections,locations,"bus")
    times=[p[1] for g in groups for p in g["points"]]
    earliest=min(times,default=0)-172800;latest=max(times,default=0)+86400
    for i,t in enumerate(originals):
        if t["type"]!="bus":continue
        for day in t["days"]:
            if earliest<=starts[day]<=latest:candidates.append((i,day,t))
    patched={};new=[];extended=0;matched=0;ambiguous=0;interior=0;platforms=0
    for g in groups:
        points=g["points"];lo,hi=points[0][1],points[-1][2]
        same_line=bus_line(g["name"]);options=[];near=False
        for i,day,t in candidates:
            start=starts[day];ss=patched.get((i,day),t)["stops"]
            if start+ss[-1][2]<lo-600 or start+ss[0][1]>hi+600:continue
            hits=0;weak=0
            for p in points:
                for q in ss:
                    dt=min(abs(start+q[1]-p[1]),abs(start+q[2]-p[2]))
                    dd=dist(q[3],p[3])
                    if dt<=480 and dd<=1.5:hits+=1;break
                    if dt<=900 and dd<=4:weak+=1
            same=(same_line is not None and same_line==bus_line(t["name"]))
            overlap=min(start+ss[-1][2],hi)-max(start+ss[0][1],lo)
            ends=(ss[0][3],ss[-1][3],points[0][3],points[-1][3])
            direction_ok=True
            if all(ends):
                a,b,c,d=ends
                direction_ok=(b[0]-a[0])*(d[0]-c[0])+(b[1]-a[1])*(d[1]-c[1])>0
            if direction_ok and overlap>60 and (hits>=2 or (same and hits>=1 and overlap>=600)):
                options.append((hits,int(same),len(ss),i,day,t))
            if direction_ok and overlap>60 and (weak or hits):near=True
        if options:
            best=max(options,key=lambda x:(x[0],x[1],x[2]))
            match_count,_,_,i,day,t=best;start=starts[day]
            current=patched.get((i,day),dict(t,days=[day],stops=[s[:] for s in t["stops"]]))
            ss=current["stops"];oldlo,oldhi=ss[0][1],ss[-1][2]
            extra=[[p[0],p[1]-start,p[2]-start,p[3],p[4],None] for p in points if p[2]-start<oldlo-60 or p[1]-start>oldhi+60]
            changed=False
            for p in points:
                q=[p[0],p[1]-start,p[2]-start,p[3],p[4],None]
                exact=next((x for x in ss if min(abs(q[1]-x[1]),abs(q[2]-x[2]))<=480 and dist(q[3],x[3])<=1.5),None)
                if exact:
                    if q[4] and not exact[4]:exact[4]=q[4];platforms+=1;changed=True
                elif match_count>=2 and q[3] and oldlo<q[1]<=q[2]<oldhi:
                    if any(a[2]+60<q[1] and q[2]+60<b[1] for a,b in zip(ss,ss[1:])):
                        extra.append(q);interior+=1
            if extra:
                current["stops"]=sorted(ss+extra,key=lambda x:x[1]);current["reservation"]=True;current["shape"]=[]
                current["dest"]=current["stops"][-1][0];patched[i,day]=current;extended+=1
            elif changed:patched[i,day]=current
            matched+=1;continue
        if near:ambiguous+=1;continue
        day=max((i for i,start in enumerate(starts) if start<=lo),default=-1)
        if day<0 or lo-starts[day]>90000 or not points[0][3] or not points[-1][3]:continue
        # The operator's own direct section with start/end times and station IDs
        # is a genuine dated service; no arbitrary recurrence is created.
        start=starts[day]
        t={"id":"RJBOOK-"+g["id"],"name":g["name"],"type":"bus","source":"reservation","days":[day],"dest":points[-1][0],"shape":[],"stops":[[p[0],p[1]-start,p[2]-start,p[3],p[4],None] for p in points],"reservation":True,"partial":True}
        i=len(originals)+len(new);new.append(t);candidates.append((i,day,t))
    result=[]
    for i,t in enumerate(originals):
        remain=[day for day in t["days"] if (i,day) not in patched]
        if remain:result.append(dict(t,days=remain))
        result.extend(patched[i,day] for day in t["days"] if (i,day) in patched)
    for i,t in enumerate(new,start=len(originals)):
        result.append(patched.get((i,t["days"][0]),t))
    dataset["trips"]=result
    return {"bus_booking_patterns":len(groups),"bus_extended":extended,"bus_additional":len(new),"bus_matched":matched,"bus_ambiguous":ambiguous,"bus_interior_stops":interior,"bus_platforms":platforms}

def deduplicate_buses(dataset):
    """Remove confirmed same-vehicle runs repeated by two GTFS providers.
    Require dated endpoints within 1.5 km and scheduled times within 8 minutes."""
    starts=dataset["starts"];byday=defaultdict(list);drop=defaultdict(set)
    for i,t in enumerate(dataset["trips"]):
        if t["type"]=="bus":
            for day in t["days"]:byday[day].append((i,t))
    for day,entries in byday.items():
        for k,(i,a) in enumerate(entries):
            if day in drop[i]:continue
            f,l=a["stops"][0],a["stops"][-1]
            for j,b in entries[k+1:]:
                # Two schedules from the same feed may be separate coaches.
                if a["source"]==b["source"] or day in drop[j]:continue
                g,h=b["stops"][0],b["stops"][-1]
                if abs(f[2]-g[2])<=480 and abs(l[1]-h[1])<=480 and dist(f[3],g[3])<=1.5 and dist(l[3],h[3])<=1.5:
                    if len(a["stops"])>=len(b["stops"]):drop[j].add(day)
                    else:drop[i].add(day);break
    ret=[]
    for i,t in enumerate(dataset["trips"]):
        days=[d for d in t["days"] if d not in drop[i]]
        if days:ret.append(dict(t,days=days))
    dataset["trips"]=ret
    return sum(map(len,drop.values()))

def merge_pid(dataset,pid_trips):
    """Use only the PID trip records identified as operated by RegioJet.
    Transfer genuine published shape distances to matching national timetable
    stops, preserving the rest of the national train's journey."""
    originals=dataset["trips"];byname=defaultdict(list)
    for i,t in enumerate(originals):
        if t["type"]=="train":byname[normalize(t["name"])].append((i,t))
    patched={};new=[];matched=0;geometry=0
    for p in pid_trips:
        for day in p["days"]:
            possible=[]
            for i,t in byname.get(normalize(p["name"]),[]):
                if day not in t["days"]:continue
                q=patched.get((i,day),t)
                matches={}
                for j,s in enumerate(q["stops"]):
                    for z in p["stops"]:
                        if min(abs(s[1]-z[1]),abs(s[2]-z[2]))<=240 and dist(s[3],z[3])<=1:
                            matches[j]=z;break
                if len(matches)>=2:possible.append((len(matches),i,q,matches))
            if possible:
                _,i,t,ms=max(possible,key=lambda x:x[0]);matched+=1
                if p.get("shape") and any(z[5] is not None for z in ms.values()):
                    ss=[s[:] for s in t["stops"]]
                    for j,z in ms.items():
                        ss[j][5]=z[5]
                        if z[4] and not ss[j][4]:ss[j][4]=z[4]
                    patched[i,day]=dict(t,days=[day],stops=ss,shape=p["shape"],pid_geometry=True)
                    geometry+=1
            else:
                overlap=any(day in t["days"] and p["stops"][0][1]<=t["stops"][-1][2] and p["stops"][-1][2]>=t["stops"][0][1] for _,t in byname.get(normalize(p["name"]),[]))
                if not overlap:new.append(dict(p,days=[day]))
    ret=[]
    for i,t in enumerate(originals):
        remain=[day for day in t["days"] if (i,day) not in patched]
        if remain:ret.append(dict(t,days=remain))
        ret.extend(patched[i,day] for day in t["days"] if (i,day) in patched)
    dataset["trips"]=ret+new
    return {"pid_matched":matched,"pid_geometry":geometry,"pid_additional":len(new)}

def compress_shapes(dataset):
    """Store repeated GTFS shapes once, not once for every service day."""
    shapes=[];keys={}
    for t in dataset["trips"]:
        if t.get("shape"):
            key=json.dumps(t["shape"],separators=(",",":"))
            if key not in keys:
                keys[key]=len(shapes);shapes.append(t["shape"])
            t["shapeRef"]=keys[key];t["shape"]=[]
    dataset["shapes"]=shapes
