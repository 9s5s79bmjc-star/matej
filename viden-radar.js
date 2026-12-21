/* SPDX-License-Identifier: 0BSD — applies to newly generated radar code only, not timetable records or provider data.
   Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted.
   THE SOFTWARE IS PROVIDED AS IS AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
   Source/contact: https://github.com/9s5s79bmjc-star/matej/issues
   Data licenses remain those of the respective providers. */
'use strict';
const statusEl=document.getElementById('status');
if(!window.L){statusEl.textContent='Mapové podklady se nepodařilo načíst.';throw Error('Leaflet unavailable');}
const map=L.map('map',{zoomControl:false,preferCanvas:true,minZoom:6,maxZoom:20,zoomSnap:1,zoomDelta:1,touchZoom:true,bounceAtZoomLimits:false,doubleClickZoom:true,scrollWheelZoom:true,worldCopyJump:false,zoomAnimation:true,markerZoomAnimation:true,fadeAnimation:false}).setView([48.193,16.445],11);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:20,maxNativeZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · <a href="https://transitous.org/sources/">Transitous (zdroje)</a> · <a href="https://www.wienerlinien.at/de/open-data">Wiener Linien · CC BY 4.0</a> · <a href="https://data.mobilitaetsverbuende.at/">Mobilitätsverbünde Österreich OG</a> · <a href="https://www.idsbk.sk/system/open-data/">IDS BK</a> · <a href="https://data.brno.cz/datasets/379d2e9a7907460c8ca7fda1f3e84328/about">KORDIS JMK · CC BY 4.0</a> · <a href="https://napportal.kozut.hu/en/#/informations/toc/">Volánbusz · CC0</a> · <a href="https://transitous.org/sources/">MÁV / GYSEV</a> · <a href="https://motis.obehy.cz/">CZPTT · CC0</a> · <a href="https://github.com/9s5s79bmjc-star/matej/issues">Kontakt</a>'}).addTo(map);
const selectedRouteLayer=L.layerGroup().addTo(map),vehicleLayer=L.layerGroup().addTo(map),stationLayer=L.layerGroup().addTo(map);
const markers=new Map(), geometries=new Map(), geometryRequests=new Map(), geometryShards=new Map(), tripCache=new Map();
// Never replace map layers while Leaflet is processing a touch gesture.
let mapBusy=false,touching=false,settleTimer=null,moveTimer=null;
function pauseMap(){mapBusy=true;clearTimeout(settleTimer);clearTimeout(moveTimer);}
function resumeMap(){clearTimeout(settleTimer);if(touching)return;settleTimer=setTimeout(()=>{if(touching)return;mapBusy=false;tick();renderLocalStops();clearTimeout(moveTimer);moveTimer=setTimeout(()=>{loadTransit();loadStations();},500);},180);}
function mapIdle(){return new Promise(resolve=>{const check=()=>mapBusy?setTimeout(check,80):resolve();check();});}
const gestureSurface=map.getContainer();
gestureSurface.addEventListener('touchstart',e=>{touching=true;if(e.touches.length>1)pauseMap();},{capture:true,passive:true});
function finishTouch(e){touching=e.touches.length>0;if(!touching&&mapBusy)resumeMap();}
gestureSurface.addEventListener('touchend',finishTouch,{capture:true,passive:true});
gestureSurface.addEventListener('touchcancel',finishTouch,{capture:true,passive:true});
// iOS Safari also emits native gesture events; let Leaflet own the map pinch.
for(const type of ['gesturestart','gesturechange','gestureend'])gestureSurface.addEventListener(type,e=>{if(e.cancelable)e.preventDefault();},{passive:false});
map.on('movestart zoomstart dragstart',pauseMap);
map.on('moveend zoomend dragend',resumeMap);
const API='https://api.transitous.org/api/';
const colors={metro:'#8036bc',tram:'#e65041',bus:'#217ac4',rail:'#147e6b',coach:'#da8c10',flix:'#4cae20',airport:'#4d7b25',ferry:'#357eaa',other:'#667892'};
const labels={metro:'Metro',tram:'Tramvaj',bus:'Autobus',rail:'Vlak',coach:'Dálkový autobus / vlak',flix:'FlixBus',airport:'Letištní spoj',ferry:'Loď',other:'Jiný spoj'};
const airport=/flughafen wien|vienna airport|wien airport|airport vienna|city airport train|(^|\s)CAT($|\s)|\bVA[LB]\s?[1-5]\b/i;
const dateFmt=new Intl.DateTimeFormat('cs-CZ',{timeZone:'Europe/Vienna',hour:'2-digit',minute:'2-digit',day:'numeric',month:'numeric'});
const now=()=>Date.now()/1000;
const ts=s=>typeof s==='number'?s:Date.parse(s)/1000;
const fmt=s=>Number.isFinite(s)?dateFmt.format(new Date(s*1000)):'—';
const valid=p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180;
const pp=p=>[+p.lat,+p.lon];
const n=p=>p?.name||'Neznámá zastávka';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function element(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;}
function link(parent,label,url){const a=element('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';parent.append(a);return a;}
function bookLink(parent,agency,mode){let s=String(agency||'');if(/fudeks/i.test(s))link(parent,'FUDEKS – rezervace','https://fudeks.rs/portfolio/Vienna?lang=en&timetable-id=vienna');else if(/arda.tur/i.test(s))link(parent,'Arda-Tur – rezervace','https://ardatur.bg/en/stations/in/Vienna/');else if(/levitour/i.test(s))link(parent,'LeviTour – rezervace','https://levitour.sk/cestovne-listky/');else if(/flix/i.test(s))link(parent,'FlixBus – prodej', 'https://www.flixbus.cz/');else if(/regiojet|student agency/i.test(s))link(parent,'RegioJet – prodej','https://regiojet.cz/');else if(/slovak lines/i.test(s))link(parent,'Slovak Lines – prodej','https://slovaklines.sk/');else if(/máv|mav|volán|volan|gysev|raaberbahn/i.test(s))link(parent,'MÁV / GYSEV – jízdenky','https://jegy.mav.hu/');else if(/westbahn/i.test(s))link(parent,'WESTbahn – prodej','https://westbahn.at/');else if(/city airport train|\bCAT\b/i.test(s))link(parent,'CAT – prodej','https://www.cityairporttrain.com/');else if(/airport bus|airport lines|\bVAL\b/i.test(s))link(parent,'Vienna Airport Bus – prodej','https://www.viennaairportbus.com/');else if(/wiener linien/i.test(s))link(parent,'WienMobil – informace','https://www.wienerlinien.at/');else if(/rail|suburban|long_distance/i.test(mode)||/öbb|oebb/i.test(s))link(parent,'ÖBB – vyhledat spoj a rezervaci','https://www.oebb.at/');else if(mode==='COACH')link(parent,'VIB – informace a prodej','https://tickets.vib-wien.at/');else link(parent,'VOR – jízdní řády a jízdenky','https://www.vor.at/');}
function kind(mode,name,from,to){if(airport.test([name,from,to].join(' ')))return 'airport';if(/SUBWAY|METRO/.test(mode))return 'metro';if(mode==='TRAM')return 'tram';if(mode==='COACH'||/NIGHT_RAIL|HIGHSPEED|LONG_DISTANCE/.test(mode))return 'coach';if(/RAIL|SUBURBAN/.test(mode))return 'rail';if(/BUS|FLEX/.test(mode))return 'bus';if(mode==='FERRY')return 'ferry';return 'other';}
function distance(a,b){return map.distance(a,b)/1000;}
function makePath(points){if(!points||points.length<2||!points.every(valid))return null;const length=[0];for(let i=1;i<points.length;i++)length.push(length[i-1]+distance(points[i-1],points[i]));return {points,length,total:length.at(-1)};}
function decode(poly,precision=5){let points=[],idx=0,a=0,b=0;function val(){let r=0,shift=0,c;do{if(idx>=poly.length||shift>30)throw Error('bad shape');c=poly.charCodeAt(idx++)-63;if(c<0||c>63)throw Error('bad shape');r|=(c&31)<<shift;shift+=5;}while(c>=32);return r&1?~(r>>>1):r>>>1;}
 try{if(typeof poly!=='string')return null;while(idx<poly.length){a+=val();b+=val();points.push([a/10**precision,b/10**precision]);}return makePath(points);}catch{return null;}}
function point(path,q){let target=q*path.total,lo=0,hi=path.points.length-1;while(hi-lo>1){let m=(hi+lo)>>1;if(path.length[m]<=target)lo=m;else hi=m;}const a=path.points[lo],b=path.points[hi],den=path.length[hi]-path.length[lo],f=den?Math.max(0,Math.min(1,(target-path.length[lo])/den)):0;return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];}
function within(p){return valid(p)&&p[0]>=47.65&&p[0]<=48.9&&p[1]>=15.4&&p[1]<=17.9;}
function boundsQuery(){const b=map.getBounds().pad(.1),s=Math.max(47.65,b.getSouth()),w=Math.max(15.4,b.getWest()),n=Math.min(48.9,b.getNorth()),e=Math.min(17.9,b.getEast());if(s>=n||w>=e)return null;return {min:s.toFixed(5)+','+w.toFixed(5),max:n.toFixed(5)+','+e.toFixed(5)};}
async function request(path,params,versions=['v6','v5','v4']){let last;for(const version of versions){try{let url=API+version+'/'+path+'?'+new URLSearchParams(params);const response=await fetch(url,{signal:AbortSignal.timeout(18000),cache:'no-store',credentials:'omit'});if(response.status===429)throw Error('Limit zdroje');if(!response.ok){if([400,404,405,422].includes(response.status)){last=Error('HTTP '+response.status);continue;}throw Error('HTTP '+response.status);}return await response.json();}catch(e){if(e.message==='Limit zdroje'||e.name==='TimeoutError')throw e;last=e;}}throw last||Error('Zdroj nedostupný');}
let segments=[],extras=[],bookingGroups=new Map(),flixRows=[],flixStops=new Map(),flixState='FlixBus: načítám',flixLoading=false,flixFeed=null,flixRealtime=new Map(),flixRealtimeStamp=0,flixRtLoading=false,flixRtState='zpoždění: čekám',bookingsLoading=false,localStops=new Map(),apiState='načítám',bookingState='načítám',lastFetch=0,loading=false,pending=false,lastStopBox='',stopToken=0;
function normalize(j){const list=Array.isArray(j)?j:j?.trips;if(!Array.isArray(list))throw Error('Neplatná odpověď');const out=[];for(const s of list){if(!s.from||!s.to||!Array.isArray(s.trips)||s.mode==='AIRPLANE')continue;const a=ts(s.departure),b=ts(s.arrival),p=pp(s.from),q=pp(s.to);if(!Number.isFinite(a)||!Number.isFinite(b)||b<a||!valid(p)||!valid(q))continue;let shape=decode(s.polyline);if(!shape||distance(shape.points[0],p)>1||distance(shape.points.at(-1),q)>1)shape=null;const fallback=makePath([p,q]),actual=shape||fallback;if(!actual)continue;for(const t of s.trips){const id=t.tripId||t.trip_id;if(!id)continue;const name=t.displayName||t.routeShortName||t.route_short_name||id.split('_').at(-1);const mode=s.mode||'OTHER',isFlix=/flixbus|flix_bus|(?:^|[_:\/-])flix(?:[_:\/-]|$)/i.test([id,t.agencyName,t.agency,t.displayName].join(' '))&&!/TRAIN|RAIL/.test(mode);const today=viennaDay(0).day;if(today>='2026-09-07'&&today<='2027-10-31'&&/RAIL|SUBURBAN/.test(mode)&&/^CAT(?:\s|$)/i.test(name))continue;const delay=s.realTime===true&&Number.isFinite(ts(s.scheduledArrival))?Math.round((b-ts(s.scheduledArrival))/60):null;out.push({id:'T:'+id,tripId:id,name,mode,kind:isFlix?'flix':kind(mode,name,n(s.from),n(s.to)),agency:isFlix?'FlixBus':undefined,flix:isFlix,from:s.from,to:s.to,start:a,end:b,path:actual,geometry:!!shape,delay,realtime:s.realTime===true,source:'Transitous',speed:b>a?Math.round(actual.total*3600/(b-a)):0});}}
return out;}
async function loadTransit(){if(mapBusy)return;if(loading){pending=true;return;}if(document.hidden)return;let bbox=boundsQuery();if(!bbox){segments=[];apiState='mimo sledovanou oblast';tick();return;}loading=true;try{const start=new Date(Date.now()-60000).toISOString(),end=new Date(Date.now()+180000).toISOString();const j=await request('map/trips',{...bbox,zoom:String(Math.min(18,Math.max(13,Math.round(map.getZoom())))),startTime:start,endTime:end,precision:'5'});await mapIdle();segments=normalize(j);lastFetch=Date.now();apiState='připojeno';tick();}catch(e){apiState='jízdní řády dočasně nedostupné';if(Date.now()-lastFetch>300000)segments=[];tick();}finally{loading=false;if(pending){pending=false;setTimeout(loadTransit,1200);}}}
function getPlace(s){return {name:s[0],lat:s[3]?.[0],lon:s[3]?.[1],track:s[4]};}
function addStop(place,time,agency,name,booking,trip,target=localStops){if(!valid(pp(place))||!within(pp(place)))return;let key=place.name+'|'+pp(place).map(x=>x.toFixed(4)).join(',');if(!target.has(key))target.set(key,{...place,events:[]});target.get(key).events.push({time,agency,name,booking,trip});}
async function loadRJ(path,variable,mode){const r=await fetch(path,{cache:'no-cache'});if(!r.ok)throw Error('RJ data');await mapIdle();const txt=(await r.text()).trim(),prefix='window.'+variable+'=';if(!txt.startsWith(prefix)||!txt.endsWith(';'))throw Error('RJ data envelope');const payload=JSON.parse(txt.slice(prefix.length,-1));const bytes=Uint8Array.from(atob(payload),c=>c.charCodeAt(0));const data=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();const rows=[];for(const t of data.trips||[]){if(!Array.isArray(t.stops)||t.stops.length<2||!t.stops.some(s=>within(s[3])))continue;const shape=Number.isInteger(t.shapeRef)?data.shapes?.[t.shapeRef]:t.shape;const stops=t.stops;for(const d of t.days||[]){const epoch=data.starts[d];if(!Number.isFinite(epoch)||epoch+stops.at(-1)[1]<now()-3600||epoch+stops[0][2]>now()+86400*2)continue;const booking=!!t.reservation||t.source==='reservation';const details=stops.map(s=>({name:s[0],arrival:epoch+s[1],departure:epoch+s[2],track:s[4],point:s[3]}));
const trip={id:'R:'+mode+':'+t.id+':'+d,name:t.name||'RegioJet',agency:'RegioJet',mode,kind:kind(mode,'RegioJet',stops[0][0],stops.at(-1)[0]),booking,source:booking?'Datované nabídky RegioJet':'Jízdní řád RegioJet',details,start:epoch+stops[0][2],end:epoch+stops.at(-1)[1],stops,shape,epoch,partial:t.partial,couchette:t.couchette};rows.push(trip);for(let i=0;i<stops.length-1;i++){const s=stops[i];addStop(getPlace(s),epoch+s[2],'RegioJet',trip.name,booking,trip);}}}return rows;}
// Load Vienna's compact FlixBus snapshot first; retain the full EU source as fallback.
function flixPoint(f,s){const x=f.stops[s?.[1]];return x?[x[1],x[2]]:null;}
function crossesArea(a,b){return valid(a)&&valid(b)&&Math.min(a[0],b[0])<=48.9&&Math.max(a[0],b[0])>=47.65&&Math.min(a[1],b[1])<=17.9&&Math.max(a[1],b[1])>=15.4;}
function relevantFlix(f,ss){return Array.isArray(ss)&&ss.length>=2&&ss.some((s,i)=>within(flixPoint(f,s))||(i>0&&crossesArea(flixPoint(f,ss[i-1]),flixPoint(f,s))));}
async function flixSchedule(url,compact){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),compact?18000:90000);
 try{
  const r=await fetch(url,{cache:'no-cache',signal:controller.signal});
  if(!r.ok)throw Error('FlixBus HTTP '+r.status);
  await mapIdle();const txt=(await r.text()).trim(),pre='window.FLIX_DATA.push(';
  let f;if(compact)f=JSON.parse(txt);else{if(!txt.startsWith(pre)||!txt.endsWith(');'))throw Error('FlixBus data envelope');f=JSON.parse(txt.slice(pre.length,-2));}
  const day=viennaDay(0).day;
  if(f.region!=='eu'||!Array.isArray(f.trips)||!f.trips.length||!f.stops||!f.days||!f.from||!f.through||day<f.from||day>f.through)throw Error('Neaktuální FlixBus GTFS');
  return f;
 }finally{clearTimeout(timer);}
}
function flixFields(bytes){
 let i=0,out={};
 function v(){let n=0,m=1,count=0;while(i<bytes.length&&count++<10){let b=bytes[i++];n+=(b&127)*m;if(!(b&128))return n;m*=128;}throw Error('protobuf varint');}
 while(i<bytes.length){let tag=v(),f=tag>>>3,w=tag&7,val;if(!f)throw Error('protobuf field');
 if(w===0)val=v();else if(w===2){let n=v();if(i+n>bytes.length)throw Error('protobuf length');val=bytes.subarray(i,i+n);i+=n;}
 else if(w===1){i+=8;continue;}else if(w===5){i+=4;continue;}else throw Error('protobuf wire');
 (out[f]??=[]).push(val);}return out;
}
const flixDecoder=new TextDecoder(),flixStr=(x)=>x instanceof Uint8Array?flixDecoder.decode(x):'',flixNum=(x)=>typeof x==='number'?x:undefined;
function flixSigned(bytes){ // protobuf flixSigned int32 may be encoded as sign-extended 10-byte varint; decode low 32 bits precisely.
 let a=bytes, i=0;while(i<a.length){let t=0,k=0,b;do{b=a[i++];t|=(b&127)<<k;k+=7;}while(b&128&&i<a.length);let w=t&7,f=t>>>3;
 if(w===0){let q=0,j=0;do{b=a[i++];if(j<32)q|=(b&127)<<j;j+=7;}while(b&128&&i<a.length);if(f===1)return q;}
 else if(w===2){let n=0,j=0;do{b=a[i++];n|=(b&127)<<j;j+=7;}while(b&128&&i<a.length);i+=n;}else if(w===1)i+=8;else if(w===5)i+=4;else break;
 }return undefined;
}
async function refreshFlixRT(){
 if(flixRtLoading)return;flixRtLoading=true;
 try{
  const resp=await fetch('https://global.api.flixbus.com/gis/v1/gtfs-rt/flavour/generic/region/eu/agency/bus_train/trip-update',{cache:'no-store',signal:AbortSignal.timeout(13000)});
  if(!resp.ok)throw Error('HTTP '+resp.status);
  const feed=flixFields(new Uint8Array(await resp.arrayBuffer())), header=flixFields(feed[1][0]), stamp=Number(header[3]?.[0]||0);
  if(!stamp||Math.abs(Date.now()/1000-stamp)>900)throw Error('stale feed');
  const next=new Map();
  for(const entry of feed[2]||[]){
    try{const entity=flixFields(entry),u=flixFields(entity[3][0]),d=flixFields(u[1][0]);let id=flixStr(d[1]?.[0]),date=flixStr(d[3]?.[0]);if(!id)continue;
     let events=new Map(), relation=flixNum(d[4]?.[0])||0;
     for(const raw of u[2]||[]){const e=flixFields(raw);let seq=flixNum(e[1]?.[0]),sid=flixStr(e[4]?.[0]);if(seq===undefined||!sid)continue;
     let ar=e[2]?.[0],de=e[3]?.[0];let event=(x)=>x?{time:flixNum(flixFields(x)[2]?.[0]),delay:flixSigned(x)}:null;
     if((flixNum(e[5]?.[0])||0)!==0)continue;
     events.set(seq,{id:sid,arr:event(ar),dep:event(de)});
    }
    next.set(id+'|'+date,{events,canceled:relation===3||relation===7,stamp:flixNum(u[4]?.[0])||stamp});
    }catch{}
  }
  flixRealtime=next;flixRealtimeStamp=stamp;flixRtState='zpoždění: aktualizace';rebuildFlix();
 }catch{flixRtState='zpoždění: nedostupná';if(Date.now()/1000-flixRealtimeStamp>900){flixRealtime=new Map();flixRealtimeStamp=0;}rebuildFlix();}finally{flixRtLoading=false;}
}
function flixEventDelay(e,t){if(!e)return null;if(Number.isFinite(e.time)&&e.time>0)return e.time-t;if(Number.isFinite(e.delay))return e.delay;return null;}

