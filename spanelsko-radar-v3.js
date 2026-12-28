const $=id=>document.getElementById(id),esc=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const map=L.map('map',{preferCanvas:true,closePopupOnClick:false,zoomControl:false,touchZoom:true,scrollWheelZoom:true,worldCopyJump:true,minZoom:3,maxZoom:19,tapTolerance:20});
const view=new URLSearchParams(location.search).get('view')||new URLSearchParams(location.search).get('city');
const views={madrid:[40.4168,-3.7038,12],barcelona:[41.3874,2.1686,12],valencia:[39.4699,-0.3763,12],sevilla:[37.389,-5.984,12],toledo:[39.8628,-4.0273,13],canarias:[28.3,-15.8,8],baleares:[39.6,2.9,8]};
if(views[view])map.setView(views[view].slice(0,2),views[view][2]);else map.fitBounds([[27.6,-18.3],[43.9,4.4]],{padding:[10,18]});
const MAPTILER_KEY=''; // Optional public origin-restricted key, never a secret token.
L.tileLayer(MAPTILER_KEY?'https://api.maptiler.com/maps/dataviz-v4-light/{z}/{x}/{y}.png?key='+encodeURIComponent(MAPTILER_KEY):'https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'+(MAPTILER_KEY?' © MapTiler':'')+' · <a href="https://www.transportes.gob.es/">Powered by MITRAMS</a> · <a href="https://transport.data.gouv.fr/datasets/flixbus-horaires-theoriques-du-reseau-europeen-1">FlixBus ODbL</a>'}).addTo(map);
map.createPane('scheduled');map.getPane('scheduled').style.zIndex=430;
map.createPane('gps');map.getPane('gps').style.zIndex=450;
const liveCanvas=L.canvas({pane:'gps',padding:.15,tolerance:4}),vehicles=L.layerGroup().addTo(map),toledoBuses=L.layerGroup().addTo(map),toledoStops=L.layerGroup().addTo(map);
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

