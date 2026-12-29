import json, math, os, glob
root='cz-radar-data/'
with open(root+'pid.json',encoding='utf-8') as f:d=json.load(f)
for f in glob.glob(root+'pid-part-*.json'):os.remove(f)
def simplify(points):
    if not points or len(points)<3:return points
    scale=math.cos(math.radians(points[0][0]))
    xy=[(p[0]*111195,p[1]*111195*scale) for p in points]
    keep={0,len(points)-1}; stack=[(0,len(points)-1)]
    while stack:
        a,b=stack.pop()
        if b<=a+1:continue
        ax,ay=xy[a];bx,by=xy[b];dx,dy=bx-ax,by-ay;length=dx*dx+dy*dy
        best=100.;idx=None
        for i in range(a+1,b):
            x,y=xy[i];t=max(0,min(1,((x-ax)*dx+(y-ay)*dy)/length)) if length else 0
            err=(x-ax-t*dx)**2+(y-ay-t*dy)**2
            if err>best:best=err;idx=i
        if idx is not None:keep.add(idx);stack.extend(((a,idx),(idx,b)))
    return [points[i] for i in sorted(keep)]
from collections import defaultdict
trips=defaultdict(list)
for t in d['trips']:trips[t[0]].append(t)
meta={k:d[k] for k in ('source','generated','dates')}
files=[]; total=0
for start in range(0,len(d['patterns']),300):
    part={**meta,'stops':[],'patterns':[],'trips':[]}; remap={}
    for j,p in enumerate(d['patterns'][start:start+300],start):
        ids=[]
        for i in p[3]:
            if i not in remap:remap[i]=len(part['stops']);part['stops'].append(d['stops'][i])
            ids.append(remap[i])
        pi=len(part['patterns'])
        part['patterns'].append([*p[:3],ids,[simplify(g) if g else None for g in p[4]] if p[4] else None,*p[5:]])
        part['trips'].extend([[pi,*t[1:]] for t in trips[j]])
    name=f'pid-part-{len(files):02d}.json'
    with open(root+name,'w',encoding='utf-8') as f:json.dump(part,f,separators=(',',':'),ensure_ascii=False)
    files.append(name); total+=os.path.getsize(root+name)
with open(root+'pid-index.json','w',encoding='utf-8') as f:json.dump({**meta,'files':files},f,separators=(',',':'),ensure_ascii=False)
print('PID parts',len(files),'total bytes',total,'max bytes',max(os.path.getsize(root+f) for f in files))
