const $=id=>document.getElementById(id),esc=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const map=L.map('map',{preferCanvas:true,closePopupOnClick:false,zoomControl:false,touchZoom:true,scrollWheelZoom:true,worldCopyJump:true,minZoom:3,maxZoom:19,tapTolerance:20});
if(window.CITY.bounds)map.fitBounds(window.CITY.bounds,{padding:[14,14],maxZoom:13});else map.setView(window.CITY.center,window.CITY.zoom);
const MAPTILER_KEY=''; // Optional public origin-restricted key, never a secret token.
L.tileLayer(MAPTILER_KEY?'https://api.maptiler.com/maps/dataviz-v4-light/{z}/{x}/{y}.png?key='+encodeURIComponent(MAPTILER_KEY):'https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'+(MAPTILER_KEY?' © MapTiler':'')+' · GTFS: Clément Desouche (CC BY 4.0) · <a href="https://transport.data.gouv.fr/datasets/flixbus-horaires-theoriques-du-reseau-europeen-1">FlixBus ODbL</a> · <a href="https://busone.app">BusOne</a> a původní dopravci'}).addTo(map);
map.createPane('scheduled');map.getPane('scheduled').style.zIndex=430;
map.createPane('gps');map.getPane('gps').style.zIndex=450;
const liveCanvas=L.canvas({pane:'gps',padding:.15,tolerance:4}),vehicles=L.layerGroup().addTo(map),dummy=L.layerGroup().addTo(map);
// Leaflet's stacked canvases may intercept taps intended for lower panes, even
// in transparent areas. Route all map taps through a single pixel-space hit test.
const tapTargets=new Map();
function registerTap(marker,kind,open){
 tapTargets.set(marker,{kind,open});
 marker.on('remove',()=>tapTargets.delete(marker));
 marker.on('add',()=>tapTargets.set(marker,{kind,open}));
}
function hitTest(point){
 let best=null,score=Infinity;
 for(const [marker,entry] of tapTargets){
  if(!map.hasLayer(marker))continue;
  const p=map.latLngToContainerPoint(marker.getLatLng());
  const distance=Math.hypot(p.x-point.x,p.y-point.y);
  const radius=marker.getRadius();
  const limit=Math.max(entry.kind==='station'?17:23,radius+10);
  if(distance>limit)continue;
  // Prefer a vehicle when its point overlaps a station, and GPS on a tie.
  const rank=distance+(entry.kind==='station'?5:entry.kind==='gps'?(distance<=4?-3:0):entry.kind==='reservation'?(distance>4?-1:1):entry.kind==='estimate'?(distance<=4?-1.5:0):0);
  if(rank<score){score=rank;best={marker,...entry,score}}
 }
 return best;
}
map.on('click',e=>{
 const pt=e.containerPoint||map.latLngToContainerPoint(e.latlng),hit=hitTest(pt),ov=window.ItalySchedule?.hitOverview?.(pt);
 if(ov&&(!hit||ov.distance<hit.score)&&!(hit?.kind==='gps'&&hit.score<4)){ov.open();return}
 if(!hit){map.closePopup();return}
 hit.open(hit.marker.getLatLng());
});


