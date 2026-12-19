"""Prevent accidentally dropping dated source journeys during reconciliation."""
from collections import defaultdict
from enrich import normalize,dist

def passenger(t):
    return [s for s in t["stops"] if not any(k in s[0].upper() for k in ("CLO","ZOLL","ŠT.HR","ST.HR"))]

def audit(original,dataset):
    starts=dataset["starts"];trips=dataset["trips"]
    present={(t["source"],t["id"],day) for t in trips for day in t["days"]}
    byday=defaultdict(list)
    for t in trips:
        ps=passenger(t)
        if len(ps)<2:continue
        for day in t["days"]:byday[day].append((ps,starts[day]))
    exact=consolidated=0;unmatched=[]
    for t in original:
        ps=passenger(t)
        for day in t["days"]:
            if (t["source"],t["id"],day) in present:exact+=1;continue
            base=starts[day];covered=False
            if len(ps)>=2:
                for bd in (day-1,day,day+1):
                    for qs,other in byday[bd]:
                        if other+qs[0][1]>base+ps[0][1]+480 or other+qs[-1][2]<base+ps[-1][2]-480:continue
                        last=-1
                        for s in ps:
                            opts=[]
                            for j,q in enumerate(qs):
                                if j<=last:continue
                                delta=min(abs(base+s[1]-other-q[1]),abs(base+s[2]-other-q[2]))
                                if delta<=480 and (normalize(s[0])==normalize(q[0]) or dist(s[3],q[3])<=1.5):opts.append((delta,j))
                            if not opts:break
                            _,last=min(opts)
                        else:
                            covered=True;break
                    if covered:break
            if covered:consolidated+=1
            else:unmatched.append((t["source"],t["id"],dataset["dates"][day]))
    return {"source_dated":exact+consolidated+len(unmatched),"exact":exact,"consolidated":consolidated,"unmatched":len(unmatched)},unmatched
