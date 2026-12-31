import csv, io, json, zipfile, urllib.request, datetime, collections, pathlib, re, concurrent.futures, tempfile, shutil, os, math
from urllib.parse import urlparse
from bisect import bisect_left, bisect_right
from zoneinfo import ZoneInfo
root=pathlib.Path('mestske-data');root.mkdir(exist_ok=True)
now=datetime.datetime.now(datetime.timezone.utc)
today=now.astimezone(ZoneInfo('Europe/Rome')).date()
# Rolling 93-day horizon; never end before 31 March 2027. Source calendars still control every trip.
horizon=max(today+datetime.timedelta(days=93),datetime.date(2027,3,31))
days=[today+datetime.timedelta(days=i) for i in range(-1,(horizon-today).days+1)]
date_keys=[d.strftime('%Y%m%d') for d in days]
date_index={key:i for i,key in enumerate(date_keys)}
week_names=['monday','tuesday','wednesday','thursday','friday','saturday','sunday']
weekday_masks=[sum(1<<i for i,d in enumerate(days) if d.weekday()==w) for w in range(7)]
def mask_value(mask):
    return int(mask,0) if isinstance(mask,str) else mask
def wire_mask(mask):
    # JSON numbers and JavaScript bitwise operations cannot preserve a >32-bit mask.
    return mask if mask<(1<<31) else hex(mask)
def fetch(u,limit):
    with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'Italy public transport timetable importer/1.0'}),timeout=35) as r:
        b=r.read(limit+1)
        if len(b)>limit:raise ValueError('download size limit')
        return b
def get(r,*keys):
    for k in keys:
        for alt in (k,k.replace('.','_')):
            if r.get(alt):return r[alt].strip()
    return ''