let tap=null,liveStatus='Načítám GPS',planStatus='Načítám jízdní řády';
function status(){ $('status').textContent=liveStatus+' · '+planStatus }
function booking(op='',route='',head=''){
 const val=[op,route,head].join(' ');
 // No claim about seat availability: public timetables are not a booking inventory.
 const found=[[/ouigo/i,'OUIGO','https://www.ouigo.com/es/'],[/iryo/i,'iryo','https://iryo.eu/'],[/renfe|ave|alvia|avant|avlo|intercity|cercan[ií]as|rodalies/i,'Renfe','https://www.renfe.com/es/es'],[/flix/i,'FlixBus','https://www.flixbus.es/'],[/alsa/i,'ALSA','https://www.alsa.es/'],[/avanza/i,'Avanza','https://www.avanzabus.com/'],[/monbus/i,'Monbus','https://www.monbus.es/'],[/samar/i,'Samar','https://www.samar.es/'],[/socibus/i,'Socibus','https://socibus.es/'],[/fred.?olsen/i,'Fred. Olsen Express','https://www.fredolsen.es/'],[/bale[aàá]ria/i,'Baleària','https://www.balearia.com/'],[/naviera armas|trasmediterr[aá]nea/i,'Naviera Armas','https://armastrasmediterranea.com/'],[/trasmed/i,'Trasmed','https://www.trasmed.com/'],[/tgv|sncf/i,'SNCF Connect','https://www.sncf-connect.com/'],[/interbus/i,'Interbus','https://www.interbus.es/']].find(x=>x[0].test(val));
 return found?'<p><b>Rezervace / jízdenky:</b> <a href="'+found[2]+'" target="_blank" rel="noopener">'+found[1]+'</a></p><p class="muted">Volná místa a cena nejsou součástí tohoto zdroje.</p>':'<p class="muted">Rezervační data tohoto spoje nejsou dostupná.</p>';
}
const colors={rail:'#dc2626',bus:'#2563eb',metro:'#9333ea',tram:'#ea580c',trolley:'#059669',ferry:'#0891b2'}, types={rail:'Vlak',bus:'Autobus',metro:'Metro',tram:'Tramvaj',trolley:'Trolejbus',ferry:'Trajekt'};
const base='https://gtfsrt.renfe.com/';
const feeds=[{name:'Renfe AV / LD / MD',mode:'rail',url:base+'vehicle_positions_LD.json',updates:base+'trip_updates_LD.json',scheduleIds:['es-renfe-ld','tdg-82386'],json:true},{name:'Renfe Cercanías',mode:'rail',url:base+'vehicle_positions.json',updates:base+'trip_updates.json',scheduleIds:['mdb-2653','mdb-2720'],json:true},{name:'EMT Málaga',mode:'bus',url:'https://gtfs.emtmalaga.es/GTFSRTapi/api/vehicleposition',updates:'https://gtfs.emtmalaga.es/GTFSRTapi/api/tripupdate',scheduleIds:['mdb-2212']},{name:'EMT Fuenlabrada',mode:'bus',url:'https://api.control.optibus.co/opendata/v1/gtfs-rt/vehicle-positions?uid=c-5cfcd2d1',updates:'https://api.control.optibus.co/opendata/v1/gtfs-rt/trip-updates?uid=c-5cfcd2d1',scheduleIds:['mdb-2400']},{name:'ArroyoBus Valladolid',mode:'bus',url:'https://enzeyiwpoomhlxmcjivn.supabase.co/functions/v1/gtfs-rt',updates:'https://enzeyiwpoomhlxmcjivn.supabase.co/functions/v1/gtfs-rt-trip-updates',scheduleIds:['mdb-3508']},{name:'Metro Bilbao',mode:'metro',url:'https://ctb-gtfs-rt.s3.eu-south-2.amazonaws.com/metro-bilbao-vehicle-positions.pb',updates:'https://ctb-gtfs-rt.s3.eu-south-2.amazonaws.com/metro-bilbao-trip-updates.pb',scheduleIds:['mdb-3052']},{name:'Bilbobus',mode:'bus',url:'https://ctb-gtfs-rt.s3.eu-south-2.amazonaws.com/bilbobus-vehicle-positions.pb',scheduleIds:['mdb-2681']},{name:'AUCORSA Córdoba',mode:'bus',url:'https://api.aucorsa.es/GTFSRTapi/api/vehicleposition',updates:'https://api.aucorsa.es/GTFSRTapi/api/tripupdate',scheduleIds:['mdb-2713']},{name:'AMB Barcelona',mode:'bus',updates:'https://www.ambmobilitat.cat/transit/trips-updates/trips.bin',scheduleIds:['mdb-892']}];
const eus='https://opendata.euskadi.eus/transport/moveuskadi/';
for(const [name,path,key,mode] of [['Dbus','dbus','dbus','bus'],['Tuvisa','tuvisa','tuvisa','bus'],['Euskotren','euskotren','euskotren','rail'],['Lurraldebus Goierrialdea','lurraldebus/goierrialdea','goierrialdea','bus'],['Lurraldebus Ekialdebus','lurraldebus/ekialdebus','ekialdebus','bus'],['Lurraldebus Guipuzkoana','lurraldebus/guipuzkoana','guipuzkoana','bus'],['Lurraldebus Pesa','lurraldebus/pesa','pesa','bus']]) feeds.push({name,mode,url:eus+path+'/gtfsrt_'+key+'_vehicle_positions.pb',updates:eus+path+'/gtfsrt_'+key+'_trip_updates.pb'});
let data=new Map(), liveByTrip=new Map(), reports=new Map(), tripReports=new Map(), busy=false, catalog=false;
const linkedFeeds={dbus:['mdb-2682'],tuvisa:['mdb-797'],euskotren:['mdb-2715'],goierrialdea:['mdb-2732'],ekialdebus:['mdb-2731'],guipuzkoana:['mdb-2736'],pesa:['mdb-2776'],bilbobus:['mdb-2681']};
for(const f of feeds){for(const [key,ids] of Object.entries(linkedFeeds))if(f.name.toLowerCase().includes(key))f.scheduleIds=ids;}
async function get(url){let r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(18000)});if(!r.ok)throw Error('HTTP '+r.status);return r}
function proto(buf){ // Minimal standard GTFS-Realtime protobuf reader, independent of external decoder
let bytes=buf instanceof Uint8Array?buf:new Uint8Array(buf),p=0,out={};
function v(){let n=0n,s=0n;for(let i=0;i<10;i++){if(p>=bytes.length)throw Error('truncated');let b=bytes[p++];n|=BigInt(b&127)<<s;if(b<128)return n>BigInt(Number.MAX_SAFE_INTEGER)?Number(BigInt.asIntN(32,n)):Number(n);s+=7n}throw Error('varint')}
while(p<bytes.length){let k=v(),f=Math.floor(k/8),w=k%8,x;if(!f)throw Error('invalid field');if(w===0)x=v();else if(w===2){let n=v();if(p+n>bytes.length)throw Error('truncated');x=bytes.subarray(p,p+n);p+=n}else if(w===5){x=new DataView(bytes.buffer,bytes.byteOffset+p,4).getFloat32(0,true);p+=4}else if(w===1){p+=8;continue}else throw Error('wire');(out[f]??=[]).push(x)}return out}
const str=x=>x instanceof Uint8Array?new TextDecoder().decode(x):x, one=(o,k)=>o?.[k]?.[0], msg=(o,k)=>one(o,k) instanceof Uint8Array?proto(one(o,k)):{};
function trip(t){return {tripId:str(one(t,1)),routeId:str(one(t,5)),startDate:str(one(t,3)),startTime:str(one(t,2)),scheduleRelationship:one(t,4)}}
function parsePB(buffer){const root=proto(buffer),head=msg(root,1);return {header:{timestamp:one(head,3)},entity:(root[2]||[]).map(b=>{let e=proto(b),v=msg(e,4),t=msg(e,3),pos=msg(v,2),veh=msg(v,8),u={id:str(one(e,1))};if(one(e,4))u.vehicle={trip:trip(msg(v,1)),position:{latitude:one(pos,1),longitude:one(pos,2),bearing:one(pos,3),speed:one(pos,5)},vehicle:{id:str(one(veh,1)),label:str(one(veh,2))},timestamp:one(v,5),stopId:str(one(v,7)),currentStatus:one(v,4),currentStopSequence:one(v,3)};if(one(e,3))u.tripUpdate={trip:trip(msg(t,1)),delay:one(t,5),timestamp:one(t,4),stopTimeUpdate:(t[2]||[]).map(z=>{let s=proto(z),a=msg(s,2),d=msg(s,3);return {stopId:str(one(s,4)),stopSequence:one(s,1),scheduleRelationship:one(s,5),arrival:{delay:one(a,1),time:one(a,2)},departure:{delay:one(d,1),time:one(d,2)}}})};return u})}}
async function read(url){let r=await get(url),b=await r.arrayBuffer(),u=new Uint8Array(b),first=new TextDecoder().decode(u.subarray(0,40)).trimStart();return first.startsWith('{')||first.startsWith('[')?JSON.parse(new TextDecoder().decode(u)):parsePB(b)}
const val=(o,...keys)=>{for(const k of keys)if(o?.[k]!=null)return o[k]};
function ts(x){if(x==null||x==='')return null;let n=Number(x);if(Number.isFinite(n))return n>1e12?n/1000:n;let d=Date.parse(x);return Number.isFinite(d)?d/1000:null}
const age=t=>t==null?Infinity:Date.now()/1000-t;
function signed(x){if(x==null||x==='')return null;let n=Number(x);if(!Number.isFinite(n))return null;return n>2147483647?n%4294967296-4294967296:n}
const daykey=x=>String(x||'').replace(/-/g,'');
const relationship=x=>val(x,'scheduleRelationship','schedule_relationship');
const cancelled=t=>[3,7,'CANCELED','CANCELLED','DELETED','3','7'].includes(relationship(t));
function freshStamp(t){let a=age(t);return a>=-120&&a<=180}
function updateIndex(raw,f){
 const list=new Map();
 for(const e of raw?.entity||[]){
  const u=val(e,'tripUpdate','trip_update'),t=u?.trip,id=val(t,'tripId','trip_id');if(!id)continue;
  const stamp=ts(u.timestamp??raw.header?.timestamp);
  if(!freshStamp(stamp))continue;
  const times=val(u,'stopTimeUpdate','stop_time_update')||[];
  const row={id:String(id),date:daykey(val(t,'startDate','start_date')),time:val(t,'startTime','start_time'),stamp,delay:signed(u.delay),times,cancelled:cancelled(t),operator:f.name};
  const items=list.get(row.id)||[];items.push(row);list.set(row.id,items);
 }
 tripReports.set(f.name,list);
 return list;
}
function exactUpdate(list,id,date,time){
 if(id==null)return null;
 const matches=(list?.get(String(id))||[]).filter(x=>freshStamp(x.stamp)&&(!date||!x.date||x.date===daykey(date))&&(!time||!x.time||x.time===time));
 if(matches.length===1)return matches[0];
 if(date){const exact=matches.filter(x=>x.date===daykey(date));if(exact.length===1)return exact[0]}
 return null; // do not select an arbitrary service day
}
function delayFrom(u,seq){
 if(!u||u.cancelled)return null;
 let candidates=u.times.filter(s=>!([1,2,'SKIPPED','NO_DATA'].includes(relationship(s))));
 let next=candidates.find(s=>ts(s.departure?.time??s.arrival?.time)>=Date.now()/1000-60);
 if(!next&&seq!=null)next=candidates.find(s=>Number(val(s,'stopSequence','stop_sequence'))>=Number(seq));
 return signed(next?.departure?.delay??next?.arrival?.delay??u.delay);
}
function sourceMatches(f,d,op){
 return f.scheduleIds?.includes(d.id)||((f.name==='Renfe AV / LD / MD'||f.name==='Renfe Cercanías')&&d.id.startsWith('es-renfe')&&f.name==='Renfe AV / LD / MD');
}
function realtime(d,op,trip,date,time){
 for(const f of feeds){if(!sourceMatches(f,d,op))continue;const u=exactUpdate(tripReports.get(f.name),trip,date,time);if(u)return u}
 return null;
}
function hasLive(d,op,trip,date){
 return !!trip&&feeds.some(f=>sourceMatches(f,d,op)&&(liveByTrip.get(f.name)?.get(String(trip))||[]).some(v=>freshStamp(v.stamp)&&(!v.date||v.date===daykey(date))));
}
function delayText(d){return d==null?'—':(d>0?'+':'')+Math.round(d/60)+' min'}
function delayColor(d){return d==null?'#fff':d>600?'#b91c1c':d>=120?'#e08a00':d< -60?'#1683b3':'#15803d'}
function normalized(raw,f){
 const list=tripReports.get(f.name);
 return (raw?.entity||[]).flatMap(e=>{
 let v=e.vehicle,p=v?.position;if(!p||p.latitude==null||p.longitude==null)return [];
 let lat=Number(p.latitude),lon=Number(p.longitude);
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<26||lat>48||lon< -20||lon>9)return [];
 let t=v.trip||{},id=val(t,'tripId','trip_id'),date=daykey(val(t,'startDate','start_date'));
 let u=exactUpdate(list,id,date,val(t,'startTime','start_time'));
 if(u?.cancelled||cancelled(t))return [];
 let stamp=ts(v.timestamp??raw.header?.timestamp),label=v.vehicle?.label||v.vehicle?.id||id||e.id;
 let seq=val(v,'currentStopSequence','current_stop_sequence'),delay=delayFrom(u,seq);
 let platform=String(label||'').match(/PLATF\.\s*\(([^)]+)\)/i)?.[1];
 return [{key:f.name+':'+(e.id||id||label)+':'+date,operator:f.name,mode:f.mode,lat,lon,label,route:val(t,'routeId','route_id'),trip:id,date,stamp,stampSource:v.timestamp?'vozidlo':'zdroj',speed:p.speed==null?null:Math.round(p.speed*3.6),stop:val(v,'stopId','stop_id'),platform,state:val(v,'currentStatus','current_status'),delay,times:u?.times||[],delayStamp:u?.stamp,url:f.url}];
 })
}
async function discover(){if(catalog)return;try{let j=await (await get(eus+'data-index-gtfs-rt.json')).json();for(const [name,items] of Object.entries(j.data||{})){const pos=items.find(a=>/vehicle_positions/i.test(a.name)),up=items.find(a=>/trip_updates/i.test(a.name));if(!pos||feeds.some(f=>f.url===pos.url)||/metro bilbao|bilbobus/i.test(name))continue;let mode=/tranv|tram/i.test(name)?'tram':/metro/i.test(name)?'metro':/euskotren/i.test(name)&&!/bus/i.test(name)?'rail':'bus';feeds.push({name,mode,url:pos.url,updates:up?.url})}catalog=true}catch(e){reports.set('Katalog Euskadi','nedostupný – používám známé zdroje')}}
async function load(f){
 const [p,u]=await Promise.allSettled([f.url?read(f.url):Promise.resolve(null),f.updates?read(f.updates):Promise.resolve(null)]);
 if(u.status==='fulfilled'&&u.value)updateIndex(u.value,f);
 if(p.status==='fulfilled'&&p.value){const rows=normalized(p.value,f);data.set(f.name,rows);let lookup=new Map();for(const x of rows){if(!x.trip)continue;let list=lookup.get(String(x.trip))||[];list.push(x);lookup.set(String(x.trip),list)}liveByTrip.set(f.name,lookup);reports.set(f.name,rows.filter(v=>freshStamp(v.stamp)).length+' GPS')}
 else if(f.url)reports.set(f.name,'GPS nedostupné');
 if(u.status==='fulfilled'&&u.value)reports.set(f.name,(reports.get(f.name)||'')+' · '+(tripReports.get(f.name)?.size||0)+' aktualizací');
 draw();
}


