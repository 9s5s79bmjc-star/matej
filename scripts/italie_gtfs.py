import csv, io, json, zipfile, urllib.request, datetime, collections, pathlib, re, concurrent.futures, tempfile, shutil, os, math
from urllib.parse import urlparse
from bisect import bisect_left, bisect_right
from zoneinfo import ZoneInfo
root=pathlib.Path('italie-data');root.mkdir(exist_ok=True)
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
try:catalog=list(csv.DictReader(io.StringIO(fetch('https://files.mobilitydatabase.org/feeds_v2.csv',50000000).decode('utf-8-sig'))))
except Exception as e: print('Catalog unavailable',e);catalog=[]
feeds=[];seen=set()
for r in catalog:
    country=get(r,'location.country_code','country_code')
    if 'IT' not in re.split(r'[|,; ]+',country.upper()) or get(r,'data_type')!='gtfs':continue
    status=get(r,'status')
    if status in ('deprecated','inactive','development','future'):continue
    fid=get(r,'id');provider=get(r,'provider');name=get(r,'name') or provider
    if not re.fullmatch(r'[A-Za-z0-9_-]+',fid) or fid in seen:continue
    seen.add(fid)
    if re.search(r'flight|airline|skyalps',provider+' '+name,re.I):continue
    url=get(r,'urls.latest','latest','latest_dataset_url')
    if not url:
        for k,v in r.items():
            if v and 'latest' in k.lower() and urlparse(v).hostname in ('files.mobilitydatabase.org','storage.googleapis.com'):
                url=v;break
    if not url and fid.startswith('mdb-'):url='https://files.mobilitydatabase.org/'+fid+'/latest.zip'
    if urlparse(url).hostname not in ('files.mobilitydatabase.org','storage.googleapis.com'):continue
    feeds.append({'id':fid,'name':name,'provider':provider,'url':url,'license':get(r,'urls.license','license_url'),'region':get(r,'location.subdivision_name','subdivision_name'),'city':get(r,'location.municipality','municipality')})
def priority(f):
    n=(f['name']+' '+f['provider']+' '+f['region']).lower()
    return (0 if f['id'] in ('it-trenitalia','it-italo','it-flixbus','it-roma','it-atm','it-trenord') else 1 if f['id'].startswith('it-') or re.search(r'napoli|venezia|toscana|piemonte|bologna|sardegna|sicilia|trenord',n) else 2,f['id'])
extra=[["it-trenitalia","Trenitalia (GTFS Clément Desouche)","https://raw.githubusercontent.com/deryclem/trenitalia-gtfs/refs/heads/main/gtfs-trenitalia.zip","https://creativecommons.org/licenses/by/4.0/"],["it-italo","Italo (GTFS Clément Desouche)","https://raw.githubusercontent.com/deryclem/italo-gtfs/main/gtfs-italo.zip","https://creativecommons.org/licenses/by/4.0/"],["it-flixbus","FlixBus Europe","https://gtfs.gis.flix.tech/gtfs_generic_eu.zip","https://transport.data.gouv.fr/datasets/flixbus-horaires-theoriques-du-reseau-europeen-1"],["it-roma","Roma Mobilità","https://romamobilita.it/sites/default/files/rome_static_gtfs.zip","https://romamobilita.it/sistemi-e-tecnologie/open-data/"],["it-atm","ATM Milano","https://dati.comune.milano.it/gtfs.zip","https://dati.comune.milano.it/"],["it-trenord","Trenord","https://www.dati.lombardia.it/download/3z4k-mxz9/application/zip","https://www.dati.lombardia.it/"],["it-amt","AMT Genova","https://www.amt.genova.it/amt/GTFS/GTFS_AMT_GENOVA.zip","https://www.amt.genova.it/"],["it-palermo","AMAT Palermo","https://opendata.comune.palermo.it/js/server/uploads/dataset/gtfs/amat_gtfs.zip","https://opendata.comune.palermo.it/"],["it-arst","ARST Sardegna","https://www.arstspa.info/arst-cagliari-it.zip","https://www.sardegnamobilita.it/open-data"],["it-aspo","ASPO Olbia","https://www.aspo.it/wp-content/uploads/open_data.zip","https://www.sardegnamobilita.it/open-data"],["it-sard-mare","Sardegna traghetti","https://www.sardegnamobilita.it/opendata/dati_mare.zip","https://www.sardegnamobilita.it/open-data"],["it-sard-corsica","Sardegna Corsica traghetti","https://www.sardegnamobilita.it/opendata/R_SARDEGTRASP_00010_1_dati_mare_corsica.zip","https://www.sardegnamobilita.it/open-data"],["it-bla","BlaBlaCar Bus","https://drive.google.com/uc?export=download&id=1VXd01yQl2Mb67C9bkrx0P8sqNIL532_o","https://transport.data.gouv.fr/datasets/blablacar-bus-horaires-theoriques-et-temps-reel-du-reseau-europeen"],["it-thello","Trenitalia France","https://thello.axelor.com/public/gtfs/gtfs.zip",""],["it-catania","AMTS Catania","https://www.amts.ct.it/GTFS/AMTCT.zip",""],["it-messina","ATM Messina","https://www.atmmessinaspa.it/GTFS/GTFS_ATM_SPA.zip",""],["it-fce","Ferrovia Circumetnea","https://it.mangonese.dev/gtfs/fce.gtfs.zip","https://www.circumetnea.it/pubblicazione-orari-del-trasporto-pubblico-locale-in-formato-gtfs/"],["it-sic-coaches","Sicilia intercity coaches","https://it.mangonese.dev/gtfs/sicily-coaches.gtfs.zip",""]]
for fid,name,url,license in extra:
    if fid not in seen:feeds.append({'id':fid,'name':name,'provider':name,'url':url,'license':license,'region':'Italy','city':''})
