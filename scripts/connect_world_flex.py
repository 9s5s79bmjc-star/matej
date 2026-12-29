"""Connect confirmed Flex snapshots to compatible existing Leaflet maps only."""
import datetime as dt, json, pathlib, re
ROOT=pathlib.Path('flex-world')
LEAFLET=re.compile(r'<script\b[^>]*\bsrc\s*=\s*["\'][^"\']*leaflet(?:\.min)?\.js(?:\?[^"\']*)?["\'][^>]*>\s*</script>',re.I)
MARKER='/matej/flex-world-map.js'
def file_for(path):
    path=path.split('?')[0]
    return pathlib.Path(path+'index.html' if path.endswith('/') else path)
def main():
    spec=json.loads((ROOT/'projects.json').read_text())
    status=json.loads((ROOT/'status.json').read_text())
    scope={}
    for project in spec['projects']:
        for m in project['maps']:
            if m['countries']:scope.setdefault(file_for(m['path']),set()).update(m['countries'])
    results=[]
    for path,cc in sorted(scope.items(),key=lambda x:str(x[0])):
        countries=sorted(cc)
        actual=list(status['countries']) if 'WORLD' in cc else countries
        backed=[c for c in actual if status['countries'].get(c,{}).get('available',0)]
        result=dict(path=str(path),countries=countries,availableCountries=backed)
        if str(path)=='usa-radar.html':result['status']='existing-usa-layer'
        elif not path.exists():result['status']='page-not-in-checkout'
        else:
            h=path.read_text(encoding='utf-8-sig')
            if MARKER in h:result['status']='connected'
            elif not backed:result['status']='no-verified-source'
            else:
                m=LEAFLET.search(h)
                if not m:result['status']='bundled-or-redirect-no-leaflet-hook'
                else:
                    tag='<script src="'+MARKER+'?v=20261229" data-countries="'+' '.join(countries)+'"></script>'
                    new=h[:m.end()]+tag+h[m.end():]
                    path.write_text(new,encoding='utf-8')
                    result['status']='connected'
        results.append(result)
    (ROOT/'connections.json').write_text(json.dumps(dict(updated=dt.datetime.now(dt.timezone.utc).isoformat(),maps=results),ensure_ascii=False,separators=(',',':')))
    print('WORLD CONNECTIONS',len(results),'general map paths',sum(x['status'] in ('connected','existing-usa-layer') for x in results),'connected',flush=True)
if __name__=='__main__':main()
