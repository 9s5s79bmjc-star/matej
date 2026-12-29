'use strict';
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


// Separate Swiss long-distance supplement. National transit stays on the live Transport API.
let datasets=[],manifest=null,hour='',loading=false,rtBusy2=false,rtStatus='zpoždění dálkových busů: neznámé';
const rtBySource=new Map(),active=new Map(),wanted=new Set(['ch-flix','ch-blablabus','ch-cz-coach']);
const root='./turecko-svycarsko-data/',raw='https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/turecko-svycarsko-data/';
function hourKey(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).format(new Date()).replace(/-/g,'').replace(' ','-').slice(0,11)}
async function fetchFile(name,kind){let err;for(const prefix of [root,raw])try{const url=prefix+name+(kind==='gzip'&&manifest?.generated?'?g='+encodeURIComponent(manifest.generated):'');const r=await fetch(url,{cache:kind==='json'?'no-cache':'force-cache',signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error('HTTP '+r.status);if(kind==='json')return await r.json();return await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text()}catch(e){err=e}throw err}
function* fields(b){let i=0;function vi(){let n=0,m=1,lo=0;for(let k=0;i<b.length&&k<10;k++){const x=b[i++];n+=(x&127)*m;m*=128;if(k<5)lo|=(x&127)<<(k*7);if(x<128)return [n,lo|0]}throw Error('protobuf')}while(i<b.length){let k=vi()[0],n=Math.floor(k/8),w=k%8;if(!n)throw Error('protobuf');if(w===0){const [v,lo]=vi();yield {n,v,lo}}else if(w===2||w===5||w===1){const l=w===2?vi()[0]:w===5?4:8;if(i+l>b.length)throw Error('protobuf');yield {n,b:b.subarray(i,i+l)};i+=l}else throw Error('protobuf')}}const dec=new TextDecoder(),str=b=>b?dec.decode(b):'';
function event(b){let o={};for(const f of fields(b)){if(f.n===1)o.delay=f.lo;if(f.n===2)o.time=f.v}return o}
function parse(b){let stamp=0,updates=[];for(const f of fields(b)){if(f.n===1&&f.b)for(const x of fields(f.b))if(x.n===3)stamp=x.v;if(f.n!==2||!f.b)continue;for(const e of fields(f.b)){if(e.n!==3||!e.b)continue;let u={id:'',date:'',start:'',cancel:false,st:[],stamp:0};for(const x of fields(e.b)){if(x.n===1&&x.b)for(const d of fields(x.b)){if(d.n===1)u.id=str(d.b);if(d.n===2)u.start=str(d.b);if(d.n===3)u.date=str(d.b);if(d.n===4)u.cancel=d.v===3||d.v===7;}if(x.n===2&&x.b){let s={};for(const a of fields(x.b)){if(a.n===1)s.seq=a.v;if(a.n===2&&a.b)s.a=event(a.b);if(a.n===3&&a.b)s.d=event(a.b);if(a.n===4)s.stop=str(a.b);if(a.n===5)s.relationship=a.v}u.st.push(s)}if(x.n===4)u.stamp=x.v;if(x.n===5)u.delay=x.lo}if(u.id)updates.push(u)}}let map=new Map(),now=Date.now()/1000;for(const u of updates){u.stamp=u.stamp||stamp;if(!u.stamp||u.stamp<now-600||u.stamp>now+60)continue;let a=map.get(u.id)||[];a.push(u);map.set(u.id,a)}return map}

function matchJP(source,k,date,base,interval,calls){if(interval)return null;const arr=(rtBySource.get(source)?.get(k)||[]).filter(u=>u.date===date&&Date.now()/1000-u.stamp<=600&&(!u.start||u.start.split(':').reduce((n,s)=>n*60+Number(s),0)===calls[0][2]));return arr.length===1?arr[0]:null}
function calcDelay(u,calls,j,base){if(!u)return null;let d=Number.isFinite(u.delay)?u.delay:null;for(let i=0;i<=j;i++){const c=calls[i];const x=u.st.find(v=>v.seq===c[3]||(v.seq==null&&v.stop===c[4]));if(x&&x.relationship!==1&&x.relationship!==2){const n=x.d?.delay??x.a?.delay??(Number.isFinite(x.d?.time)?x.d.time-base-c[2]:Number.isFinite(x.a?.time)?x.a.time-base-c[1]:null);if(Number.isFinite(n))d=n}}return d}
function nextPrediction(u,c,base){if(!u||!c)return null;const x=u.st.find(v=>v.seq===c[3]||(v.seq==null&&v.stop===c[4]));if(!x||x.relationship===1||x.relationship===2)return null;const n=x.a?.delay??(Number.isFinite(x.a?.time)?x.a.time-base-c[1]:null);return Number.isFinite(n)?n:null}
const shapeCache=new WeakMap();function along(points,d){let cum=shapeCache.get(points);if(!cum){cum=[0];for(let i=1;i<points.length;i++)cum.push(cum[i-1]+Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]));shapeCache.set(points,cum)}let lo=0,hi=cum.length-1;d=Math.max(0,Math.min(cum[hi],d));while(hi-lo>1){let m=(lo+hi)>>1;if(cum[m]<=d)lo=m;else hi=m}const a=points[lo],b=points[hi],f=cum[hi]>cum[lo]?(d-cum[lo])/(cum[hi]-cum[lo]):0;return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]}
function routePosition(d,t,j,n){const calls=t[7],s=d.stops[calls[j][0]],points=d.shapes?.[t[10]],dist=t[11];if(!points||points.length<3||!dist||dist.length!==calls.length)return {lat:s[1],lon:s[2],quality:'Poslední plánovaná zastávka (průběh trasy nedostupný)'};let x=dist[j];if(j+1<calls.length&&calls[j+1][1]>calls[j][2]){const f=Math.max(0,Math.min(1,(n-calls[j][2])/(calls[j+1][1]-calls[j][2])));x+=(dist[j+1]-x)*f}const [lat,lon]=along(points,x);return {lat,lon,quality:'Odhad podle JŘ a publikované geometrie trasy (nikoli GPS)'}}

