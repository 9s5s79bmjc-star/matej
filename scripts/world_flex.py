"""Discover and import actual public flexible transit across the 99-project scope."""
import collections, concurrent.futures, csv, datetime as dt, gzip, hashlib, io, json, pathlib, re
from urllib.parse import urlparse
from zoneinfo import ZoneInfo
import usa_flex as flex
ROOT=pathlib.Path('flex-world')
CATALOG='https://files.mobilitydatabase.org/feeds_v2.csv'
PUBLIC_AUTH={'','0','0.0','none','no','no_authentication','no authentication','not_required','public','no authentication required'}
FLEX=re.compile(r'\bflex\b|gtfs[-_ ]?flex|flex[-_ ]?v[12]|on[-_ ]?demand|dial[-_ ]?a[-_ ]?ride|demand[-_ ]?responsive|transport [àa] la demande|\bTAD\b|flexi[-_ ]?bus|flexibus|\bruchbus\b|\brufbus\b|\banrufsammeltaxi\b|\bdrt\b|poptávkov|na zavolání|a demanda|a chiamata|a richiesta|op afroep|belbus|buurtbus|na żądanie|bestillingstransport|bestillingsbuss|anropsstyrd|närtrafik|tilausliikenne|kutsuohjattu|デマンド|乗合タクシー',re.I)
def val(r,*keys):
    for k in keys:
        for alt in (k,k.replace('.','_')):
            if r.get(alt):return r[alt].strip()
    return ''
def url(u):
    p=urlparse(u)
    return u if p.scheme=='https' and p.hostname and not re.search(r'(?:[?&])(?:token|access_token|api_key|apikey|key)=',p.query and '?'+p.query or '',re.I) else ''
def dump(v):return json.dumps(v,ensure_ascii=False,separators=(',',':')).encode()
def atom(p,b):
    t=p.with_suffix(p.suffix+'.tmp');t.write_bytes(b);t.replace(p)
def make(id,name,cc,urls,license,info='',kind='catalogue'):
    urls=list(dict.fromkeys(url(u) for u in urls if url(u)))
    if not urls:return None
    return dict(id=id,name=name,provider=name,country=cc,region=cc,url=urls[0],alternates=urls[1:],license=license,info=info,kind=kind)