if not any(f['id']=='mdb-3041' for f in feeds):
    feeds.append({'id':'mdb-3041','name':'Marconi Express','provider':'Trasporto Passeggeri Emilia-Romagna','url':'https://solweb.tper.it/web/tools/open-data/open-data-download.aspx?source=solweb.tper.it&filename=gtfsmex&version=20261231&format=zip','license':'https://solweb.tper.it/web/tools/open-data/open-data.aspx','region':'Emilia-Romagna','city':'Bologna'})
feeds.sort(key=priority)
core_mode=os.environ.get('ITALY_CORE')=='1'
if core_mode:feeds=[f for f in feeds if f['id'] in ('it-trenitalia','it-italo','it-flixbus','it-roma','it-atm','it-trenord','it-bla','it-palermo','it-arst','it-messina','mdb-3041')]
ALTERNATES={'mdb-3041':['https://solweb.tper.it/web/tools/open-data/open-data-download.aspx?source=solweb.tper.it&filename=gtfsmex&version=20261231&format=zip'],'it-bla':['https://transport.beta.gouv.fr/resources/52605/download'],'it-flixbus':['https://transport.beta.gouv.fr/resources/11681/download'],'it-sard-mare':['https://www.sardegnamobilita.it/opendata/R_SARDEGTRASP_00006_1_dati_mare.zip']}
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
        rr[r['route_id']]=len(routes);routes.append([r.get('route_short_name') or r['route_id'],r.get('route_long_name',''),m,an.get(r.get('agency_id','')) or (agencies[0].get('agency_name','') if agencies else f['provider'])])
    # Retain foreign stops of Italy-touching international journeys. For the
    # pan-European feed first identify trips with at least one Italian stop.
    international=f['id'] in ('it-flixbus','it-bla','it-thello','it-trenitalia','it-italo')
    ss={};stops=[];local_stops=set()
    for s in rows('stops.txt'):
        try:lat,lon=float(s['stop_lat']),float(s['stop_lon'])
        except:continue
        local=35.3<=lat<=47.4 and 6.3<=lon<=19.4
        if not local and not (international and 20<=lat<=72 and -30<=lon<=45):continue
        ss[s['stop_id']]=len(stops)
        if local:local_stops.add(len(stops))
        stops.append([s.get('stop_name',''),round(lat,5),round(lon,5),s.get('platform_code',''),s['stop_id']])
    trips={}
    for t in rows('trips.txt'):
        mask=masks[t['service_id'].strip()]
        if mask and t['route_id'] in rr:trips[t['trip_id']]=[rr[t['route_id']],mask,t.get('trip_headsign',''),[],t.get('shape_id','') if f['id'] in ('it-atm','it-amt','it-roma','it-trenitalia','it-italo','it-flixbus','it-trenord','it-arst','it-palermo','it-messina','it-sard-mare') else '']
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
        if a is not None and b is not None and 0<step<=86400 and b>a:freq[r.get('trip_id')].append((a,b,step))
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
            if dep not in dedup:dedup.add(dep);departures.append((*dep,tripid) if f['id'] in ('it-trenitalia','it-italo','it-flixbus','it-roma','it-messina','it-trenord') else dep)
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
                line=LineString(coords).simplify(20,preserve_topology=False)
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
def task(f):
    try:
        if re.search(r'flight|airline|skyalps', f['provider'],re.I):raise ValueError('air flights excluded')
        errors=[]
        for url in list(dict.fromkeys(ALTERNATES.get(f['id'],[])+[f['url']])):
            try:
                item=dict(f,url=url)
                return f,convert(item),None
            except Exception as e:
                errors.append(str(e));print(f['id'],url,str(e),flush=True)
        raise ValueError(' / '.join(errors))
    except Exception as e:return f,None,str(e)[:160]