// Twiliner: individually displayed departure dates from booking.twiliner.com (checked 2026-12-17).
// No inferred recurring calendar, GPS, speed, delay or road geometry.
// Intermediate times from onboard.twiliner.com/zrh-ams/en/route-and-destinations-2/
// and onboard.twiliner.com/zrh-bcn/en/route-and-destinations-2/.
// Terminal coordinates: Mapy.com, Czech-Transport.com, StudentAgencyBus.com, Mobilitat Penedes.
const twStops={"zrh":["Zürich Sihlquai",47.3808811,8.5373958],"bern":["Bern Neufeld",46.96345,7.433736],"gir":["Girona Bus Station",41.978738,2.817465],"bcn":["Barcelona Nord",41.39401,2.18225],"bas":["Basel SBB – Meret Oppenheim-Strasse",47.5463,7.58782],"lux":["Luxembourg P&R Bouillon",49.6001625,6.10476922],"bru":["Brussels Nord",50.861057,4.360057],"rot":["Rotterdam Centraal",51.923599,4.466372],"ams":["Amsterdam Sloterdijk",52.3898239,4.83834266]};
const twPatterns={"south":[["zrh",1170,1170],["bern",1260,1275],["gir",1890,1905],["bcn",2025,2025]],"southReturn":[["bcn",1170,1170],["gir",1290,1305],["bern",1920,1935],["zrh",2025,2025]],"north":[["zrh",1290,1290],["bas",1365,1380],["lux",1620,1635],["bru",1815,1830],["rot",1935,1950],["ams",2055,2055]],"northReturn":[["ams",1200,1200],["rot",1275,1290],["bru",1395,1410],["lux",1555,1570],["bas",1845,1860],["zrh",1960,1960]]};
const twTrips=[["2026-12-17","south",false],["2026-12-17","north",false],["2026-12-19","south",true],["2026-12-19","north",true],["2026-12-20","southReturn",true],["2026-12-20","northReturn",true],["2026-12-21","north",true],["2027-03-04","south",true]];
const twActive=new Map();
const twLabel='Twiliner – spací autobusy, ověřené jednotlivé dny';
let twEstimates=new Map(),twGpsLast=0,twGpsBusy=false;
async function twRead(){
  if(twGpsBusy||Date.now()-twGpsLast<120000)return;
  twGpsBusy=true;twGpsLast=Date.now();
  try{
    let data=null;for(const url of ['https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/twiliner-delay.json','./twiliner-delay.json']){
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
    const quality='Poslední plánovaná zastávka dle JŘ, nikoli poloha GPS. Mezilehlé časy dle palubního jízdního řádu; termín z rezervačního systému 17.–18.12.2026. '+(bookable?'Při kontrole byl spoj nabízen.':'Spoj měl zobrazený jízdní řád, rezervace byla nedostupná; skutečný provoz neověřen.');
    result.push({id,lat:p[1],lon:p[2],cat:'sleeperbus',delay:null,next,source:'twiliner-confirmed',quality});
    twActive.set(id,{id,route:['Twiliner',calls[0].stop[0]+' – '+head,'Twiliner','bus'],head,short:'',source:'twiliner-confirmed',cat:'sleeperbus',next,delay:null,estimatedDelay:twEstimate(id,now),prediction:null,interval:false,zone:'Europe/Zurich',quality,stops:calls.map(c=>[c.stop[0],c.a,c.d,''])});
  }
  if(result.length)twRead();
  return result;
}


// Official public RegioJet booking-search snapshot; dated trips only.
// Never infer a daily recurrence or a GPS position from a reservation result.
let bookingData=null,bookingBusy=false,bookingLast=0,calendarKey="",calendarRecords=[];
const bookingActive=new Map();
async function readBooking(){
  if(bookingBusy||Date.now()-bookingLast<300000)return;
  bookingBusy=true;bookingLast=Date.now();
  try{
    for(const url of ['./svycarsko-rezervace.json?v=3','https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/svycarsko-rezervace.json']){
      try{const r=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(8000)});if(!r.ok)continue;const data=await r.json();if(Array.isArray(data.records)){bookingData=data;calendarKey="";break}}catch(e){}
    }
  }finally{bookingBusy=false}
}

const localFmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zurich',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function localParts(ms){return Object.fromEntries(localFmt.formatToParts(new Date(ms)).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]))}
function localEpoch(day,minute){
  const wanted=Date.parse(day+'T00:00:00Z')+minute*60000;let t=wanted;
  for(let i=0;i<4;i++){const p=localParts(t),observed=Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);if(observed===wanted)return new Date(t).toISOString();t+=wanted-observed}
  return new Date(t).toISOString();
}
function scheduledRecords(now){
  const p=localParts(now*1000),base=Date.UTC(p.year,p.month-1,p.day),today=new Date(base).toISOString().slice(0,10);
  if(calendarKey===today)return calendarRecords;
  calendarKey=today;calendarRecords=[];
  for(const s of bookingData?.scheduled||[]){
    for(let d=-2;d<=0;d++){
      const dt=new Date(base+d*86400000),day=dt.toISOString().slice(0,10);
      if(day<s.validFrom||day>s.validTo||!s.days.includes(dt.getUTCDay()))continue;
      const calls=s.stops.map(x=>{const time=localEpoch(day,x.min),lp=localParts(Date.parse(time)),stopDate=new Date(Date.UTC(lp.year,lp.month-1,lp.day)).toISOString().slice(0,10);return {...x,...(x.change_on&&stopDate>=x.change_on?x.changed_to:{}),arrival:time,departure:time}});
      calendarRecords.push({...s,id:s.id+'|'+day,stops:calls});
    }
  }
  return calendarRecords;
}
function bookingRows(now=Date.now()/1000){
  if(!bookingData)readBooking();
  bookingActive.clear();
  const result=[];
  for(const rec of [...(bookingData?.records||[]),...scheduledRecords(now)]){
    if(rec.mode!=='bus'||!Array.isArray(rec.stops)||rec.stops.length<2)continue;
    const calls=rec.stops.map(s=>({...s,a:Date.parse(s.arrival)/1000,d:Date.parse(s.departure)/1000}));
    if(calls.some(s=>!Number.isFinite(s.a)||!Number.isFinite(s.d)))continue;
    const swiss=calls.filter(s=>s.country==='CH'),one=swiss.length===1;
    let j=0;
    if(one){
      // A single published Swiss call is a timetable event, not a moving vehicle.
      if(Math.abs(now-swiss[0].a)>600)continue;
      j=calls.indexOf(swiss[0]);
    }else{
      if(now<calls[0].d||now>calls.at(-1).a+180)continue;
      while(j<calls.length-1&&now>=calls[j+1].a)j++;
    }
    const current=calls[j],next=calls[j+1];
    // The marker is the last published, geographically verified stop.
    // Unknown coordinates or a border crossing never produce fake positions.
    if(!one&&(current.country!=='CH'||(!next&&now>current.a+180)||(next&&next.country!=='CH'&&now>current.d+600)))continue;
    if(!Number.isFinite(current.lat)||!Number.isFinite(current.lon))continue;
    const p=current,title=rec.title||'RegioJet',isRJ=!rec.title;
    if(isRJ&&[...active.values()].some(t=>t.source==='ch-cz-coach'&&/regiojet|student agency/i.test(t.route?.join(' ')||'')&&t.stops.some(c=>Math.abs(c[1]-p.a)<=120&&c[0].toLowerCase().includes(p.city.toLowerCase()))))continue;
    const id=(isRJ?'ch-regiojet-booking|':'ch-coach-public|')+rec.id,head=rec.head||calls[0].city+' – '+calls.at(-1).city,
      cat=nightRun(calls[0].d,calls.at(-1).a)?'nightcoach':'intlcoach',
      nextName=next?next.city+' · '+next.name:p.city+' · '+p.name,
      detailNote=rec.quality||('Rezervační jízdní řád RegioJet, ověřený 18.12.2026. '+(rec.intermediate_from_pattern?'Krajní časy ověřeny pro toto datum, mezilehlé časy převzaty ze shodného ověřeného spojení. ':'')+(rec.bookable?'Spoj byl při kontrole nabízen.':'Jízdní řád zobrazen, stav rezervace nebyl dostupný; provoz nepotvrzen.')),
      quality=detailNote+(one?' Tečka označuje plánovaný '+(next?'odjezd':'příjezd')+' v okolí času zastávky (±10 min), ne přítomnost vozidla.':p.approx?' Tečka přibližně ukazuje oblast poslední plánované zastávky, nikoli přesné nástupiště.':' Tečka je poslední plánovaná švýcarská zastávka s ověřenou polohou.')+' Nejde o GPS; zpoždění neznámé.';
    result.push({id,lat:p.lat,lon:p.lon,cat,delay:null,next:nextName,source:rec.source||'ch-regiojet-booking',title,head,quality});
    bookingActive.set(id,{id,route:[title,head,rec.agency||title,'bus'],head,short:'',source:rec.source||'ch-regiojet-booking',cat,next:nextName,delay:null,prediction:null,interval:false,zone:'Europe/Zurich',quality,stops:calls.map(s=>[s.city+(s.name!==s.city?' · '+s.name:''),s.a,s.d,''])});
  }
  return result;
}