function parseFlixSchedule(f){
 const rows=[],stops=new Map(),time=now();
 for(const t of f.trips){
  const [id,line,tz,dk,ss,meta]=t;if(!relevantFlix(f,ss))continue;
  for(const [date,epoch] of f.days[dk]||[]){
   if(!Number.isFinite(epoch)||epoch+ss.at(-1)[2]<time-21600||epoch+ss[0][3]>time+86400*2)continue;
   let u=time-flixRealtimeStamp<900?flixRealtime.get(id+'|'+date):null;
   if(u&&time-u.stamp>900)u=null;if(u?.canceled)continue;
   let prior=0,known=false,previous=-Infinity;
   const details=ss.map(s=>{
    const p=f.stops[s[1]], e=u?.events.get(s[0]);
    const ad=e?.id===s[1]?flixEventDelay(e.arr,epoch+s[2]):null, dd=e?.id===s[1]?flixEventDelay(e.dep,epoch+s[3]):null;
    if(ad!==null){known=true;prior=ad;}
    const arrival=Math.max(previous,epoch+s[2]+prior);
    if(dd!==null){known=true;prior=dd;}
    const departure=Math.max(arrival,epoch+s[3]+prior);previous=departure;
    return {name:p?.[0]||'?',arrival,departure,scheduledArrival:epoch+s[2],scheduledDeparture:epoch+s[3],delay:known?Math.round((arrival-epoch-s[2])/60):null,departureDelay:known?Math.round((departure-epoch-s[3])/60):null,track:p?.[3],point:flixPoint(f,s),geometry:s[4]};
   });
   const booking=!!meta&&meta.kind!=='published schedule'&&!!meta.source;
   const trip={id:'F:'+id+':'+date,name:line||'FlixBus',agency:'FlixBus',mode:'COACH',kind:'flix',booking,source:booking?'Datovaný výpis z prodeje FlixBus':'GTFS FlixBus',sourceUrl:'https://gtfs.gis.flix.tech/gtfs_generic_eu.zip',details,start:details[0].departure,end:details.at(-1).arrival,partial:!!meta,flix:true,realtime:!!u};
   rows.push(trip);
   for(const s of details.slice(0,-1)){if(valid(s.point))addStop({name:s.name,lat:s.point[0],lon:s.point[1],track:s.track},s.departure,'FlixBus',trip.name,booking,trip,stops);}
  }
 }
 return {rows,stops};
}
function rebuildFlix(){if(flixFeed){const {rows,stops}=parseFlixSchedule(flixFeed);flixRows=rows;flixStops=stops;renderLocalStops();}tick();}
async function refreshFlix(){
 if(flixLoading)return;flixLoading=true;
 try{
  let f;for(const [url,compact] of [['./viden-data/flix-eu.json',true],['./flixbus/data-eu.js',false],['https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/flixbus/data-eu.js',false]]){
   try{f=await flixSchedule(url,compact);break;}catch(e){console.warn('FlixBus',url,e);}
  }
  if(!f)throw Error('Žádný platný jízdní řád FlixBus');
  flixFeed=f;flixState='FlixBus: JŘ '+f.through;rebuildFlix();
 }catch(e){flixState='FlixBus: data nedostupná';console.warn(e);tick();}
 finally{flixLoading=false;}
}
function loadSlovak(){
const seconds=s=>{let [h,m,v=0]=s.split(':').map(Number);return h*3600+m*60+v};
const p={B:{n:'Bratislava AS Nivy',p:[48.1467,17.1265]},S:{n:'Bratislava Most SNP',p:[48.1402,17.1045]},A:{n:'Bratislava letiště',p:[48.1704,17.1995]},M:{n:'Flughafen Wien Busterminal',p:[48.119813,16.563365]},V:{n:'Wien Hbf Wiedner Gürtel',p:[48.1858,16.3768]},H:{n:'Bratislava hlavní nádraží',p:[48.1583,17.1068]}};
const trips=new Map(),cal=new Map(),ex=new Map();let seq=0;
function add(route,service,keys,rows){const cols=rows.map(r=>r.split(' '));if(cols.some(r=>r.length!==cols[0].length))throw Error('Slovak Lines: nerovné sloupce');for(let i=0;i<cols[0].length;i++){let st=[],last=-1;for(let j=0;j<keys.length;j++){let v=cols[j][i];if(v==='-')continue;let n=seconds(v);while(n<last)n+=86400;last=n;st.push({s:p[keys[j]],a:n,d:n,q:j})}if(st.length>=2){let id='SL'+(++seq);trips.set(id,{id,route,service,st})}}}
function daily(service,end){cal.set(service,{start_date:'20261205',end_date:end,monday:'1',tuesday:'1',wednesday:'1',thursday:'1',friday:'1',saturday:'1',sunday:'1'});ex.set(service,new Map(['20261224','20261225','20261226','20261231','20270101'].map(x=>[x,'2'])))}
daily('sl806','20271019');daily('sl807','20291031');ex.set('sl31',new Map([['20261231','1']]));
add('102806','sl806','BSAMV',[
'03:00 04:00 06:00 06:30 07:00 08:00 08:30 09:00 09:30 10:00 10:30 11:00 12:30 13:00 13:30 14:00 14:30 15:00 16:00 16:30 17:30 18:00 18:30 20:00 21:00 22:00',
'03:08 04:08 06:08 - 07:08 08:08 - 09:08 - 10:08 - 11:08 - 13:08 - 14:08 - 15:08 16:08 - - 18:08 - 20:08 - -',
'- - - 06:45 - - 08:45 - 09:45 - 10:45 - 12:45 - 13:45 - 14:45 - - 16:45 17:45 - 18:45 - 21:15 22:15',
'03:50 05:00 07:00 - 08:00 09:00 - 10:00 - 11:00 - 12:00 - 14:00 - 15:00 - 16:00 17:00 - - 19:00 - 21:00 - 23:05',
'04:20 05:25 - 07:55 - 09:25 09:55 10:25 10:55 11:25 11:55 - 13:55 - 14:55 - 15:55 16:25 17:25 17:55 18:55 19:25 19:55 21:25 22:25 23:25']);
add('102806','sl806','VMSAB',[
'04:25 05:30 08:15 09:50 10:15 10:50 11:15 11:50 12:15 14:15 15:15 16:15 16:50 17:50 18:15 19:15 19:50 20:50 22:20 22:45 23:45',
'- - - 10:30 - 11:30 - 12:30 - - - - 17:30 18:30 - - 20:30 21:30 22:50 23:25 24:15',
'- - - 11:20 - 12:20 - 13:20 - - - - 18:20 19:20 - - 21:20 22:20 23:40 24:10 25:00',
'05:35 06:40 09:25 - 11:25 - 12:25 - 13:25 15:25 16:25 17:25 - - 19:25 20:25 - - - - -',
'05:50 06:55 09:40 11:25 11:40 12:25 12:40 13:25 13:40 15:40 16:40 17:40 18:25 19:25 19:40 20:40 21:25 22:25 23:45 24:15 25:05']);
add('102807','sl807','MHB',['09:50 11:50 12:15 13:20 15:50 17:05 19:55','10:40 12:40 13:05 14:10 16:40 17:55 20:45','10:50 12:50 13:15 14:20 16:50 18:05 20:55']);
add('102807','sl807','BHM',['08:30 10:15 12:05 14:30 15:40 18:25','08:45 10:30 12:20 14:45 15:55 18:40','09:35 11:20 13:10 15:35 16:45 19:30']);
add('102807','sl31','MHB',['13:20','14:10','14:20']);add('102807','sl31','BHM',['12:05','12:20','13:10']);
add('102806','sl31','BSAMV',['04:00 06:00 08:00 10:00 12:30 14:00 14:30 16:00 18:00','04:08 06:08 08:08 10:08 - 14:08 - 16:08 18:08','- - - - 12:45 - 14:45 - -','05:00 07:00 09:00 11:00 - 15:00 - 17:00 19:00','05:25 - 09:25 11:25 13:55 - 15:55 17:25 19:25']);
add('102806','sl31','VMSAB',['05:30 09:50 11:50 14:15 16:15 17:50 19:50','- 10:30 12:30 - - 18:30 20:30','- 11:20 13:20 - - 19:20 21:20','06:40 - - 15:25 17:25 - -','06:55 11:25 13:25 15:40 17:40 19:25 21:25']);
const out=[],parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Vienna',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));const noon=Date.UTC(+parts.year,+parts.month-1,+parts.day,12);for(let offset=-1;offset<=2;offset++){const date=new Date(noon+offset*86400000),day=date.toISOString().slice(0,10).replace(/-/g,''),tz=new Intl.DateTimeFormat('en',{timeZone:'Europe/Vienna',timeZoneName:'shortOffset'}).formatToParts(date).find(p=>p.type==='timeZoneName').value,h=Number(tz.replace('GMT',''))||0,epoch=(date.getTime()-43200000-h*3600000)/1000;for(const t of trips.values()){const c=cal.get(t.service),exception=ex.get(t.service)?.get(day);if(exception==='2'||(exception!=='1'&&(!c||day<c.start_date||day>c.end_date)))continue;const details=t.st.map(x=>({name:x.s.n,point:x.s.p,arrival:epoch+x.a,departure:epoch+x.d}));const trip={id:'SL:'+t.id+':'+day,name:t.route,agency:'Slovak Lines',mode:'COACH',kind:'airport',source:'Zveřejněný jízdní řád Slovak Lines (převzato z existujícího radaru)',booking:false,start:details[0].departure,end:details.at(-1).arrival,details};out.push(trip);for(const p of details.slice(0,-1))addStop({name:p.name,lat:p.point[0],lon:p.point[1]},p.departure,trip.agency,trip.name,false,trip);}}return out;}


function viennaDay(offset){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Vienna',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));const noon=new Date(Date.UTC(+parts.year,+parts.month-1,+parts.day+offset,12)),day=noon.toISOString().slice(0,10),tz=new Intl.DateTimeFormat('en',{timeZone:'Europe/Vienna',timeZoneName:'shortOffset'}).formatToParts(noon).find(p=>p.type==='timeZoneName').value,h=Number(tz.replace('GMT',''))||0;return {day,epoch:(noon.getTime()-43200000-h*3600000)/1000};}
// All five current VAB services: departure tables dated 5 September 2026.
// Source: https://www.viennaairportbus.com/en/informationen/unser-streckennetz/
// CAT is a replacement coach service from 7 Sep 2026 to 31 Oct 2027, NOT a train.
// Source: https://www.cityairporttrain.com/en/info-service/timetable
function loadAirport(){
 const ap=[48.119813,16.563365],st={
  A7:['Flughafen Wien Busterminal',ap,'7'],A8:['Flughafen Wien Busterminal',ap,'8'],A9:['Flughafen Wien Busterminal',ap,'9'],
  CAT:['Flughafen Wien Terminal 3 / Busbahnhof',ap,'0'],
  W:['Wien Westbahnhof (Europaplatz)',[48.196784,16.33825],''],
  H:['Wien Hbf Süd (Am Hauptbahnhof)',[48.1858,16.3768],'R'],
  M:['Wien Morzinplatz / Schwedenplatz',[48.21243,16.37461],''],
  D:['Wien Siebeckstraße (Donauzentrum)',[48.24222,16.43433],''],
  K:['Wien Kagraner Brücke',[48.23915,16.43073],''],
  J:['Wien Julius-Payer-Gasse',[48.236,16.423],''],
  V:['Wien Kaisermühlen VIC',[48.2329,16.4165],''],
  R:['Wien Krieau',[48.2147,16.4137],''],
  S:['Wien Stadion',[48.2109,16.4200],''],
  U:['Wien Donaumarina',[48.2065,16.4317],''],
  P:['Wien Praterstern (Ostseite)',[48.2187,16.3927],''],
  C:['Wien Karlsplatz (Bösendorferstraße)',[48.2005,16.3695],''],
  L:['Wien Mitte / Landstraße (Marxergasse 1b)',[48.206389,16.384722],'']
 };
 const span=(a,b,step)=>Array.from({length:Math.max(0,Math.floor((b-a)/step)+1)},(_,i)=>a+i*step);
 const specs=[];
 const add=(line,keys,starts,offsets,agency='Vienna Airport Bus')=>specs.push({line,keys,starts,offsets,agency});
 add('VAB 1',['W','H','A7'],span(180,1380,30),[0,15,40]);
 add('VAB 1',['A7','H','W'],span(270,1500,30),[0,25,40]);
 add('VAB 2',['M','A8'],span(180,1380,30),[0,20]);
 add('VAB 2',['A8','M'],span(285,1485,30),[0,22]);
 add('VAB 3',['D','K','J','V','R','S','U','A9'],span(298,1198,60),[0,3,7,12,19,22,25,42]);
 add('VAB 3',['A9','U','S','R','V','J','D'],[360],[0,17,20,23,30,33,39]);
 add('VAB 3',['A9','U','S','R','V','J','D'],[...span(420,1200,60),1290,1380],[0,17,20,23,30,33,42]);
 add('VAB 4',['C','A8'],span(189,1359,30),[0,26]);
 add('VAB 4',['A8','C'],span(270,1500,30),[0,26]);
 add('VAB 5',['P','A9'],[...span(183,1293,30),1353],[0,28]);
 add('VAB 5',['A9','P'],[...span(282,1272,30),1332,1392,1452,1512],[0,28]);
 const catOut=[330,345],catBack=[370,385,400,415];
 for(let h=6;h<=23;h++)for(const m of h===6||h>=19?[0,15,30,45]:[0,12,24,36,48])if(h<23||m<=15)catOut.push(h*60+m);
 for(let h=7;h<=23;h++){const mins=h===7||h===8||h===17||h===18?[7,19,31,43,55]:h===9?[13,25,37,49]:h===16?[1,7,19,31,43,55]:h<16?[1,13,25,37,49]:[7,22,37,52];for(const m of mins)if(h<23||m<=37)catBack.push(h*60+m);}
 add('CAT BUS',['L','CAT'],catOut,[0,21],'City Airport Train (náhradní autobus)');
 add('CAT BUS',['CAT','L'],catBack,[0,21],'City Airport Train (náhradní autobus)');
 const out=[];for(let off=-1;off<=2;off++){const {day,epoch}=viennaDay(off);for(const spec of specs){const cat=spec.line==='CAT BUS';if(day<(cat?'2026-09-07':'2026-09-05')||(cat&&day>'2027-10-31'))continue;for(const departure of spec.starts){
   const details=spec.keys.map((key,i)=>{const a=st[key],time=epoch+(departure+spec.offsets[i])*60;return {name:a[0],point:a[1],track:a[2],arrival:time,departure:time};});
   if(details.at(-1).arrival<now()-3600||details[0].departure>now()+86400*2)continue;
   const sourceUrl=cat?'https://www.cityairporttrain.com/en/info-service/timetable':'https://www.viennaairportbus.com/en/informationen/unser-streckennetz/';
   const t={id:'AIR:'+day+':'+spec.line+':'+spec.keys.join('-')+':'+departure,name:spec.line,agency:spec.agency,mode:'BUS',kind:'airport',source:'Oficiální zveřejněný jízdní řád',sourceUrl,bookable:true,booking:false,approxStops:true,details,start:details[0].departure,end:details.at(-1).arrival};
   out.push(t);for(let i=0;i<details.length-1;i++){const p=details[i];addStop({name:p.name,lat:p.point[0],lon:p.point[1],track:p.track},p.departure,t.agency,t.name,false,t);}
 }}}
 return out;
}



// LeviTour published route 707803. Stop coordinates are approximate.
// Exact timetable and calendar from the operator's published 22 Dec 2026 PDF.
// Passenger stops only: border checkpoints are excluded.
function loadLeviTour(){
 const stops=[
 ['Prešov žel. st.',[48.9815,21.2524]],['Košice AS',[48.7221,21.2687]],['Rožňava AS',[48.659,20.533]],['Plešivec aut. st.',[48.548,20.404]],
 ['Tornaľa aut. st.',[48.421,20.33]],['Rimavská Sobota AS',[48.384,20.024]],['Lučenec AS',[48.332,19.662]],['Detva aut. st.',[48.554,19.42]],
 ['Zvolen AS',[48.572,19.117]],['Žiar nad Hronom aut. st.',[48.592,18.853]],['Zlaté Moravce AS',[48.38,18.397]],['Nitra AS',[48.3038,18.0804]],
 ['Trnava AS',[48.3677,17.5822]],['Bratislava Letisko',[48.1704,17.1995]],['Bratislava AS Nivy',[48.1467,17.1265]],['Flughafen Wien Busterminal',[48.119813,16.563365]],['Wien VIB Erdberg',[48.1902,16.4139]]];
 const tables=[
  {id:1,times:'09:10 09:45 10:55 11:15 11:35 12:05 12:45 13:13 13:40 14:05 - 15:30 16:15 16:55 17:15 18:15 18:50',rev:false,holidayEnd:'2027-01-02'},
  {id:3,times:'21:00 21:35 22:45 23:05 23:25 23:55 00:30 01:00 01:25 01:55 - 03:20 04:05 04:45 04:55 06:00 06:30',rev:false,holidayEnd:'2027-01-16'},
  {id:2,times:'21:30 22:00 23:00 23:20 23:59 00:40 01:10 02:00 02:25 02:50 03:15 03:45 04:10 04:25 04:50 05:50 06:20',rev:true,holidayEnd:'2027-01-02'},
  {id:4,times:'08:45 09:15 10:30 10:45 11:25 12:10 12:40 13:30 13:55 14:20 14:55 15:25 15:50 16:05 16:35 17:50 18:20',rev:true,holidayEnd:'2027-01-16'}
 ];
 const out=[];for(let off=-1;off<=2;off++){
  const {day,epoch}=viennaDay(off);if(day<'2026-03-15'||day>'2027-11-16')continue;
  for(const row of tables){
   if(day>='2026-12-23'&&day<=row.holidayEnd)continue;
   // Old timetable is superseded on 22 Dec. Published near-Vienna times are unchanged;
   // one overnight stop differs (Trnava 23:30, not 23:59).
   const times=(day<'2026-12-22'&&row.id===2?row.times.replace('23:59','23:30'):row.times).split(' ');
   const route=row.rev?[...stops].reverse():stops;let last=-1,details=[];
   for(let i=0;i<times.length;i++){if(times[i]==='-')continue;const [h,m]=times[i].split(':').map(Number);let v=(h*60+m)*60;while(v<last)v+=86400;last=v;const p=route[i];details.push({name:p[0],point:p[1],arrival:epoch+v,departure:epoch+v});}
   if(details.at(-1).arrival<now()-3600||details[0].departure>now()+86400*2)continue;
   const sourceUrl=day<'2026-12-22'?'https://levitour.sk/wp-content/uploads/2026/03/707803-schvaleny-15.3.2026.pdf':'https://d3ab1fd6.delivery.rocketcdn.me/wp-content/uploads/2024/01/LeviTour-707803-Presov-Vieden-22-12-2026.pdf';
   const t={id:'LT:'+day+':'+row.id,name:'707803 · '+(row.rev?'Prešov':'Wien'),agency:'LeviTour',mode:'COACH',kind:'airport',source:'Oficiální jízdní řád LeviTour',sourceUrl,bookable:true,booking:false,approxStops:true,details,start:details[0].departure,end:details.at(-1).arrival};
   out.push(t);for(const p of details.slice(0,-1)){addStop({name:p.name,lat:p.point[0],lon:p.point[1]},p.departure,t.agency,t.name,false,t);}
  }
 }
 return out;
}


// Additional international coach services from operator timetables and dated booking offers.
const VIB_POINT=[48.1902,16.4139];
function addCoachTrip(list,day,agency,line,stops,sourceUrl,options={}){
 const {epoch}=day;let prev=-1;const details=stops.map(([name,point,minute,track])=>{let v=minute*60;while(v<prev)v+=86400;prev=v;return {name,point,arrival:epoch+v,departure:epoch+v,track:track||''};});
 if(details.length<2||details.at(-1).arrival<now()-3600||details[0].departure>now()+172800)return;
 const t={id:'INT:'+agency+':'+day.day+':'+line,name:line,agency,mode:'COACH',kind:'coach',source:options.booking?'Datovaná nabídka z prodeje':'Oficiální jízdní řád dopravce',sourceUrl,bookable:true,booking:!!options.booking,approxStops:true,partial:true,details,start:details[0].departure,end:details.at(-1).arrival};
 list.push(t);for(const p of details.slice(0,-1)){if(valid(p.point))addStop({name:p.name,lat:p.point[0],lon:p.point[1],track:p.track},p.departure,t.agency,t.name,t.booking,t);}
}
function loadFudeks(){
 const a=[];const via='https://fudeks.rs/portfolio/Vienna?lang=en&timetable-id=vienna';
 const V=(m)=>['Wien VIB Erdberg',VIB_POINT,m,'7'],P=(m)=>['Pančevo AS',[44.874,20.646],m,''],B=(m)=>['Beograd BAS / Novi Beograd',[44.813,20.414],m,''];
 for(let off=-1;off<=2;off++){
   const day=viennaDay(off),dow=new Date(day.day+'T12:00:00Z').getUTCDay();
   if(dow!==0){addCoachTrip(a,day,'FUDEKS','Pančevo–Wien denní',[P(420),B(480),V(1005)],via);addCoachTrip(a,day,'FUDEKS','Wien–Pančevo denní',[V(540),B(1050),P(1080)],via);}
   addCoachTrip(a,day,'FUDEKS','Pančevo–Wien noční',[P(1200),B(1260),V(1785)],via);
   addCoachTrip(a,day,'FUDEKS','Wien–Pančevo noční',[V(1200),B(1740),P(1770)],via);
 }
 return a;
}
async function loadArda(){
 let rows=[];try{const r=await fetch('./viden-data/arda-booking.json',{cache:'no-cache'});if(r.ok)rows=await r.json();}catch{}
 if(!Array.isArray(rows))return [];
 const out=[];for(let off=-1;off<=2;off++){
  const day=viennaDay(off);
  for(const t of rows){if(t.date!==day.day||t.origin!=='Vienna'||t.destination!=='Sofia'||typeof t.departure!=='string'||typeof t.arrival!=='string'||typeof t.source!=='string'||!t.source.startsWith('https://cdn.ardatur.bg/search/143/1/'))continue;
   const minute=v=>{let [h,m]=v.split(':').map(Number);return h*60+m;};let start=minute(t.departure),end=minute(t.arrival)+1440*(Number(t.arrivalDay)||0)-60; // Sofia local clock is one hour ahead.
   if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end)continue;
   addCoachTrip(out,day,'Arda-Tur','7305 · Sofia',[['Wien VIB Erdberg',VIB_POINT,start,'D'],['Sofia Serdika', [42.7106,23.3209],end,'']],t.source,{booking:true});
  }
 }
 return out;
}

let officialState='záložní GTFS: čeká na data';
async function fetchSnapshot(key){
 const r=await fetch('./viden-data/'+key+'.json.gz',{cache:'default'});
 if(!r.ok)throw Error('GTFS '+r.status);const bytes=new Uint8Array(await r.arrayBuffer());
 const plain=bytes[0]===31&&bytes[1]===139?await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json():JSON.parse(new TextDecoder().decode(bytes));
 if(!Array.isArray(plain.trips)||!Array.isArray(plain.starts)||!Array.isArray(plain.stops)||!plain.dates?.includes(viennaDay(0).day.replace(/-/g,'')))throw Error('Neaktuální záložní GTFS');
 return plain;
}
function officialTrips(data){
 const rows=[],time=now(),min=time-3600,max=time+7200,stamp=viennaDay(0).day;
 for(const trip of data.trips){
  const [id,name,agency,mode,days,shape,st,freq,head]=trip;
  if(!Array.isArray(st)||st.length<2||!Array.isArray(days)||mode==='AIRPLANE')continue;
  if(stamp>='2026-09-07'&&stamp<='2027-10-31'&&/RAIL|SUBURBAN/.test(mode)&&/^CAT(?:\s|$)/i.test(name))continue;
  let offsets=[{shift:0,frequency:false}];
  if(freq?.length){offsets=[];for(const [a,b,h,exact] of freq){if(h<=0)continue;for(let start=a;start<b;start+=h)offsets.push({shift:start-st[0][2],frequency:!exact});}}
  for(const d of days){const epoch=data.starts[d];if(!Number.isFinite(epoch))continue;
   for(const {shift,frequency} of offsets){
    const fromTime=epoch+shift+st[0][2],toTime=epoch+shift+st.at(-1)[1];
    if(toTime<min||fromTime>max)continue;
    const details=st.map(a=>{const p=data.stops[a[0]];return {name:p?.[0]||'?',point:p?[p[1],p[2]]:null,track:p?.[3],arrival:epoch+shift+a[1],departure:epoch+shift+a[2]};});
    if(!details.some(a=>within(a.point)))continue;
    const t={id:'GTFS:'+data.key+':'+id+':'+d+':'+shift,name,agency,mode,kind:kind(mode,name,details[0].name,details.at(-1).name),official:true,officialKey:data.key,source:data.source,sourceUrl:data.key==='wienerlinien'?'https://www.wienerlinien.at/de/open-data':data.key.startsWith('idsbk')?'https://www.idsbk.sk/system/open-data/':data.key==='idsjmk'?'https://www.idsjmk.cz/':data.key==='czptt'?'https://motis.obehy.cz/':'https://data.mobilitaetsverbuende.at/',details,start:fromTime,end:toTime,stops:st.map(a=>[null,null,null,null,null,a[3]]),shape:data.shapes?.[shape],frequency,head};
    rows.push(t);
    for(const p of details.slice(0,-1)){if(valid(p.point)&&p.departure>=time-60&&p.departure<=max)addStop({name:p.name,lat:p.point[0],lon:p.point[1],track:p.track},p.departure,agency,name,false,t);}
   }
  }
 }
 return rows;
}
async function loadOfficialFallback(){
 const rs=await Promise.allSettled(['vor','rail','wienerlinien','idsbk-city','idsbk-region','idsjmk','czptt','hu-mav','hu-gysev','hu-bus','hu-regional','hu-gyor','hu-sopron','hu-moson'].map(fetchSnapshot));const valid=rs.flatMap(r=>r.status==='fulfilled'?[r.value]:[]);let rows=[];
 const east=valid.find(a=>a.key==='vor'),local=valid.find(a=>a.key==='wienerlinien'),rail=valid.find(a=>a.key==='rail');
 if(east)rows.push(...officialTrips(east));
 if(local){const eastNames=new Set(east?.trips.map(t=>t[1]+'|'+t[3])||[]);let supplementary=local;if(east)supplementary={...local,trips:local.trips.filter(t=>!eastNames.has(t[1]+'|'+t[3]))};rows.push(...officialTrips(supplementary));}
 if(rail)rows.push(...officialTrips(rail));for(const d of valid.filter(d=>!['vor','rail','wienerlinien'].includes(d.key)&&!(valid.some(x=>x.key==='hu-bus')&&['hu-regional','hu-gyor','hu-sopron','hu-moson'].includes(d.key))))rows.push(...officialTrips(d));
 officialState=valid.length?'záložní GTFS '+valid.map(d=>({vor:'VOR',rail:'železnice',wienerlinien:'Wiener Linien','idsbk-city':'Bratislava MHD','idsbk-region':'IDS BK','idsjmk':'IDS JMK','czptt':'České vlaky'}[d.key])).join(', '):'záložní GTFS zatím nedostupná';
 return rows;
}
// Static timetable decompression and JSON conversion can take seconds on iOS.
async function loadOfficial(onPartial){
 if(typeof Worker==='undefined'){await mapIdle();return loadOfficialFallback();}
 return new Promise((resolve,reject)=>{
  let w;try{w=new Worker('./viden-official-worker.js?v=1');}catch(e){mapIdle().then(loadOfficialFallback).then(resolve,reject);return;}
  const rows=[],keys=[];let queue=Promise.resolve(),finished=false;
  const fail=e=>{if(finished)return;finished=true;w.terminate();console.warn('GTFS worker',e);if(rows.length){resolve(rows);}else{mapIdle().then(loadOfficialFallback).then(resolve,reject);}};
  w.onerror=fail;
  w.onmessage=e=>{
   const msg=e.data;
   queue=queue.then(async()=>{
    if(finished)return;
    if(msg.done){finished=true;w.terminate();officialState=keys.length?'záložní GTFS '+keys.map(k=>({vor:'VOR',rail:'železnice',wienerlinien:'Wiener Linien','idsbk-city':'Bratislava MHD','idsbk-region':'IDS BK','idsjmk':'IDS JMK','czptt':'České vlaky'}[k]||k)).join(', '):'záložní GTFS zatím nedostupná';resolve(rows);return;}
    if(!Array.isArray(msg.rows))return;
    keys.push(msg.key);
    const time=now(),max=time+7200;
    for(let i=0;i<msg.rows.length;i++){
     if(i%150===0){await new Promise(r=>setTimeout(r,0));await mapIdle();}
     const t=msg.rows[i];rows.push(t);
     for(const p of t.details.slice(0,-1)){if(valid(p.point)&&p.departure>=time-60&&p.departure<=max)addStop({name:p.name,lat:p.point[0],lon:p.point[1],track:p.track},p.departure,t.agency,t.name,false,t);}
    }
    if(onPartial){await mapIdle();onPartial(rows);}
   }).catch(fail);
  };
  w.postMessage({start:true});
 });
}
function normalizeLine(v){return String(v||'').replace(/\s/g,'').replace(/^VAL/i,'VAB').replace(/^CATBUS$/i,'CAT').toUpperCase();}
function sameStop(a,b){const x=String(a||'').toLowerCase().replace(/wien[ ,]+/,'').replace(/\W/g,''),y=String(b||'').toLowerCase().replace(/wien[ ,]+/,'').replace(/\W/g,'');return x.length>3&&(x===y||x.includes(y)&&y.length>4||y.includes(x)&&x.length>4);}
function specificLabel(t){if(t.mode==='NIGHT_RAIL')return 'Noční vlak';if(t.mode==='COACH')return 'Dálkový autobus';if(t.mode==='LONG_DISTANCE'||t.mode==='HIGHSPEED_RAIL')return 'Dálkový vlak';if(t.mode==='SUBURBAN')return 'S-Bahn';return labels[t.kind]||'Spoj';}


// Official VIB timetables (published 2027 timetable collection).
// Uncertain schedule columns are deliberately excluded from moving dots.
function loadVibTimetables(){
 const out=[],directory=window.VIB_DIRECTORY||[],tables=window.VIB_TIMETABLES||[];
 for(let off=-2;off<=2;off++){
  const day=viennaDay(off);if(day.day<'2026-12-21'||day.day>'2027-12-31')continue;
  const dow=String(new Date(day.day+'T12:00:00Z').getUTCDay()||7);
  for(const r of tables){
   if(!r.days.includes(dow))continue;
   const source=directory.find(d=>d.id===r.id)?.url;
   if(!source)continue;
   const first=r.stops[0],last=r.stops.at(-1);
   const name=r.id+' · '+first[0]+' → '+last[0]+' ('+String(Math.floor(first[2]/60)).padStart(2,'0')+':'+String(first[2]%60).padStart(2,'0')+')';
   addCoachTrip(out,day,r.agency,name,r.stops,source);
  }
 }
 return out;
}

async function loadBookings(){
 refreshFlix();if(bookingsLoading)return;bookingsLoading=true;
 try{
  localStops=new Map();const terminal={name:'Wien VIB Erdberg',lat:48.1902,lon:16.4139,events:[]};localStops.set(terminal.name+'|'+pp(terminal).map(x=>x.toFixed(4)).join(','),terminal);
  const base=loadSlovak().concat(loadAirport(),loadLeviTour(),loadFudeks(),loadVibTimetables());
  const done=new Map();
  function publish(){
   const supplemental=[...bookingGroups.values()].flat();
   const merged=supplemental.filter(t=>{
    if(!t.booking||t.agency!=='Arda-Tur')return true;
    const dep=t.details[0],match=base.find(s=>s.agency==='Arda-Tur'&&s.details.some((d,i)=>d.name===dep.name&&i<s.details.length-1&&Math.abs(d.departure-dep.departure)<120));
    if(!match)return true;match.booking=true;match.bookingSourceUrl=t.sourceUrl;match.bookingArrival=t.details.at(-1).arrival;return false;
   });
   extras=merged.concat(base);
   bookingState=done.size<4?'další autobusové a vlakové zdroje: načítám':done.get('rjbus')&&done.get('rjrail')?'RegioJet: JŘ + dostupné nabídky':'RegioJet: data částečná / nedostupná';
   renderLocalStops();tick();
  }
  publish();
  const jobs=[['rjbus',()=>loadRJ('./regiojet-bus/data.js','RJ_DATA_GZ','COACH')],['rjrail',()=>loadRJ('./regiojet-rail/data.js','RJ_RAIL_DATA_GZ','LONG_DISTANCE')],['official',()=>loadOfficial(rows=>{bookingGroups.set('official',rows);publish();})],['arda',loadArda]];
  await Promise.allSettled(jobs.map(async ([key,load])=>{try{bookingGroups.set(key,await load());done.set(key,true);}catch(e){done.set(key,false);console.warn(key,e);}publish();}));
 }finally{bookingsLoading=false;}
}
function ensureFlixPath(id){
 if(typeof id!=='string'||!/^[a-f0-9]{16}$/.test(id))return Promise.resolve(null);
 if(geometries.has(id))return Promise.resolve(geometries.get(id));
 if(geometryRequests.has(id))return geometryRequests.get(id);
 const shard=id.slice(0,2);
 if(!geometryShards.has(shard)){
  const request=fetch('./flixbus/data-geometry-eu-'+shard+'.js',{cache:'force-cache',signal:AbortSignal.timeout(15000)}).then(r=>{if(!r.ok)throw Error('FlixBus geometry');return r.json();}).catch(()=>{geometryShards.delete(shard);return null;});
  geometryShards.set(shard,request);
 }
 const pending=geometryShards.get(shard).then(j=>{const path=j?.[id]?decode(j[id]):null;geometries.set(id,path);return path;}).finally(()=>geometryRequests.delete(id));
 geometryRequests.set(id,pending);return pending;
}
function routeForFlix(id){if(geometries.has(id))return geometries.get(id);ensureFlixPath(id).catch(()=>{});return null;}
function shapeAt(shape,d){if(!Array.isArray(shape)||shape.length<2||!Number.isFinite(d)||!Number.isFinite(shape[0][2])||d<shape[0][2]||d>shape.at(-1)[2])return null;let lo=0,hi=shape.length-1;while(hi-lo>1){let m=(lo+hi)>>1;if(shape[m][2]<=d)lo=m;else hi=m;}const a=shape[lo],b=shape[hi],f=(d-a[2])/Math.max(.00001,b[2]-a[2]);const p=[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];return valid(p)?p:null;}
function extraPosition(t,time){if(time<t.start||time>t.end)return null;for(let i=0;i<t.details.length;i++){const a=t.details[i],b=t.details[i+1];if(valid(a.point)&&time>=a.arrival&&time<=a.departure)return {p:a.point,speed:0,geometry:true,next:b||a};if(!b||time<a.departure||time>b.arrival||!valid(a.point)||!valid(b.point))continue;const dur=b.arrival-a.departure,q=dur>0?(time-a.departure)/dur:1;let p=null,path=null;const rough=[a.point[0]+(b.point[0]-a.point[0])*q,a.point[1]+(b.point[1]-a.point[1])*q];if(!within(rough)&&!t.shape&&!(t.flix&&crossesArea(a.point,b.point)))return null;if(t.flix&&crossesArea(a.point,b.point))path=routeForFlix(b.geometry);if(path)p=point(path,q);if(t.shape&&Number.isFinite(t.stops[i][5])&&Number.isFinite(t.stops[i+1][5]))p=shapeAt(t.shape,t.stops[i][5]+q*(t.stops[i+1][5]-t.stops[i][5]));let geometry=!!p;p=p||[a.point[0]+(b.point[0]-a.point[0])*q,a.point[1]+(b.point[1]-a.point[1])*q];return {p,geometry,speed:dur>0?Math.round((path?.total||distance(a.point,b.point))*3600/dur):0,next:b};}return null;}
function addRow(parent,name,time,sub){const row=element('div',undefined,'row'),left=element('div',name);if(sub)left.append(element('div',sub,'muted'));row.append(left,element('time',time));parent.append(row);}
function buildExtra(t,pos){const root=element('div');root.append(element('h2',t.agency+' '+t.name),element('p',specificLabel(t),'muted'),element('p',t.details[0].name+' → '+t.details.at(-1).name),element('p','Další: '+pos.next.name+' · '+fmt(pos.next.arrival)),element('p','Odhad '+pos.speed+' km/h · zpoždění '+(pos.next?.delay==null?'neznámé':(pos.next.delay>0?'+':'')+pos.next.delay+' min (odhad dle aktualizovaných časů)')),element('p',pos.geometry?'Odhad po trase / v zastávce, nikoli GPS':'Odhad přímo mezi zastávkami, nikoli GPS','muted'));
root.append(element('p',t.booking?'Spoj doložený datovaným výpisem z prodeje; aktuální volná místa nejsou ověřena.':'Zdroj: '+t.source,'muted'));if(t.frequency)root.append(element('p','Poloha i odjezd pouze jako odhad dle intervalu linky.','muted'));if(t.bookable)root.append(element('p','Jízdenky k prodeji u dopravce; volná místa tohoto odjezdu nejsou potvrzena.','muted'));if(t.approxStops)root.append(element('p','Orientační souřadnice zastávek; přesná GPS vozidla není k dispozici.','muted'));if(t.couchette)root.append(element('p','Lehátkový spoj podle rezervačních údajů.'));const rs=element('div',undefined,'rows');for(const s of t.details)addRow(rs,s.name,fmt(s.arrival)+(s.departure!==s.arrival?' → '+fmt(s.departure):''),[s.track?'Nástupiště / stanoviště '+s.track:'',s.delay!=null?'Odhad zpoždění '+(s.delay>0?'+':'')+s.delay+' min':''].filter(Boolean).join(' · '));root.append(rs);if(t.partial)root.append(element('p','Výpis může obsahovat pouze část zastávek.','muted'));const p=element('p');bookLink(p,t.agency,t.mode);if(t.sourceUrl){p.append(document.createTextNode(' · '));link(p,'Oficiální jízdní řád',t.sourceUrl);}if(t.bookingSourceUrl){p.append(document.createTextNode(' · '));link(p,'Datovaná nabídka',t.bookingSourceUrl);root.append(element('p','Rezervační nabídka uvádí příjezd do Sofie '+fmt(t.bookingArrival)+'. Odhad polohy používá veřejný jízdní řád.','muted'));}root.append(p);return root;}
async function fetchTrip(id){if(!tripCache.has(id)){const p=request('trip',{tripId:id,detailedLegs:'true'});tripCache.set(id,p);p.catch(()=>tripCache.delete(id));if(tripCache.size>100)tripCache.delete(tripCache.keys().next().value);}return tripCache.get(id);}
function buildTransit(s,pos){const root=element('div'),detail=element('div'),destination=element('p',n(s.from)+' → '+n(s.to));root.append(element('h2',(s.flix?'FlixBus':specificLabel(s))+' · '+s.name),destination,element('p','Další zastávka: '+n(s.to)+' · '+fmt(s.end)),element('p','Odhad rychlosti: '+s.speed+' km/h · zpoždění '+(s.delay===null?'neznámé':(s.delay>0?'+':'')+s.delay+' min')),element('p',(s.geometry?'Odhad po publikované trase':'Odhad mezi zastávkami')+(s.realtime?' · aktualizované časy':' · jízdní řád')+' · ne GPS','muted'),detail);
detail.textContent='Načítám seznam zastávek…';fetchTrip(s.tripId).then(j=>{detail.replaceChildren();let legs=j.legs||[];if(!legs.length){detail.textContent='Úplný jízdní řád není dostupný.';return;}destination.textContent=n(legs[0].from)+' → '+n(legs.at(-1).to);for(const l of legs){const agency=l.agencyName||l.agency||'';detail.append(element('p',(agency?agency+' · ':'')+(l.headsign||n(l.to))));if(l.reservation)detail.append(element('p','Rezervační údaj dopravce: '+(typeof l.reservation==='string'?l.reservation:'viz prodej dopravce')+' · neověřená dostupnost míst','muted'));const rs=element('div',undefined,'rows');for(const p of [l.from,...(l.intermediateStops||[]),l.to].filter(Boolean)){const ar=ts(p.arrival),dep=ts(p.departure);addRow(rs,n(p),fmt(Number.isFinite(dep)?dep:ar),p.track||p.scheduledTrack?'Kolej / stanoviště '+(p.track||p.scheduledTrack):'');}detail.append(rs);const a=element('p');bookLink(a,agency+' '+s.name,l.mode||s.mode);detail.append(a);}}).catch(()=>{detail.textContent='Úplný jízdní řád nyní nelze načíst.';});return root;}
function icon(s){const c=colors[s.kind]||colors.other;const short=s.flix||s.kind==='flix'?'F':String(s.name||'').trim().match(/^[A-Z]?\s?\d{1,4}[A-Z]?$|^[A-Z]{1,3}$/i)?.[0]||({metro:'U',tram:'T',bus:'B',rail:'V',coach:'D',flix:'F',airport:'L',ferry:'F',other:'●'}[s.kind]);return L.divIcon({className:'',iconSize:[23,23],iconAnchor:[11,11],popupAnchor:[0,-10],html:'<div class="dot" style="--c:'+c+'">'+esc(short)+(s.delay!==null&&s.delay!==undefined&&s.delay>0?'<span class="badge">+'+s.delay+'</span>':'')+(s.booking?'<span class="book" title="Datovaná nabídka">R</span>':'')+'</div>'});}
let selected=null,selectedPopup=null,routeGeneration=0;
const routeNote=document.getElementById('route-note');
function clearSelectedRoute(){routeGeneration++;selectedRouteLayer.clearLayers();routeNote.hidden=true;routeNote.textContent='';}
function pathMatches(points,a,b){return Array.isArray(points)&&points.length>=2&&points.every(valid)&&valid(a)&&valid(b)&&distance(points[0],a)<2&&distance(points.at(-1),b)<2;}
function selectedShape(t,i,a,b){
 const shape=t.shape,d1=t.stops?.[i]?.[5],d2=t.stops?.[i+1]?.[5];
 if(!Array.isArray(shape)||!Number.isFinite(d1)||!Number.isFinite(d2)||d2<d1)return null;
 const x=shapeAt(shape,d1),y=shapeAt(shape,d2);if(!valid(x)||!valid(y))return null;
 const points=[x,...shape.filter(p=>p[2]>d1&&p[2]<d2).map(p=>[p[0],p[1]]),y];
 return pathMatches(points,a,b)?points:null;
}
function extraRoute(t){
 const stops=t.details||[],legs=[];
 for(let i=0;i<stops.length-1;i++){
  const a=stops[i].point,b=stops[i+1].point;if(!valid(a)||!valid(b))continue;
  const g=t.flix?geometries.get(stops[i+1].geometry)?.points:selectedShape(t,i,a,b);
  const known=pathMatches(g,a,b);legs.push({points:known?g:[a,b],known});
 }
 // Some feeds publish a complete shape without stop-distance references.
 if(legs.length&&!legs.some(l=>l.known)&&Array.isArray(t.shape)&&stops.length>=2){
  const g=t.shape.map(p=>[p[0],p[1]]);
  if(g.length>2&&pathMatches(g,stops[0].point,stops.at(-1).point))return {stops,legs:[{points:g,known:true}]};
 }
 return {stops,legs};
}
function detailedTransitRoute(j,s){
 const stops=[],legs=[];
 for(const leg of j.legs||[]){
  const ls=[leg.from,...(leg.intermediateStops||[]),leg.to].filter(Boolean).map(p=>({name:n(p),point:pp(p),arrival:ts(p.arrival),departure:ts(p.departure)}));
  if(!ls.length)continue;
  for(const p of ls){const last=stops.at(-1);if(last&&last.name===p.name&&valid(last.point)&&valid(p.point)&&distance(last.point,p.point)<.05)continue;stops.push(p);}
  const g=leg.legGeometry,encoded=typeof g==='string'?g:g?.points;
  let points=null;
  for(const precision of [...new Set([g?.precision,6,5,7].filter(v=>Number.isInteger(v)&&v>=4&&v<=7))]){
   const p=decode(encoded,precision)?.points;if(pathMatches(p,ls[0].point,ls.at(-1).point)){points=p;break;}
  }
  if(points)legs.push({points,known:true});
  else for(let i=0;i<ls.length-1;i++){const a=ls[i].point,b=ls[i+1].point;if(valid(a)&&valid(b))legs.push({points:[a,b],known:false});}
 }
 return {stops,legs};
}
function renderSelectedRoute(model,s,token){
 if(token!==routeGeneration)return;
 selectedRouteLayer.clearLayers();
 const color=colors[s.kind]||colors.other;
 const known=model.legs.some(l=>l.known),estimated=model.legs.some(l=>!l.known);
 const origin=model.stops[0]?.name||n(s.from),dest=model.stops.at(-1)?.name||n(s.to);
 routeNote.textContent=origin+' → '+dest+(known&&estimated?' · plná: trasa, čárkovaná: odhad':known?' · zveřejněná trasa / průběh spoje':estimated?' · čárkovaná: odhad mezi zastávkami':' · průběh trasy nedostupný');
 routeNote.hidden=false;
 for(const leg of model.legs){
  L.polyline(leg.points,{color:'#fff',weight:8,opacity:.85,dashArray:leg.known?null:'8 10',interactive:false,lineCap:'round'}).addTo(selectedRouteLayer);
  L.polyline(leg.points,{color,weight:5,opacity:.95,dashArray:leg.known?null:'8 10',interactive:false,lineCap:'round'}).addTo(selectedRouteLayer);
 }
 for(const p of model.stops){
  if(!valid(p.point))continue;
  const tooltip=element('span',p.name+(Number.isFinite(p.departure)?' · '+fmt(p.departure):Number.isFinite(p.arrival)?' · '+fmt(p.arrival):''));
  L.circleMarker(p.point,{radius:4,color,weight:2,fillColor:'#fff',fillOpacity:1}).bindTooltip(tooltip,{direction:'top'}).addTo(selectedRouteLayer);
 }
}
async function showSelectedRoute(s){
 clearSelectedRoute();const token=routeGeneration;
 const extra=s.routeExtra||s.bookingExtra||(s.source!=='Transitous'?s:null);
 if(extra){
  renderSelectedRoute(extraRoute(extra),s,token);
  if(extra.flix){
   const ids=[...new Set(extra.details.map(p=>p.geometry).filter(Boolean))];let i=0;
   await Promise.allSettled(Array.from({length:Math.min(4,ids.length)},async()=>{while(i<ids.length&&token===routeGeneration)await ensureFlixPath(ids[i++]);}));
   await mapIdle();renderSelectedRoute(extraRoute(extra),s,token);
  }
  return;
 }
 const current={stops:[{name:n(s.from),point:pp(s.from)},{name:n(s.to),point:pp(s.to)}],legs:s.path?[{points:s.path.points,known:!!s.geometry}]:[]};
 renderSelectedRoute(current,s,token);routeNote.textContent='Načítám úplnou trasu…';
 try{
  const j=await fetchTrip(s.tripId);await mapIdle();if(token!==routeGeneration)return;
  const full=detailedTransitRoute(j,s);renderSelectedRoute(full.stops.length?full:current,s,token);
 }catch{await mapIdle();renderSelectedRoute(current,s,token);}
}
function tick(){if(mapBusy)return;const t=now(),seen=new Set(),view=map.getBounds().pad(.15),current=new Map();for(const s of segments){if(t<s.start||t>s.end||!s.path)continue;const p=point(s.path,s.end>s.start?(t-s.start)/(s.end-s.start):0);if(!within(p)||!view.contains(p))continue;current.set(s.id,{s,pos:{p,speed:s.speed}});}for(const s of [...extras,...flixRows]){const pos=extraPosition(s,t);if(!pos||!within(pos.p)||!view.contains(pos.p))continue;if(s.flix)s.delay=pos.next?.delay??null;const dupe=s.official?[...current.values()].find(x=>x.s.source==='Transitous'&&normalizeLine(x.s.name)===normalizeLine(s.name)&&(distance(x.pos.p,pos.p)<.8||sameStop(n(x.s.to),pos.next.name)&&Math.abs(x.s.end-pos.next.arrival)<180)):[...current.values()].find(x=>x.s.source==='Transitous'&&(s.id.startsWith('AIR:')?/^VA[LB]\s?\d|^CAT/i.test(x.s.name):new RegExp(s.agency==='FlixBus'?'flix':s.agency==='Slovak Lines'?'slovak':s.agency==='LeviTour'?'levitour|levi.tour':'regiojet|student','i').test(x.s.tripId||''))&&distance(x.pos.p,pos.p)<1.5&&String(x.s.name).replace(/\s/g,'').replace(/^VAL/i,'VAB')===String(s.name).replace(/\s/g,'').replace(/^CATBUS$/i,'CAT'));if(s.official&&!dupe){const rail=/RAIL|SUBURBAN/.test(s.mode);const overlap=[...current.values()].find(x=>x.s.official&&x.s.mode===s.mode&&normalizeLine(x.s.name)===normalizeLine(s.name)&&(rail||x.s.agency===s.agency)&&sameStop(x.pos.next?.name,pos.next?.name)&&Math.abs((x.pos.next?.arrival||0)-(pos.next?.arrival||0))<90&&distance(x.pos.p,pos.p)<.8);if(overlap)continue;}if(dupe){if(!dupe.s.routeExtra||s.flix)dupe.s.routeExtra=s;if(s.flix){dupe.s.kind='flix';dupe.s.agency='FlixBus';dupe.s.flix=true;if(dupe.s.delay===null&&s.delay!==null)dupe.s.delay=s.delay;}if(s.booking){dupe.s.booking=true;dupe.s.bookingExtra=s;}continue;}current.set(s.id,{s,pos});}for(const [id,x] of current){const {s,pos}=x;seen.add(id);let m=markers.get(id);if(!m){m=L.marker(pos.p,{icon:icon(s),title:(s.agency?s.agency+' ':'')+s.name,keyboard:true}).addTo(vehicleLayer);m.on('click',()=>{const v=m._vehicle;if(!v)return;map.closePopup();selected=id;const content=v.s.source==='Transitous'?buildTransit(v.s,v.pos):buildExtra(v.s,v.pos);if(v.s.bookingExtra)content.append(element('p','Také v datovaném výpisu z prodeje.','muted'));selectedPopup=L.popup({maxWidth:320,autoPanPadding:[15,30]}).setLatLng(v.pos.p).setContent(content).openOn(map);selectedPopup.options.autoPan=false;showSelectedRoute(v.s);});markers.set(id,m);}else{m.setLatLng(pos.p);const sig=String(s.delay)+'|'+s.booking+'|'+s.kind;if(m._sig!==sig)m.setIcon(icon(s));}m._sig=String(s.delay)+'|'+s.booking+'|'+s.kind;m._vehicle=x;if(id===selected&&selectedPopup)selectedPopup.setLatLng(pos.p);}
for(const [id,m] of markers)if(!seen.has(id)){vehicleLayer.removeLayer(m);markers.delete(id);}// Keep a selected route visible while the user pans or zooms away from the vehicle.
statusEl.textContent='Pohyblivý odhad, ne GPS · '+(apiState==='připojeno'?'MHD a vlaky: data připojena':apiState)+' · '+flixState+' · '+flixRtState+' · '+bookingState+' · '+officialState;}
function stationPopup(p,events=[]){const root=element('div'),list=element('div',undefined,'rows'),note=element('p','Načítám odjezdy…','muted');root.append(element('h2',p.name),note,list);if(/erdberg|\bVIB\b/i.test(p.name)){const official=element('p');link(official,'Oficiální odjezdy VIB','https://vib-wien.at/en/departures');official.append(document.createTextNode(' · '));link(official,'Příjezdy','https://vib-wien.at/en/arrivals');official.append(document.createTextNode(' · '));link(official,'Rezervace jízdenek','https://tickets.vib-wien.at/');root.append(official);const directory=element('div',undefined,'rows');directory.append(element('p','Mezinárodní jízdní řády VIB (PDF)','muted'));for(const d of window.VIB_DIRECTORY||[]){const e=element('p');link(e,d.label,d.url);directory.append(e);}root.append(directory);}function show(apiRows){list.replaceChildren();const entries=[];for(const s of apiRows){let a=s.place||s,dep=ts(a.departure||a.arrival),plan=ts(a.scheduledDeparture||a.scheduledArrival);if(!Number.isFinite(dep)||dep<now()-60)continue;let delay=s.realTime&&Number.isFinite(plan)?Math.round((dep-plan)/60):null;entries.push({dep,label:[s.routeShortName||s.displayName,s.headsign||s.tripTo?.name,s.agencyName].filter(Boolean).join(' · '),sub:[a.track||a.scheduledTrack?'Kolej / stanoviště '+(a.track||a.scheduledTrack):'',delay!==null?'Zpoždění '+(delay>0?'+':'')+delay+' min':'JŘ'].filter(Boolean).join(' · ')});}for(const e of events){if(e.time<now()-60||e.time>now()+86400)continue;if(entries.some(x=>Math.abs(x.dep-e.time)<120&&x.label.toLowerCase().includes(e.agency.toLowerCase())&&x.label.toLowerCase().includes(e.trip.details.at(-1).name.toLowerCase())))continue;entries.push({dep:e.time,label:e.agency+' '+e.name+' → '+e.trip.details.at(-1).name,sub:[e.trip.booking?'Datovaná nabídka z prodeje':'Jízdní řád',e.trip.flix?(()=>{const d=e.trip.details.find(s=>s.departure===e.time&&s.name===p.name);return d?.departureDelay!=null?'Odhad zpoždění '+(d.departureDelay>0?'+':'')+d.departureDelay+' min':'Zpoždění neznámé';})():''].filter(Boolean).join(' · ')});}entries.sort((a,b)=>a.dep-b.dep);for(const e of entries.slice(0,35))addRow(list,e.label,fmt(e.dep),e.sub);note.textContent=entries.length?'Nejbližší odjezdy':'Žádné dostupné nadcházející odjezdy.';}
show([]);if(p.stopId){note.textContent='Načítám odjezdy…';request('stoptimes',{stopId:p.stopId,n:'20',time:new Date().toISOString()}).then(j=>show(j.stopTimes||[])).catch(()=>{if(!events.length)note.textContent='Odjezdovou tabuli se nepodařilo načíst.';});}return root;}
let apiStations=[],localLayer=L.layerGroup().addTo(map);
function renderLocalStops(){if(mapBusy)return;localLayer.clearLayers();if(map.getZoom()<12)return;const b=map.getBounds();const combined=new Map(localStops);for(const [k,p] of flixStops){const old=combined.get(k);combined.set(k,old?{...old,events:[...old.events,...p.events]}:p);}for(const p of combined.values()){if(!b.contains(pp(p)))continue;L.circleMarker(pp(p),{radius:4,color:'#fff',weight:1,fillColor:'#536c84',fillOpacity:1}).bindPopup(()=>stationPopup(p,p.events)).addTo(localLayer);}}
async function loadStations(){if(mapBusy)return;const token=++stopToken,bb=boundsQuery();if(map.getZoom()<13||!bb){stationLayer.clearLayers();lastStopBox='';return;}const key=JSON.stringify(bb);if(key===lastStopBox)return;try{let j=await request('map/stops',bb);if(token!==stopToken||mapBusy)return;stationLayer.clearLayers();for(const p of Array.isArray(j)?j:[]){if(!p.stopId||!valid(pp(p)))continue;L.circleMarker(pp(p),{radius:4,color:'#fff',weight:1,fillColor:'#8393a0',fillOpacity:.85}).bindPopup(()=>stationPopup(p)).addTo(stationLayer);}lastStopBox=key;}catch{if(token===stopToken){lastStopBox='';stationLayer.clearLayers();}}}
map.on('popupclose',()=>{selected=null;selectedPopup=null;clearSelectedRoute();});

loadTransit();loadBookings();loadStations();refreshFlixRT();setInterval(()=>{if(!document.hidden)refreshFlixRT();},120000);setInterval(()=>{if(!document.hidden){loadTransit();}},90000);setInterval(()=>{if(!document.hidden)tick();},2000);setInterval(()=>{if(!document.hidden)loadBookings();},30*60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden){loadTransit();tick();}});
