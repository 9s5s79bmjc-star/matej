const $=id=>document.getElementById(id),esc=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const map=L.map('map',{preferCanvas:true,closePopupOnClick:false,zoomControl:false,touchZoom:true,scrollWheelZoom:true,worldCopyJump:true,minZoom:3,maxZoom:19,tapTolerance:20});
const view=new URLSearchParams(location.search).get('view')||new URLSearchParams(location.search).get('city');
const views={roma:[41.9028,12.4964,12],milano:[45.4642,9.1900,12],napoli:[40.8518,14.2681,12],palermo:[38.1157,13.3615,12],venezia:[45.4408,12.3155,12],torino:[45.0703,7.6869,12]};
if(views[view])map.setView(views[view].slice(0,2),views[view][2]);else map.fitBounds([[35.6,6.6],[47.2,18.9]],{padding:[10,18]});
const MAPTILER_KEY=''; // Optional public origin-restricted key, never a secret token.
L.tileLayer(MAPTILER_KEY?'https://api.maptiler.com/maps/dataviz-v4-light/{z}/{x}/{y}.png?key='+encodeURIComponent(MAPTILER_KEY):'https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'+(MAPTILER_KEY?' © MapTiler':'')+' · GTFS: Clément Desouche (CC BY 4.0) · <a href="https://transport.data.gouv.fr/datasets/flixbus-horaires-theoriques-du-reseau-europeen-1">FlixBus ODbL</a>'}).addTo(map);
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
  const rank=distance+(entry.kind==='station'?5:entry.kind==='gps'?-0.25:0);
  if(rank<score){score=rank;best={marker,...entry}}
 }
 return best;
}
map.on('click',e=>{
 const hit=hitTest(e.containerPoint||map.latLngToContainerPoint(e.latlng));
 if(!hit){map.closePopup();return}
 hit.open(hit.marker.getLatLng());
});


const colors={rail:'#dc2626',coach:'#4f46e5',bus:'#2563eb',metro:'#9333ea',tram:'#ea580c',trolley:'#059669',ferry:'#0891b2',cable:'#b58c17',unknown:'#367789'};
const feeds=[{name:'Roma Mobilità',mode:'unknown',url:'https://romamobilita.it/sites/default/files/rome_rtgtfs_vehicle_positions_feed.pb'},{name:'ATM Messina',mode:'bus',url:'https://rt.annacati.com/atm-messina/messina.pb'}];
let live=[],liveMarkers=new Map(),busy=false,liveStatus='GPS: ověřuji zdroje',planStatus='Načítám jízdní řády';
function status(){ $('status').textContent=liveStatus+' · '+planStatus }
function panel(content,at){L.popup({maxWidth:340,minWidth:220,autoPan:true}).setLatLng(at).setContent(content).openOn(map)}
async function get(url){let r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(18000)});if(!r.ok)throw Error('HTTP '+r.status);return r}
function proto(buf){ // Minimal standard GTFS-Realtime protobuf reader, independent of external decoder
let bytes=buf instanceof Uint8Array?buf:new Uint8Array(buf),p=0,out={};
function v(){let n=0n,s=0n;for(let i=0;i<10;i++){if(p>=bytes.length)throw Error('truncated');let b=bytes[p++];n|=BigInt(b&127)<<s;if(b<128)return n>BigInt(Number.MAX_SAFE_INTEGER)?Number(BigInt.asIntN(32,n)):Number(n);s+=7n}throw Error('varint')}
while(p<bytes.length){let k=v(),f=Math.floor(k/8),w=k%8,x;if(!f)throw Error('invalid field');if(w===0)x=v();else if(w===2){let n=v();if(p+n>bytes.length)throw Error('truncated');x=bytes.subarray(p,p+n);p+=n}else if(w===5){x=new DataView(bytes.buffer,bytes.byteOffset+p,4).getFloat32(0,true);p+=4}else if(w===1){p+=8;continue}else throw Error('wire');(out[f]??=[]).push(x)}return out}
const str=x=>x instanceof Uint8Array?new TextDecoder().decode(x):x, one=(o,k)=>o?.[k]?.[0], msg=(o,k)=>one(o,k) instanceof Uint8Array?proto(one(o,k)):{};
function trip(t){return {tripId:str(one(t,1)),routeId:str(one(t,5)),startDate:str(one(t,3)),startTime:str(one(t,2))}}
function parsePB(buffer){const root=proto(buffer),head=msg(root,1);return {header:{timestamp:one(head,3)},entity:(root[2]||[]).map(b=>{let e=proto(b),v=msg(e,4),t=msg(e,3),pos=msg(v,2),veh=msg(v,8),u={id:str(one(e,1))};if(one(e,4))u.vehicle={trip:trip(msg(v,1)),position:{latitude:one(pos,1),longitude:one(pos,2),bearing:one(pos,3),speed:one(pos,5)},vehicle:{id:str(one(veh,1)),label:str(one(veh,2))},timestamp:one(v,5),stopId:str(one(v,7)),currentStatus:one(v,4)};if(one(e,3))u.tripUpdate={trip:trip(msg(t,1)),delay:one(t,5),stopTimeUpdate:(t[2]||[]).map(z=>{let s=proto(z),a=msg(s,2),d=msg(s,3);return {stopId:str(one(s,4)),stopSequence:one(s,1),arrival:{delay:one(a,1),time:one(a,2)},departure:{delay:one(d,1),time:one(d,2)}}})};return u})}}
async function read(url){let r=await get(url),b=await r.arrayBuffer(),u=new Uint8Array(b),first=new TextDecoder().decode(u.subarray(0,40)).trimStart();return first.startsWith('{')||first.startsWith('[')?JSON.parse(new TextDecoder().decode(u)):parsePB(b)}
const val=(o,...keys)=>{for(const k of keys)if(o?.[k]!=null)return o[k]};
function ts(x){if(x==null||x==='')return null;let n=Number(x);if(Number.isFinite(n))return n>1e12?n/1000:n;let d=Date.parse(x);return Number.isFinite(d)?d/1000:null}
const age=t=>t==null?Infinity:Date.now()/1000-t;
function signed(x){return typeof x==='number'&&x>2147483647?x%4294967296-4294967296:x}
function normalized(raw,f,upd){let lookup=new Map();for(let e of upd?.entity||[]){let u=val(e,'tripUpdate','trip_update'),id=val(u?.trip,'tripId','trip_id');if(id)lookup.set(id,u)}
return (raw.entity||[]).flatMap(e=>{let v=e.vehicle,p=v?.position;if(!p)return [];if(p.latitude==null||p.longitude==null)return [];let lat=Number(p.latitude),lon=Number(p.longitude);if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<35.3||lat>47.4||lon<6.3||lon>19.4|| (lat===0&&lon===0))return [];let t=v.trip||{},id=val(t,'tripId','trip_id'),u=lookup.get(id),times=val(u,'stopTimeUpdate','stop_time_update')||[],next=times.find(s=>ts(s.departure?.time??s.arrival?.time)>Date.now()/1000-60),delay=signed(u?.delay??next?.departure?.delay??next?.arrival?.delay),stamp=ts(v.timestamp??raw.header?.timestamp);let label=v.vehicle?.label||v.vehicle?.id||id||e.id;return [{key:f.name+':'+(e.id||id||label),operator:f.name,mode:f.mode,lat,lon,label,route:val(t,'routeId','route_id'),trip:id,stamp,stampSource:v.timestamp?'vozidlo':'zdroj',speed:p.speed==null?null:Math.round(p.speed*3.6),stop:val(v,'stopId','stop_id'),state:val(v,'currentStatus','current_status'),delay,times,url:f.url}]})}

