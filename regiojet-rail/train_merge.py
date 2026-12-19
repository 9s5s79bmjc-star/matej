"""Reconcile dated railway schedules across national borders and service-day conventions."""
from collections import defaultdict
from enrich import normalize, dist
def absolute(t,day,starts):
    return [[s[0],s[1]+starts[day],s[2]+starts[day],s[3],s[4],s[5]] for s in t["stops"]]
def same_stop(a,b):
    # Allow a small national timetable difference, but require geographic agreement.
    return min(abs(a[1]-b[1]),abs(a[2]-b[2]),abs(a[1]-b[2]),abs(a[2]-b[1]))<=360 and (dist(a[3],b[3])<=1.5 or normalize(a[0])==normalize(b[0]))
def hits(a,b):
    return sum(any(same_stop(x,y) for y in b) for x in a)
def absorb(a,b):
    """Keep the wider itinerary; only add nonoverlapping verified stops and missing platforms."""
    ss=[x[:] for x in a]
    outside=[]
    for q in b:
        match=next((x for x in ss if same_stop(q,x)),None)
        if match:
            if not match[3] and q[3]:match[3]=q[3]
            if not match[4] and q[4]:match[4]=q[4]
        elif q[2]<ss[0][1]-120 or q[1]>ss[-1][2]+120:
            outside.append(q[:])
    return sorted(ss+outside,key=lambda x:x[1]),bool(outside)
def merge_national(dataset):
    starts=dataset["starts"]; groups=defaultdict(list);other=[]
    for t in dataset["trips"]:
        if t["type"]!="train" or t["source"] not in ("czrail","plrail","skrail"):
            other.append(t);continue
        for day in t["days"]:groups[normalize(t["name"])].append((t,day,absolute(t,day,starts)))
    removed=0; extended=0;ret=[]
    for entries in groups.values():
        entries.sort(key=lambda e:(e[2][-1][2]-e[2][0][1],bool(e[0].get("shape")),len(e[2])),reverse=True)
        used=set();byday=defaultdict(list)
        for j,(_,day,_) in enumerate(entries):byday[day].append(j)
        for i,(t,day,ss) in enumerate(entries):
            if i in used:continue
            sources={t["source"]}; changed=False
            for j in (j for d in range(day-2,day+3) for j in byday[d]):
                u,_,qq=entries[j]
                if j==i or j in used or u["source"] in sources:continue
                if qq[0][1]>ss[-1][2]+360 or qq[-1][2]<ss[0][1]-360:continue
                if hits(qq,ss)<2:continue
                ss,ext=absorb(ss,qq);changed|=ext;sources.add(u["source"]);used.add(j);removed+=1
                if ext:extended+=1
            q=dict(t,days=[day],stops=[[s[0],s[1]-starts[day],s[2]-starts[day],s[3],s[4],s[5] if not changed else None] for s in ss])
            if changed:q.update(shape=[],dest=ss[-1][0])
            if len(sources)>1:q["rail_sources"]=sorted(sources)
            ret.append(q)
    # Recompact identical dated trip patterns (avoid losing compact GTFS representation).
    import json
    compact={}
    for t in ret:
        key=json.dumps({k:v for k,v in t.items() if k!="days"},ensure_ascii=False,sort_keys=True,separators=(",",":"))
        if key in compact:compact[key]["days"].extend(t["days"])
        else:compact[key]=t
    dataset["trips"]=other+list(compact.values())
    for t in dataset["trips"]:t["days"]=sorted(set(t["days"]))
    return {"cross_border_duplicates":removed,"cross_border_extensions":extended}

def separate_ukraine_connections(dataset):
    """The ŽSR timetable identifies separate 1222/1223 trains between Košice
    and Chop; the booking system may advertise a through itinerary as 1020/1021.
    Retain the distinct published trains without double-counting the transfer.
    """
    starts=dataset["starts"];transfers=defaultdict(list)
    for t in dataset["trips"]:
        if t["source"]=="skrail" and t["name"] in ("RJ 1222","RJ 1223"):
            for day in t["days"]:transfers[day].append((t["name"],absolute(t,day,starts)))
    out=[];trimmed=0
    for t in dataset["trips"]:
        if t["type"]!="train" or t["name"] not in ("RJ 1020","RJ 1021"):
            out.append(t);continue
        unchanged=[]
        for day in t["days"]:
            ss=absolute(t,day,starts);cut=None
            for d in range(day-2,day+3):
                for name,other in transfers[d]:
                    if t["name"]=="RJ 1021" and name=="RJ 1222" and dist(ss[-1][3],other[-1][3])<=1.5:
                        candidates=[i for i,s in enumerate(ss[:-1]) if dist(s[3],other[0][3])<=1.5 and -300<=other[0][2]-s[1]<=7200]
                        if candidates:cut=t["stops"][:candidates[0]+1];break
                    if t["name"]=="RJ 1020" and name=="RJ 1223" and dist(ss[0][3],other[0][3])<=1.5:
                        candidates=[i for i,s in enumerate(ss[1:],start=1) if dist(s[3],other[-1][3])<=1.5 and -300<=s[2]-other[-1][1]<=7200]
                        if candidates:cut=t["stops"][candidates[-1]:];break
                if cut:break
            if cut and len(cut)>=2:
                out.append(dict(t,days=[day],stops=cut,shape=[],dest=cut[-1][0]));trimmed+=1
            else:unchanged.append(day)
        if unchanged:out.append(dict(t,days=unchanged))
    dataset["trips"]=out
    return trimmed

def remove_confirmed_subsets(dataset):
    """Booking/board supplements may become redundant after a full board
    extends the national timetable. Remove only a fully time-and-place matched
    shorter segment, never an unverified overlapping train."""
    starts=dataset["starts"];groups=defaultdict(list);drop=defaultdict(set)
    for i,t in enumerate(dataset["trips"]):
        for day in t["days"]:groups[(normalize(t["name"]),day)].append((i,t,absolute(t,day,starts)))
    removed=0
    for (name,day),entries in groups.items():
        if len(entries)<2:continue
        for i,t,a in entries:
            if t["source"] not in ("reservation","boards","pid"):continue
            for j,u,b in entries:
                if i==j or u["source"]==t["source"] or len(b)<len(a):continue
                if b[0][1]>a[0][1]+360 or b[-1][2]<a[-1][2]-360:continue
                if hits(a,b)==len(a):
                    drop[i].add(day);removed+=1;break
    result=[]
    for i,t in enumerate(dataset["trips"]):
        days=[day for day in t["days"] if day not in drop[i]]
        if days:result.append(dict(t,days=days))
    dataset["trips"]=result
    return removed
