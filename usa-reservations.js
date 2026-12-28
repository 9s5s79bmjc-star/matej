/* Dated public booking itineraries. GPS/schedule are preferred. A booking
   offer is not evidence that a specific vehicle or a berth is available. */
(function(){
'use strict';
let catalog=null,connections=null,rows=[],rmap=new Map(),marks=new Map(),layer,renderer,lastFetch=0,busy=false;
const norm=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const esc=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function opkey(op){let x=norm(op);if(x.includes('greyhound'))return 'greyhound';if(x.includes('flixbus'))return 'flixbus';if(x.includes('amtrak'))return 'amtrak';if(x.includes('peterpan'))return 'peterpan';if(x.includes('brightline'))return 'brightline';if(x.includes('megabus'))return 'megabus';return x}
const nearby=(a,b)=>Math.hypot((a[1]-b[1])*111,(a[2]-b[2])*111*Math.cos((a[1]+b[1])*Math.PI/360))<=35;
const safe=u=>{try{let x=new URL(u);return x.protocol==='https:'&&x.hostname==='www.busbud.com'?x.href:null}catch{return null}};
const key=r=>[r.route,r.date,opkey(r.operator),r.dep,r.arr,r.from,r.to].join('|');
const night=r=>Number(r.dep.slice(0,2))>=22||Number(r.dep.slice(0,2))<5||Number(r.arr.slice(0,2))<5||r.arr<r.dep||r.arrivalEpoch-r.departureEpoch>86400;
async function get(name){let err;for(let u of [new URL('usa-bookings/'+name,location.href).href,'https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/usa-bookings/'+name])try{let r=await fetch(u,{cache:'no-cache',signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('HTTP '+r.status);return r.json()}catch(e){err=e}throw err}
async function refresh(){if(busy)return;busy=true;try{
 const [c,d]=await Promise.all([get('catalog.json'),get('rows.json')]);if(!c.places||!Array.isArray(c.routes)||!Array.isArray(d.rows))throw Error('schema');
 catalog=c;rmap=new Map(c.routes.map(x=>[x.id,x]));
 rows=[...new Map(d.rows.filter(x=>rmap.has(x.route)&&safe(x.url)&&Number.isFinite(x.departureEpoch)&&Number.isFinite(x.arrivalEpoch)&&x.arrivalEpoch>x.departureEpoch&&x.arrivalEpoch>x.departureEpoch&&x.arrivalEpoch-x.departureEpoch<=432000).map(x=>[key(x),x])).values()];
 lastFetch=Date.now();render();get('connections.json').then(x=>{if(x.places&&Array.isArray(x.journeys))connections=x}).catch(()=>{});
 }catch(e){console.warn('Booking observations not refreshed',e.message)}finally{busy=false}
}
function endDate(r,place){try{return new Intl.DateTimeFormat('sv-SE',{timeZone:place[3],year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(r.arrivalEpoch*1000))}catch{return '—'}}
function item(r){let route=rmap.get(r.route),a=catalog.places[route.a],b=catalog.places[route.b];return '<div style="padding:5px 0;border-top:1px solid #e6eaef"><b>'+esc(r.operator)+' · '+esc(a[0])+' → '+esc(b[0])+'</b>'+(night(r)?' 🌙':'')+'<br>'+esc(r.date)+' '+esc(r.dep)+' → '+esc(endDate(r,b))+' '+esc(r.arr)+'<br><a href="'+esc(safe(r.url))+'" target="_blank" rel="noopener">Ověřit nabídku / rezervaci</a><br><small>Záznam '+esc(r.observed||'—')+' · aktuální dostupnost neověřena</small></div>'}
function list(found,label='Dříve zveřejněné rezervační nabídky'){
 if(!catalog||!found.length)return '';
 let sorted=[...new Map(found.map(r=>[key(r),r])).values()].sort((a,b)=>a.departureEpoch-b.departureEpoch);
 return '<p><b>'+esc(label)+'</b></p>'+sorted.slice(0,16).map(item).join('')+(sorted.length>16?'<small>Další nabídky na stránce prodejce.</small>':'')+'<p class="muted">Jde o datované nabídky, nikoli živou kontrolu volných míst, třídy či ceny.</p>'
}
const https=u=>{try{let x=new URL(u);return x.protocol==='https:'?x.href:null}catch{return null}};
function bookingSearch(op,from,to,date,mode){
 const query=[op,from,to,date,mode==='rail'?'train tickets':mode==='ferry'?'ferry tickets':'bus tickets'].filter(Boolean).join(' ');
 if(!query.trim())return '';
 const u='https://www.google.com/search?q='+encodeURIComponent(query);
 const official=connections?.operators?.find(o=>opkey(o.name)===opkey(op))?.urls?.map(https).find(Boolean);
 return '<p><b>Jízdné / rezervace:</b> <a href="'+esc(u)+'" target="_blank" rel="noopener">Vyhledat '+esc(op||'spoj')+' · '+esc(date||'aktuální den')+'</a>'+(official?' · <a href="'+esc(official)+'" target="_blank" rel="noopener">Web dopravce</a>':'')+'<br><small>'+esc([from,to].filter(Boolean).join(' → '))+' · Vyhledávací odkaz, nikoli potvrzená rezervace. U MHD se místa zpravidla nerezervují.</small></p>';
}
function searchOptions(op,d,p,r,date){
 if(!d||!p||!r||!p[2]?.length)return '';
 const st=d.stops[p[2][0][0]],en=d.stops[p[2].at(-1)[0]];if(!st||!en)return '';
 let html='',from=st[0],to=en[0];
 if(catalog&&['rail','bus'].includes(r[2])){
  let match=catalog.routes.filter(x=>x.kind===r[2]&&nearby(st,catalog.places[x.a])&&nearby(en,catalog.places[x.b])).sort((a,b)=>a.priority-b.priority);
  let q=match.find(x=>x.priority===1&&x.urls.some(safe));
  if(q){let a=catalog.places[q.a],b=catalog.places[q.b],u=q.urls.find(safe);html='<p><b>Vyhledat trasu u prodejce:</b> <a href="'+esc(u)+'" target="_blank" rel="noopener">'+esc(a[0])+' → '+esc(b[0])+'</a><br><small>Prodej a volná místa neověřeny.</small></p>'}
 }
 if(connections){let k=opkey(op);
  const candidates=connections.journeys.filter(j=>opkey(j[0])===k&&j[1]===r[2]);
  for(let j of candidates){let a=j[2].find(i=>connections.places[i]&&nearby(st,connections.places[i])),b=[...j[2]].reverse().find(i=>connections.places[i]&&nearby(en,connections.places[i]));
   if(!a||!b||a===b||j[2].indexOf(a)>=j[2].lastIndexOf(b))continue;
   from=connections.places[a][0];to=connections.places[b][0];let u=https(j[3]);
   if(u)html+='<p><a href="'+esc(u)+'" target="_blank" rel="noopener">Zdroj dopravce / jízdné</a></p>';break;
  }
 }
 return html+bookingSearch(op,from,to,date,r[2]);
}
function matchSchedule(op,d,p,start,sec,r){
 if(!p||!d)return '';
 let k=opkey(op),base=Date.now()/1000+start-sec;
 const ss=p[2].map(x=>({stop:d.stops[x[0]],a:base+x[1],b:base+x[2]}));
 let date;try{date=new Intl.DateTimeFormat('sv-SE',{timeZone:d.stops[p[2][0][0]]?.[5]||d.tz||d.timezone||'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date((base+p[2][0][2])*1000))}catch{date=new Date(base*1000).toISOString().slice(0,10)}
 return searchOptions(op,d,p,r,date)+list(rows.filter(x=>{if(opkey(x.operator)!==k)return false;let q=rmap.get(x.route),a=catalog.places[q.a],b=catalog.places[q.b];if(q.kind!==r[2])return false;
 let i=ss.findIndex(z=>z.stop&&nearby(z.stop,a)&&Math.abs(z.b-x.departureEpoch)<=600);
 return i>=0&&ss.slice(i+1).some(z=>z.stop&&nearby(z.stop,b)&&Math.abs(z.a-x.arrivalEpoch)<=600)}));
}
function matchLive(v){
 const stations=v.stations||[];const first=stations[0],last=stations.at(-1),raw=first?.schDep||first?.schArr||Date.now(),d=new Date(typeof raw==='number'&&raw<1e12?raw*1000:raw);const day=Number.isFinite(d.getTime())?d.toISOString().slice(0,10):'';const links=bookingSearch(v.operator,first?.name||v.head||v.route,last?.name,day,v.mode);
 if(!catalog||!stations.length)return links;
 let k=opkey(v.operator);
 const date=x=>{let n=typeof x==='number'?x:Date.parse(x)/1000;return Number.isFinite(n)?(n>1e12?n/1000:n):null};
 let ss=v.stations.map(s=>({a:date(s.schArr||s.schDep),b:date(s.schDep||s.schArr),name:norm(s.name||s.code)}));
 return links+list(rows.filter(r=>{if(opkey(r.operator)!==k)return false;let q=rmap.get(r.route);if(q.kind!==v.mode)return false;
 let a=catalog.places[q.a],b=catalog.places[q.b];let i=ss.findIndex(z=>Math.abs((z.b??0)-r.departureEpoch)<=600&&(z.name.includes(norm(a[5]))||z.name.includes(norm(r.from))||norm(r.from).includes(z.name)));
 return i>=0&&ss.slice(i+1).some(z=>Math.abs((z.a??0)-r.arrivalEpoch)<=600&&(z.name.includes(norm(b[5]))||z.name.includes(norm(r.to))||norm(r.to).includes(z.name)))}));
}
function nearStation(s){
 if(!catalog||!s)return '';
 const now=Date.now()/1000;
 return list(rows.filter(r=>{let route=rmap.get(r.route);return r.departureEpoch>=now-60&&r.departureEpoch<=now+86400&&nearby(s,catalog.places[route.a])}).slice(0,16),'Rezervační nabídky z této oblasti (do 24 h)');
}
function popup(r,at){
 let route=rmap.get(r.route),a=catalog.places[route.a],b=catalog.places[route.b];
 panel('<h2>'+esc(r.operator)+' '+(route.kind==='rail'?'vlak':'bus')+(night(r)?' 🌙':'')+'</h2><p><b>Odhad celé rezervační cesty, nikoli GPS vozidla.</b></p><p>'+esc(a[0])+' → '+esc(b[0])+'</p><table><thead><tr><th>Terminál</th><th>Místní čas</th></tr></thead><tbody><tr><td>'+esc(r.from)+'</td><td>'+esc(r.date)+' '+esc(r.dep)+'</td></tr><tr><td>'+esc(r.to)+'</td><td>'+esc(endDate(r,b))+' '+esc(r.arr)+'</td></tr></tbody></table><p>Interpolace mezi přibližnými středy měst a publikovanými časy; mezizastávky a přestupy nejsou ověřeny. Zpoždění a skutečná poloha neznámé.</p>'+item(r)+(route.kind==='bus'?'<p class="muted">Noční jízda neznamená lůžkový autobus.</p>':'<p class="muted">Typ vozu, lůžko a volná místa se musí ověřit v rezervaci.</p>'),at)
}
function render(){
 if(!catalog||!layer)return;
 const now=Date.now()/1000,keep=new Set(),bounds=map.getBounds().pad(.1),dedup=new Set();
 for(const r of rows){
   if(r.departureEpoch>now||r.arrivalEpoch<=now)continue;
   // For known timetable/GPS operators use actual vehicle/schedule markers,
   // attach matching reservation offers in their popups instead.
   const k=opkey(r.operator);
   if(['amtrak','flixbus','greyhound','brightline','megabus'].includes(k)||window.USASchedule?.operatorCovered(r.operator))continue;
   const route=rmap.get(r.route),a=catalog.places[route.a],b=catalog.places[route.b];if(!a||!b)continue;
   if(window.USAOfficialExtra?.matchesBooking(r,a,b))continue;
   const t=(now-r.departureEpoch)/(r.arrivalEpoch-r.departureEpoch),lat=a[1]+(b[1]-a[1])*t,lon=a[2]+(b[2]-a[2])*t;
   if(!bounds.contains([lat,lon]))continue;
   const id=[route.id,r.date,k,r.dep,r.arr].join('|');if(dedup.has(id))continue;dedup.add(id);keep.add(id);
   const rad=(map.getZoom()>=11?7:5)+(night(r)?2:0);
   let m=marks.get(id);if(!m){m=L.circleMarker([lat,lon],{renderer,pane:'bookings',interactive:false,bubblingMouseEvents:false,radius:rad,color:'#7c3aed',weight:2,fillColor:colors[route.kind]||'#64748b',fillOpacity:.25,dashArray:'1 4'}).addTo(layer);m.bindTooltip('',{direction:'right',offset:[7,0],className:'live-delay'});registerTap(m,'planned',at=>popup(m.record,at));marks.set(id,m)}
   m.record=r;m.setLatLng([lat,lon]);m.setRadius(rad);m.setTooltipContent(esc((night(r)?'🌙 ':'')+r.operator+' · odhad rezervace'));
 }
 for(let [k,m] of marks)if(!keep.has(k)){layer.removeLayer(m);marks.delete(k)}
}
window.USAReservations={matchSchedule,matchLive,nearStation,render,refresh};
map.createPane('bookings');map.getPane('bookings').style.zIndex=425;
renderer=L.canvas({pane:'bookings',padding:.12,tolerance:4});layer=L.layerGroup().addTo(map);
map.on('moveend',render);refresh();setInterval(()=>{if(!document.hidden){render();if(Date.now()-lastFetch>300000)refresh()}},15000);
})();
