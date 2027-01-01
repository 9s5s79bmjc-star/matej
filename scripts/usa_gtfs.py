"""Import public US GTFS schedules, with intercity priority and incremental regional coverage.
Data source: MobilityData public catalog and publisher-provided GTFS. No synthetic trips."""
import csv, io, json, zipfile, urllib.request, datetime, collections, pathlib, re, concurrent.futures, tempfile, gzip, time, os
from urllib.parse import urlparse
from bisect import bisect_left, bisect_right
from zoneinfo import ZoneInfo
root=pathlib.Path('usa-data');root.mkdir(exist_ok=True)
now=datetime.datetime.now(datetime.timezone.utc)
days=[(now.astimezone(ZoneInfo('America/New_York')).date()+datetime.timedelta(days=i)) for i in range(-3,101)]
date_keys=[d.strftime('%Y%m%d') for d in days]
key_index={d:i for i,d in enumerate(date_keys)}
weekday_masks=collections.defaultdict(int)
for i,d in enumerate(days):weekday_masks[d.strftime('%A').lower()]|=1<<i
def wire_mask(mask):return mask if mask<(1<<31) else hex(mask)
def get(r,*keys):
    for k in keys:
        for alt in (k,k.replace('.','_')):
            if r.get(alt):return r[alt].strip()
    return ''
def fetch(u,limit):
    with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'USA public transport radar/1.0'}),timeout=45) as r:
        b=r.read(limit+1)
        if len(b)>limit:raise ValueError('download size limit')
        return b
