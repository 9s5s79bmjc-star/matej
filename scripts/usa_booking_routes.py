"""Build intercity booking-search candidates from *published scheduled trips*.
No booking-site requests, no availability assertions. GeoNames CC BY 4.0 cities."""
import pathlib,json,gzip,zipfile,io,urllib.request,datetime,collections,math,re,unicodedata
ROOT=pathlib.Path('.')
BOOK=ROOT/'usa-bookings';DATA=ROOT/'usa-data'
def normal(s):return re.sub(r'[^a-z0-9]','',unicodedata.normalize('NFKD',s).encode('ascii','ignore').decode().lower())
def geohash(lat,lon,n=6):
    chars='0123456789bcdefghjkmnpqrstuvwxyz';a=[-90.,90.];b=[-180.,180.];value=0;bits=0;out='';even=True
    while len(out)<n:
        q=b if even else a;x=lon if even else lat;mid=sum(q)/2
        value=value*2+(x>=mid)
        if x>=mid:q[0]=mid
        else:q[1]=mid
        even=not even;bits+=1
        if bits==5:out+=chars[value];bits=value=0
    return out
def dist(a,b):return math.hypot((a[1]-b[1])*111.,(a[2]-b[2])*111.*math.cos((a[1]+b[1])*math.pi/360))
def load_places():
    cat=json.loads((BOOK/'catalog.json').read_text());cities={k:v for k,v in cat['places'].items()}
    # A geographically complete reference catalog is useful even for remote
    # routes; derived places are only candidates for manual ticket searches.
    req=urllib.request.Request('https://download.geonames.org/export/dump/cities500.zip',headers={'User-Agent':'USA public transport directory/1.0'})
    try:
        with urllib.request.urlopen(req,timeout=60) as r:
            raw=r.read(80000001)
            if len(raw)>80000000:raise ValueError('GeoNames archive too large')
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            with io.TextIOWrapper(z.open('cities500.txt'),encoding='utf-8') as f:
                for line in f:
                    q=line.rstrip('\n').split('\t')
                    if len(q)<19 or q[8] not in ('US','CA','MX','PR','VI','GU','AS','MP'):continue
                    try:
                        lat,lon=float(q[4]),float(q[5]);pop=int(q[14] or 0)
                    except ValueError:continue
                    if pop<500:continue
                    slug=re.sub(r'[^a-z0-9]+','-',unicodedata.normalize('NFKD',q[2]).encode('ascii','ignore').decode().lower()).strip('-')
                    if not slug:continue
                    cities['geo-'+q[0]]=[q[1],lat,lon,q[17],geohash(lat,lon),slug,q[8],q[10],pop]
    except Exception as e:print('GeoNames unavailable; retain curated places:',e,flush=True)
    return cities
def main():
    idx=json.loads((DATA/'index.json').read_text());cities=load_places()
    grid=collections.defaultdict(list)
    for k,c in cities.items():grid[(math.floor(c[1]*2),math.floor(c[2]*2))].append(k)
    def city_for(s):
        name=normal(s[0]);y,x=math.floor(s[1]*2),math.floor(s[2]*2)
        candidates=[]
        for dy in (-1,0,1):
            for dx in (-1,0,1):
                for k in grid.get((y+dy,x+dx),()):
                    c=cities[k];d=dist(s,c)
                    if d>32:continue
                    exact=normal(c[0].split(' (')[0]) in name and len(normal(c[0].split(' (')[0]))>=4
                    # Prefer a matching city name and the manually verified geocodes.
                    candidates.append((d-(20 if exact else 0)-(12 if not k.startswith('geo-') else 0),d,k))
        return min(candidates)[2] if candidates else None
    agencies={};journeys={};used=set()
    for f in idx['feeds']:
        if f['status']!='ok':continue
        path=DATA/(f['id']+'.json.gz')
        if not path.exists():continue
        try:
            with gzip.open(path,'rt',encoding='utf-8') as r:d=json.load(r)
        except Exception as e:print(f['id'],str(e)[:100]);continue
        # Every imported GTFS agency is represented in the directory.
        for r in d.get('routes',[]):
            op=r[3] or f.get('provider',f['name']);key=normal(op)
            if not key:continue
            a=agencies.setdefault(key,{'name':op,'urls':[],'feeds':[],'types':[]})
            for u in r[6:8]:
                if isinstance(u,str) and u.startswith('https://') and u not in a['urls']:a['urls'].append(u)
            if f['id'] not in a['feeds']:a['feeds'].append(f['id'])
            if r[2] not in a['types']:a['types'].append(r[2])
        # Include long regional rail and bus services as well as national operators.
        stops=d.get('stops',[]);patterns=d.get('patterns',[]);routes=d.get('routes',[])
        if not f.get('national') and not any(r[2]=='rail' for r in routes):continue
        mapped={}
        for p in patterns:
            r=routes[p[0]]
            if r[2] not in ('rail','bus'):continue
            seq=p[2]
            if len(seq)<2:continue
            if seq[-1][2]-seq[0][1]<900 or dist(stops[seq[0][0]],stops[seq[-1][0]])<20:continue
            ids=[]
            for si,*_ in seq:
                if si not in mapped:mapped[si]=city_for(stops[si])
                c=mapped[si]
                if c and (not ids or ids[-1]!=c):ids.append(c)
            if len(ids)<2:continue
            op=r[3] or f.get('provider',f['name'])
            k=(normal(op),r[2],tuple(ids))
            if k not in journeys:
                journeys[k]=[op,r[2],ids,r[6] if len(r)>6 else '']
                used.update(ids)
    pairs=set()
    for _,kind,ids,_ in journeys.values():
        for i,a in enumerate(ids):
            for b in ids[i+1:]:
                if a!=b and dist(cities[a],cities[b])>=15:pairs.add((a,b,kind))
    out={'updated':datetime.datetime.now(datetime.timezone.utc).isoformat(),'source':'Published GTFS patterns; GeoNames (CC BY 4.0) https://www.geonames.org/','places':{i:cities[i] for i in sorted(used)},'journeys':list(journeys.values()),'pairCount':len(pairs),'operators':list(agencies.values())}
    tmp=BOOK/'connections.tmp';tmp.write_text(json.dumps(out,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8');tmp.replace(BOOK/'connections.json')
    print('GTFS operator labels:',len(agencies),'actual scheduled direction pairs:',len(pairs),'city reference points:',len(used),flush=True)
if __name__=='__main__':main()
