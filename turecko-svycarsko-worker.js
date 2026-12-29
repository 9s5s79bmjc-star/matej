/* The public website contains code and small snapshots; larger/current public
 * transit datasets remain in the original repository. No synthetic data. */
(function installRadarDataBridge(){
  'use strict';
  const g=globalThis;
  if(g.__matejDataBridge||typeof g.fetch!=='function'||!g.location)return;
  g.__matejDataBridge=true;
  const nativeFetch=g.fetch.bind(g);
  const prefix='/matej/';
  const published='https://9s5s79bmjc-star.github.io';
  const rawBase='https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/';
  const dataFile=/\.(?:json|jsonl|geojson|gz|zip|csv|tsv|txt|pb|pbf|bin|parquet|xml)$/i;
  function candidate(input,init){
    let u;try{u=new URL(typeof input==='string'||input instanceof URL?input:input.url,g.location.href)}catch(e){return null}
    if((u.origin!==g.location.origin&&u.origin!==published)||!u.pathname.startsWith(prefix)||!dataFile.test(u.pathname))return null;
    const method=String(init?.method??input?.method??'GET').toUpperCase();
    if(method!=='GET'||init?.integrity||input?.integrity)return null;
    const headers=new Headers(init?.headers??input?.headers??{});
    // Never transfer credentials or custom request tokens to another host.
    for(const [name] of headers)if(!['accept','range','cache-control','pragma'].includes(name.toLowerCase()))return null;
    const raw=new URL(rawBase+u.pathname.slice(prefix.length));
    raw.search=u.search;
    return {raw,opts:{method:'GET',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',headers,signal:init?.signal??input?.signal,cache:init?.cache??input?.cache??'default'}};
  }
  g.fetch=async function(input,init){
    const c=candidate(input,init);
    if(c){
      try{
        const r=await nativeFetch(c.raw,c.opts);
        if(r.ok)return r;
      }catch(e){
        if(c.opts.signal?.aborted)throw e;
      }
    }
    return nativeFetch(input,init);
  };
})();

let realtime=new Map(),rtState='čeká na živá data',rtBusy=false,rtTimer=null;
function* fields(b){let i=0;function vi(){let n=0,m=1,lo=0;for(let k=0;i<b.length&&k<10;k++){const x=b[i++];n+=(x&127)*m;m*=128;if(k<5)lo|=(x&127)<<(k*7);if(x<128)return [n,lo|0]}throw Error('protobuf')}while(i<b.length){let k=vi()[0],n=Math.floor(k/8),w=k%8;if(!n)throw Error('protobuf');if(w===0){const [v,lo]=vi();yield {n,v,lo}}else if(w===2||w===5||w===1){const l=w===2?vi()[0]:w===5?4:8;if(i+l>b.length)throw Error('protobuf');yield {n,b:b.subarray(i,i+l)};i+=l}else throw Error('protobuf')}}const dec=new TextDecoder(),str=b=>b?dec.decode(b):'';
function event(b){let o={};for(const f of fields(b)){if(f.n===1)o.delay=f.lo;if(f.n===2)o.time=f.v}return o}
function parse(b){let stamp=0,updates=[];for(const f of fields(b)){if(f.n===1&&f.b)for(const x of fields(f.b))if(x.n===3)stamp=x.v;if(f.n!==2||!f.b)continue;for(const e of fields(f.b)){if(e.n!==3||!e.b)continue;let u={id:'',date:'',start:'',cancel:false,st:[],stamp:0};for(const x of fields(e.b)){if(x.n===1&&x.b)for(const d of fields(x.b)){if(d.n===1)u.id=str(d.b);if(d.n===2)u.start=str(d.b);if(d.n===3)u.date=str(d.b);if(d.n===4)u.cancel=d.v===3||d.v===7;}if(x.n===2&&x.b){let s={};for(const a of fields(x.b)){if(a.n===1)s.seq=a.v;if(a.n===2&&a.b)s.a=event(a.b);if(a.n===3&&a.b)s.d=event(a.b);if(a.n===4)s.stop=str(a.b);if(a.n===5)s.relationship=a.v}u.st.push(s)}if(x.n===4)u.stamp=x.v;if(x.n===5)u.delay=x.lo}if(u.id)updates.push(u)}}let map=new Map(),now=Date.now()/1000;for(const u of updates){u.stamp=u.stamp||stamp;if(!u.stamp||u.stamp<now-600||u.stamp>now+60)continue;let a=map.get(u.id)||[];a.push(u);map.set(u.id,a)}return map}

let manifest=null,datasets=[],active=new Map(),hour='',loading=false,rtBusy2=false,rtStatus='čeká na živá data';
const root='./turecko-svycarsko-data/',raw='https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/turecko-svycarsko-data/';
function hourKey(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).format(new Date()).replace(/-/g,'').replace(' ','-').slice(0,11)}
async function fetchFile(name,kind){let err;for(const prefix of [root,raw])try{const r=await fetch(prefix+name,{cache:'no-cache',signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error('HTTP '+r.status);if(kind==='json')return await r.json();const stream=r.body.pipeThrough(new DecompressionStream('gzip'));return await new Response(stream).text()}catch(e){err=e}throw err}
async function load(force=false){if(loading)return;loading=true;try{const key=hourKey();if(!manifest||force||!manifest.hours[key]){manifest=await fetchFile('manifest.json','json');postMessage({manifest:{...manifest,sources:[...manifest.sources,{id:'twiliner-confirmed',name:twLabel,url:'https://booking.twiliner.com/',license:'Veřejně zobrazené termíny a palubní JŘ; odhad odjezdu z čerstvého GPS pozorování u mezilehlé zastávky, nikoli hlášení dopravce'}],total:manifest.total+1}})}if(!manifest.hours[key])throw Error('Pro aktuální hodinu nejsou data');const text=await fetchFile(manifest.hours[key],'gzip');datasets=text.trim().split('\n').filter(Boolean).map(JSON.parse);hour=key;tick();liveJP()}catch(e){postMessage({rows:twilinerRows(),rtStatus:'Twiliner: jednotlivé ověřené termíny'});postMessage({error:String(e.message||e)});}finally{loading=false}}
const rtFeeds=[{"id":"tr-flixbus","url":"https://rt.flix.baguette.pirnet.si/rt.pb"},{"id":"ch-flix","url":"https://global.api.flixbus.com/gis/v1/gtfs-rt/flavour/generic/region/eu/agency/bus_train/trip-update"}],rtBySource=new Map(),rtOK=new Map();let rtCursor=0;
async function liveJP(){if(rtBusy2)return;rtBusy2=true;try{const enabled=new Set((manifest?.sources||[]).map(s=>s.id));const list=rtFeeds.filter(f=>enabled.has(f.id));if(!list.length){rtStatus='zpoždění nedostupné';return;}const batch=[];for(let i=0;i<Math.min(18,list.length);i++)batch.push(list[(rtCursor+i)%list.length]);rtCursor=(rtCursor+batch.length)%list.length;for(let i=0;i<batch.length;i+=6)await Promise.all(batch.slice(i,i+6).map(async f=>{try{const r=await fetch(f.url,{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('HTTP '+r.status);const m=parse(new Uint8Array(await r.arrayBuffer()));rtBySource.set(f.id,m);if(m.size)rtOK.set(f.id,Date.now());}catch(e){/* Retain only timestamp-validated previous updates. */}}));const fresh=[...rtOK.values()].filter(t=>Date.now()-t<600000).length;rtStatus=fresh+' / '+list.length+' zdrojů s čerstvým hlášením';}finally{rtBusy2=false;tick()}}
function matchJP(source,k,date,base,interval,calls){if(interval)return null;const arr=(rtBySource.get(source)?.get(k)||[]).filter(u=>u.date===date&&Date.now()/1000-u.stamp<=600&&(!u.start||u.start.split(':').reduce((n,s)=>n*60+Number(s),0)===calls[0][2]));return arr.length===1?arr[0]:null}
function calcDelay(u,calls,j,base){if(!u)return null;let d=Number.isFinite(u.delay)?u.delay:null;for(let i=0;i<=j;i++){const c=calls[i];const x=u.st.find(v=>v.seq===c[3]||(v.seq==null&&v.stop===c[4]));if(x&&x.relationship!==1&&x.relationship!==2){const n=x.d?.delay??x.a?.delay??(Number.isFinite(x.d?.time)?x.d.time-base-c[2]:Number.isFinite(x.a?.time)?x.a.time-base-c[1]:null);if(Number.isFinite(n))d=n}}return d}
function nextPrediction(u,c,base){if(!u||!c)return null;const x=u.st.find(v=>v.seq===c[3]||(v.seq==null&&v.stop===c[4]));if(!x||x.relationship===1||x.relationship===2)return null;const n=x.a?.delay??(Number.isFinite(x.a?.time)?x.a.time-base-c[1]:null);return Number.isFinite(n)?n:null}
function category(r,short,head,begin,finish){const n=(r[0]+' '+r[1]+' '+short+' '+head+' '+r[2]);let night=false;for(let d=Math.floor(begin/86400)-1;d<=Math.floor(finish/86400);d++)if(begin<d*86400+108000&&finish>d*86400+79200)night=true;if(r[3]==='rail'&&/nightjet|euro.?night|\bNJ\b|\bEN\b|yatakl[ıi]|sleeper|Schlafwagen|couchette/i.test(n))return 'sleeper';if(r[3]==='rail'&&/\bYHT\b|yüksek hızlı|\bTGV\b|\bICE\b/i.test(n))return 'highspeed';if(r[3]==='rail'&&night)return 'nightrail';if(r[3]==='bus'&&night)return 'nightbus';if(r[3]==='bus'&&/airport|havaliman[ıi]|havaalan[ıi]|flughafen|aéroport|aeroporto/i.test(n))return 'airportbus';if(r[3]==='bus'&&/flixbus|kamil\s*koç|kamil\s*koc|highway|express bus|şehirleraras[ıi]/i.test(n))return 'coach';return r[3]}
const shapeCache=new WeakMap();function along(points,d){let cum=shapeCache.get(points);if(!cum){cum=[0];for(let i=1;i<points.length;i++)cum.push(cum[i-1]+Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]));shapeCache.set(points,cum)}let lo=0,hi=cum.length-1;d=Math.max(0,Math.min(cum[hi],d));while(hi-lo>1){let m=(lo+hi)>>1;if(cum[m]<=d)lo=m;else hi=m}const a=points[lo],b=points[hi],f=cum[hi]>cum[lo]?(d-cum[lo])/(cum[hi]-cum[lo]):0;return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]}
function routePosition(d,t,j,n){const calls=t[7],s=d.stops[calls[j][0]],points=d.shapes?.[t[10]],dist=t[11];if(!points||points.length<3||!dist||dist.length!==calls.length)return {lat:s[1],lon:s[2],quality:'Poslední plánovaná zastávka (průběh trasy nedostupný)'};let x=dist[j];if(j+1<calls.length&&calls[j+1][1]>calls[j][2]){const f=Math.max(0,Math.min(1,(n-calls[j][2])/(calls[j+1][1]-calls[j][2])));x+=(dist[j+1]-x)*f}const [lat,lon]=along(points,x);return {lat,lon,quality:'Odhad podle JŘ a publikované geometrie trasy (nikoli GPS)'}}

let eshotView=null,eshotCatalog=null,eshotPositions=new Map(),eshotBusy=false,eshotCursor=0,eshotLast=0,eshotState='ESHOT: přiblížit İzmir';
function eshotCSV(text){
  text=text.replace(/^\uFEFF/,'');const line=text.split(/\r?\n/,1)[0],sep=[';',',','\t'].sort((a,b)=>line.split(b).length-line.split(a).length)[0];
  const rows=[];let row=[],field='',q=false;
  for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'){if(q&&text[i+1]==='"'){field+='"';i++}else q=!q}
    else if(!q&&ch===sep){row.push(field);field=''}
    else if(!q&&ch==='\n'){row.push(field.replace(/\r$/,''));if(row.some(Boolean))rows.push(row);row=[];field=''}
    else field+=ch}
  if(field||row.length){row.push(field.replace(/\r$/,''));rows.push(row)}
  const keys=(rows.shift()||[]).map(x=>x.trim().toUpperCase());return rows.map(r=>Object.fromEntries(keys.map((k,i)=>[k,(r[i]||'').trim()])));
}
async function eshotText(url){const r=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('HTTP '+r.status);return r.text()}
const eshotNum=v=>v==null||String(v).trim()===''?NaN:Number(String(v).replace(',','.'));
async function eshotLoadCatalog(){
  const prefix='https://openfiles.izmir.bel.tr/211488/docs/eshot-otobus-';
  const [lines,stops]=await Promise.all([eshotText(prefix+'hatlari.csv'),eshotText(prefix+'duraklari.csv')]);
  const names=new Map(eshotCSV(lines).filter(r=>/^\d+$/.test(r.HAT_NO||'')).map(r=>[String(Number(r.HAT_NO)),r.HAT_ADI||r.HAT_NO]));
  const list=[];for(const r of eshotCSV(stops)){const lat=eshotNum(r.ENLEM),lon=eshotNum(r.BOYLAM);if(!(lat>37&&lat<40&&lon>26&&lon<29))continue;const ids=(r.DURAKTAN_GECEN_HATLAR||'').match(/\d+/g)||[];const routes=[...new Set(ids.map(x=>String(Number(x))).filter(x=>names.has(x)))];if(routes.length)list.push({lat,lon,routes})}
  if(!names.size||!list.length)throw Error('formát seznamu linek nebo zastávek');
  return {names,list};
}
async function eshotRefresh(){
  const v=eshotView;if(!v||v.zoom<9||v.n<37||v.s>40||v.e<26||v.w>29){eshotState='ESHOT: přiblížit İzmir';eshotPositions.clear();tick();return}
  if(eshotBusy||Date.now()-eshotLast<45000)return;eshotBusy=true;eshotLast=Date.now();
  try{
    if(!eshotCatalog)eshotCatalog=await eshotLoadCatalog();
    const routes=new Set();for(const s of eshotCatalog.list)if(s.lat>=v.s&&s.lat<=v.n&&s.lon>=v.w&&s.lon<=v.e)for(const id of s.routes)routes.add(id);
    const all=[...routes].sort((a,b)=>Number(a)-Number(b));if(!all.length){eshotState='ESHOT: žádná linka v zobrazení';eshotPositions.clear();return}
    const batch=[];for(let i=0;i<Math.min(12,all.length);i++)batch.push(all[(eshotCursor+i)%all.length]);eshotCursor=(eshotCursor+batch.length)%all.length;
    let ok=0;
    for(let i=0;i<batch.length;i+=3)await Promise.all(batch.slice(i,i+3).map(async id=>{
      try{
        const r=await fetch('https://openapi.izmir.bel.tr/api/iztek/hatotobuskonumlari/'+encodeURIComponent(id),{cache:'no-store',signal:AbortSignal.timeout(10000)});
        if(r.status===204){ok++;for(const [k,p] of eshotPositions)if(p.line===id)eshotPositions.delete(k);return}
        if(!r.ok)throw Error('HTTP '+r.status);const data=await r.json();if(data.HataMesaj||!Array.isArray(data.HatOtobusKonumlari))throw Error('neplatná odpověď');
        ok++;const read=Date.now()/1000;
        for(const [k,p] of eshotPositions)if(p.line===id)eshotPositions.delete(k);
        for(const b of data.HatOtobusKonumlari){const lat=eshotNum(b.KoorX),lon=eshotNum(b.KoorY),vehicle=String(b.OtobusId??'');if(!vehicle||!(/^[\w-]{1,60}$/.test(vehicle))||!(lat>37&&lat<40&&lon>26&&lon<29))continue;
          eshotPositions.set(vehicle,{id:'eshot-live|'+vehicle,line:id,lat,lon,read,cat:'bus',source:'eshot-live',delay:null,next:'neznámá',quality:'Poloha vozidla vrácená oficiálním API; čas měření zdroj neuvádí',name:eshotCatalog.names.get(id)||id});
        }
      }catch(e){}
    }));
    eshotState='ESHOT: '+ok+'/'+batch.length+' dotázaných linek; výřez z '+all.length;
  }catch(e){eshotState='ESHOT API nedostupné: '+String(e.message||e).slice(0,90)}
  finally{eshotBusy=false;tick()}
}
function eshotRows(){
  const now=Date.now()/1000,out=[];for(const [k,p] of eshotPositions){if(now-p.read>90){eshotPositions.delete(k);continue}if(!eshotView||eshotView.zoom<9)continue;out.push(p)}return out;
}


// Twiliner: individually displayed departure dates from booking.twiliner.com (checked 2026-12-17).
// No inferred recurring calendar, GPS, speed, delay or road geometry.
// Intermediate times from onboard.twiliner.com/zrh-ams/en/route-and-destinations-2/
// and onboard.twiliner.com/zrh-bcn/en/route-and-destinations-2/.
// Terminal coordinates: Mapy.com, Czech-Transport.com, StudentAgencyBus.com, Mobilitat Penedes.
const twStops={"zrh":["Zürich Sihlquai",47.3808811,8.5373958],"bern":["Bern Neufeld",46.96345,7.433736],"gir":["Girona Bus Station",41.978738,2.817465],"bcn":["Barcelona Nord",41.39401,2.18225],"bas":["Basel SBB – Meret Oppenheim-Strasse",47.5463,7.58782],"lux":["Luxembourg P&R Bouillon",49.6001625,6.10476922],"bru":["Brussels Nord",50.861057,4.360057],"rot":["Rotterdam Centraal",51.923599,4.466372],"ams":["Amsterdam Sloterdijk",52.3898239,4.83834266]};
const twPatterns={"south":[["zrh",1170,1170],["bern",1260,1275],["gir",1890,1905],["bcn",2025,2025]],"southReturn":[["bcn",1170,1170],["gir",1290,1305],["bern",1920,1935],["zrh",2025,2025]],"north":[["zrh",1290,1290],["bas",1365,1380],["lux",1620,1635],["bru",1815,1830],["rot",1935,1950],["ams",2055,2055]],"northReturn":[["ams",1200,1200],["rot",1275,1290],["bru",1395,1410],["lux",1555,1570],["bas",1845,1860],["zrh",1960,1960]]};
const twTrips=[["2026-12-17","south",false],["2026-12-17","north",false],["2026-12-19","south",true],["2026-12-20","southReturn",true],["2026-12-20","northReturn",true],["2026-12-21","north",true],["2027-03-04","south",true]];
const twActive=new Map();
const twLabel='Twiliner – spací autobusy, ověřené jednotlivé dny';
let twEstimates=new Map(),twGpsLast=0,twGpsBusy=false;
async function twRead(){
  if(twGpsBusy||Date.now()-twGpsLast<120000)return;
  twGpsBusy=true;twGpsLast=Date.now();
  try{
    let data=null;for(const url of ['https://raw.githubusercontent.com/9s5s79bmjc-star/matej/radar-live-data/twiliner-delay.json?t='+Math.floor(Date.now()/60000),'https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/twiliner-delay.json','./twiliner-delay.json']){
      try{const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)continue;const j=await r.json();if(Array.isArray(j.estimates)){data=j.estimates;break}}catch(e){}
    }
    const next=new Map(),now=Date.now()/1000;
    for(const e of data||[]){if(typeof e.id!=='string'||!e.id.startsWith('twiliner-confirmed|')||typeof e.station!=='string'||!Number.isFinite(e.observed)||!Number.isFinite(e.scheduledDeparture)||!Number.isInteger(e.minimumMinutes)||e.minimumMinutes<2||e.minimumMinutes>90||e.minimumMinutes!==Math.floor((e.observed-e.scheduledDeparture)/60)||now-e.observed>1200||e.observed>now+30)continue;next.set(e.id,e)}
    twEstimates=next;
  }finally{twGpsBusy=false}
}
function twEstimate(id,now){const e=twEstimates.get(id);return e&&now-e.observed<=1200&&e.observed<=now+30?e:null}
function twilinerRows(now=Date.now()/1000){
  twActive.clear();
  const result=[];
  for(const [date,pattern,bookable] of twTrips){
    const schedule=twPatterns[pattern];
    const base=Date.parse(date+'T00:00:00+01:00')/1000; // all checked departure dates are in CET
    if(!schedule||!Number.isFinite(base))continue;
    const calls=schedule.map(([sid,a,d])=>({stop:twStops[sid],a:base+a*60,d:base+d*60}));
    if(now<calls[0].d||now>=calls.at(-1).a)continue;
    let j=0;while(j<calls.length-1&&now>=calls[j+1].a)j++;
    const p=calls[j].stop,next=calls[Math.min(j+1,calls.length-1)].stop[0];
    const id='twiliner-confirmed|'+date+'|'+pattern,head=calls.at(-1).stop[0];
    const quality='Poslední plánovaná zastávka dle JŘ, nikoli poloha GPS. Mezilehlé časy dle palubního jízdního řádu; termín z rezervačního systému 17.12.2026. '+(bookable?'Při kontrole byl spoj nabízen.':'Spoj měl zobrazený jízdní řád, rezervace byla nedostupná; skutečný provoz neověřen.');
    result.push({id,lat:p[1],lon:p[2],cat:'sleeperbus',delay:null,next,source:'twiliner-confirmed',quality});
    twActive.set(id,{id,route:['Twiliner',calls[0].stop[0]+' – '+head,'Twiliner','bus'],head,short:'',source:'twiliner-confirmed',cat:'sleeperbus',next,delay:null,estimatedDelay:twEstimate(id,now),prediction:null,interval:false,zone:'Europe/Zurich',quality,stops:calls.map(c=>[c.stop[0],c.a,c.d,''])});
  }
  if(result.length)twRead();
  return result;
}