index=[];total=0
# Reuse successful feeds during retries on the same calendar days.
try:old=json.loads((root/'index.json').read_text())
except Exception:old={}
# Retry expiring sources even on the same calendar day. A short cooldown prevents
# the core/full stages of a single run from downloading the same feed twice.
def refresh_due(item):
    if (item.get('active_through') or '')>(today+datetime.timedelta(days=2)).isoformat():
        return False
    try:
        last=datetime.datetime.fromisoformat(item.get('last_checked_at',''))
        if last.tzinfo is not None and datetime.timedelta(0)<=now-last<datetime.timedelta(minutes=20):
            return False
    except (ValueError,TypeError):
        pass
    return True
keep={x['id']:x for x in old.get('feeds',[]) if x.get('status')=='ok' and not refresh_due(x) and x.get('cache_dates',old.get('dates'))==[d.isoformat() for d in days] and (root/(x['id']+'.json')).exists() and (not x['id'].startswith('it-') or x.get('geometry_version')==1)}
old_by_id={x['id']:x for x in old.get('feeds',[]) if x.get('status')=='ok'}
for f in feeds:
    if f['id'] in keep:
        index.append(keep[f['id']]);total+=keep[f['id']]['bytes']
retry=[f for f in feeds if f['id'] not in keep]
print('Preserving',len(keep),'feeds; retrying',len(retry),flush=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    for f,result,error in pool.map(task,retry):
        if error:
            previous=old_by_id.get(f['id'])
            previous_dates=previous.get('cache_dates',old.get('dates',[])) if previous else []
            if previous and today.isoformat() in previous_dates and previous.get('active_through','')>=today.isoformat() and (root/(f['id']+'.json')).exists() and total+previous['bytes']<=220000000:
                index.append(dict(previous,cache_dates=previous_dates,refresh_error=error,last_checked_at=now.isoformat()));total+=previous['bytes'];print(f['id'],'retaining still-valid timetable:',error,flush=True);continue
            index.append(dict(f,status='unavailable',reason=error));print(f['id'],error,flush=True);continue
        blob,item=result
        if total+len(blob)>220000000:
            index.append(dict(f,status='unavailable',reason='total storage limit'));continue
        total+=len(blob);(root/(f['id']+'.json')).write_bytes(blob);item['cache_dates']=[d.isoformat() for d in days];item['last_checked_at']=now.isoformat();index.append(item)
        print(f['id'],item['name'],item['trips'],flush=True)
if core_mode:
    # Priority refresh must not temporarily delete the existing regional caches.
    current={x['id'] for x in index}
    for item in old.get('feeds',[]):
        if item['id'] not in current and item.get('status')=='ok' and (root/(item['id']+'.json')).exists():
            index.append(dict(item,cache_dates=item.get('cache_dates',old.get('dates',[]))))
ok=[x for x in index if x['status']=='ok']
if not ok:raise RuntimeError('No verified feed imported')
write(root/'index.json',{'updated':now.isoformat(),'feeds':index,'dates':[d.isoformat() for d in days],'requested_through':horizon.isoformat(),'source':'Mobility Database / original Italian publishers; Trenitalia and Italo GTFS by Clément Desouche CC BY 4.0'})
for p in root.glob('*.json'):
    if p.name not in ('index.json','reservations.json','reservation-sources.json') and p.stem not in {x['id'] for x in ok}:p.unlink()
print('Imported',len(ok),'of',len(index),'feeds; bytes',total)