function renderLive(){
 let now=Date.now()/1000;live=live.filter(v=>Number.isFinite(v.stamp)&&now-v.stamp<=180&&now-v.stamp>=-60);
 const keep=new Set();
 for(const v of live){keep.add(v.key);let m=liveMarkers.get(v.key);if(!m){m=L.circleMarker([v.lat,v.lon],{renderer:liveCanvas,pane:'gps',radius:6,weight:1.5,color:'#fff',fillColor:colors[v.mode]||colors.unknown,fillOpacity:.95,interactive:false}).addTo(vehicles);registerTap(m,'gps',at=>{const z=m.record;panel('<h2>'+esc(z.operator)+' · '+esc(z.label)+'</h2><p>GPS · '+esc(z.route||'')+'</p><p>Zpoždění: '+(Number.isFinite(z.delay)?Math.round(z.delay/60)+' min':'neznámé')+' · rychlost: '+(Number.isFinite(z.speed)?z.speed+' km/h':'neznámá')+'</p><p>Hlášeno '+new Date(z.stamp*1000).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Rome'})+'</p>',at)});liveMarkers.set(v.key,m)}m.record=v;m.setLatLng([v.lat,v.lon]);}
 for(const [k,m] of liveMarkers)if(!keep.has(k)){vehicles.removeLayer(m);liveMarkers.delete(k)}
 liveStatus=live.length?'GPS: aktuální polohy':'GPS: bez ověřených čerstvých poloh';status();
}
async function refresh(){if(busy)return;busy=true;try{const results=await Promise.all(feeds.map(async f=>{try{return normalized(await read(f.url),f,null)}catch{return []}}));live=results.flat();renderLive();window.ItalySchedule?.render()}finally{busy=false}}
window.ItalySchedule.init({map,colors,registerTap,panel,booking:()=>'',live:()=>live,status:s=>{planStatus=s;status()}});
refresh();setInterval(()=>{if(!document.hidden)refresh()},20000);
