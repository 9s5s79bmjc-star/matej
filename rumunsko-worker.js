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
const root='./rumunsko-data/',raw='https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/rumunsko-data/';
function hourKey(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).format(new Date()).replace(/-/g,'').replace(' ','-').slice(0,11)}
async function fetchFile(name,kind){let err;for(const prefix of [root,raw])try{const r=await fetch(prefix+name,{cache:'no-cache',signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error('HTTP '+r.status);if(kind==='json')return await r.json();const stream=r.body.pipeThrough(new DecompressionStream('gzip'));return await new Response(stream).text()}catch(e){err=e}throw err}
async function load(force=false){if(loading)return;loading=true;try{const key=hourKey();if(!manifest||force||!manifest.hours[key]){manifest=await fetchFile('manifest.json','json');postMessage({manifest})}if(!manifest.hours[key])throw Error('Pro aktuální hodinu nejsou data');const text=await fetchFile(manifest.hours[key],'gzip');datasets=text.trim().split('\n').filter(Boolean).map(JSON.parse);hour=key;tick();liveJP();liveGPS()}catch(e){postMessage({error:String(e.message||e)});}finally{loading=false}}
const rtFeeds=[{"id":"ro-mdb-3236","url":"https://rt.gtfs.baguette.pirnet.si/gtfs-rt/cfr-ro/trip_updates.pb"},{"id":"ro-mdb-2098","url":"https://gtfs.tpbi.ro/api/gtfs-rt/tripUpdates"},{"id":"ro-mdb-2121","url":"https://cluj-rt-feed.gtfs.ro/tripUpdates"},{"id":"ro-mdb-2116","url":"https://iasi-rt-feed.gtfs.ro/tripUpdates"}],rtBySource=new Map(),rtOK=new Map();let rtCursor=0;
async function liveJP(){if(rtBusy2)return;rtBusy2=true;try{const enabled=new Set((manifest?.sources||[]).map(s=>s.id));const list=rtFeeds.filter(f=>enabled.has(f.id));if(!list.length){rtStatus='zpoždění nedostupné';return;}const batch=[];for(let i=0;i<Math.min(18,list.length);i++)batch.push(list[(rtCursor+i)%list.length]);rtCursor=(rtCursor+batch.length)%list.length;for(let i=0;i<batch.length;i+=6)await Promise.all(batch.slice(i,i+6).map(async f=>{try{const r=await fetch(f.url,{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('HTTP '+r.status);const m=parse(new Uint8Array(await r.arrayBuffer()));rtBySource.set(f.id,m);if(m.size)rtOK.set(f.id,Date.now());}catch(e){/* Retain only timestamp-validated previous updates. */}}));const fresh=[...rtOK.values()].filter(t=>Date.now()-t<600000).length;rtStatus=fresh+' / '+list.length+' zdrojů s čerstvým hlášením';}finally{rtBusy2=false;tick()}}
function matchJP(source,k,date,base,interval,calls){if(interval)return null;const arr=(rtBySource.get(source)?.get(k)||[]).filter(u=>u.date===date&&Date.now()/1000-u.stamp<=600&&(!u.start||u.start.split(':').reduce((n,s)=>n*60+Number(s),0)===calls[0][2]));return arr.length===1?arr[0]:null}
function calcDelay(u,calls,j,base){if(!u)return null;let d=Number.isFinite(u.delay)?u.delay:null;for(let i=0;i<=j;i++){const c=calls[i];const x=u.st.find(v=>v.seq===c[3]||(v.seq==null&&v.stop===c[4]));if(x&&x.relationship!==1&&x.relationship!==2){const n=x.d?.delay??x.a?.delay??(Number.isFinite(x.d?.time)?x.d.time-base-c[2]:Number.isFinite(x.a?.time)?x.a.time-base-c[1]:null);if(Number.isFinite(n))d=n}}return d}
function nextPrediction(u,c,base){if(!u||!c)return null;const x=u.st.find(v=>v.seq===c[3]||(v.seq==null&&v.stop===c[4]));if(!x||x.relationship===1||x.relationship===2)return null;const n=x.a?.delay??(Number.isFinite(x.a?.time)?x.a.time-base-c[1]:null);return Number.isFinite(n)?n:null}
function nightInfo(r,short,head,begin,finish,source){
  const fold=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const n=fold([r[0],r[1],short,head,r[2]].join(' ')),rail=r[3]==='rail',bus=r[3]==='bus';
  let night=false;for(let d=Math.floor(begin/86400)-1;d<=Math.floor(finish/86400);d++)if(begin<d*86400+108000&&finish>d*86400+79200){night=true;break}
  const out={night,kind:null,service:''};
  const sleeping=/\b(vagon(?:ul)? de dormit|sleeping car|sleeping coach|sleeper(?: train| bus| coach)?|schlafwagen|luzkovy|yat[aı]kl[iı])\b/i.test(n);
  const couchette=/\b(cuseta|cuset[a-z]*|couchette|liegewagen|lehatkovy)\b/i.test(n);
  if(rail&&(sleeping||couchette)){out.kind=sleeping?'sleeper':'couchette';out.service=sleeping&&couchette?'Lůžkový a lehátkový vůz – uvedeno v datech':sleeping?'Lůžkový vůz – uvedeno v datech':'Lehátkový vůz – uvedeno v datech';return out}
  if(bus&&/\b(sleeper bus|sleeper coach|sleeping bus|bus with beds|autobuz cu paturi|autocar cu paturi|luzkovy autobus)\b/i.test(n)){out.kind='sleeperbus';out.service='Lůžkový autobus – uvedeno v datech';return out}
  // Only use train numbers from railway passenger schedules, never from bus route numbers.
  if(rail&&source==='ro-mdb-3236'){
    const nums=[short,r[0],r[1]].map(fold).flatMap(s=>{const simple=s.match(/^(?:(?:ir[- ]?n?|en|ic|ec|r|ex|d|nj)\s*[- ]?\s*)?(\d{2,5})$/);const labelled=[...s.matchAll(/\b(?:ir[- ]?n?|en|ic|ec|ex|nj)\s*[- ]?\s*(\d{2,5})\b/g)].map(m=>m[1]);return simple?[simple[1],...labelled]:labelled});
    const exact=nums.some(x=>['1641','1642','472','473','346','347','406','407','11500','11501'].includes(x));
    const exactBerth=nums.some(x=>['1763','1765','78','79'].includes(x));
    const named=/\b(ister|dacia|corona)\b/.test(n);
    if((night||/\b(ir[- ]?n|euronight|nightjet)\b/.test(n))&&(exact||named)){out.kind='sleeper';out.service='Publikovaná nabídka lůžek a lehátek; řazení tohoto dne není ověřeno';return out}
    if((night||/\b(ir[- ]?n|euronight)\b/.test(n))&&exactBerth){out.kind='couchette';out.service='Publikovaná nabídka lehátkového vozu; řazení tohoto dne není ověřeno';return out}
  }
  if(rail&&(night||/\b(ir[- ]?n|euronight|nightjet|tren de noapte)\b/.test(n))){out.kind='nightrail';out.service='Noční vlak; lůžka ani lehátka nejsou potvrzena'}
  if(bus&&(night||/\b(night bus|overnight|autobuz de noapte|autocar de noapte|nocturn[a-z]*)\b/.test(n))){out.kind='nightbus';out.service='Noční autobus; lůžka nejsou potvrzena'}
  return out
}
function category(r,short,head,begin,finish,source){const info=nightInfo(r,short,head,begin,finish,source),n=[r[0],r[1],short,head,r[2]].join(' ');
 if(info.kind)return info.kind;
 if(r[3]==='rail'&&/\bICE\b|\bTGV\b|\bRJX\b|\bRailjet\b/i.test(n))return 'highspeed';
 if(r[3]==='bus'&&/airport|aeroport|havaliman[ıi]/i.test(n))return 'airportbus';
 if(r[3]==='bus'&&/flixbus|express bus|autocar/i.test(n))return 'coach';return r[3]
}
const shapeCache=new WeakMap();function along(points,d){let cum=shapeCache.get(points);if(!cum){cum=[0];for(let i=1;i<points.length;i++)cum.push(cum[i-1]+Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]));shapeCache.set(points,cum)}let lo=0,hi=cum.length-1;d=Math.max(0,Math.min(cum[hi],d));while(hi-lo>1){let m=(lo+hi)>>1;if(cum[m]<=d)lo=m;else hi=m}const a=points[lo],b=points[hi],f=cum[hi]>cum[lo]?(d-cum[lo])/(cum[hi]-cum[lo]):0;return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]}
function routePosition(d,t,j,n){const calls=t[7],s=d.stops[calls[j][0]],points=d.shapes?.[t[10]],dist=t[11];if(!points||points.length<3||!dist||dist.length!==calls.length)return {lat:s[1],lon:s[2],quality:'Poslední plánovaná zastávka (průběh trasy nedostupný)'};let x=dist[j];if(j+1<calls.length&&calls[j+1][1]>calls[j][2]){const f=Math.max(0,Math.min(1,(n-calls[j][2])/(calls[j+1][1]-calls[j][2])));x+=(dist[j+1]-x)*f}const [lat,lon]=along(points,x);return {lat,lon,quality:'Odhad podle JŘ a publikované geometrie trasy (nikoli GPS)'}}

let gpsBySource=new Map(),gpsBusy=false,gpsStatus='GPS: neověřeno';
const gpsFeeds=[{"id":"ro-mdb-2098","url":"https://gtfs.tpbi.ro/api/gtfs-rt/vehiclePositions"},{"id":"ro-mdb-2121","url":"https://cluj-rt-feed.gtfs.ro/vehiclePositions"},{"id":"ro-mdb-2116","url":"https://iasi-rt-feed.gtfs.ro/vehiclePositions"},{"id":"ro-mdb-2106","url":"https://gtfsagent.transportpublic.ro/transbus/vehiclePositions"}];
function posFloat(b){return b?.length===4?new DataView(b.buffer,b.byteOffset,4).getFloat32(0,true):NaN}
function parseGPS(b){let stamp=0,all=[];for(const f of fields(b)){if(f.n===1&&f.b)for(const x of fields(f.b))if(x.n===3)stamp=x.v;if(f.n!==2||!f.b)continue;for(const e of fields(f.b)){if(e.n!==4||!e.b)continue;let p={id:'',date:'',start:'',stamp:0};for(const x of fields(e.b)){if(x.n===1&&x.b)for(const t of fields(x.b)){if(t.n===1)p.id=str(t.b);if(t.n===2)p.start=str(t.b);if(t.n===3)p.date=str(t.b)}if(x.n===2&&x.b)for(const c of fields(x.b)){if(c.n===1)p.lat=posFloat(c.b);if(c.n===2)p.lon=posFloat(c.b);if(c.n===5)p.speed=posFloat(c.b)}if(x.n===5)p.stamp=x.v}if(p.id)all.push(p)}}const now=Date.now()/1000,m=new Map();for(const p of all){p.stamp=p.stamp||stamp;if(!p.date||!p.stamp||p.stamp<now-180||p.stamp>now+60||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||Math.abs(p.lat)>90||Math.abs(p.lon)>180)continue;const key=p.id+'|'+p.date;const a=m.get(key)||[];a.push(p);m.set(key,a)}return m}
async function liveGPS(){if(gpsBusy)return;gpsBusy=true;try{const enabled=new Set((manifest?.sources||[]).map(s=>s.id));let count=0;await Promise.all(gpsFeeds.filter(f=>enabled.has(f.id)).map(async f=>{try{const r=await fetch(f.url,{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('HTTP '+r.status);const m=parseGPS(new Uint8Array(await r.arrayBuffer()));gpsBySource.set(f.id,m);if(m.size)count++}catch(e){}}));gpsStatus='GPS: '+count+'/'+gpsFeeds.length+' zdrojů s čerstvými daty'}finally{gpsBusy=false;tick()}}
function matchGPS(source,k,date,interval,calls){if(interval)return null;const p=(gpsBySource.get(source)?.get(k+'|'+date)||[]).filter(p=>Date.now()/1000-p.stamp<=180&&(!p.start||p.start.split(':').reduce((n,s)=>n*60+Number(s),0)===calls[0][2]));return p.length===1?p[0]:null}

function tick(){if(hour!==hourKey()){if(!loading)load();return}const now=Date.now()/1000,out=[];active.clear();for(const d of datasets){for(const t of d.trips){const [ri,head,short,k,date,base,interval,calls,cross,zone]=t,r=d.routes[ri],first=calls[0][2],last=calls.at(-1)[1];const u=matchJP(d.source,k,date,base,interval,calls);if(u?.cancel)continue;const local=now-base;const initial=Number.isFinite(u?.delay)?u.delay:0;if(local<first+initial-1800||local>last+initial+1800)continue;let j=0;while(j<calls.length-1&&local-initial>=calls[j+1][1])j++;let delay=calcDelay(u,calls,j,base),n=local-(delay??initial);if(n<first||n>last)continue;j=0;while(j<calls.length-1&&n>=calls[j+1][1])j++;const s=d.stops[calls[j][0]],next=d.stops[calls[Math.min(j+1,calls.length-1)][0]];const id=d.source+'|'+k+'|'+base;const night=nightInfo(r,short,head,first,last,d.source),kind=category(r,short,head,first,last,d.source);const cat=cross&&['sleeper','couchette','sleeperbus','nightrail','nightbus'].includes(kind)?'intl'+kind:kind==='highspeed'?kind:cross&&['rail','bus'].includes(r[3])?'intl'+r[3]:kind;const gps=matchGPS(d.source,k,date,interval,calls),pos=gps?{lat:gps.lat,lon:gps.lon,quality:'GPS – čerstvá poloha z veřejného GTFS-RT'}:routePosition(d,t,j,n),prediction=nextPrediction(u,calls[j+1],base);out.push({id,...pos,gps:!!gps,cat,delay,next:next[4]||next[0],source:d.source});active.set(id,{d,t,delay,prediction,stamp:gps?.stamp||u?.stamp,cat,next:next[4]||next[0],quality:pos.quality,speed:gps?.speed,service:night.service})}}postMessage({rows:out,rtStatus:rtStatus+' · '+gpsStatus})}
onmessage=e=>{const m=e.data;if(m.type==='load'){load(true);liveJP()}if(m.type==='tick')tick();if(m.type==='live'){liveJP();liveGPS()}if(m.type==='detail'){const x=active.get(m.id);if(!x)return;const {d,t,delay,prediction,stamp,cat,next,quality}=x;const [ri,head,short,k,date,base,interval,calls,cross,zone]=t;postMessage({detail:{id:m.id,route:d.routes[ri],head,short,source:d.source,cat,next,delay,prediction,stamp,interval,zone,quality,speed:x.speed,service:x.service,stops:calls.map(c=>[(d.stops[c[0]][4]||d.stops[c[0]][0]),base+c[1],base+c[2],d.stops[c[0]][3]])}})}};