const colors={rail:'#dc2626',coach:'#4f46e5',bus:'#2563eb',metro:'#9333ea',tram:'#ea580c',trolley:'#059669',ferry:'#0891b2',cable:'#059669',unknown:'#367789'};
const feeds=window.CITY.key==='monaco'?[{name:'Zest',mode:'bus',feedId:'city-zest',origin:'Zest / transport.data.gouv.fr',url:'https://proxy.transport.data.gouv.fr/resource/zest-menton-riviera-gtfs-rt-vehicle-position',updateUrl:'https://proxy.transport.data.gouv.fr/resource/zest-menton-riviera-gtfs-rt-trip-update'}]:[];
let live=[],liveMarkers=new Map(),busy=false,liveStatus='GPS: ověřuji zdroje',planStatus='Načítám jízdní řády';
function status(){ $('status').textContent=liveStatus+' · '+planStatus }
function panel(content,at){L.popup({maxWidth:340,minWidth:220,autoPan:true}).setLatLng(at).setContent(content).openOn(map)}
async function get(url,headers){let r=await fetch(url,{headers,cache:'no-store',signal:AbortSignal.timeout(18000)});if(!r.ok)throw Error('HTTP '+r.status);return r}
function proto(buf){ // Minimal standard GTFS-Realtime protobuf reader, independent of external decoder
let bytes=buf instanceof Uint8Array?buf:new Uint8Array(buf),p=0,out={};
function v(){let n=0n,s=0n;for(let i=0;i<10;i++){if(p>=bytes.length)throw Error('truncated');let b=bytes[p++];n|=BigInt(b&127)<<s;if(b<128)return n>BigInt(Number.MAX_SAFE_INTEGER)?Number(BigInt.asIntN(32,n)):Number(n);s+=7n}throw Error('varint')}
while(p<bytes.length){let k=v(),f=Math.floor(k/8),w=k%8,x;if(!f)throw Error('invalid field');if(w===0)x=v();else if(w===2){let n=v();if(p+n>bytes.length)throw Error('truncated');x=bytes.subarray(p,p+n);p+=n}else if(w===5){x=new DataView(bytes.buffer,bytes.byteOffset+p,4).getFloat32(0,true);p+=4}else if(w===1){p+=8;continue}else throw Error('wire');(out[f]??=[]).push(x)}return out}
const str=x=>x instanceof Uint8Array?new TextDecoder().decode(x):x, one=(o,k)=>o?.[k]?.[0], msg=(o,k)=>one(o,k) instanceof Uint8Array?proto(one(o,k)):{};
function trip(t){return {tripId:str(one(t,1)),routeId:str(one(t,5)),startDate:str(one(t,3)),startTime:str(one(t,2))}}
function parsePB(buffer){const root=proto(buffer),head=msg(root,1);return {header:{timestamp:one(head,3)},entity:(root[2]||[]).map(b=>{let e=proto(b),v=msg(e,4),t=msg(e,3),pos=msg(v,2),veh=msg(v,8),u={id:str(one(e,1))};if(one(e,4))u.vehicle={trip:trip(msg(v,1)),position:{latitude:one(pos,1),longitude:one(pos,2),bearing:one(pos,3),speed:one(pos,5)},vehicle:{id:str(one(veh,1)),label:str(one(veh,2))},timestamp:one(v,5),stopId:str(one(v,7)),currentStatus:one(v,4)};if(one(e,3))u.tripUpdate={trip:trip(msg(t,1)),delay:one(t,5),stopTimeUpdate:(t[2]||[]).map(z=>{let s=proto(z),a=msg(s,2),d=msg(s,3);return {stopId:str(one(s,4)),stopSequence:one(s,1),arrival:{delay:one(a,1),time:one(a,2)},departure:{delay:one(d,1),time:one(d,2)}}})};return u})}}
async function read(url,headers){let r=await get(url,headers),b=await r.arrayBuffer(),u=new Uint8Array(b),first=new TextDecoder().decode(u.subarray(0,40)).trimStart();return first.startsWith('{')||first.startsWith('[')?JSON.parse(new TextDecoder().decode(u)):parsePB(b)}
const val=(o,...keys)=>{for(const k of keys)if(o?.[k]!=null)return o[k]};
function ts(x){if(x==null||x==='')return null;let n=Number(x);if(Number.isFinite(n))return n>1e12?n/1000:n;let d=Date.parse(x);return Number.isFinite(d)?d/1000:null}
const age=t=>t==null?Infinity:Date.now()/1000-t;
function signed(x){return typeof x==='number'&&x>2147483647?x%4294967296-4294967296:x}
function normalized(raw,f,upd){let lookup=new Map();for(let e of upd?.entity||[]){let u=val(e,'tripUpdate','trip_update'),id=val(u?.trip,'tripId','trip_id');if(id)lookup.set(id,u)}
return (raw.entity||[]).flatMap(e=>{let v=e.vehicle,p=v?.position;if(!p)return [];if(p.latitude==null||p.longitude==null)return [];let lat=Number(p.latitude),lon=Number(p.longitude);if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<30||lat>60||lon< -10||lon>30|| (lat===0&&lon===0))return [];let t=v.trip||{},id=val(t,'tripId','trip_id'),u=lookup.get(id),times=val(u,'stopTimeUpdate','stop_time_update')||[],next=times.find(s=>ts(s.departure?.time??s.arrival?.time)>Date.now()/1000-60),delay=signed(u?.delay??next?.departure?.delay??next?.arrival?.delay),stamp=ts(v.timestamp??raw.header?.timestamp);let label=v.vehicle?.label||v.vehicle?.id||id||e.id;return [{key:f.name+':'+(e.id||id||label),operator:f.name,mode:f.mode,lat,lon,label,route:val(t,'routeId','route_id'),trip:id,stamp,stampSource:v.timestamp?'vozidlo':'zdroj',speed:p.speed==null?null:Math.round(p.speed*3.6),stop:val(v,'stopId','stop_id'),state:val(v,'currentStatus','current_status'),delay,times,url:f.url,updateUrl:f.updateUrl,headers:f.headers,origin:f.origin||'Původní dopravce',feedId:f.feedId}]})}

