"""Import licensed Bengaluru bus GTFS directly; commit only a valid snapshot."""
import datetime as dt, gzip, json, pathlib, re, shutil, tempfile
import nove_radary as nr
ROOT=pathlib.Path('presun-2027/indie')
URLS=['https://maps.reclaim.city/gtfs/bengaluru.zip','https://raw.githubusercontent.com/reclaimchennai/India_GTFS/main/karnataka/bengaluru/bus.zip']
INFO='https://github.com/reclaimchennai/India_GTFS/blob/main/karnataka/README.md'
LIC='ODbL · BMTC / Vonter/bmtc-gtfs / reclaim.city, komunitní GTFS; nikoli živá poloha'
def dump(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'))
def atomic(p,b):
    tmp=p.with_suffix(p.suffix+'.tmp');tmp.write_bytes(b);tmp.replace(p)
def main():
    with tempfile.TemporaryDirectory() as t:
        nr.ROOT=pathlib.Path(t)
        for url in URLS:
            rec=nr.import_one('in',dict(zone='Asia/Kolkata',maxZip=110_000_000,maxExtract=1_300_000_000),['bengaluru','Bengaluru (BMTC)',url,INFO,LIC])
            if rec['status']=='ok':break
        else:raise SystemExit('Bengaluru unavailable; previous radar preserved')
        target=nr.ROOT/'in'/'bengaluru.json.gz'
        raw=target.read_bytes()
        data=json.loads(gzip.decompress(raw))
        if data.get('format')!=2 or len(data.get('trips',[]))<10000 or len(data.get('stops',[]))<1000 or rec['to']<dt.date.today().isoformat():raise ValueError('incomplete or expired GTFS')
        if any(len(x)!=7 for x in data['trips']) or any(len(x)!=4 for x in data['routes']):raise ValueError('unexpected format')
        stops=data['stops']
        meta=dict(id='bengaluru',path='./feedy/bengaluru.json.gz',bbox=[min(x[1] for x in stops),min(x[2] for x in stops),max(x[1] for x in stops),max(x[2] for x in stops)],name='Bengaluru (BMTC) – městské autobusy',from_=rec['from'].replace('-',''),to=rec['to'].replace('-',''),url=INFO,license=LIC,trips=rec['trips'],freq=rec['frequency_templates'],bytes=len(raw))
        meta['from']=meta.pop('from_')
        src=ROOT/'sources.json';html=ROOT/'index.html';c=json.loads(src.read_text());h=html.read_text()
        c['feeds']=[x for x in c['feeds'] if x['id']!='bengaluru']+[meta]
        c['missing']=[x for x in c['missing'] if x['id']!='bengaluru']
        note='Bengaluru BMTC: komunitní GTFS dle zveřejněných dat; časy podle GTFS, přímkový odhad mezi skutečnými zastávkami, bez GPS. Velké městské zdroje se načítají při přiblížení. Intervalové modely bez konkrétních odjezdů se nezobrazují. Historický model z roku 2016 není přenesen.'
        c['notes']=note;c['bengaluruImport']=rec
        m=re.search(r'window\.RADAR_CONFIG=(\{.*?\});</script>',h)
        if not m:raise ValueError('map config missing')
        cfg=json.loads(m.group(1));cfg['feeds']=c['feeds'];cfg['note']=note
        h=h[:m.start(1)]+dump(cfg)+h[m.end(1):]
        h=re.sub(r'migration-multi\.js\?v=[^"\']+', 'migration-multi.js?v=20261229-bmtc',h)
        atomic(ROOT/'feedy'/'bengaluru.json.gz',raw);atomic(src,dump(c).encode());atomic(html,h.encode())
        print('BENGALURU VERIFIED',rec['trips'],'trips',len(stops),'stops',rec['from'],rec['to'],len(raw),'bytes',flush=True)
if __name__=='__main__':main()