FR_LICENSE='Oise Mobilité / collectivités locales · Licence Ouverte 2.0; données adaptées'
CH_LICENSE='SKI+ / Open Data Plattform Mobilität Schweiz · Nutzung mit Quellenangabe; données adaptées'
EXPLICIT=[
 ('ch-ski-flex','SKI+ Switzerland on-demand', 'CH',['https://data.opentransportdata.swiss/en/dataset/gtfsflex/permalink'],CH_LICENSE,'https://data.opentransportdata.swiss/en/dataset/gtfsflex'),
 ('fr-lebus-flex','Le Bus – Clermontois','FR',['https://api.oisemob.cityway.fr/dataflow/tad/download?dataFormat=gtfs&provider=LEBUS'],FR_LICENSE,'https://transport.data.gouv.fr/resources/81652'),
 ('fr-sablons-flex','Sablons Bus','FR',['https://api.oisemob.cityway.fr/dataflow/tad/download?dataFormat=gtfs&provider=SABLONS'],FR_LICENSE,'https://transport.data.gouv.fr/resources/81651'),
 ('fr-corolis-flex','Corolis – Beauvaisis','FR',['https://api.oisemob.cityway.fr/dataflow/tad/download?dataFormat=gtfs&provider=COROLIS_INT'],FR_LICENSE,'https://transport.data.gouv.fr/datasets/donnees-theoriques-et-temps-reel-du-reseau-corolis-interurbain-communaute-dagglomeration-du-beauvaisis'),
 ('fr-axo-flex','AXO – Creil Sud Oise','FR',['https://api.oisemob.cityway.fr/dataflow/tad/download?dataFormat=gtfs&provider=AXO'],FR_LICENSE,'https://transport.data.gouv.fr/datasets/donnees-theoriques-et-temps-reel-du-reseau-axo-communaute-dagglomeration-creil-sud-oise'),
 ('cz-pid-check','PID – Praha a region','CZ',['https://data.pid.cz/PID_GTFS.zip'],'ROPID / PID, CC-BY · adapted public timetable data','https://pid.cz/o-systemu/opendata/'),
 ("fr-passthelle-flex","Pass Thelle Bus – CC Thelloise","FR",["https://api.oisemob.cityway.fr/dataflow/tad/download?dataFormat=gtfs&provider=PASSTHELLE","https://transport.data.gouv.fr/resources/81648/download"],"Oise Mobilité / CC Thelloise · Licence Ouverte 2.0; données adaptées","https://transport.data.gouv.fr/resources/81648"),
 ("cz-jmk-check","KORDIS JMK / IDS JMK","CZ",["https://kordis-jmk.cz/gtfs/gtfs.zip","https://www.arcgis.com/sharing/rest/content/items/379d2e9a7907460c8ca7fda1f3e84328/data"],"KORDIS IDS JMK · CC BY 4.0; upravený výřez","https://data.brno.cz/datasets/379d2e9a7907460c8ca7fda1f3e84328/about"),
 ("cz-pmdp-check","Plzeňské městské dopravní podniky","CZ",["https://jizdnirady.pmdp.cz/jr/gtfs"],"PMDP · CC BY 4.0; upravený výřez","https://www.pmdp.cz/"),
 ("de-vbb-check","VBB – Berlín a Braniborsko","DE",["https://www.vbb.de/vbbgtfs"],"VBB · CC BY 4.0; adapted public timetable data","https://www.vbb.de/vbb-services/api-open-data/"),
 ("de-delfi-local-check","DELFI / GTFS.de – místní doprava","DE",["https://download.gtfs.de/germany/nv_free/latest.zip"],"DELFI / GTFS.de · CC BY 4.0; adapted public timetable data","https://gtfs.de/"),
 ("no-entur-check","Entur – Norway national public transport","NO",["https://storage.googleapis.com/marduk-production/outbound/gtfs/rb_norway-aggregated-gtfs.zip"],"Contains data under the Norwegian licence for Open Government data (NLOD) distributed by Entur; adapted","https://developer.entur.no/open-data/timetable"),
 ("lv-atd-check","Latvia – Autotransporta direkcija","LV",["https://www.atd.lv/sites/default/files/GTFS/gtfs-latvia-lv.zip"],"ATD · CC0 1.0; adapted","https://data.gov.lv/dati/eng/dataset/atd-gtfs"),
 ("lv-riga-check","Rīgas satiksme","LV",["https://saraksti.rigassatiksme.lv/riga/gtfs.zip"],"Rīgas satiksme · CC0 1.0; adapted","https://data.gov.lv/dati/eng/dataset/marsrutu-saraksti-rigas-satiksme-sabiedriskam-transportam"),
 ("lt-ltsa-check","LTSA – Lithuania","LT",["https://www.visimarsrutai.lt/gtfs/gtfs_all.zip"],"LTSA · CC BY 4.0; adapted","https://data.gov.lt/datasets/1929/"),
 ("at-wien-check","Wiener Linien","AT",["https://www.wienerlinien.at/ogd_realtime/doku/ogd/gtfs/gtfs.zip"],"Wiener Linien · CC BY 4.0; adapted","https://www.wienerlinien.at/de/open-data"),
 ("cz-cis-check","Spojenka / CIS JŘ – celostátní autobusové jízdní řády","CZ",["https://www.spojenka.cz/jrdata/jizdnirady-gtfs.zip"],"Spojenka / CIS JŘ a SŽ · nekomerční výřez veřejných jízdních řádů","https://www.spojenka.cz/jrdata"),
 ("au-nsw-ondemand","Transport for NSW – On Demand Flex","AU",["https://opendata.transport.nsw.gov.au/data/dataset/a5ecd906-ce73-484c-8cea-fa6fecfe368e/resource/e25092cc-67a1-469c-b57a-20793c259486/download/ondemand_gtfsflex.zip"],"Transport for NSW · CC BY 4.0; adapted","https://www.transit.land/feeds/f-nsw~flex"),
 ("de-vrs-check","VRS – Rhein-Sieg, Köln/Bonn","DE",["https://www.vrs.de/fileadmin/05_Zukunftsmobilitaet/Fuer_Unternehmen/GTFS_VRS_mit_SPNV_hID_GlobalID.zip","https://download.vrs.de/gtfs/google_transit_goR.zip"],"VRS · Datenlizenz Deutschland Zero 2.0; adapted","https://www.vrs.de/en/future-mobility/for-companies/open-data-service"),
 ("fi-hsl-check","HSL – Helsinki region","FI",["https://infopalvelut.storage.hsldev.com/gtfs/hsl.zip"],"© HSL, CC BY 4.0; adapted public timetable, import date recorded","https://www.hsl.fi/en/opendata"),
]
def load_candidates(scope):
    byid={};seen=set();unlicensed=[]
    def add(f):
        if not f or f['country']=='US' or f['country'] not in scope:return
        u=set([f['url'],*f['alternates']])
        if seen.intersection(u):return
        seen.update(u);byid[f['id']]=f
    for args in EXPLICIT:add(make(*args,kind='publisher'))
    # Official French national access point: look beyond feed names to explicit
    # Flex features and resource titles. Only reuse clearly permissive licences.
    if 'FR' in scope:
        try:
            datasets=json.loads(flex.http('https://transport.data.gouv.fr/api/datasets',limit=30_000_000))
            if isinstance(datasets,dict):datasets=datasets.get('datasets',datasets.get('data',[]))
            for d in datasets:
                if not isinstance(d,dict):continue
                lic=str(d.get('licence') or d.get('license') or '')
                if not re.search(r'licence ouverte|open licen[cs]e|\blov2\b|\betalab\b|\bcc[-_ ]?by\b|\bcc0\b',lic,re.I):continue
                title=str(d.get('title') or d.get('name') or 'France PAN')
                for r in d.get('resources') or []:
                    if not isinstance(r,dict) or str(r.get('format','')).upper() not in ('GTFS','GTFS-FLEX'):continue
                    if r.get('is_available') is False:continue
                    features=json.dumps(r.get('features') or [],ensure_ascii=False)
                    label=str(r.get('title') or r.get('name') or '')
                    if not (FLEX.search(label) or re.search(r'booking.?rules|demand.?responsive|zone.?based|fixed.?stops.?demand|gtfs.?flex',features,re.I)):continue
                    ident=str(r.get('id') or '')
                    if not re.fullmatch(r'[A-Za-z0-9_-]+',ident):continue
                    direct=r.get('url') or r.get('download_url') or ''
                    if not isinstance(direct,str):continue
                    info='https://transport.data.gouv.fr/resources/'+ident
                    provider=title+' – '+label if label else title
                    add(make('fr-pan-'+ident,provider,'FR',[direct,info+'/download'],lic+' · '+title+'; données adaptées',info,kind='publisher'))
            print('FR PAN catalogue scan complete',flush=True)
        except Exception as e:
            print('FR PAN catalogue unavailable',str(e)[:160],flush=True)
    # Read the complete public directory and look for every named Flex/DRT feed,
    # including non-European countries. Ordinary sources are not reported as missing Flex.
    rows=list(csv.DictReader(io.StringIO(flex.http(CATALOG).decode('utf-8-sig'))))
    for r in rows:
        cc=val(r,'location.country_code','country_code').upper()
        if cc not in scope or cc=='US' or val(r,'data_type')!='gtfs' or val(r,'status').lower() in ('deprecated','inactive','development','future'):continue
        id=val(r,'id','mdb_source_id');provider=val(r,'provider');name=val(r,'name') or provider
        if not re.fullmatch(r'[A-Za-z0-9_-]+',id):continue
        direct=val(r,'urls.direct_download','direct_download','urls.direct_download_url')
        prod=direct if val(r,'urls.authentication_type','authentication_type').lower() in PUBLIC_AUTH else ''
        archive=val(r,'urls.latest','latest','latest_dataset_url','latest.url')
        if not archive and id.startswith('mdb-'):archive='https://files.mobilitydatabase.org/'+id+'/latest.zip'
        if not FLEX.search(' '.join([name,provider,direct,archive])):continue
        if cc=='CH' and re.search(r'ski|switzerland|schweiz',provider+' '+name,re.I):continue
        license=val(r,'urls.license','license_url','license')
        if not license:
            unlicensed.append(dict(id=id,provider=provider or name,country=cc,reason='No reusable-license URL in catalogue; verify publisher separately'))
            continue
        add(make(id,provider+(' – '+name if name!=provider else ''),cc,[prod,archive],license,'https://mobilitydatabase.org/feeds/gtfs/'+id))
    # Scan existing licensed timetable sources as well for explicit request pickup/drop-off.
    # This finds some request stops even in feeds not named Flex.
    config=json.loads(pathlib.Path('nove-radary/sources.json').read_text())
    for cc,c in config.items():
        cc=cc.upper()
        if cc not in scope:continue
        for id,name,u,info,license in c['sources']:
            if not license or not url(u):continue
            add(make(cc.lower()+'-existing-'+id,name,cc,[u],license,info,kind='existing'))
    return list(byid.values()),unlicensed