function tick(){if(hour!==hourKey()){if(!loading)load();return}const now=Date.now()/1000,out=[];active.clear();for(const d of datasets){for(const t of d.trips){const [ri,head,short,k,date,base,interval,calls,cross,zone]=t,r=d.routes[ri],first=calls[0][2],last=calls.at(-1)[1];const u=matchJP(d.source,k,date,base,interval,calls);if(u?.cancel)continue;const local=now-base;const initial=Number.isFinite(u?.delay)?u.delay:0;if(local<first+initial-1800||local>last+initial+1800)continue;let j=0;while(j<calls.length-1&&local-initial>=calls[j+1][1])j++;let delay=calcDelay(u,calls,j,base),n=local-(delay??initial);if(n<first||n>last)continue;j=0;while(j<calls.length-1&&n>=calls[j+1][1])j++;const s=d.stops[calls[j][0]],next=d.stops[calls[Math.min(j+1,calls.length-1)][0]];const id=d.source+'|'+k+'|'+base;const kind=category(r,short,head,first,last);const cat=kind==='sleeper'||kind==='highspeed'?kind:cross&&['rail','bus'].includes(r[3])?cross+((kind==='nightrail'||kind==='nightbus'||kind==='sleeper')?'night':'')+r[3]:kind;const pos=routePosition(d,t,j,n),prediction=nextPrediction(u,calls[j+1],base);out.push({id,...pos,cat,delay,next:next[4]||next[0],source:d.source});active.set(id,{d,t,delay,prediction,stamp:u?.stamp,cat,next:next[4]||next[0],quality:pos.quality})}}postMessage({rows:out.concat(eshotRows(),twilinerRows(now)),rtStatus:rtStatus+' · '+eshotState})}
onmessage=e=>{const m=e.data;if(m.type==='load'){load(true);liveJP()}if(m.type==='tick')tick();if(m.type==='live'){liveJP();eshotRefresh()}if(m.type==='view'){eshotView=m.view;eshotRefresh()}if(m.type==='detail'){if(m.id.startsWith('twiliner-confirmed|')){const detail=twActive.get(m.id);if(detail)postMessage({detail});return;}if(m.id.startsWith('eshot-live|')){const p=eshotRows().find(x=>x.id===m.id);if(p)postMessage({detail:{id:p.id,route:[p.line,p.name,'ESHOT İzmir','bus'],head:p.name,short:'',source:p.source,cat:'bus',next:'neznámá',delay:null,prediction:null,interval:false,zone:'Europe/Istanbul',quality:p.quality+' · načteno '+new Date(p.read*1000).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Istanbul'}),stops:[]}});return;}const x=active.get(m.id);if(!x)return;const {d,t,delay,prediction,stamp,cat,next,quality}=x;const [ri,head,short,k,date,base,interval,calls,cross,zone]=t;postMessage({detail:{id:m.id,route:d.routes[ri],head,short,source:d.source,cat,next,delay,prediction,stamp,interval,zone,quality,stops:calls.map(c=>[(d.stops[c[0]][4]||d.stops[c[0]][0]),base+c[1],base+c[2],d.stops[c[0]][3]])}})}};