async function live(){if(rtBusy2)return;rtBusy2=true;try{const r=await fetch('https://global.api.flixbus.com/gis/v1/gtfs-rt/flavour/generic/region/eu/agency/bus_train/trip-update',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('HTTP '+r.status);const m=parse(new Uint8Array(await r.arrayBuffer()));rtBySource.set('ch-flix',m);rtStatus=m.size?'aktualizace FlixBus dostupné':'zpoždění dálkových busů: neznámé'}catch(e){rtStatus='zpoždění dálkových busů: neznámé'}finally{rtBusy2=false;tick()}}
let lastFail=0;
async function load(){if(loading||Date.now()-lastFail<60000)return;loading=true;try{const key=hourKey();manifest=await fetchFile('manifest.json','json');if(!manifest.hours?.[key])throw Error('není dostupný aktuální hodinový jízdní řád');let data;const compact=manifest.coachHours?.[key];if(compact){try{data=await fetchFile(compact,'gzip')}catch(e){data=await fetchFile(manifest.hours[key],'gzip')}}else data=await fetchFile(manifest.hours[key],'gzip');datasets=data.split('\n').filter(l=>/^\{"source":"(?:ch-flix|ch-blablabus|ch-cz-coach)"/.test(l)).map(JSON.parse);hour=key;lastFail=0;tick();live()}catch(e){datasets=[];lastFail=Date.now();postMessage({rows:twilinerRows().concat(bookingRows()),status:'Dálkové autobusy: zdroj momentálně nedostupný'});}finally{loading=false}}
const swissHour=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Zurich',hour:'2-digit',hourCycle:'h23'});
function nightRun(begin,end){for(let d=begin;d<=end;d+=3600){const hr=Number(swissHour.format(new Date(d*1000)));if(hr>=22||hr<6)return true}return false}
function tick(){const key=hourKey();if(hour!==key){if(!loading)load();postMessage({rows:twilinerRows().concat(bookingRows()),status:'Dálkové autobusy: načítám'});return}const now=Date.now()/1000,out=[];active.clear();for(const d of datasets){if(!wanted.has(d.source))continue;for(const t of d.trips){const [ri,head,short,k,date,base,interval,calls,cross,zone]=t,r=d.routes[ri];if(!r||!calls?.length)continue;const first=calls[0][2],last=calls.at(-1)[1],u=matchJP(d.source,k,date,base,interval,calls);if(u?.cancel)continue;const local=now-base,initial=Number.isFinite(u?.delay)?u.delay:0;if(local<first+initial-1800||local>last+initial+1800)continue;let j=0;while(j<calls.length-1&&local-initial>=calls[j+1][1])j++;const delay=calcDelay(u,calls,j,base),n=local-(delay??initial);if(n<first||n>last)continue;j=0;while(j<calls.length-1&&n>=calls[j+1][1])j++;const current=d.stops[calls[j][0]],to=d.stops[calls[Math.min(j+1,calls.length-1)][0]];const id=d.source+'|'+k+'|'+base;const kind=r[3]==='rail'?'intlrail':nightRun(base+first,base+last)?'nightcoach':'intlcoach';const pos=routePosition(d,t,j,n),prediction=nextPrediction(u,calls[j+1],base);if(!Number.isFinite(pos.lat)||!Number.isFinite(pos.lon))continue;out.push({id,...pos,cat:kind,delay:delay==null?null:Math.round(delay/60),next:to[0],source:d.source,title:r[0],head:head||r[1]});active.set(id,{id,route:r,head:head||r[1],short,source:d.source,cat:kind,next:to[0],delay,prediction,zone,quality:pos.quality,stops:calls.map(c=>[d.stops[c[0]][4]||d.stops[c[0]][0],base+c[1],base+c[2],d.stops[c[0]][3]])})}}
const tw=twilinerRows(now).map(r=>({...r,title:'Twiliner',head:twActive.get(r.id)?.head}));postMessage({rows:out.concat(tw,bookingRows(now)),status:(datasets.length?'Dálkoví dopravci: jízdní řád':'Dálkové spoje: žádné zdroje v hodině')+' · '+rtStatus+(bookingData?' · Další dopravci: rezervační / úřední JŘ':'')});}
self.onmessage=e=>{const m=e.data;if(m.type==='load')load();if(m.type==='detail'){const t=twActive.get(m.id)||active.get(m.id)||bookingActive.get(m.id);if(t)postMessage({detail:t})}};
readBooking();setInterval(()=>{readBooking();tick()},12000);setInterval(()=>{if(hour===hourKey())live()},300000);load();