// Documented BusOne public catalogue. Only genuine, recent vehicle telemetry is accepted.
// Contact is the project's public GitHub Issues address; no private email is exposed.
const BO='https://proxy.busone.app';
const BOHeaders={'X-BusOne-Client':'9s5s79bmjc-star/matej Italy radar; https://github.com/9s5s79bmjc-star/matej/issues','X-BusOne-Use':'personal'};
let boCatalog=[],boCatalogAt=0,boState=new Map(),boPositions=new Map(),directPositions=[],boBusy=false;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function validEndpoint(url){try{let u=new URL(url,BO);return u.protocol==='https:'&&u.hostname==='proxy.busone.app'&&/\/gtfs-rt\/(?:vehicle-positions|trip-updates)\.(?:pb|json)$/.test(u.pathname)?u.href:null}catch{return null}}
function providerMode(name){
 if(/zest|lignes d[’']azur|compagnie des autobus de monaco/i.test(name))return 'bus';
 if(/trenitalia|trenord|italo|trentino trasporti ferroviari|ferrovie|südtirolbahn/i.test(name)&&!/bus/i.test(name))return 'rail';
 if(/flixbus|marinobus|itabus|blablacar|miccolis|flibco|sita sud|autolinee|busitalia|start romagna|arriva|autobus|bus|sasa|stp|florentia/i.test(name))return /flixbus|marino|itabus|blablacar|miccolis|flibco/i.test(name)?'coach':'bus';
 if(/traghetti|liberty lines|caremar|aliscafo/i.test(name))return 'ferry';
 return 'unknown';
}
function cleanSource(s){return String(s||'').trim().toLowerCase()}
function vehiclePopup(z,at,updates,expected){
 let stopName=window.ItalySchedule?.stopName(z.operator,z.stop)||z.stop;
 let delay=z.delay,times=z.times||[];
 if(updates){let u=updates.entity?.map(e=>val(e,'tripUpdate','trip_update')).find(u=>val(u?.trip,'tripId','trip_id')===z.trip);if(u){times=val(u,'stopTimeUpdate','stop_time_update')||[];let next=times.find(s=>ts(s.departure?.time??s.arrival?.time)>Date.now()/1000-60);delay=signed(u.delay??next?.departure?.delay??next?.arrival?.delay??delay)}}
 function hh(t){let n=ts(t);return n==null?'—':new Date(n*1000).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit'})}
 let rows=times.filter(t=>{let n=ts(t.departure?.time??t.arrival?.time);return n==null||n>Date.now()/1000-120}).slice(0,30).map(t=>{let id=val(t,'stopId','stop_id');let name=window.ItalySchedule?.stopName(z.operator,id)||id||('Zastávka '+(val(t,'stopSequence','stop_sequence')??'—'));return '<tr><td>'+esc(name)+'</td><td>'+hh(t.arrival?.time)+'</td><td>'+hh(t.departure?.time)+'</td></tr>'}).join('');
 let content='<h2>'+esc(z.operator)+' · '+esc(z.label)+'</h2><p>Skutečně hlášená poloha · '+esc(z.route||'')+'</p><p>Zpoždění: '+(Number.isFinite(delay)?Math.round(delay/60)+' min':'neznámé')+' · rychlost: '+(Number.isFinite(z.speed)?z.speed+' km/h':'neznámá')+'</p>'+(stopName?'<p>Zastávka: '+esc(stopName)+'</p>':'')+'<p>Hlášeno '+hh(z.stamp)+' · '+esc(z.stampSource)+'</p>'+(rows?'<table><thead><tr><th>Zastávka</th><th>Příj.</th><th>Odj.</th></tr></thead><tbody>'+rows+'</tbody></table>':'<p class="muted">'+(expected===true?'Načítám hlášené časy…':'Časy dalších zastávek zdroj neposkytl.')+'</p>')+'<p class="muted">Zdroj: '+esc(z.origin)+' · '+esc(z.operator)+'</p>';
 if(expected&&typeof expected==='object'){if(map._popup===expected)expected.setContent(content);return expected}
 panel(content,at);return map._popup
}
const updateCache=new Map();
async function openLive(z,at){
 let pp=vehiclePopup(z,at,null,Boolean(z.updateUrl&&z.trip));if(!z.updateUrl||!z.trip)return;
 try{let c=updateCache.get(z.updateUrl);if(!c||Date.now()-c.at>60000){c={at:Date.now(),promise:read(z.updateUrl,z.headers)};updateCache.set(z.updateUrl,c)}let data=await c.promise;
 if(map._popup===pp){let pos=pp.getLatLng();vehiclePopup(z,pos,data,pp)}
 }catch{if(map._popup===pp)vehiclePopup(z,at,null,pp)}
}
function renderLive(){
 let now=Date.now()/1000;
 let merged=[...directPositions,...[...boPositions.values()].flat()];
 // Prefer direct source when trip/vehicle identifier and position match.
 let seen=new Set();live=merged.filter(v=>{
  if(!Number.isFinite(v.stamp)||now-v.stamp>180||now-v.stamp< -60)return false;
  let key=(v.trip||v.label||v.key)+'|'+v.lat.toFixed(4)+'|'+v.lon.toFixed(4);
  if(seen.has(key))return false;seen.add(key);return true;
 });
 const keep=new Set();
 for(const v of live){keep.add(v.key);let m=liveMarkers.get(v.key);if(!m){m=L.circleMarker([v.lat,v.lon],{renderer:liveCanvas,pane:'gps',radius:6,weight:1.5,color:'#fff',fillColor:colors[v.mode]||colors.unknown,fillOpacity:.95,interactive:false}).addTo(vehicles);registerTap(m,'gps',at=>openLive(m.record,at));liveMarkers.set(v.key,m)}m.record=v;m.setLatLng([v.lat,v.lon]);}
 for(const [k,m] of liveMarkers)if(!keep.has(k)){vehicles.removeLayer(m);liveMarkers.delete(k)}
 liveStatus=live.some(v=>map.getBounds().contains([v.lat,v.lon]))?'Živé GPS polohy v mapě':'Bez čerstvých GPS poloh v mapě';status();
}
async function refresh(){if(busy)return;busy=true;try{const results=await Promise.all(feeds.map(async f=>{try{return normalized(await read(f.url),f,null)}catch{return []}}));directPositions=results.flat();renderLive()}finally{busy=false}}
async function refreshBusOne(){
 if(boBusy||document.hidden)return;boBusy=true;
 try{
  if(!boCatalog.length||Date.now()-boCatalogAt>300000){let r=await get(BO+'/api/v1/feeds');let d=await r.json();boCatalog=(d.feeds||[]).filter(f=>(window.CITY.key==='monaco'?['FR','MC','IT'].includes(f.country):f.country==='IT')&&f.vehicle_positions_simulated===false&&f.endpoints?.vehicle_positions);boCatalogAt=Date.now()}
  let r=await get(BO+'/api/v1/realtime'),statusData=await r.json();
  boState=new Map((statusData.feeds||[]).map(f=>[f.id,f]));
  const chosen=boCatalog.filter(f=>{let st=boState.get(f.id)?.vehicle_positions;let url=validEndpoint(f.endpoints.vehicle_positions.protobuf||f.endpoints.vehicle_positions.json);return url&&st?.fresh===true&&st.entity_count>0&&!/simulat|^synthesized$|estimate|reconstruct/i.test(cleanSource(st.source))});
  let chosenIds=new Set(chosen.map(f=>f.id));for(let id of boPositions.keys())if(!chosenIds.has(id))boPositions.delete(id);
  renderLive();
  // Pace at <5 requests per second, in small batches; no background requests when hidden.
  for(let i=0;i<chosen.length;i+=3){
   if(document.hidden)break;
   await Promise.all(chosen.slice(i,i+3).map(async f=>{
    let url=validEndpoint(f.endpoints.vehicle_positions.protobuf||f.endpoints.vehicle_positions.json);
    let st=boState.get(f.id),tu=st?.trip_updates;
    let updateUrl=tu?.fresh===true?validEndpoint(f.endpoints.trip_updates?.protobuf||f.endpoints.trip_updates?.json):null;
    let desc={name:f.name,mode:providerMode(f.name),url,updateUrl,headers:BOHeaders,origin:'BusOne + původní dopravce',feedId:f.id};
    try{let raw=await read(url,BOHeaders);boPositions.set(f.id,normalized(raw,desc,null))}catch{boPositions.delete(f.id)}
   }));await pause(1100);
  }
  renderLive();
 }catch(e){if(!boCatalog.length)boPositions.clear();renderLive()}finally{boBusy=false}
}
window.ItalySchedule.init({map,colors,registerTap,panel,booking:()=>'',live:()=>live,showEstimated:true,status:s=>{planStatus=s;status()}});
map.on('moveend',renderLive);refresh();refreshBusOne();
setInterval(()=>{if(!document.hidden){refresh();renderLive()}},20000);
setInterval(refreshBusOne,60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){refresh();refreshBusOne()}});