let toledoNet=null,toledoTrips=[],toledoPrev=[],toledoDay='',toledoBusy=false;
const tFmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function tClock(){const p=Object.fromEntries(tFmt.formatToParts(new Date()).map(x=>[x.type,x.value]));return {d:p.year+'-'+p.month+'-'+p.day,s:(+p.hour%24)*3600+(+p.minute)*60+(+p.second)}}
function tShift(d,n){let x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)}
function tHH(t){return String(Math.floor(t/3600)%24).padStart(2,'0')+':'+String(Math.floor(t/60)%60).padStart(2,'0')}
async function tData(path){let urls=[new URL('toledo-data/'+path,location.href).href,'https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/toledo-data/'+path];let err;for(let u of urls){try{let r=await fetch(u,{cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}catch(e){err=e}}throw err}
async function loadToledo(force=false){if(toledoBusy)return;let d=tClock().d;if(toledoNet&&toledoDay===d&&!force){drawToledo();return}toledoBusy=true;try{let n=await tData('network.json'),[t,p]=await Promise.all([tData(d+'.json'),tData(tShift(d,-1)+'.json').catch(()=>[])]);toledoNet=n;toledoTrips=t;toledoPrev=p;toledoDay=d;reports.set('Unauto Toledo','270 zastávek · '+t.length+' spojů podle JŘ (nikoli GPS)');draw()}catch(e){reports.set('Unauto Toledo','jízdní řád nedostupný: '+e.message);draw()}finally{toledoBusy=false}}
function tRoute(t){return toledoNet.routes[t[1]]||[t[1],'']}
function tTrip(t){let r=tRoute(t),sec=tClock().s,seq=t[4],next=seq.find(s=>s[1]>=sec)||seq[seq.length-1];panel('<h2>🚌 Unauto '+esc(r[0])+' · '+esc(t[2]||r[1])+'</h2><p>JŘ (odhad) · Zpoždění: —</p>'+ (window.ToledoRT?.html(next[0],r[0])||'') +'<table><thead><tr><th>Zastávka</th><th>Příj.</th><th>Odj.</th></tr></thead><tbody>'+t[4].map(s=>'<tr><td>'+esc(toledoNet.stops[s[0]]?.[0]||s[0])+'</td><td>'+tHH(s[1])+'</td><td>'+tHH(s[2])+'</td></tr>').join('')+'</tbody></table>')}
function tStop(id){let now=tClock().s,n=toledoNet.stops[id],out=[];for(let [list,offset] of [[toledoTrips,0],[toledoPrev,86400]])for(let t of list)for(let s of t[4])if(s[0]===id&&s[2]-offset>=now)out.push([s[2]-offset,t]);out.sort((a,b)=>a[0]-b[0]);panel('<h2>'+esc(n[0])+'</h2><p>Odjezdy podle JŘ · Zpoždění: —</p>'+ (window.ToledoRT?.html(id)||'') +'<table><thead><tr><th>Čas</th><th>Linka</th><th>Směr</th></tr></thead><tbody>'+out.slice(0,50).map(([time,t])=>'<tr><td>'+tHH(time)+'</td><td>'+esc(tRoute(t)[0])+'</td><td>'+esc(t[2]||tRoute(t)[1])+'</td></tr>').join('')+'</tbody></table>'+(!out.length?'<p>Žádné další odjezdy dnes.</p>':''))}
function drawToledo(){toledoBuses.clearLayers();toledoStops.clearLayers();if(!toledoNet)return 0;let q='',now=tClock();let count=0;if(map.getZoom()>=12){for(let [id,s] of Object.entries(toledoNet.stops)){if(!map.getBounds().contains([s[1],s[2]]))continue;let m=L.circleMarker([s[1],s[2]],{interactive:false,bubblingMouseEvents:false,radius:5,color:'#334155',weight:1.5,fillColor:'#fff',fillOpacity:1}).addTo(toledoStops);m.bindTooltip(esc(s[0])+(window.ToledoRT?.label(id)?'<br>'+esc(window.ToledoRT.label(id)):''));registerTap(m,'station',p=>{tap=p;tStop(id)})}}
if(toledoDay!==now.d)return 0;for(let [list,offset] of [[toledoTrips,0],[toledoPrev,86400]])for(let t of list){let sec=now.s+offset,seq=t[4],r=tRoute(t);if(sec<seq[0][1]||sec>seq[seq.length-1][2])continue;if(q&&!['unauto','toledo',...r,t[2]].join(' ').toLowerCase().includes(q))continue;let i=0;while(i+1<seq.length&&seq[i+1][1]<=sec)i++;let s=toledoNet.stops[seq[i][0]];if(!s||!map.getBounds().contains([s[1],s[2]]))continue;let night=/^(LB|N)\d/i.test(r[0]);let m=L.circleMarker([s[1],s[2]],{interactive:false,bubblingMouseEvents:false,radius:map.getZoom()>=11?9:6,color:'#fff',weight:2,dashArray:'2 2',fillColor:night?'#7c3aed':'#2563eb',fillOpacity:.35}).addTo(toledoBuses);m.bindTooltip(esc('Unauto '+r[0]+' · JŘ, ne GPS'));registerTap(m,'planned',p=>{tap=p;tTrip(t)});count++}return count}


function local(t){return t?new Date(t*1000).toLocaleTimeString('cs-CZ',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—'}
function panel(h){L.popup({maxWidth:Math.min(340,innerWidth-45),minWidth:Math.min(210,innerWidth-65),maxHeight:Math.round(innerHeight*.55),closeOnClick:false,autoClose:true}).setLatLng(tap||map.getCenter()).setContent(h).openOn(map)}
function showVehicle(v){let dt=age(v.stamp),state=({0:'Přijíždí',1:'Stojí v zastávce',2:'Na cestě',INCOMING_AT:'Přijíždí',STOPPED_AT:'Stojí v zastávce',IN_TRANSIT_TO:'Na cestě'})[v.state];let rows=v.times.map(s=>'<tr><td>'+esc(window.SpainSchedule?.stopName(v.operator,val(s,'stopId','stop_id'))||val(s,'stopId','stop_id')||val(s,'stopSequence','stop_sequence'))+'</td><td>'+local(ts(s.arrival?.time))+'</td><td>'+local(ts(s.departure?.time))+'</td><td>'+esc(delayText(signed(s.departure?.delay??s.arrival?.delay)))+'</td></tr>').join('');panel('<h2>'+esc(types[v.mode]+' '+(v.label||''))+'</h2><p>'+esc(v.operator)+' · linka '+esc(v.route)+'</p><p>Poloha: '+(dt<=180&&dt>=-120?'čerstvá':v.stamp?'starší':'bez času')+' · '+local(v.stamp)+' ('+v.stampSource+')</p><p>Rychlost: '+esc(v.speed==null?'nezveřejněna':v.speed+' km/h')+' · Zpoždění: '+esc(v.delay==null?'nezveřejněno':delayText(v.delay))+'</p><p>Stav: '+esc(state)+' · zastávka: '+esc(window.SpainSchedule?.stopName(v.operator,v.stop)||v.stop)+(v.platform?' · nástupiště '+esc(v.platform):'')+'</p><p>Číslo spoje: '+esc(v.trip)+'</p>'+(rows?'<table><thead><tr><th>ID zast.</th><th>Příj.</th><th>Odj.</th><th>Zpožd.</th></tr></thead><tbody>'+rows+'</tbody></table>':'<p>Další zastávky nejsou v živém zdroji k dispozici.</p>')+booking(v.operator,v.route,v.label)+'<p class="muted">Zdroj: '+esc(v.operator)+(v.delayStamp?' · zpoždění aktualizováno '+local(v.delayStamp):'')+'</p>')}

colors.cable='#b58c17';types.cable='Lanovka / pozemní lanovka';
const liveMarks=new Map();
function fresh(v){const a=age(v.stamp);return a>=-120&&a<=180}
function draw(){
 const bounds=map.getBounds().pad(.1),keep=new Set();
 for(const v of [...data.values()].flat()){
  if(!fresh(v)||!bounds.contains([v.lat,v.lon]))continue;
  const key=v.key;keep.add(key);let m=liveMarks.get(key);
  if(!m){m=L.circleMarker([v.lat,v.lon],{renderer:liveCanvas,pane:'gps',interactive:false,bubblingMouseEvents:false,radius:map.getZoom()>=11?8:6,color:'#fff',weight:1.6,fillColor:colors[v.mode]||'#64748b',fillOpacity:.98}).addTo(vehicles);registerTap(m,'gps',p=>{tap=p;showVehicle(m.record)});m.bindTooltip('',{direction:'right',offset:[7,0],className:'live-delay'});liveMarks.set(key,m)}
  m.record=v;m.setLatLng([v.lat,v.lon]);m.setRadius(map.getZoom()>=11?8:6);m.setStyle({color:delayColor(v.delay),weight:v.delay==null?1.6:3});m.setTooltipContent(esc(v.delay!=null?delayText(v.delay):v.operator+' '+(v.route||v.label||'')));if(map.getZoom()>=10&&v.delay!=null)m.openTooltip();else m.closeTooltip();
 }
 for(const [key,m] of liveMarks)if(!keep.has(key)){vehicles.removeLayer(m);liveMarks.delete(key)}
 drawToledo();
 const all=[...data.values()].flat().filter(fresh),updates=[...tripReports.values()].reduce((n,m)=>n+[...m.values()].filter(a=>a.some(x=>freshStamp(x.stamp))).length,0);liveStatus=(all.length?'GPS: '+all.length:'GPS: bez čerstvých poloh')+' · živé aktualizace: '+updates;
 status();
}
async function refresh(){if(busy)return;busy=true;try{const initial=feeds.slice(), discovery=discover();const run=async pending=>Promise.all(Array.from({length:8},async()=>{while(pending.length)await load(pending.shift())}));await run(initial.slice());await discovery;await run(feeds.filter(f=>!initial.includes(f)));}finally{busy=false;draw();window.SpainSchedule?.render()}}
map.on('moveend',draw);
window.SpainSchedule.init({map,colors,registerTap,panel:(h,p)=>{tap=p||map.getCenter();panel(h)},booking,status:s=>{planStatus=s;status()},live:()=>[...data.values()].flat().filter(fresh),realtime,hasLive,delayText,delayColor});
loadToledo();refresh();setInterval(()=>{if(!document.hidden){loadToledo();draw()}},15000);setInterval(()=>{if(!document.hidden)refresh()},30000);
