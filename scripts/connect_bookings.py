"""Connect the public booking offer layer across general maps; never add fictional offers."""
import argparse, datetime as dt, json, pathlib, re
ROOT=pathlib.Path('booking-data')
LEAFLET=re.compile(r'<script\b[^>]*\bsrc\s*=\s*["\'][^"\']*leaflet(?:\.min)?\.js(?:\?[^"\']*)?["\'][^>]*>\s*</script>',re.I)
MARKER='/matej/shared-bookings.js'
def file_for(path):
    path=path.split('?')[0]
    return pathlib.Path(path+'index.html' if path.endswith('/') else path)
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--audit-only',action='store_true')
    args=parser.parse_args()
    spec=json.loads(pathlib.Path('flex-world/projects.json').read_text())
    scope={}
    for project in spec['projects']:
        for m in project['maps']:
            if m['countries']:scope.setdefault(file_for(m['path']),set()).update(m['countries'])
    # Two new maps have their own carrier-specific reservation links; keep the original 99-project scope unchanged.
    extras={pathlib.Path('nove-radary/id/index.html'):('ID','ticket.kcic.co.id','booking.kai.id'),pathlib.Path('saudska-arabie-radar.html'):('SA','tickets.sar.com.sa','booking.satrans.com.sa')}
    for path,(country,*markers) in extras.items():scope.setdefault(path,set()).add(country)
    results=[]
    for path,cc in sorted(scope.items(),key=lambda x:str(x[0])):
        countries=sorted(cc)
        result=dict(path=str(path),countries=countries)
        if not path.exists():result['status']='page-not-in-checkout'
        else:
            h=path.read_text(encoding='utf-8-sig')
            if path in extras and all(marker in h for marker in extras[path][1:]):
                result['status']='existing-booking-integration'
            elif str(path)=='britanie-radar.html' and pathlib.Path('britanie-coach-radar.html').exists() and 'TransportBooking?.attach' in pathlib.Path('britanie-coach-radar.html').read_text(encoding='utf-8-sig'):
                result['status']='redirect-connected'
            elif str(path)=='irsko-radar.html' and 'public-booking-ie-rows' in h:
                result['status']='embedded-partial'
            elif re.search(r'<script\b[^>]*\bsrc\s*=\s*["\'][^"\']*shared-bookings\.js',h,re.I):
                result['status']='connected' if 'data-countries=' in h and MARKER in h else 'existing-booking-integration'
            else:
                m=LEAFLET.search(h)
                if not m:result['status']='bundled-or-redirect-no-leaflet-hook'
                elif args.audit_only:result['status']='compatible-not-yet-connected'
                else:
                    tag='<script src="'+MARKER+'?v=20261229-world" data-countries="'+' '.join(countries)+'"></script>'
                    path.write_text(h[:m.end()]+tag+h[m.end():],encoding='utf-8')
                    result['status']='connected'
        results.append(result)
    (ROOT/'connections.json').write_text(json.dumps(dict(updated=dt.datetime.now(dt.timezone.utc).isoformat(),scopeProjects=len(spec['projects']),maps=results),ensure_ascii=False,separators=(',',':'))+'\n')
    print('BOOKING CONNECTIONS',len(results),'general map paths',sum(x['status'] in ('connected','existing-booking-integration','redirect-connected','embedded-partial') for x in results),'connected or existing',flush=True)
if __name__=='__main__':main()
