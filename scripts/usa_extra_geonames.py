"""Fill only missing official-timetable city anchors from GeoNames (CC BY 4.0).
No booking or GPS requests. Exact name + explicit US state; do not guess."""
import collections, io, json, pathlib, re, urllib.request, zipfile
P=pathlib.Path('usa-official-extra.json')
d=json.loads(P.read_text())
MI="Gladstone|Manistique|Engadine|Newberry|Kinross|Rockford|Cedar Springs|Howard City|Morley|Stanwood|Big Rapids|Reed City|Cadillac|Manton|Kingsley|Charlevoix|Alanson|Pellston|Cheboygan|Rogers City|Alpena|Ossineke|Harrisville|Oscoda|Tawas City|Au Gres|Standish|Pinconning|Gaylord|Grayling|Clare|Mount Pleasant|Alma|Houghton|Baraga|L'Anse|Champion|Ishpeming|Gwinn|Menominee|Cedar River|Wakefield|Watersmeet|Crystal Falls|Iron Mountain|Powers"
groups={"MI":MI,"WI":"Superior|Brule|Ashland|Hurley|Oconto|Peshtigo|Marinette","MN":"Owatonna|Faribault|Burnsville|Maple Grove|Saint Cloud|Alexandria|Fergus Falls|Moorhead","IA":"Lamoni|Sioux City|Shenandoah|Clarinda|Dubuque","MO":"Cameron|Maryville","KS":"Iola|Chanute|Coffeyville","OK":"Dewey","SD":"Vermillion"}
def norm(s):return re.sub(r'[^a-z0-9]','',s.lower())
lookup={norm(n):(n,st) for st,names in groups.items() for n in names.split('|')}
lookup[norm('Mackinaw')]=('Mackinaw City','MI')
lookup[norm('St. Cloud')]=('Saint Cloud','MN')
targets=collections.defaultdict(list)
for s in d['services']:
    if s['operator'] not in ('Indian Trails','Jefferson Lines','Salt Lake Express','Express Arrow'):continue
    for stop in s['stops']:
        if stop[1] is not None:continue
        n=stop[0].split(' – ')[0]
        if len(stop)>5 and isinstance(stop[5],str) and re.search(r', [A-Z]{2}
        else:
            match=lookup.get(norm(n))
            if not match:continue
            name,st=match
        targets[(norm(name),st)].append(stop)
if not targets:
    print('No unresolved named city anchors')
    raise SystemExit(0)
try:
    req=urllib.request.Request('https://download.geonames.org/export/dump/cities500.zip',headers={'User-Agent':'USA public transport directory/1.0'})
    with urllib.request.urlopen(req,timeout=60) as res:raw=res.read(80_000_001)
    if len(raw)>80_000_000:raise ValueError('GeoNames archive too large')
    found={}
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        with z.open('cities500.txt') as f:
            for line in f:
                a=line.decode('utf-8').rstrip('\n').split('\t')
                if len(a)<19 or a[8]!='US' or a[6]!='P':continue
                for name in {a[1],a[2]}:
                    k=(norm(name),a[10])
                    if k not in targets:continue
                    pop=int(a[14] or 0)
                    if k not in found or pop>found[k][0]:found[k]=(pop,float(a[4]),float(a[5]))
    count=0
    for k,stops in targets.items():
        if k not in found:continue
        _,lat,lon=found[k]
        for s in stops:s[1],s[2]=lat,lon;count+=1
    if count:
        d['coordinateSource']='GeoNames (CC BY 4.0): https://www.geonames.org/; approximate town centers, not exact stops.'
        P.write_text(json.dumps(d,ensure_ascii=False,separators=(',',':'))+'\n')
    print(f'Enriched {count} approximate city anchors; unverified names left blank')
except Exception as e:print('Optional GeoNames update unavailable:',e)
,stop[5]):
            name,st=stop[5].rsplit(', ',1)
            if name=='St. George':name='Saint George'
            if name=='Boise City':name='Boise'
        elif n=='Iron River':name,st=n,('WI' if s['name'].startswith(('IT 56','IT 57')) else 'MI')
        else:
            match=lookup.get(norm(n))
            if not match:continue
            name,st=match
        targets[(norm(name),st)].append(stop)
if not targets:
    print('No unresolved named city anchors')
    raise SystemExit(0)
try:
    req=urllib.request.Request('https://download.geonames.org/export/dump/cities500.zip',headers={'User-Agent':'USA public transport directory/1.0'})
    with urllib.request.urlopen(req,timeout=60) as res:raw=res.read(80_000_001)
    if len(raw)>80_000_000:raise ValueError('GeoNames archive too large')
    found={}
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        with z.open('cities500.txt') as f:
            for line in f:
                a=line.decode('utf-8').rstrip('\n').split('\t')
                if len(a)<19 or a[8]!='US' or a[6]!='P':continue
                for name in {a[1],a[2]}:
                    k=(norm(name),a[10])
                    if k not in targets:continue
                    pop=int(a[14] or 0)
                    if k not in found or pop>found[k][0]:found[k]=(pop,float(a[4]),float(a[5]))
    count=0
    for k,stops in targets.items():
        if k not in found:continue
        _,lat,lon=found[k]
        for s in stops:s[1],s[2]=lat,lon;count+=1
    if count:
        d['coordinateSource']='GeoNames (CC BY 4.0): https://www.geonames.org/; approximate town centers, not exact stops.'
        P.write_text(json.dumps(d,ensure_ascii=False,separators=(',',':'))+'\n')
    print(f'Enriched {count} approximate city anchors; unverified names left blank')
except Exception as e:print('Optional GeoNames update unavailable:',e)