def write(p,x):
    tmp=p.with_suffix(p.suffix+'.tmp')
    tmp.write_text(json.dumps(x,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    tmp.replace(p)
TZ_ALIASES={'US/Eastern':'America/New_York','US/Central':'America/Chicago','US/Mountain':'America/Denver','US/Pacific':'America/Los_Angeles','US/Alaska':'America/Anchorage','US/Aleutian':'America/Adak','US/Arizona':'America/Phoenix','US/Hawaii':'Pacific/Honolulu','US/East-Indiana':'America/Indiana/Indianapolis','US/Indiana-Starke':'America/Indiana/Knox','US/Michigan':'America/Detroit','US/Samoa':'Pacific/Pago_Pago','Canada/Eastern':'America/Toronto','Canada/Central':'America/Winnipeg','Canada/Pacific':'America/Vancouver','Canada/Mountain':'America/Edmonton'}
def canonical_tz(s):return TZ_ALIASES.get(s,s)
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
    if n in (2,12) or 100<=n<200 or 300<=n<400:return 'rail'  # GTFS 12: monorail
    if n==4 or 1000<=n<1100 or 1200<=n<1300:return 'ferry'
    if n==11 or n==800:return 'trolley'
    if n==3 or 200<=n<300 or 700<=n<800:return 'bus'
    return None

def useful_url(u):
    return u if urlparse(u).scheme=='https' and urlparse(u).hostname else ''
def bounds(r):
    try:
        bb=[float(get(r,'location.bounding_box.'+x)) for x in ('minimum_latitude','minimum_longitude','maximum_latitude','maximum_longitude')]
        return bb if -90<=bb[0]<=bb[2]<=90 and -180<=bb[1]<=bb[3]<=180 else None
    except (ValueError,TypeError):return None
def public_rt(r):
    a=get(r,'urls.authentication_type','authentication_type').lower()
    return a in ('','0','0.0','none','no','no_authentication','no authentication','not_required','public','no authentication required')
def refs(r):
    raw=get(r,'static_reference','static_references');ids=re.findall(r'(?:mdb|tld|tdg|ntd|calitp)-\d+',raw)
    if not ids:ids=['mdb-'+x for x in re.findall(r'\b\d+\b',raw)]
    return ids
priority_words=re.compile(r'amtrak|greyhound|flixbus|brightline|intercity|trailways|jefferson lines|peter pan|megabus|coach usa|concord coach|barons bus|ourbus|redcoach|bustang|virginia breeze|oregon point|indian trails|martz|salt lake express|alaska|hawaii|honolulu|anchorage|new york|mta |long island|metro.north|nj transit|mbta|boston|chicago|cta|metra|philadelphia|septa|washington metropolitan|wmata|los angeles|bart|san francisco|caltrain|seattle|king county|sound transit|portland|trimet|denver|dallas|houston|miami|atlanta|marta|minneapolis|phoenix|san diego|salt lake|utah transit|las vegas|ferry|railroad',re.I)
national_words=re.compile(r'amtrak|greyhound|flixbus|brightline|intercity|trailways|jefferson lines|peter pan|megabus|coach usa|concord coach|barons bus|ourbus|redcoach|bustang|virginia breeze|oregon point|indian trails|martz|salt lake express|alaska railroad|marine highway|inter-island ferry|peter pan|northwestern stage|fullington|burlington|dattco|plymouth.*brockton|lamers|peoria charter|michigan flyer|pacific crest|tornado bus|vonlane|express arrow|bayrunner|concord coach|yankee trails',re.I)
catalog=list(csv.DictReader(io.StringIO(fetch('https://files.mobilitydatabase.org/feeds_v2.csv',40000000).decode('utf-8-sig'))))
feeds=[];seen=set();rtgroups={}
def us_country(row):
    return bool(re.search(r'\b(?:US|USA|PR|VI|GU|AS|MP)\b',get(row,'location.country_code','country_code').upper()))
us_static={get(row,'id','mdb_source_id'):row for row in catalog if get(row,'data_type')=='gtfs' and us_country(row)}
us_providers=collections.defaultdict(list)
for fid,row in us_static.items():
    label=re.sub(r'[^a-z0-9]','',get(row,'provider').lower())
    if len(label)>5:us_providers[label].append(fid)
for r in catalog:
    typ=get(r,'data_type')
    linked=[i for i in refs(r) if i in us_static] if typ in ('gtfs-rt','gtfs_rt') else []
    if not linked and typ in ('gtfs-rt','gtfs_rt') and not get(r,'location.country_code','country_code'):
        linked=us_providers.get(re.sub(r'[^a-z0-9]','',get(r,'provider').lower()),[])
    if not (us_country(r) or linked) or get(r,'status').lower() in ('deprecated','inactive','development','future'):continue
    fid=get(r,'id','mdb_source_id');provider=get(r,'provider');name=get(r,'name') or provider
    if not re.fullmatch(r'[A-Za-z0-9_-]+',fid):continue
    provider=provider or name
    region=get(r,'location.subdivision_name','subdivision_name');city=get(r,'location.municipality','municipality')
    bb=bounds(r);prod=useful_url(get(r,'urls.direct_download','direct_download','urls.direct_download_url','direct_download_url'))
    if linked and not region:region=get(us_static[linked[0]],'location.subdivision_name','subdivision_name')
    if linked and not city:city=get(us_static[linked[0]],'location.municipality','municipality')
    auth=public_rt(r)
    if get(r,'data_type')=='gtfs':
        if fid in seen:continue
        seen.add(fid)
        archive=useful_url(get(r,'urls.latest','latest','latest_dataset_url','latest.url'))
        if not archive and fid.startswith('mdb-'):archive='https://files.mobilitydatabase.org/'+fid+'/latest.zip'
        urls=list(dict.fromkeys([u for u in (archive,prod if auth else '') if u]))
        if not urls:continue
        title=provider+' '+name
        feeds.append(dict(id=fid,name=name,provider=provider,region=region,city=city,bounds=bb,url=urls[0],alternates=urls[1:],license=get(r,'urls.license','license_url'),overview=bool(priority_words.search(title)),national=bool(national_words.search(title))))
    elif get(r,'data_type') in ('gtfs-rt','gtfs_rt') and auth and prod:
        # Only public, keyless HTTPS endpoints; separate position and prediction feeds.
        entity=get(r,'entity_type','entity_types').lower()
        is_vp=bool(re.search(r'\bvp\b|vehicle.?position',entity));is_tu=bool(re.search(r'\btu\b|trip.?update',entity))
        kind='url' if is_vp else 'updates' if is_tu else None
        if not kind:continue
        ids=linked or refs(r);key=provider+'|'+region+'|'+','.join(sorted(ids))
        groups=rtgroups.setdefault(key,[])
        entry=next((x for x in groups if kind not in x),None)
        if entry is None:
            entry=dict(id='rt-'+fid,name=provider,region=region,city=city,bounds=bb,scheduleIds=ids,overview=bool(priority_words.search(provider+' '+name)))
            groups.append(entry)
        entry[kind]=prod
        if is_vp and is_tu:entry['url']=prod;entry['updates']=prod
# Publisher endpoints for nationwide feeds, including Greyhound in the combined Flix feed.
extras=[
 ('us-northwestern-stage','Northwestern Stage Lines','https://maps.tds.ai/download-feed/gtfs-northwestern','https://www.transit.land/data/feeds/f-northwestern~stagelines~or',True),
 ('us-barons-bus','Barons Bus Lines','https://gtfs.transitportal.org/CurrentGTFS/Barons%20Bus%20Lines/BaronsBusLines.zip','https://www.transit.land/data/feeds/f-d-baronsbuslines',True),
 ('us-cj-bus','C&J Bus Lines','https://rapid.nationalrtap.org/GTFSFileManagement/UserUploadFiles/13306/gtfs.zip','https://www.transit.land/data/feeds/f-jalbertleasinginc~nh~us',True),
 ('mdb-11','Amtrak','https://content.amtrak.com/content/gtfs/GTFS.zip','https://www.amtrak.com/',True),
 ('us-flix-greyhound','FlixBus / Greyhound','https://gtfs.gis.flix.tech/gtfs_generic_us.zip','https://www.transit.land/data/feeds/f-9-flixbus',True),
 ('mdb-1126','Brightline Trains','https://feed.gobrightline.com/bl_gtfs.zip','https://www.transit.land/data/feeds/f-brightline~trails',True),
 ('mdb-2321','Coach USA / Megabus','https://api.prod.coachusa.com/gtfs','https://www.transit.land/data/feeds/f-megabus~us',True),
 ('us-alaska-rail','Alaska Railroad','https://alaskarailroad.com/sites/default/files/GTFS/GTFS-20260410.zip','https://www.transit.land/feeds/f-alaska~railroad~corporation',True),
 ('us-bustang','Bustang (Colorado)','https://www.rtd-denver.com/files/gtfs/bustang-co-us.zip','https://www.rtd-denver.com/business-center/open-spatial-data/gtfs-license-agreement',True),
 ('us-virginia-breeze','Virginia Breeze','https://maps.tds.ai/download-feed/virginia-breeze-gtfs','https://www.transit.land/data/feeds/f-virginia~breeze',True),
]
for fid,name,url,license,national in extras:
    existing=next((x for x in feeds if x['id']==fid or url in [x['url']]+x['alternates']),None)
    if existing:
        existing['alternates']=list(dict.fromkeys([existing['url']]+existing['alternates']));existing['url']=url;existing['national']=True;existing['overview']=True
    else:feeds.append(dict(id=fid,name=name,provider=name,region='United States',city='',bounds=[15,-180,75,-50],url=url,alternates=[],license=license,overview=True,national=national))
for f in feeds:
    if f['id']=='mdb-516':
        f['alternates']=list(dict.fromkeys([f['url']]+f['alternates']));f['url']='https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip';f['overview']=True
# Known current publisher URLs, checked against Transitland's active feed directory.
SOURCE_REPAIRS={
    'mdb-68':'https://gtfs.remix.com/lake_transit_authority_ca.zip',
    'mdb-106':'https://gtfs.remix.com/beaumont_transit.zip',
    'mdb-107':'https://gtfs.remix.com/mountain_transit_ca.zip',
    'mdb-571':'https://passio3.com/macog/passioTransit/gtfs/google_transit.zip',
    'tld-5873':'https://rapid.nationalrtap.org/GTFSFileManagement/UserUploadFiles/14960/MAXGTFS.zip',
    'tld-7036':'https://api.us.sparelabs.com/v1/fixedRoute/public/513eeac6-e9a6-41b2-8ebe-ecc614b4f96e/gtfs.zip',
    'ntd-60099':'https://cityofmcallen.ridesystems.net/Secure/Admin/Reports/GTFSDownload.aspx',
    'ntd-70016':'https://s3.amazonaws.com/etatransit.gtfs/gocomotransit.etaspot.net/gtfs.zip',
    'mdb-79':'https://passio3.com/yubasutter/passioTransit/gtfs/google_transit.zip',
    'mdb-17':'https://rapid.nationalrtap.org/GTFSFileManagement/UserUploadFiles/11462/ycatfeed1.zip',
    'mdb-97':'https://www.omnitrans.org/google/google_transit.zip',
    'mdb-994':'https://citycommbus.com/gtfs',
    'mdb-3178':'https://www.cecilcountymd.gov/DocumentCenter/View/5246/Cecil-County-MD---GTFS',
    'ntd-40055':'https://www.bristoltn.org/DocumentCenter/View/10245/btt-bristol-tn-us',
    'mdb-340':'https://gopasco.rideralerts.com/InfoPoint/gtfs-zip.ashx',
    'mdb-3434':'https://maxtransit.org/wp-content/uploads/2026/11/Nov-2026.zip',
    'ntd-90217':'https://s3.amazonaws.com/etatransit.gtfs/mantecatransit.etaspot.net/gtfs.zip',
    'mdb-2238':'https://gtfs.dds.dot.ca.gov/gtfs_files/WestBerkeleyShuttleGTFS.zip',
    'tld-5769':'https://gtfs.krt.cadavl.com/KRT/GTFS/GTFS_KRT.zip',
    'mdb-34':'https://transit.torranceca.gov/gtfs_feed',
    'mdb-581':'https://mjcaction.com/MJC_GTFS_Public/MountainExpress_google_transit.zip',
    'mdb-2363':'https://danvillemasstransit.tripshot.com/v1/gtfs.zip',
    'mdb-2608':'https://myheleonbus.org/gtfs',
}
for f in feeds:
    if f['id'] in SOURCE_REPAIRS:
        u=SOURCE_REPAIRS[f['id']]
        f['alternates']=list(dict.fromkeys(x for x in [f['url']]+f['alternates'] if x!=u))
        f['url']=u
        if f['id']=='ntd-90217' and not f['license']:
            f['license']='https://www.manteca.gov/384/GTFS-Data'
        renew_refs={"mdb-68":"https://laketransit.org/","mdb-106":"https://www.beaumontca.gov/90/Transit","mdb-107":"https://www.mountaintransit.org/developers-gtfs-data/","mdb-571":"https://gtfs.macog.com/","tld-5873":"https://catchamax.org/routes-schedules/","tld-7036":"https://www.decaturil.gov/256/Routes-Schedules","ntd-60099":"https://www.mcallen.net/metro/","ntd-70016":"https://www.gocomotransit.com/regular-service/"}
        if f['id'] in renew_refs:f['source_page']=renew_refs[f['id']]
        if f['id'] in ('mdb-107','mdb-571','tld-5873') and not f['license']:f['license']=renew_refs[f['id']]
        if f['id']=='mdb-79' and not f['license']:
            f['license']='https://www.yubasuttertransit.com/general-transit-feed-specification-gtfs'
        if f['id']=='mdb-17' and not f['license']:
            f['license']='https://www.yumaycat.gov/gtfs'
        if f['id']=='mdb-2608' and not f['license']:
            f['license']='https://www.heleonbus.hawaiicounty.gov/resources/document-library-and-links/general-transit-feed-specifications-gtfs'
byid={f['id']:f for f in feeds}
rt=[]
for groups in rtgroups.values():
    for x in groups:
        bb=[byid[i]['bounds'] for i in x['scheduleIds'] if i in byid and byid[i]['bounds']]
        if not x['bounds'] and bb:x['bounds']=[min(b[0] for b in bb),min(b[1] for b in bb),max(b[2] for b in bb),max(b[3] for b in bb)]
        rt.append(x)
if 'mdb-2608' in byid and not any(x.get('url')=='https://myheleonbus.org/gtfs-rt/vehiclepositions' for x in rt):
    rt.append(dict(id='rt-hele-on-publisher',name='Hele-On Bus',region='Hawaii',city='Hawaii County',bounds=[18.8,-156.2,20.3,-154.7],scheduleIds=['mdb-2608'],overview=False,url='https://myheleonbus.org/gtfs-rt/vehiclepositions',updates='https://myheleonbus.org/gtfs-rt/tripupdates'))
write(root/'catalog.json',dict(updated=now.isoformat(),static=feeds,realtime=rt,source='Mobility Database and original publishers'))
def convert(f):
    # Spool large archives to disk instead of keeping the compressed archive in RAM.
    with tempfile.TemporaryFile() as tmp:
        req=urllib.request.Request(f['url'],headers={'User-Agent':'USA public transport timetable importer/1.0'})
        with urllib.request.urlopen(req,timeout=45) as r:
            total=0
            while True:
                chunk=r.read(1024*1024)
                if not chunk:break
                total+=len(chunk)
                limit=370000000 if f['id']=='ntd-20177' else 120000000
                if total>limit:raise ValueError('download exceeds '+str(limit//1000000)+' MB')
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
        
        return ({k:(v.strip() if isinstance(v,str) else v) for k,v in row.items()} for row in csv.DictReader(f,fieldnames=headers,delimiter=delim))
    agencies=list(rows('agency.txt'));tz=next((x.get('agency_timezone') for x in agencies if x.get('agency_timezone')), 'America/New_York')
    tz=canonical_tz(tz)
    try:ZoneInfo(tz)
    except Exception:raise ValueError('unknown agency timezone: '+tz)
    masks=collections.defaultdict(int)
    for r in rows('calendar.txt'):
        a=(r.get('start_date') or '').strip().replace('-','');b=(r.get('end_date') or '').strip().replace('-','')
        if not re.fullmatch(r'\d{8}',a) or not re.fullmatch(r'\d{8}',b):continue
        lo,hi=bisect_left(date_keys,a),bisect_right(date_keys,b)
        if lo>=hi:continue
        week=0
        for weekday,mask in weekday_masks.items():
            if (r.get(weekday) or '').strip()=='1':week|=mask
        masks[r['service_id'].strip()]|=week & (((1<<hi)-1)^((1<<lo)-1))
    for r in rows('calendar_dates.txt'):
        i=key_index.get((r.get('date') or '').strip().replace('-',''))
        if i is None:continue
        if (r.get('exception_type') or '').strip()=='1':masks[r['service_id'].strip()]|=1<<i
        elif (r.get('exception_type') or '').strip()=='2':masks[r['service_id'].strip()]&=~(1<<i)
    info=next(rows('feed_info.txt'),{})
    def iso_date(key):
        value=(info.get(key) or '').replace('-','')
        return value[:4]+'-'+value[4:6]+'-'+value[6:] if re.fullmatch(r'\d{8}',value) else None
    info_from,info_through=iso_date('feed_start_date'),iso_date('feed_end_date')
    if f['id'] in ('mdb-79','mdb-571') and 'passio3.com/' in f['url'] and info_from and info_through:
        # The operator's rolling Passio feed explicitly promises this range.
        published=sum(1<<i for i,d in enumerate(days) if info_from<=d.isoformat()<=info_through)
        for sid in masks:masks[sid]&=published
    if not any(masks.values()):raise ValueError('no valid calendar for '+days[0].isoformat()+' to '+days[-1].isoformat())
    an={a.get('agency_id',''):a.get('agency_name','') for a in agencies}
    az={a.get('agency_id',''):canonical_tz(a.get('agency_timezone') or tz) for a in agencies}
    au={a.get('agency_id',''):useful_url(a.get('agency_url','')) for a in agencies}
    af={a.get('agency_id',''):useful_url(a.get('agency_fare_url','')) for a in agencies}
    rr={};routes=[];route_days={}
    for r in rows('routes.txt'):
        m=mode(r.get('route_type'))
        if not m:continue
        label=r.get('route_short_name') or r['route_id'];long=r.get('route_long_name','')
        date_mask=None
        if f['id']=='ntd-60099' and ('ridesystems.net/' in f['url'] or 'transloc.com/' in f['url']):
            # City currently confirms Routes 1–12. Alternative Sunday's variants
            # overlap weekday IDs; only supported weekday/Saturday variants imported.
            mt=re.fullmatch(r'Route ([1-9]|1[0-2])( Extension)?',long)
            if not mt:continue
            label=mt.group(1)+(' Ext' if mt.group(2) else '')
            date_mask=sum(1<<i for i,d in enumerate(days) if d.isoformat()>='2027-01-02' and d.weekday()< (5 if mt.group(1) in ('9','10') else 6) and d.isoformat() not in ('2027-05-31','2027-07-04','2027-09-06','2027-11-25','2027-12-25'))
        if f['id']=='ntd-70016' and 'etatransit.gtfs/' in f['url']:
            # Go COMO publishes six regular city routes, with Jan 2 Saturday
            # resumption. University/special-event routes are separate services.
            if label not in ('1S','2W','3W','4N','5E','6E'):continue
            date_mask=sum(1<<i for i,d in enumerate(days) if d.isoformat()>='2027-01-02' and d.weekday()<6 and d.isoformat() not in ('2027-01-18','2027-05-31','2027-07-04','2027-09-06','2027-11-25','2027-12-25'))
        if date_mask is not None:route_days[r['route_id']]=date_mask
        rr[r['route_id']]=len(routes);routes.append([label,long,m,an.get(r.get('agency_id','')) or (agencies[0].get('agency_name','') if agencies else f['provider']),r['route_id'],az.get(r.get('agency_id',''),tz),au.get(r.get('agency_id',''),''),af.get(r.get('agency_id',''),'')])
    # Retain North American cross-border stops, including Canada and Mexico.
    international=False
    ss={};stops=[];local_stops=set()
    for s in rows('stops.txt'):
        try:lat,lon=float(s['stop_lat']),float(s['stop_lon'])
        except:continue
        local=14<=lat<=85 and (-180<=lon<=-45 or 165<=lon<=180)
        if not local:continue
        ss[s['stop_id']]=len(stops)
        if local:local_stops.add(len(stops))
        stops.append([s.get('stop_name',''),round(lat,5),round(lon,5),s.get('platform_code',''),s['stop_id'],canonical_tz(s.get('stop_timezone',''))])
    trips={}
    for t in rows('trips.txt'):
        mask=masks[t['service_id'].strip()]
        if t['route_id'] in route_days:mask &= route_days[t['route_id']]
        if mask and t['route_id'] in rr:trips[t['trip_id']]=[rr[t['route_id']],mask,t.get('trip_headsign',''),[],t.get('trip_short_name','')]
    for s in rows('stop_times.txt'):
        t=trips.get(s['trip_id'])
        if not t or s['stop_id'] not in ss:continue
        a,b=secs(s.get('arrival_time','')),secs(s.get('departure_time',''))
        if a is None:a=b
        if b is None:b=a
        if a is None or b is None:continue
        t[3].append([int(s['stop_sequence']),ss[s['stop_id']],a,b])
    # Deduplicate identical stop and relative time patterns; retain dated departures.
    patterns=[];pidx={};departures=[];dedup=set();active_mask=0
    freq=collections.defaultdict(list)
    for row in rows('frequencies.txt'):
        try:
            a,b=secs(row['start_time']),secs(row['end_time']);step=int(row['headway_secs'])
            if a is not None and b is not None and 30<=step<=86400 and 0<b-a<=172800:freq[row['trip_id']].append((a,b,step,row.get('exact_times','0')))
        except (ValueError,TypeError,KeyError):continue
    for tripid,(r,mask,head,seq,num) in trips.items():
        if len(seq)<2 or (international and not any(s[1] in local_stops for s in seq)):continue
        seq.sort();start=seq[0][2]
        rel=tuple((s[1],s[2]-start,s[3]-start) for s in seq)
        if any(s[1]>s[2] for s in rel) or any(rel[i][1]<rel[i-1][2] for i in range(1,len(rel))):continue
        key=(r,head,rel)
        if key not in pidx:pidx[key]=len(patterns);patterns.append([r,head,rel])
        starts=[(start,False)] if tripid not in freq else [(x,exact!='1') for a,b,step,exact in freq[tripid] for x in range(a,b,step)]
        for dt,approx in starts:
            dep=(pidx[key],dt,wire_mask(mask),tripid,num,approx)
            active_mask|=mask
            if dep not in dedup:dedup.add(dep);departures.append(dep)
    if not departures or not stops:raise ValueError('no current scheduled services; stops='+str(len(stops))+' routes='+str(len(routes))+' trips='+str(len(trips))+' with times='+str(sum(bool(t[3]) for t in trips.values())))
    if international:
        used=sorted({s[0] for p in patterns for s in p[2]})
        remap={s:i for i,s in enumerate(used)}
        stops=[stops[s] for s in used]
        patterns=[[r,head,[(remap[s],a,b) for s,a,b in seq]] for r,head,seq in patterns]
    data={'schema':3,'dates':[d.isoformat() for d in days],'tz':tz,'stops':stops,'routes':routes,'patterns':patterns,'departures':departures}
    blob=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode()
    if len(blob)>75000000:raise ValueError('feed output exceeds 55 MB')
    bounds=[min(s[1] for s in stops),min(s[2] for s in stops),max(s[1] for s in stops),max(s[2] for s in stops)]
    packed=gzip.compress(blob,compresslevel=5,mtime=0)
    active_dates=[d.isoformat() for i,d in enumerate(days) if active_mask & (1<<i)]
    meta=dict(f,schema=3,bounds=bounds,stops=len(stops),routes=len(routes),trips=len(departures),bytes=len(packed),through=active_dates[-1],active_through=active_dates[-1],active_dates=active_dates,requested_through=days[-1].isoformat(),updated=now.isoformat(),status='ok',feed_info_from=info_from,feed_info_through=info_through)
    if f['id']=='ntd-60099' and route_days:meta['source_note']='Selected regular fixed routes only, from Jan 2; Sundays/special routes omitted; Jan 1 closed. https://www.mcallen.net/metro/'
    if f['id']=='ntd-70016' and route_days:meta['source_note']='Six regular routes only, from Jan 2; Jan 1 and Jan 18 closed. https://www.gocomotransit.com/regular-service/'
    return packed,meta

def alaska_published_winter(f):
    """Official 2026/27 Alaska Railroad winter timetable; use only if GTFS fails.
    https://www.alaskarailroad.com/ride-a-train/schedules
    Stop locations: OpenStreetMap/USGS, Twin Bridges estimated by published mileposts.
    Flagstop times can vary; all positions are timetable estimates, not GPS.
    """
    tz='America/Anchorage'
    schedule='https://www.alaskarailroad.com/ride-a-train/schedules'
    # name, latitude, longitude, northbound, southbound; times from operator.
    stations=[
        ('Anchorage',61.22167,-149.89047,'08:30','20:00'),
        ('Wasilla',61.57861,-149.42228,'09:50','18:25'),
        ('Talkeetna',62.3238,-150.1116,'11:25','16:50'),
        ('Chase (flagstop)',62.45611,-150.11528,'11:40','16:25'),
        ('Curry (flagstop)',62.61472,-150.01194,'12:10','16:00'),
        ('Sherman (flagstop)',62.70330,-149.82195,'12:20','15:45'),
        ('Gold Creek (flagstop)',62.75199,-149.70214,'12:35','15:30'),
        ('Canyon (flagstop)',62.82139,-149.64444,'12:50','15:20'),
        ('Twin Bridges (flagstop; approximate coordinates)',62.84085,-149.62715,'12:55','15:15'),
        ('Chulitna (flagstop)',62.88708,-149.58608,'13:05','15:05'),
        ('Hurricane (flagstop)',62.97765,-149.63971,'13:20','14:45'),
        ('Denali',63.73058,-148.91342,'15:55','12:30'),
        ('Healy',63.85740,-148.96666,'16:40','11:45'),
        ('Nenana',64.56437,-149.09589,'18:25','10:10'),
        ('Fairbanks',64.85130,-147.74090,'20:00','08:30')]
    stops=[[name,lat,lon,'','arr-winter-'+str(i),tz] for i,(name,lat,lon,_,__) in enumerate(stations)]
    operator='Alaska Railroad'
    fares='https://www.alaskarailroad.com/ride-a-train/fares'
    routes=[
        ['Aurora Winter','Aurora Winter Train (flagstop times may vary)','rail',operator,'aurora-winter',tz,schedule,fares],
        ['Hurricane Turn','Hurricane Turn – winter (flagstop times may vary)','rail',operator,'hurricane-winter',tz,schedule,fares]]
    D=datetime.date.fromisoformat
    first,last=D('2026-09-19'),D('2027-05-09')
    north_extra={D(x) for x in ('2027-02-09','2027-02-16','2027-02-23','2027-02-25','2027-03-02','2027-03-04','2027-03-09','2027-03-11','2027-03-16','2027-03-18','2027-03-23','2027-03-25','2027-03-30')}
    south_extra={d+datetime.timedelta(days=1) for d in north_extra}
    hurricane_dates={D(x) for x in ('2026-10-01','2026-11-05','2026-12-03','2027-01-07','2027-02-04','2027-04-01','2027-05-06')}
    predicates=[lambda d:first<=d<=last and (d.weekday()==5 or d in north_extra),
                lambda d:first<=d<=last and (d.weekday()==6 or d in south_extra),
                lambda d:d in hurricane_dates]
    masks=[sum(1<<i for i,d in enumerate(days) if p(d)) for p in predicates]
    patterns=[];departures=[]
    def add(route,head,seq,mask,trip):
        if not mask:return
        start=secs(seq[0][1]+':00')
        times=[(i,secs(a+':00')-start,secs(b+':00')-start) for i,a,b in seq]
        if any(a>b or (i>0 and times[i-1][2]>a) for i,(_,a,b) in enumerate(times)):
            raise ValueError('invalid published Alaska timetable')
        ix=len(patterns)
        patterns.append([route,head,times])
        departures.append([ix,start,wire_mask(mask),trip,'',False])
    add(0,'Fairbanks',[(i,x[3],x[3]) for i,x in enumerate(stations)],masks[0],'aurora-north')
    add(0,'Anchorage',[(i,stations[i][4],stations[i][4]) for i in reversed(range(len(stations)))],masks[1],'aurora-south')
    # One physical round trip: 85-minute scheduled layover at Hurricane.
    add(1,'Hurricane – Anchorage',[(0,'08:30','08:30'),(1,'09:50','09:50'),(2,'11:25','11:25'),(10,'13:20','14:45'),(2,'16:45','16:45'),(1,'18:25','18:25'),(0,'20:00','20:00')],masks[2],'hurricane-roundtrip')
    active_mask=masks[0]|masks[1]|masks[2]
    if not departures:raise ValueError('published Alaska winter timetable has no remaining dates')
    active_dates=[d.isoformat() for i,d in enumerate(days) if active_mask & (1<<i)]
    data={'schema':3,'dates':[d.isoformat() for d in days],'tz':tz,'stops':stops,'routes':routes,'patterns':patterns,'departures':departures}
    blob=gzip.compress(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode(),compresslevel=5,mtime=0)
    return blob,dict(f,url=schedule,source_type='official published timetable fallback',schema=3,bounds=[min(s[1] for s in stops),min(s[2] for s in stops),max(s[1] for s in stops),max(s[2] for s in stops)],stops=len(stops),routes=len(routes),trips=len(departures),bytes=len(blob),through=active_dates[-1],active_through=active_dates[-1],active_dates=active_dates,requested_through=days[-1].isoformat(),updated=now.isoformat(),status='ok')

def merge_source_cutover(prior,new):
    """Preserve dated departures before the succeeding publisher calendar begins.
    Calendars produced by convert_zip share the same date window. Old rows are
    retained only strictly before the first active date in the new source.
    """
    if not prior or not new:return new
    prior_blob,old_meta=prior;new_blob,new_meta=new
    cutover=min(new_meta.get('active_dates') or [''])
    if new_meta.get('feed_info_from'):cutover=min(cutover,new_meta['feed_info_from'])
    if not cutover or not any(d<cutover for d in old_meta.get('active_dates',[])):return new
    old=json.loads(gzip.decompress(prior_blob));current=json.loads(gzip.decompress(new_blob))
    if old.get('schema')!=3 or current.get('schema')!=3 or old['dates']!=current['dates'] or old['tz']!=current['tz']:return new
    keep=sum(1<<i for i,d in enumerate(old['dates']) if d<cutover)
    def mask(value):return int(value,16) if isinstance(value,str) else value
    def remap_rows(target,source):
        idx={json.dumps(row,ensure_ascii=False,separators=(',',':')):i for i,row in enumerate(target)}
        remap={}
        for i,row in enumerate(source):
            key=json.dumps(row,ensure_ascii=False,separators=(',',':'))
            if key not in idx:idx[key]=len(target);target.append(row)
            remap[i]=idx[key]
        return remap
    if not any(mask(row[2])&keep for row in old['departures']):return new
    stops=remap_rows(current['stops'],old['stops']);routes=remap_rows(current['routes'],old['routes'])
    patterns=remap_rows(current['patterns'],[[routes[r],head,[[stops[stop],a,b] for stop,a,b in seq]] for r,head,seq in old['patterns']])
    existing={(p,start,t,n,approx):i for i,(p,start,m,t,n,approx) in enumerate(current['departures'])}
    kept=0
    for p,start,m,t,n,approx in old['departures']:
        active=mask(m)&keep
        if not active:continue
        p=patterns[p];key=(p,start,t,n,approx)
        if key in existing:
            row=current['departures'][existing[key]]
            row[2]=wire_mask(mask(row[2])|active)
        else:
            existing[key]=len(current['departures'])
            current['departures'].append([p,start,wire_mask(active),t,n,approx])
        kept|=active
    blob=json.dumps(current,ensure_ascii=False,separators=(',',':')).encode()
    if len(blob)>75000000:return new
    packed=gzip.compress(blob,compresslevel=5,mtime=0)
    active=sorted(set(new_meta['active_dates'])|{d for i,d in enumerate(old['dates']) if kept&(1<<i)})
    geometry=[min(x[1] for x in current['stops']),min(x[2] for x in current['stops']),max(x[1] for x in current['stops']),max(x[2] for x in current['stops'])]
    meta=dict(new_meta,stops=len(current['stops']),routes=len(current['routes']),trips=len(current['departures']),bytes=len(packed),bounds=geometry,active_dates=active,through=active[-1],active_through=active[-1],source_segments=[{'url':old_meta['url'],'active_dates':[d for d in active if d<cutover]},{'url':new_meta['url'],'active_dates':new_meta['active_dates']}],source_date_cutover=cutover)
    return packed,meta

def task(f):
    errors=[];best=None;candidates=[]
    # A stale-but-still-current catalog archive is not the final answer when a
    # publisher URL is available, particularly around year boundaries.
    renewal_cutoff=(today+datetime.timedelta(days=7)).isoformat()
    for url in list(dict.fromkeys([f['url']]+f['alternates'])):
        try:
            candidate=convert(dict(f,url=url))
            candidates.append(candidate)
            end=candidate[1].get('active_through','')
            if end<today.isoformat():errors.append('calendar ended '+end)
            if best is None or end>best[1].get('active_through',''):best=candidate
            # If the first validated source extends beyond the urgent window,
            # preserve normal incremental import behavior and avoid needless pulls.
            if end>renewal_cutoff and min(candidate[1].get('active_dates') or ['9999-12-31'])<=today.isoformat() and len(candidates)==1:return f,candidate,None
        except Exception as e:errors.append(str(e));print(f['id'],str(e)[:120],flush=True)
    if f['id']=='us-alaska-rail' and (best is None or best[1].get('active_through','')<today.isoformat()):
        try:return f,alaska_published_winter(f),None
        except Exception as e:errors.append(str(e))
    if best is not None:
        start=min(best[1].get('active_dates') or [''])
        earlier=[c for c in candidates if c is not best and any(d<start for d in c[1].get('active_dates',[]))]
        if earlier:best=merge_source_cutover(max(earlier,key=lambda c:c[1].get('active_through','')),best)
        return f,best,None
    return f,None,' / '.join(errors)[:180]
try:old=json.loads((root/'index.json').read_text())
except Exception:old={}
previous={x['id']:x for x in old.get('feeds',[])}
today=now.astimezone(ZoneInfo('America/New_York')).date()
data={}
for f in feeds:
    p=previous.get(f['id'],{})
    if p.get('status')=='ok' and (root/(f['id']+'.json.gz')).exists() and p.get('through','')>=today.isoformat():
        data[f['id']]=p
    else:data[f['id']]=dict(f,status='pending',lastAttempt=p.get('lastAttempt',''))
# Start with the nationwide operators, then cycle through states, prioritizing missing
# feeds so a time-limited run continues with the remaining regions on its next run.
retry=[f for f in feeds if data[f['id']]['status']!='ok' or data[f['id']].get('schema')!=3 or not data[f['id']].get('active_dates') or data[f['id']].get('requested_through','')<(today+datetime.timedelta(days=80)).isoformat() or data[f['id']].get('through','')<=(today+datetime.timedelta(days=7)).isoformat()]
if os.environ.get('USA_ONLY_NATIONAL')=='1':retry=[f for f in retry if f['national']]
def refresh_tier(f):
    # Prevent newly missing sources from starving operators due to expire now.
    # Limit urgency to the last week so long-defunct feeds cannot monopolize it.
    old=previous.get(f['id'],{})
    end=old.get('active_through') or old.get('through') or ''
    if (today-datetime.timedelta(days=7)).isoformat()<=end<=(today+datetime.timedelta(days=7)).isoformat():
        return 0
    return 1 if data[f['id']]['status']!='ok' else 2
def order(f):
    old=previous.get(f['id'],{})
    return (0 if f['national'] else 1,refresh_tier(f),old.get('lastAttempt',''),0 if f['overview'] else 1,f['region'],f['id'])
retry.sort(key=order)
if retry:
    groups=collections.defaultdict(collections.deque)
    nationwide=[x for x in retry if x['national']]
    for f in retry:
        if not f['national']:groups[((str(refresh_tier(f))+previous.get(f['id'],{}).get('lastAttempt','')),f['region'])].append(f)
    # oldest-attempt groups first, round-robin among states within each wave
    dates=sorted({k[0] for k in groups})
    queue=list(nationwide)
    for date in dates:
        rows=[groups[k] for k in sorted(groups) if k[0]==date]
        while rows:
            queue.extend(q.popleft() for q in rows);rows=[q for q in rows if q]
else:queue=[]
# Give confirmed publisher replacements priority without losing existing regional queue.
queue.sort(key=lambda f: f['id'] not in SOURCE_REPAIRS)
total=sum(x.get('bytes',0) for x in data.values() if x.get('status')=='ok')
deadline=time.monotonic()+int(os.environ.get('USA_IMPORT_SECONDS','870'))
def checkpoint():
    write(root/'index.json',dict(updated=now.isoformat(),feeds=list(data.values()),source='Mobility Database and public GTFS publishers',catalogTotal=len(feeds)))
def apply(f,result,error):
    global total
    if result:
        blob,meta=result
        cached=data[f['id']]
        if cached.get('status')=='ok' and meta.get('url')!=cached.get('url') and (cached.get('active_through') or cached.get('through') or '')>(meta.get('active_through') or meta.get('through') or ''):
            cached['lastAttempt']=now.isoformat();cached['lastRefreshError']='older candidate calendar ignored'
            return
        oldsize=data[f['id']].get('bytes',0)
        if total-oldsize+len(blob)<=250000000:
            (root/(f['id']+'.json.gz')).write_bytes(blob)
            total+=len(blob)-oldsize
            data[f['id']]=dict(meta,lastAttempt=now.isoformat())
            print('IMPORTED',f['id'],meta['trips'],len(blob),flush=True)
        elif data[f['id']].get('status')!='ok':data[f['id']]=dict(f,status='pending',reason='current storage budget',lastAttempt=now.isoformat())
    elif data[f['id']].get('status')!='ok':data[f['id']]=dict(f,status='unavailable',reason=error,lastAttempt=now.isoformat())
    else:
        data[f['id']]['lastAttempt']=now.isoformat()
        data[f['id']]['lastRefreshError']=str(error or 'refresh unavailable')[:180]
checkpoint()
with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
    todo=iter(queue);jobs={}
    while len(jobs)<5:
        f=next(todo,None)
        if f is None:break
        jobs[pool.submit(task,f)]=f
    while jobs:
        done,_=concurrent.futures.wait(jobs,return_when=concurrent.futures.FIRST_COMPLETED)
        for job in done:
            f=jobs.pop(job)
            try:apply(*job.result())
            except Exception as e:apply(f,None,str(e))
            if time.monotonic()<deadline:
                n=next(todo,None)
                if n is not None:jobs[pool.submit(task,n)]=n
        if len(jobs)%5==0:checkpoint()
checkpoint()
print('USA catalog',len(feeds),'GTFS schedules;',len(rt),'keyless realtime groups;',sum(x['status']=='ok' for x in data.values()),'usable cached feeds',flush=True)