def write(p,x):
    p.write_text(json.dumps(x,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
def secs(t):
    try:
        h,m,s=map(int,t.split(':'));return h*3600+m*60+s
    except:return None
def mode(t):
    try:n=int(t)
    except:return None
    if n==0 or 900<=n<1000:return 'tram'
    if n==1 or 400<=n<500:return 'metro'
    if n in (5,6,7) or 1300<=n<1500:return 'cable'
    if n in (2,12) or 100<=n<200 or 300<=n<400:return 'rail'
    if n==4 or 1000<=n<1100 or 1200<=n<1300:return 'ferry'
    if n==11 or 800<=n<900:return 'trolley'
    if 200<=n<300:return 'coach'
    if n==3 or 700<=n<800:return 'bus'
    return None
def convert(f):
    # Spool large archives to disk instead of keeping the compressed archive in RAM.
    with tempfile.TemporaryFile() as tmp:
        req=urllib.request.Request(f['url'],headers={'User-Agent':'Italy public transport timetable importer/1.0'})
        with urllib.request.urlopen(req,timeout=90) as r:
            total=0
            while True:
                chunk=r.read(1024*1024)
                if not chunk:break
                total+=len(chunk)
                if total>250000000:raise ValueError('download exceeds 250 MB')
                tmp.write(chunk)
        tmp.seek(0)
        with zipfile.ZipFile(tmp) as z:return convert_zip(f,z)
def convert_zip(f,z):
    if sum(x.file_size for x in z.infolist() if x.filename.rsplit('/',1)[-1] in ('agency.txt','routes.txt','stops.txt','trips.txt','stop_times.txt','calendar.txt','calendar_dates.txt'))>1800000000:raise ValueError('required tables exceed 1.8 GB')
    names={x.rsplit('/',1)[-1]:x for x in z.namelist() if not x.endswith('/')}
    def rows(n):
        if n not in names:return iter(())
        f=io.TextIOWrapper(z.open(names[n]),encoding='utf-8-sig',errors='replace',newline='')
        first=f.readline()
        if not first:return iter(())
        delim=';' if first.count(';')>first.count(',') else ','
        headers=[x.strip().strip('\ufeff').lower() for x in next(csv.reader([first],delimiter=delim))]
        if n.startswith('calendar'):print('Calendar headers',n,headers,flush=True)
        return ({k:(v.strip() if isinstance(v,str) else v) for k,v in row.items()} for row in csv.DictReader(f,fieldnames=headers,delimiter=delim))
    agencies=list(rows('agency.txt'));tz=next((x.get('agency_timezone') for x in agencies if x.get('agency_timezone')), 'Europe/Rome')
    if tz not in ('Europe/Rome','Europe/Paris','Europe/Zurich','Europe/Vienna','Europe/Berlin','UTC'):tz='Europe/Rome'
    masks=collections.defaultdict(int)
    for r in rows('calendar.txt'):
        a=(r.get('start_date') or '').strip().replace('-','');b=(r.get('end_date') or '').strip().replace('-','')
        if not re.fullmatch(r'\d{8}',a) or not re.fullmatch(r'\d{8}',b) or a>b:continue
        lo=bisect_left(date_keys,a);hi=bisect_right(date_keys,b)
        if lo>=hi:continue
        week=0
        for w,name in enumerate(week_names):
            if (r.get(name) or '').strip()=='1':week|=weekday_masks[w]
        masks[r['service_id'].strip()]|=week&((1<<hi)-(1<<lo))
    for r in rows('calendar_dates.txt'):
        i=date_index.get((r.get('date') or '').strip().replace('-',''))
        if i is None:continue
        if (r.get('exception_type') or '').strip()=='1':masks[r['service_id'].strip()]|=1<<i
        elif (r.get('exception_type') or '').strip()=='2':masks[r['service_id'].strip()] &= ~(1<<i)
    if not any(masks.values()):raise ValueError('no valid calendar for '+days[0].isoformat()+' to '+days[-1].isoformat())
    an={a.get('agency_id',''):a.get('agency_name','') for a in agencies}
    rr={};routes=[]
    for r in rows('routes.txt'):
        m=mode(r.get('route_type'))
        if not m:continue
        if f['id']=='city-sta-rail' and m!='rail':continue
        # CAM publishes its harbour shuttle with the bus route type; BB is a boat.
        if f['id']=='city-cam' and r.get('route_short_name','').strip().upper()=='BB':m='ferry'
        rr[r['route_id']]=len(routes);routes.append([r.get('route_short_name') or r['route_id'],r.get('route_long_name',''),m,an.get(r.get('agency_id','')) or (agencies[0].get('agency_name','') if agencies else f['provider'])])
    # Retain foreign stops of Italy-touching international journeys. For the
    # pan-European feed first identify trips with at least one Italian stop.
    international=True
    ss={};stops=[];local_stops=set()
    for s in rows('stops.txt'):
        try:lat,lon=float(s['stop_lat']),float(s['stop_lon'])
        except:continue
        local=any(a<=lat<=c and b<=lon<=d for a,b,c,d in f['areas'])
        if not local and not (international and 20<=lat<=72 and -30<=lon<=45):continue
        ss[s['stop_id']]=len(stops)
        if local:local_stops.add(len(stops))
        stops.append([s.get('stop_name',''),round(lat,5),round(lon,5),s.get('platform_code',''),s['stop_id']])
    trips={}
    for t in rows('trips.txt'):
        mask=masks[t['service_id'].strip()]
        if mask and t['route_id'] in rr:trips[t['trip_id']]=[rr[t['route_id']],mask,t.get('trip_headsign',''),[],t.get('shape_id','')]
    for s in rows('stop_times.txt'):
        t=trips.get(s['trip_id'])
        if not t or s['stop_id'] not in ss:continue
        a,b=secs(s.get('arrival_time','')),secs(s.get('departure_time',''))
        if a is None:a=b
        if b is None:b=a
        if a is None or b is None:continue
        t[3].append([int(s['stop_sequence']),ss[s['stop_id']],a,b])
    # Deduplicate identical stop and relative time patterns; retain dated departures.
    freq=collections.defaultdict(list)
    for r in rows('frequencies.txt'):
        a,b=secs(r.get('start_time','')),secs(r.get('end_time',''))
        try: step=int(r.get('headway_secs','0'))
        except:continue
        if r.get('trip_id'):
            entries=freq[r.get('trip_id')]
            if r.get('exact_times')=='1' and a is not None and b is not None and 0<step<=86400 and b>a:entries.append((a,b,step))
    patterns=[];pidx={};departures=[];dedup=set()
    for tripid,(r,mask,head,seq,sid) in trips.items():
        if len(seq)<2 or (international and not any(s[1] in local_stops for s in seq)):continue
        seq.sort();start=seq[0][2]
        rel=tuple((s[1],s[2]-start,s[3]-start) for s in seq)
        if any(s[1]>s[2] for s in rel) or any(rel[i][1]<rel[i-1][2] for i in range(1,len(rel))):continue
        key=(r,head,rel,sid)
        if key not in pidx:pidx[key]=len(patterns);patterns.append([r,head,rel,sid])
        starts=[x for a,b,step in freq.get(tripid,[]) for x in range(a,b,step)] if tripid in freq else [start]
        for start2 in starts:
            dep=(pidx[key],start2,mask)
            if dep not in dedup:dedup.add(dep);departures.append((*dep,tripid))
    if not departures or not stops:raise ValueError('no current scheduled services; stops='+str(len(stops))+' routes='+str(len(routes))+' trips='+str(len(trips))+' with times='+str(sum(bool(t[3]) for t in trips.values())))
    if international:
        used=sorted({s[0] for p in patterns for s in p[2]})
        remap={s:i for i,s in enumerate(used)}
        stops=[stops[s] for s in used]
        patterns=[[r,head,[(remap[s],a,b) for s,a,b in seq],sid] for r,head,seq,sid in patterns]
    # Only published shapes; validate in order against actual stop locations. Never invent road/rail connections.
    shape_list=[]; shape_ids={}; shape_lines={}
    try:
        from shapely.geometry import LineString, Point
        wanted={p[3] for p in patterns if p[3]}
        raw=collections.defaultdict(list)
        if wanted and 'shapes.txt' in names and z.getinfo(names['shapes.txt']).file_size<300_000_000:
            for r in rows('shapes.txt'):
                sid=r.get('shape_id','')
                if sid not in wanted:continue
                try:
                    lat=float(r['shape_pt_lat']);lon=float(r['shape_pt_lon'])
                    if -90<=lat<=90 and -180<=lon<=180:raw[sid].append((int(r['shape_pt_sequence']),lat,lon))
                except (ValueError,TypeError,KeyError):continue
        for sid,pp in raw.items():
            try:
                pts=[(lat,lon) for _,lat,lon in sorted(pp)]
                if len(pts)<3:continue
                scale=111320*math.cos(math.radians(sum(p[0] for p in pts)/len(pts)))
                if scale<=0:continue
                coords=[(lon*scale,lat*110540) for lat,lon in pts]
                if any(math.hypot(b[0]-a[0],b[1]-a[1])>15000 for a,b in zip(coords,coords[1:])):continue
                line=LineString(coords).simplify(4 if f['id']=='city-tper' else 20,preserve_topology=False)
                if line.length<=0 or len(line.coords)<3:continue
                shape_lines[sid]=(line,scale)
            except Exception:continue
        for p in patterns:
            sid=p[3];p[3]=-1
            if sid not in shape_lines:continue
            line,scale=shape_lines[sid];projection=[];coords=[]
            route_mode=routes[p[0]][2];limit=400 if route_mode in ('rail','ferry') else 150
            for st,_,_ in p[2]:
                s=stops[st];point=Point(s[2]*scale,s[1]*110540)
                if line.distance(point)>limit:break
                projection.append(line.project(point));coords.append(point)
            if len(projection)!=len(p[2]) or any(b<a-5 for a,b in zip(projection,projection[1:])):continue
            if any(b-a>max(1500,x.distance(y)*8) for a,b,x,y in zip(projection,projection[1:],coords,coords[1:])):continue
            if sid not in shape_ids:
                shape_ids[sid]=len(shape_list)
                cum=0;out=[];prev=None
                for x,y in line.coords:
                    if prev is not None:cum+=math.hypot(x-prev[0],y-prev[1])
                    out.append([round(y/110540,5),round(x/scale,5),round(cum,1)]);prev=(x,y)
                shape_list.append(out)
            p[3]=shape_ids[sid];p.append([round(x,1) for x in projection])
    except Exception as e:
        print('Shape import skipped',f['id'],str(e),flush=True)
        for p in patterns:p[3:]=[-1]
        shape_list=[]
    # Coverage is based on actual imported departures, not the requested horizon.
    active_mask=0
    for dep in departures:active_mask|=dep[2]
    active_dates=[d.isoformat() for i,d in enumerate(days) if active_mask&(1<<i)]
    if not active_dates:raise ValueError('no active imported departures')
    departures=[(dep[0],dep[1],wire_mask(dep[2]),*dep[3:]) for dep in departures]
    data={'dates':[d.isoformat() for d in days],'tz':tz,'stops':stops,'routes':routes,'patterns':patterns,'departures':departures,'shapes':shape_list}
    blob=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode()
    if len(blob)>35000000 and shape_list:
        data['shapes']=[]
        for p in patterns:p[3:]=[-1]
        blob=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode()
    if len(blob)>35000000:raise ValueError('feed output exceeds 35 MB')
    bounds=[min(s[1] for s in stops),min(s[2] for s in stops),max(s[1] for s in stops),max(s[2] for s in stops)]
    return blob,dict(f,bounds=bounds,stops=len(stops),routes=len(routes),trips=len(departures),active_from=active_dates[0],active_through=active_dates[-1],active_days=len(active_dates),active_dates=active_dates,bytes=len(blob),status='ok',geometry_version=1)

# Local views include the complete stop and time sequences for each touching trip.
SOURCES = [
  ["city-zou-rail","ZOU! TER – regionální vlaky a náhradní autobusy","https://transport.data.gouv.fr/resources/83990/download","https://transport.data.gouv.fr/datasets/trains-zou-en-provence-alpes-cote-dazur","Licence Ouverte 2.0","monaco"],
  ["city-zou-school","ZOU! Scolaire – školní autobusy","https://transport.data.gouv.fr/resources/82136/download","https://transport.data.gouv.fr/datasets/lignes-des-reseaux-transport-zou-provence-alpes-cote-d-azur-scolaire-1-3","Licence Ouverte 2.0","monaco"],
  [
    "city-cam",
    "Compagnie des Autobus de Monaco (CAM)",
    "https://transport.data.gouv.fr/resources/83756/download",
    "https://transport.data.gouv.fr/datasets/gtfs-3",
    "Licence Ouverte 2.0",
    "monaco"
  ],
  [
    "city-zou-local",
    "ZOU! Proximité",
    "https://transport.data.gouv.fr/resources/82137/download",
    "https://transport.data.gouv.fr/datasets/lignes-des-reseaux-transport-zou-provence-alpes-cote-d-azur-proximite-3-3",
    "Licence Ouverte 2.0",
    "monaco"
  ],
  [
    "city-zou-express",
    "ZOU! Express",
    "https://transport.data.gouv.fr/resources/82285/download",
    "https://transport.data.gouv.fr/datasets/lignes-des-reseaux-transport-zou-provence-alpes-cote-d-azur-express-3-3",
    "Licence Ouverte 2.0",
    "monaco"
  ],
  [
    "city-zest",
    "Zest – Menton, Beausoleil",
    "https://transport.data.gouv.fr/resources/79559/download",
    "https://transport.data.gouv.fr/datasets/horaires-reseau-zest",
    "Licence Ouverte 2.0",
    "monaco"
  ],
  [
    "city-nice",
    "Lignes d’Azur – Nice",
    "https://transport.data.gouv.fr/resources/83178/download",
    "https://transport.data.gouv.fr/datasets/donnees-statiques-et-dynamiques-du-reseau-de-transport-lignes-dazur",
    "Licence Ouverte 2.0",
    "monaco"
  ],
  [
    "city-sncf",
    "SNCF Voyageurs – TER, TGV, Intercités",
    "https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip",
    "https://transport.data.gouv.fr/datasets/horaires-sncf",
    "ODbL 1.0",
    "monaco"
  ],
  [
    "city-tper",
    "TPER – Bologna autobusy a trolejbusy",
    "https://solweb.tper.it/web/tools/open-data/open-data-download.aspx?source=solweb.tper.it&filename=gommagtfsbo&version=20261201&format=zip",
    "https://solweb.tper.it/web/tools/open-data/open-data-detail.aspx?filename=gommagtfsbo&source=",
    "CC BY 3.0 IT",
    "bologna"
  ],
  [
    "city-mex",
    "Marconi Express",
    "https://files.mobilitydatabase.org/mdb-3041/latest.zip",
    "https://mobilitydatabase.org/feeds/gtfs/mdb-3041",
    "TPER Open Data",
    "bologna"
  ],
  [
    "city-pisa-regional",
    "Autolinee Toscane – regionální otevřená data (výřez Pisa; Regione Toscana)",
    "https://regionetoscana.smartregion.toscana.it/mobility/artifacts/gtfs",
    "https://www.transit.land/data/feeds/f-s-lineeregionali",
    "Regione Toscana OpenData – https://dati.toscana.it/",
    "pisa"
  ],
  [
    "city-pisa-urban",
    "Autolinee Toscane – Pisa Urbano",
    "https://dati.toscana.it/dataset/8bb8f8fe-fe7d-41d0-90dc-49f2456180d1/resource/e12be15e-5cd2-48d7-84c7-dcfa2976103c/download/44-urbanopisa.gtfs",
    "https://www.dati.toscana.it/it/dataset/rt-oraritb/resource/e12be15e-5cd2-48d7-84c7-dcfa2976103c",
    "Regione Toscana OpenData",
    "pisa"
  ],
  [
    "city-pisa-extra",
    "Autolinee Toscane – Pisa Extraurbano",
    "https://dati.toscana.it/dataset/8bb8f8fe-fe7d-41d0-90dc-49f2456180d1/resource/e2166dd2-5424-4dfe-82f8-486becd15bf2/download/22-extraurbanopisa.gtfs",
    "https://www.dati.toscana.it/dataset/rt-oraritb/resource/e2166dd2-5424-4dfe-82f8-486becd15bf2",
    "Regione Toscana OpenData",
    "pisa"
  ],
  [
    "city-sta-rail",
    "STA / südtirolmobil – železniční spoje přes Jižní Tyrolsko (výřez Bologna, CC0)",
    "https://gtfs.api.opendatahub.com/v1/dataset/sta-time-tables/raw",
    "https://www.transit.land/data/feeds/f-sta~altoadige",
    "CC0-1.0",
    "bologna"
  ],
  [
    "city-delfi-rail",
    "DELFI e.V. / gtfs.de – mezinárodní dálkové vlaky (výřez Bologna, upravený GTFS, CC BY 4.0)",
    "https://download.gtfs.de/germany/fv_free/latest.zip",
    "https://www.gtfs.de/en/feeds/de_fv/",
    "https://creativecommons.org/licenses/by/4.0/",
    "bologna"
  ],
  [
    "city-oebb",
    "Mobilitätsverbünde Österreich OG – ÖBB/EC/NJ (data.mobilitaetsverbuende.at)",
    "https://gtfs-source-feeds.transit.land/at-mvo-66.zip",
    "https://www.transit.land/data/feeds/f-oebb~at",
    "https://mobilitaetsverbuende.atlassian.net/wiki/spaces/DBP/pages/185237505/Terms+of+Use",
    "bologna"
  ]
]
AREAS={'monaco':[[43.55,7.0,44.1,8.0]],'pisa':[[43.15,10.15,44.0,11.1]],'bologna':[[44.0,10.8,45.0,12.0]]}

def task(row):
    fid,name,url,info,license,city=row
    f=dict(id=fid,name=name,provider=name,url=url,info=info,license=license,city=city,areas=AREAS[city])
    # The French NAP download path redirects to the current resource; use the established beta host as fallback.
    candidates=[url]
    if fid=='city-delfi-rail':candidates.append('https://files.mobilitydatabase.org/mdb-768/latest.zip')
    if fid=='city-pisa-regional':candidates.append('https://files.mobilitydatabase.org/mdb-3563/latest.zip')
    if fid=='city-pisa-urban':candidates.append('https://files.mobilitydatabase.org/tld-6970/latest.zip')
    if fid=='city-pisa-extra':candidates.append('https://files.mobilitydatabase.org/tld-6967/latest.zip')
    if 'transport.data.gouv.fr/resources/' in url:candidates.append(url.replace('transport.data.gouv.fr','transport.beta.gouv.fr'))
    if fid=='city-tper':
        # Read the currently published version from the operator's metadata page.
        try:
            page=fetch(info,2000000).decode('utf-8','replace')
            v=re.search(r'Versione:\\s*(?:<[^>]+>\\s*)*(\\d{8})',page,re.I)
            if v:candidates.insert(0,re.sub(r'version=\\d{8}', 'version='+v.group(1), url))
        except Exception:pass
    errors=[]
    for u in dict.fromkeys(candidates):
        try:
            blob,item=convert(dict(f,url=u));return f,blob,item,None
        except Exception as e:errors.append(str(e))
    return f,None,None,'; '.join(errors)[:200]
try:old=json.loads((root/'index.json').read_text())
except Exception:old={}
previous={f['id']:f for f in old.get('feeds',[]) if f.get('status')=='ok'}
index=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    for f,blob,item,error in pool.map(task,SOURCES):
        path=root/(f['id']+'.json')
        if blob is not None:
            path.write_bytes(blob);index.append(item);print(f['id'],item['trips'],item['active_through'],flush=True)
        elif f['id'] in previous and path.exists():
            index.append(dict(previous[f['id']],refresh_error=error));print(f['id'],'retained',error,flush=True)
        else:
            index.append(dict(f,status='unavailable',reason=error));print(f['id'],error,flush=True)
write(root/'index.json',{'updated':now.isoformat(),'feeds':index})