def fetch(f):
    errors=[]
    for u in [f['url'],*f['alternates']]:
        try:
            opts=dict(f,compactBeforeLimit=True,resultLimit=36_000_000,large=f['kind'] in ('existing','publisher'))
            if f['id'] in ('cz-pid-check','cz-cis-check','cz-jmk-check','cz-pmdp-check'):opts['bookingOnly']=True
            s=flex.parse(flex.http(u,limit=240_000_000 if opts['large'] else 65_000_000),opts,u)
            s.update(info=f['info'],country=f['country'],kind=f['kind'])
            if opts.get('bookingOnly'):s['selection']='Objednávaná nebo výslovně pružná obsluha; běžné zastávky na znamení nejsou v této vrstvě zahrnuty.'
            return f,flex.compact(s),None
        except Exception as e:errors.append(str(e)[:160])
    return f,None,' / '.join(errors)
def main():
    ROOT.mkdir(exist_ok=True)
    spec=json.loads((ROOT/'projects.json').read_text())
    scope=set(spec['countries'])
    feeds,unlicensed=load_candidates(scope)
    print('WORLD CATALOG',len(feeds),'candidate feeds;',len(unlicensed),'licence not documented; scope',len(scope),flush=True)
    old={}
    for p in ROOT.glob('[a-z][a-z].json.gz'):
        try:
            for s in json.loads(gzip.decompress(p.read_bytes())).get('sources',[]):old[s['id']]=s
        except (ValueError,OSError):pass
    bycc=collections.defaultdict(list);attempts=collections.Counter();verified=collections.Counter();failures=collections.defaultdict(list);found_hashes=collections.defaultdict(set)
    def keep(cc,v):
        # Deduplicate exact repeat coverage within a country, without merging different operators.
        key=hashlib.sha256(dump([v.get('features'),v.get('calendars'),v.get('rules')])).digest()
        if key in found_hashes[cc]:return False
        found_hashes[cc].add(key);bycc[cc].append(v);return True
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for f,v,error in pool.map(fetch,feeds):
            cc=f['country'];attempts[cc]+=1
            if v:
                if keep(cc,v):verified[cc]+=1
                print('WORLD FLEX',cc,f['id'],len(v['features']),flush=True)
            else:
                e=old.get(f['id'])
                if e and e.get('validTo','')>=dt.datetime.now(dt.timezone.utc).astimezone(ZoneInfo(e['timezone'])).date().isoformat():keep(cc,e)
                failures[cc].append(dict(id=f['id'],provider=f['provider'],reason=error,kind=f['kind']))
                print('WORLD NOT IMPORTED',cc,f['id'],error,flush=True)
    countries={}
    updated=dt.datetime.now(dt.timezone.utc).isoformat()
    for cc in sorted(scope):
        if cc=='US':
            try:
                us=json.loads(pathlib.Path('usa-data/flex-status.json').read_text())
                countries[cc]=dict(attempted=us['attempted'],verified=us['verified'],available=us['available'],features=us['features'],failed=len(us['failures']),source='USA independent Flex import',data='../usa-data/flex.json.gz')
                continue
            except (ValueError,OSError):pass
        sources=bycc[cc];p=ROOT/(cc.lower()+'.json.gz')
        payload=dict(schema=2,updated=updated,country=cc,sources=sources)
        if sources or p.exists():atom(p,gzip.compress(dump(payload),compresslevel=5,mtime=0))
        countries[cc]=dict(attempted=attempts[cc],verified=verified[cc],available=len(sources),features=sum(len(s['features']) for s in sources),failed=len(failures[cc]),licenseUnknown=sum(x['country']==cc for x in unlicensed),data=p.name if sources else None,providers=[dict(id=s['id'],name=s['provider'],features=len(s['features']),validTo=s['validTo'],updated=s['updated'],source=s.get('info') or s['source']) for s in sources],failures=failures[cc])
    projects=[]
    for p in spec['projects']:
        cc=p['scope'];actual=list(countries) if 'WORLD' in cc else cc
        backed=[c for c in actual if countries.get(c,{}).get('available',0)>0]
        projects.append(dict(id=p['id'],title=p['title'],countryScope=cc,availableCountries=backed,kind='general' if cc else 'specialist'))
    out=dict(updated=updated,scopeCountries=len(scope),scopeProjects=len(projects),catalogueCandidates=len(feeds),unlicensed=unlicensed,countries=countries,projects=projects)
    atom(ROOT/'status.json',dump(out))
    print('WORLD SUMMARY',sum(c['available'] for c in countries.values()),'usable sources',sum(c['features'] for c in countries.values()),'areas/stops;',sum(c['available']>0 for c in countries.values()),'countries',flush=True)
if __name__=='__main__':main()
