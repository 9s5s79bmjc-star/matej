/* USA nationwide real-time map: public sources only. */
const $=id=>document.getElementById(id),esc=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const map=L.map('map',{preferCanvas:true,closePopupOnClick:false,zoomControl:false,touchZoom:true,scrollWheelZoom:true,worldCopyJump:true,minZoom:2,maxZoom:19,tapTolerance:20});
const views={usa:[39,-99,4],alaska:[63,-151,5],hawaii:[20.8,-157,7],newyork:[40.73,-73.98,11],washington:[38.9,-77.03,11],boston:[42.36,-71.06,11],chicago:[41.88,-87.63,11],losangeles:[34.05,-118.24,10],seattle:[47.61,-122.33,10],sanfrancisco:[37.77,-122.42,11],miami:[25.77,-80.2,10]};
const view=new URLSearchParams(location.search).get('view');if(views[view])map.setView(views[view].slice(0,2),views[view][2]);else map.fitBounds([[18,-178],[71,-62]],{padding:[8,14]});
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap · <a href="https://amtraker.com/">Amtraker (ODC-By)</a> · <a href="https://mobilitydatabase.org/">Mobility Database</a> · FlixBus/Greyhound GTFS · veřejné zdroje dopravců'}).addTo(map);
const colors={rail:'#dc2626',bus:'#2563eb',metro:'#9333ea',tram:'#ea580c',trolley:'#059669',ferry:'#0891b2',cable:'#b58c17',other:'#64748b'},types={rail:'Vlak',bus:'Autobus',metro:'Metro',tram:'Tramvaj',trolley:'Trolejbus',ferry:'Trajekt',cable:'Lanovka',other:'MHD'};
map.createPane('scheduled');map.getPane('scheduled').style.zIndex=430;map.createPane('gps');map.getPane('gps').style.zIndex=450;
const liveCanvas=L.canvas({pane:'gps',padding:.15,tolerance:4}),vehicles=L.layerGroup().addTo(map),liveMarks=new Map(),tapTargets=new Map();
function registerTap(marker,kind,open){tapTargets.set(marker,{kind,open});marker.on('remove',()=>tapTargets.delete(marker));marker.on('add',()=>tapTargets.set(marker,{kind,open}))}
map.on('click',e=>{let best=null,score=Infinity;for(const [m,z] of tapTargets){if(!map.hasLayer(m))continue;const p=map.latLngToContainerPoint(m.getLatLng()),d=Math.hypot(p.x-e.containerPoint.x,p.y-e.containerPoint.y);if(d>Math.max(z.kind==='station'?17:22,m.getRadius()+8))continue;const rank=d+(z.kind==='station'?5:z.kind==='gps'?-1:0);if(rank<score){score=rank;best=[m,z]}}if(best)best[1].open(best[0].getLatLng());else map.closePopup()});
function panel(h,p){L.popup({maxWidth:Math.min(355,innerWidth-45),minWidth:Math.min(210,innerWidth-65),maxHeight:Math.round(innerHeight*.55),closeOnClick:false,autoClose:true}).setLatLng(p||map.getCenter()).setContent(h).openOn(map)}
const sleeper=s=>/auto train|california zephyr|cardinal|city of new orleans|coast starlight|crescent|empire builder|floridian|lake shore limited|silver meteor|southwest chief|sunset limited|texas eagle/i.test(s);
function booking(op='',route='',head='',website=''){const s=[op,route,head].join(' '),p=[[/greyhound/i,'Greyhound','https://www.greyhound.com/'],[/flix/i,'FlixBus','https://www.flixbus.com/'],[/amtrak/i,'Amtrak','https://www.amtrak.com/'],[/brightline/i,'Brightline','https://www.gobrightline.com/'],[/alaska railroad/i,'Alaska Railroad','https://www.alaskarailroad.com/'],[/jefferson lines/i,'Jefferson Lines','https://www.jeffersonlines.com/'],[/peter pan/i,'Peter Pan','https://peterpanbus.com/'],[/trailways/i,'Trailways','https://trailways.com/'],[/megabus/i,'Megabus','https://us.megabus.com/'],[/coach usa/i,'Coach USA','https://www.coachusa.com/'],[/virginia breeze/i,'Virginia Breeze','https://virginiabreeze.org/'],[/bustang/i,'Bustang','https://ridebustang.com/'],[/ourbus/i,'OurBus','https://www.ourbus.com/'],[/redcoach/i,'RedCoach','https://www.redcoachusa.com/'],[/indian trails/i,'Indian Trails','https://www.indiantrails.com/'],[/barons bus/i,'Barons Bus','https://baronsbus.com/'],[/salt lake express/i,'Salt Lake Express','https://saltlakeexpress.com/'],[/concord coach/i,'Concord Coach Lines','https://concordcoachlines.com/']].find(x=>x[0].test(s))||(/^https:\/\//i.test(website)?[null,op,website]:null);return p?'<p><b>Jízdenky / rezervace:</b> <a target="_blank" rel="noopener" href="'+esc(p[2])+'">'+esc(p[1])+'</a></p><p class="muted">Skutečná volná místa a ceny se musí ověřit v prodeji.</p>':''}
let planStatus='JŘ: načítám',liveStatus='GPS: načítám';function status(){ $('status').textContent=liveStatus+' · '+planStatus }
const val=(o,...keys)=>{for(const k of keys)if(o?.[k]!=null)return o[k]};
const num=x=>x==null||x===''||!Number.isFinite(Number(x))?null:Number(x);
const ts=x=>{if(x==null||x==='')return null;const n=Number(x);if(Number.isFinite(n))return n>1e12?n/1000:n;const d=Date.parse(x);return Number.isFinite(d)?d/1000:null};
const age=t=>t==null?Infinity:Date.now()/1000-t;
const daykey=x=>String(x||'').replace(/-/g,'');
const norm=x=>String(x??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const freshStamp=(t,limit=240)=>age(t)>=-120&&age(t)<=limit;
const signed=x=>{let n=num(x);return n!=null&&n>2147483647?n%4294967296-4294967296:n};
const delayText=d=>d==null?'—':(d>0?'+':'')+Math.round(d/60)+' min';
const delayColor=d=>d==null?'#fff':d>600?'#b91c1c':d>=120?'#e08a00':d< -60?'#1683b3':'#15803d';
function goodPosition(lat,lon){return Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=14&&lat<=85&&(lon>=-180&&lon<=-45||lon>=165&&lon<=180)}
async function get(url){let r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(18000)});if(!r.ok)throw Error('HTTP '+r.status);return r}
async function json(url){return (await get(url)).json()}
function proto(buf){ // Minimal standard GTFS-Realtime protobuf reader, independent of external decoder
let bytes=buf instanceof Uint8Array?buf:new Uint8Array(buf),p=0,out={};
function v(){let n=0n,s=0n;for(let i=0;i<10;i++){if(p>=bytes.length)throw Error('truncated');let b=bytes[p++];n|=BigInt(b&127)<<s;if(b<128)return n>BigInt(Number.MAX_SAFE_INTEGER)?Number(BigInt.asIntN(32,n)):Number(n);s+=7n}throw Error('varint')}
while(p<bytes.length){let k=v(),f=Math.floor(k/8),w=k%8,x;if(!f)throw Error('invalid field');if(w===0)x=v();else if(w===2){let n=v();if(p+n>bytes.length)throw Error('truncated');x=bytes.subarray(p,p+n);p+=n}else if(w===5){x=new DataView(bytes.buffer,bytes.byteOffset+p,4).getFloat32(0,true);p+=4}else if(w===1){p+=8;continue}else throw Error('wire');(out[f]??=[]).push(x)}return out}
const str=x=>x instanceof Uint8Array?new TextDecoder().decode(x):x, one=(o,k)=>o?.[k]?.[0], msg=(o,k)=>one(o,k) instanceof Uint8Array?proto(one(o,k)):{};
function trip(t){return {tripId:str(one(t,1)),routeId:str(one(t,5)),startDate:str(one(t,3)),startTime:str(one(t,2)),scheduleRelationship:one(t,4)}}
function parsePB(buffer){const root=proto(buffer),head=msg(root,1);return {header:{timestamp:one(head,3)},entity:(root[2]||[]).map(b=>{let e=proto(b),v=msg(e,4),t=msg(e,3),pos=msg(v,2),veh=msg(v,8),u={id:str(one(e,1))};if(one(e,4))u.vehicle={trip:trip(msg(v,1)),position:{latitude:one(pos,1),longitude:one(pos,2),bearing:one(pos,3),speed:one(pos,5)},vehicle:{id:str(one(veh,1)),label:str(one(veh,2))},timestamp:one(v,5),stopId:str(one(v,7)),currentStatus:one(v,4),currentStopSequence:one(v,3)};if(one(e,3))u.tripUpdate={trip:trip(msg(t,1)),delay:one(t,5),timestamp:one(t,4),stopTimeUpdate:(t[2]||[]).map(z=>{let s=proto(z),a=msg(s,2),d=msg(s,3);return {stopId:str(one(s,4)),stopSequence:one(s,1),scheduleRelationship:one(s,5),arrival:{delay:one(a,1),time:one(a,2)},departure:{delay:one(d,1),time:one(d,2)}}})};return u})}}
async function read(url){let r=await get(url),b=await r.arrayBuffer(),u=new Uint8Array(b),first=new TextDecoder().decode(u.subarray(0,40)).trimStart();return first.startsWith('{')||first.startsWith('[')?JSON.parse(new TextDecoder().decode(u)):parsePB(b)}

const feeds=[];const add=(id,name,mode,url,updates,scheduleIds=[],bounds=null)=>feeds.push({id,name,mode,url,updates,scheduleIds,bounds,overview:true,seed:true});
add('brightline-direct','Brightline Trains','rail','https://feed.gobrightline.com/position_updates.pb','https://feed.gobrightline.com/trip_updates.pb',['mdb-1126'],[25,-82,29,-79]);
add('mbta','MBTA Boston','other','https://cdn.mbta.com/realtime/VehiclePositions.pb','https://cdn.mbta.com/realtime/TripUpdates.pb',['mdb-437'],[41.5,-72.2,43,-70]);
add('seattle','King County Metro / Sound Transit','other','https://s3.amazonaws.com/kcm-alerts-realtime-prod/vehiclepositions.pb','https://s3.amazonaws.com/kcm-alerts-realtime-prod/tripupdates.pb',[],[47,-123,48.2,-121.4]);
add('denver','Denver RTD','other','https://open-data.rtd-denver.com/files/gtfs-rt/rtd/VehiclePosition.pb',null,[],[39.1,-105.6,40.5,-104.3]);
add('milwaukee','Milwaukee MCTS','bus','https://realtime.ridemcts.com/gtfsrt/vehicles',null,[],[42.8,-88.2,43.3,-87.7]);
add('orlando','Orlando LYNX','bus','https://gtfsrt.golynx.com/gtfsrt/GTFS_VehiclePositions.pb',null,[],[28,-82,29,-80.7]);
add('charlotte','Charlotte CATS','other','https://gtfsrealtime.ridetransit.org/GTFSRealTime/Vehicle/VehiclePositions.pb',null,[],[34.8,-81.4,35.6,-80.4]);
add('minneapolis','Minneapolis Metro Transit','other','https://svc.metrotransit.org/mtgtfs/vehiclepositions.pb',null,[],[44.5,-94,45.4,-92.5]);
add('austin','Austin CapMetro','other','https://data.texas.gov/download/eiei-9rpf',null,[],[29.9,-98.1,30.8,-97.3]);
add('pittsburgh','Pittsburgh PRT','bus','https://truetime.portauthority.org/gtfsrt-bus/vehicles',null,[],[40.1,-80.5,40.8,-79.4]);
add('septa-bus','Philadelphia SEPTA bus','bus','https://www3.septa.org/gtfsrt/septa-pa-us/Vehicle/rtVehiclePosition.pb',null,[],[39.6,-76,40.5,-74.7]);
add('septa-rail','Philadelphia SEPTA rail','rail','https://www3.septa.org/gtfsrt/septarail-pa-us/Vehicle/rtVehiclePosition.pb',null,[],[39.4,-76,40.5,-74.6]);
const mta='https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/';
for(const a of ['gtfs','gtfs-ace','gtfs-bdfm','gtfs-g','gtfs-jz','gtfs-l','gtfs-nqrw','gtfs-si'])add('mta-'+a,'MTA NYC subway','metro',mta+'nyct%2F'+a,mta+'nyct%2F'+a,['mdb-516'],[40.45,-74.3,40.95,-73.65]);
add('mta-lirr','MTA Long Island Rail Road','rail',mta+'lirr%2Fgtfs-lirr',mta+'lirr%2Fgtfs-lirr',[],[40.45,-74.3,41.2,-71.6]);
add('mta-mnr','MTA Metro-North Railroad','rail',mta+'mnr%2Fgtfs-mnr',mta+'mnr%2Fgtfs-mnr',[],[40.45,-74.5,42,-72.5]);
let data=new Map(),tripReports=new Map(),liveByTrip=new Map(),reports=new Map(),amtrakRows=[],catalogAt=0,busy=false,umoBusy=false;
const relations=t=>val(t,'scheduleRelationship','schedule_relationship');
const cancelled=t=>[3,7,'3','7','CANCELED','CANCELLED','DELETED'].includes(relations(t));
function updateIndex(raw,f){
 const list=new Map();for(const e of raw?.entity||[]){
 const u=val(e,'tripUpdate','trip_update'),t=u?.trip,id=val(t,'tripId','trip_id');if(!id)continue;
 const stamp=ts(u.timestamp??raw.header?.timestamp);if(!freshStamp(stamp))continue;
 const row={id:String(id),date:daykey(val(t,'startDate','start_date')),time:val(t,'startTime','start_time'),stamp,delay:signed(u.delay),times:val(u,'stopTimeUpdate','stop_time_update')||[],cancelled:cancelled(t),operator:f.name};
 const items=list.get(row.id)||[];items.push(row);list.set(row.id,items)}
 tripReports.set(f.id,list);return list
}
function exactUpdate(list,id,date,time){if(!id)return null;const a=(list?.get(String(id))||[]).filter(x=>freshStamp(x.stamp)&&(!date||!x.date||x.date===daykey(date))&&(!time||!x.time||x.time===time));if(a.length===1)return a[0];if(date){const b=a.filter(x=>x.date===daykey(date));if(b.length===1)return b[0]}return null}
function sourceMatches(f,d){return f.scheduleIds?.includes(d.id)}
function realtime(d,op,trip,date,time){for(const f of feeds){if(!sourceMatches(f,d))continue;const u=exactUpdate(tripReports.get(f.id),trip,date,time);if(u)return u}return null}
function hasLive(d,op,trip,date,num){
 if(d.id==='mdb-11'&&num&&amtrakRows.some(v=>freshStamp(v.stamp,600)&&v.trainNum===String(num)&&v.originDate===daykey(date)))return true;
 return !!trip&&feeds.some(f=>sourceMatches(f,d)&&(liveByTrip.get(f.id)?.get(String(trip))||[]).some(v=>freshStamp(v.stamp)&&(!v.date||v.date===daykey(date))))
}
function delayFrom(u,seq){
 if(!u||u.cancelled)return null;const a=u.times.filter(s=>![1,2,'SKIPPED','NO_DATA'].includes(relations(s)));
 let next=a.find(s=>ts(s.departure?.time??s.arrival?.time)>=Date.now()/1000-60);
 if(!next&&seq!=null)next=a.find(s=>Number(val(s,'stopSequence','stop_sequence'))>=Number(seq));
 return signed(next?.departure?.delay??next?.arrival?.delay??u.delay)
}
function normalized(raw,f){
 return (raw?.entity||[]).flatMap(e=>{
 let v=e.vehicle,p=v?.position;if(!p)return [];let lat=num(p.latitude),lon=num(p.longitude);if(!goodPosition(lat,lon))return [];
 let t=v.trip||{},id=val(t,'tripId','trip_id'),date=daykey(val(t,'startDate','start_date')),u=exactUpdate(tripReports.get(f.id),id,date,val(t,'startTime','start_time'));
 if(u?.cancelled||cancelled(t))return [];
 let stamp=ts(v.timestamp??raw.header?.timestamp);if(!freshStamp(stamp))return [];
 let label=v.vehicle?.label||v.vehicle?.id||id||e.id,route=val(t,'routeId','route_id'),seq=val(v,'currentStopSequence','current_stop_sequence');
 let mode=window.USASchedule?.modeFor(f.scheduleIds,route)||(f.id==='mbta'?(/^(Red|Orange|Blue)$/i.test(route)?'metro':/^Green/i.test(route)?'tram':/^CR-/i.test(route)?'rail':/^Boat/i.test(route)?'ferry':'bus'):f.mode)||'other';
 return [{key:f.id+':'+(e.id||id||label)+':'+date,operator:f.name,source:f.name,mode,lat,lon,label,route,trip:id,date,stamp,speed:p.speed==null?null:Math.round(p.speed*3.6),stop:val(v,'stopId','stop_id'),state:val(v,'currentStatus','current_status'),delay:delayFrom(u,seq),times:u?.times||[],delayStamp:u?.stamp}];
 })
}
function updateRows(f,rows){data.set(f.id,rows);const ix=new Map();for(const x of rows){if(!x.trip)continue;const a=ix.get(String(x.trip))||[];a.push(x);ix.set(String(x.trip),a)}liveByTrip.set(f.id,ix)}
function inferMode(s){return /subway|metro rail/i.test(s)?'metro':/ferry|water taxi/i.test(s)?'ferry':/streetcar|tram|light rail/i.test(s)?'tram':/rail|train/i.test(s)?'rail':/bus/i.test(s)?'bus':'other'}
async function catalog(){
 if(Date.now()-catalogAt<300000)return;catalogAt=Date.now();
 try{
 let c;try{c=await json(new URL('usa-data/catalog.json',location.href).href)}catch{c=await json('https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/usa-data/catalog.json')}
 for(const x of c.realtime||[]){if(!x.url&&!x.updates)continue;const same=feeds.find(f=>(x.url&&(x.url===f.url||x.url===f.updates))||(x.updates&&(x.updates===f.url||x.updates===f.updates)));
 if(same){same.scheduleIds=[...new Set([...(same.scheduleIds||[]),...(x.scheduleIds||[])])];if(!same.updates&&x.updates)same.updates=x.updates;if(!same.url&&x.url)same.url=x.url;continue}
 if(feeds.some(f=>f.id===x.id))continue;feeds.push({...x,mode:inferMode(x.name)});
 }
 }catch(e){catalogAt=Date.now()-240000}
}
async function load(f){
 try{
 const v=f.url?read(f.url):Promise.resolve(null),u=f.updates===f.url?v:f.updates?read(f.updates):Promise.resolve(null);
 const [p,q]=await Promise.allSettled([v,u]);
 if(q.status==='fulfilled'&&q.value)updateIndex(q.value,f);
 if(p.status==='fulfilled'&&p.value){if(!f.updates)updateIndex(p.value,f);updateRows(f,normalized(p.value,f))}
 reports.set(f.id,!!(p.status==='fulfilled'&&p.value||q.status==='fulfilled'&&q.value));
 }catch(e){reports.set(f.id,false)}
}
function eventDifference(a,b){const x=ts(a),y=ts(b);return x!=null&&y!=null&&Math.abs(x-y)<172800?Math.round(x-y):null}
async function amtrak(){
 try{
 let j;try{j=await json('https://api.amtraker.com/v3/trains')}catch{j=await json('https://api-v3.amtraker.com/v3/trains')}
 amtrakRows=Object.values(j).flat().flatMap(a=>{
 if(!a||!goodPosition(num(a.lat),num(a.lon)))return [];
 let stamp=ts(a.lastValTS??a.updatedAt);if(!freshStamp(stamp,600))return [];
 const all=Array.isArray(a.stations)?a.stations:[],event=all.find(s=>s.code===a.eventCode)||all.find(s=>s.status==='Enroute'||s.status==='Station');
 const delay=eventDifference(event?.arr,event?.schArr)??eventDifference(event?.dep,event?.schDep);
 let d=all[0]?.schDep,originDate=typeof d==='string'&&/^\d{4}-\d\d-\d\d/.test(d)?daykey(d.slice(0,10)):'';
 return [{key:'amtraker:'+a.trainID,operator:a.provider||'Amtrak',mode:'rail',source:'Amtraker (ODC-By)',lat:Number(a.lat),lon:Number(a.lon),stamp,limit:600,label:(a.provider||'Amtrak')+' '+a.trainNum,trainNum:String(a.trainNumRaw||a.trainNum),originDate,route:a.routeName,head:a.origName+' → '+a.destName,speed:a.velocity==null?null:Math.round(a.velocity*1.609344),delay,stop:a.eventName,platform:event?.platform,statusMsg:a.statusMsg,stations:all,night:sleeper(a.routeName||'')}]
 });
 updateRows({id:'amtrak'},amtrakRows);draw()
 }catch(e){reports.set('amtrak',false)}
}
const arr=x=>Array.isArray(x)?x:x?[x]:[];
const umoBase='https://retro.umoiq.com/service/publicJSONFeed?';
const usStates=/^(Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|District of Columbia|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming)$/i;
async function umo(){
 if(umoBusy)return;umoBusy=true;try{
 const j=await json(umoBase+'command=agencyList'),agencies=arr(j.agency).filter(a=>/^(US|USA|United States)$/i.test(a.country||'')||usStates.test(a.regionTitle||''));
 const pending=agencies.slice();await Promise.all(Array.from({length:5},async()=>{while(pending.length){const a=pending.shift();try{const d=await json(umoBase+'command=vehicleLocations&t=0&a='+encodeURIComponent(a.tag));
 const rows=arr(d.vehicle).flatMap(v=>{let lat=num(v.lat),lon=num(v.lon),age=num(v.secsSinceReport);if(!goodPosition(lat,lon)||age==null||age<0||age>180)return [];return [{key:'umo:'+a.tag+':'+v.id,operator:a.title||a.tag,mode:/streetcar|tram|light rail/i.test(a.title)?'tram':'bus',source:'Umo IQ / '+(a.title||a.tag),lat,lon,label:v.id,route:v.routeTag,stamp:Date.now()/1000-age,delay:null,times:[],speed:null}]});
 updateRows({id:'umo:'+a.tag},rows)}catch{}}}));
 }catch{}finally{umoBusy=false;draw()}
}
function local(t,tz){if(!t)return '—';try{return new Date(t*1000).toLocaleTimeString('en-US',{timeZone:tz||'America/New_York',hour:'2-digit',minute:'2-digit',hour12:false})}catch{return new Date(t*1000).toISOString().slice(11,16)+' UTC'}}
function stationTime(x,tz){return x?local(ts(x),tz):'—'}
function showVehicle(v,p){
 const rows=v.stations? v.stations.map(s=>'<tr><td>'+esc(s.name||s.code)+(s.platform?'<br><small>Platform '+esc(s.platform)+'</small>':'')+'</td><td>'+esc(stationTime(s.schArr||s.schDep,s.tz))+'</td><td>'+esc(stationTime(s.arr||s.dep,s.tz))+'</td><td>'+esc(delayText(eventDifference(s.arr,s.schArr)??eventDifference(s.dep,s.schDep)))+'</td></tr>').join(''):(v.times||[]).map(s=>'<tr><td>'+esc(window.USASchedule?.stopName(v.operator,val(s,'stopId','stop_id'))||val(s,'stopId','stop_id')||val(s,'stopSequence','stop_sequence'))+'</td><td>—</td><td>'+esc(ts(s.departure?.time??s.arrival?.time)?new Date(ts(s.departure?.time??s.arrival?.time)*1000).toLocaleTimeString('cs-CZ',{timeZone:'UTC',hour:'2-digit',minute:'2-digit'})+' UTC':'—')+'</td><td>'+esc(delayText(signed(s.departure?.delay??s.arrival?.delay)))+'</td></tr>').join('');
 panel('<h2>'+esc(types[v.mode]+' '+v.label)+'</h2><p>'+esc(v.operator)+' · '+esc(v.route)+'</p>'+(v.head?'<p>'+esc(v.head)+'</p>':'')+'<p>Poslední GPS hlášení: před '+Math.max(0,Math.round(age(v.stamp)))+' s</p><p><b>Zpoždění: '+esc(delayText(v.delay))+'</b> · rychlost: '+esc(v.speed==null?'neznámá':v.speed+' km/h')+'</p><p>Stanice: '+esc(v.stop)+(v.platform?' · nástupiště '+esc(v.platform):'')+'</p>'+(v.night?'<p><b>🌙 Noční dálkový vlak · lůžkové vozy</b><br>Roomette / Bedroom podle nabídky Amtraku; dostupnost ověřit v rezervaci.</p>':'')+(v.statusMsg?'<p>'+esc(v.statusMsg)+'</p>':'')+(rows?'<table><thead><tr><th>Zastávka</th><th>JŘ</th><th>Živě</th><th>Zpožd.</th></tr></thead><tbody>'+rows+'</tbody></table>':'<p>Zastávkové časy v tomto živém zdroji nejsou.</p>')+booking(v.operator,v.route,v.head)+(window.USAReservations?.matchLive(v)||'')+'<p class="muted">Zdroj: '+esc(v.source)+'</p>',p);
}
function draw(){
 const bounds=map.getBounds().pad(.1),keep=new Set(),seen=new Set();let all=0;
 for(const v of [...data.values()].flat()){
 if(!freshStamp(v.stamp,v.limit||240))continue;all++;
 if(!bounds.contains([v.lat,v.lon]))continue;
 const dup=[v.mode,norm(v.operator),norm(v.label),v.lat.toFixed(4),v.lon.toFixed(4)].join('|');if(seen.has(dup))continue;seen.add(dup);
 let m=liveMarks.get(v.key);keep.add(v.key);
 if(!m){m=L.circleMarker([v.lat,v.lon],{renderer:liveCanvas,pane:'gps',interactive:false,bubblingMouseEvents:false,radius:map.getZoom()>=11?8:6,color:'#fff',weight:2,fillColor:colors[v.mode]||colors.other,fillOpacity:.98}).addTo(vehicles);
 m.bindTooltip('',{direction:'right',offset:[7,0],className:'live-delay'});registerTap(m,'gps',p=>showVehicle(m.record,p));liveMarks.set(v.key,m)}
 m.record=v;m.setLatLng([v.lat,v.lon]);m.setRadius((map.getZoom()>=11?8:6)+(v.night?2:0));m.setStyle({color:delayColor(v.delay),weight:v.delay==null?1.6:3,fillColor:colors[v.mode]||colors.other});
 m.setTooltipContent(esc(v.delay!=null?delayText(v.delay):v.operator+' '+(v.route||v.label||'')));if(map.getZoom()>=10&&v.delay!=null)m.openTooltip();else m.closeTooltip()
 }
 for(const [k,m] of liveMarks)if(!keep.has(k)){vehicles.removeLayer(m);liveMarks.delete(k)}
 const updates=[...tripReports.values()].reduce((n,m)=>n+[...m.values()].filter(a=>a.some(x=>freshStamp(x.stamp))).length,0);
 liveStatus=(all?'GPS: '+all+' vozidel':'GPS: bez čerstvých poloh')+' · živé aktualizace: '+updates;status()
}
function visibleFeed(f){const b=f.bounds,v=map.getBounds().pad(.15);return f.seed||Array.isArray(b)&&b[0]<=v.getNorth()&&b[2]>=v.getSouth()&&b[1]<=v.getEast()&&b[3]>=v.getWest()&&(map.getZoom()>=7||f.overview)||(!b&&map.getZoom()>=9&&f.overview)}
async function refresh(){if(busy)return;busy=true;try{
 const seeds=feeds.filter(f=>f.seed&&visibleFeed(f));const cat=catalog(),rail=amtrak();const run=async a=>{let q=a.slice();await Promise.all(Array.from({length:8},async()=>{while(q.length){await load(q.shift());draw()}}))};
 await run(seeds);await cat;await run(feeds.filter(f=>!f.seed&&visibleFeed(f)));await rail;
 }finally{busy=false;draw();window.USASchedule?.render()}}
window.USASchedule.init({map,colors,registerTap,panel,booking,sleeper,status:s=>{planStatus=s;status()},live:()=>[...data.values()].flat().filter(v=>freshStamp(v.stamp,v.limit||240)),realtime,hasLive,delayText,delayColor});
map.on('moveend',()=>{draw();refresh()});
refresh();umo();setInterval(()=>{if(!document.hidden){draw();window.USASchedule.render()}},15000);
setInterval(()=>{if(!document.hidden)refresh()},45000);setInterval(()=>{if(!document.hidden)umo()},120000);
