/* Italy: official timetable departures at stationary stops. No estimated vehicle positions. */
(function(){
'use strict';
let cfg,index=null,cache=new Map(),pending=new Set(),failed=new Map(),wanted=[],layer,stopLayer,renderer,stationRenderer,moveTimer,paintTimer,lastIndex=0,loadingIndex=false;
let markers=new Map(),stations=new Map(),reservationPins=new Map();
const esc=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clocks=new Map(),h=s=>String(Math.floor(((s%86400)+86400)%86400/3600)).padStart(2,'0')+':'+String(Math.floor(((s%3600)+3600)%3600/60)).padStart(2,'0');
function clock(tz){try{if(!clocks.has(tz))clocks.set(tz,new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));let p=Object.fromEntries(clocks.get(tz).formatToParts(new Date()).map(x=>[x.type,x.value]));return {d:p.year+'-'+p.month+'-'+p.day,s:(+p.hour%24)*3600+(+p.minute)*60+(+p.second)}}catch{return clock('Europe/Rome')}}
function day(d,n){let t=new Date(d+'T12:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)}
async function get(name){let err;for(let u of [new URL('italie-data/'+name,location.href).href,'https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/italie-data/'+name])try{let r=await fetch(u,{cache:'no-cache',signal:AbortSignal.timeout(45000)});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}catch(e){err=e}throw err}
const overlap=(b,v)=>Array.isArray(b)&&b[0]<=v.getNorth()&&b[2]>=v.getSouth()&&b[1]<=v.getEast()&&b[3]>=v.getWest();
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const nameOf=(f,r)=>r[3]||f.provider||f.name;
function requestPaint(){clearTimeout(paintTimer);paintTimer=setTimeout(render,250)}
async function load(force=false){
 if(!cfg)return;
 if((!index||force)&&!loadingIndex){loadingIndex=true;try{const next=await get('index.json');if(!Array.isArray(next.feeds))throw Error('Katalog');if(!next.feeds.some(f=>f.id==='reservations'))next.feeds.unshift({"id":"reservations","name":"Veřejné odjezdy z rezervací a lodních JŘ","provider":"Veřejné rezervační a lodní jízdní řády","status":"ok","bounds":[35,5,55,22],"dates":["2026-12-22","2026-12-23","2026-12-24","2026-12-25","2026-12-26","2026-12-27","2026-12-28","2026-12-29","2026-12-30","2026-12-31"]});if(index?.updated!==next.updated){cache.clear();failed.clear()}index=next;lastIndex=Date.now()}catch(e){if(!index){index={updated:'reservations-only',feeds:[{"id":"reservations","name":"Veřejné odjezdy z rezervací a lodních JŘ","provider":"Veřejné rezervační a lodní jízdní řády","status":"ok","bounds":[35,5,55,22],"dates":["2026-12-22","2026-12-23","2026-12-24","2026-12-25","2026-12-26","2026-12-27","2026-12-28","2026-12-29","2026-12-30","2026-12-31"]}]};cfg.status('JŘ: pouze ověřené rezervační odjezdy')}}finally{loadingIndex=false}}
 if(!index)return;
 let b=cfg.map.getBounds().pad(.1);
 // Every available intersecting dataset is loaded automatically. No top-N or manual switch.
 const candidate=index.feeds.filter(f=>f.status==='ok'&&(f.id==='reservations'||(cfg.map.getZoom()>=13&&overlap(f.bounds,b))));
 // Disable only known mirrored feeds when the primary dataset has exactly the same timetable dimensions and extent.
 const mirror={'mdb-2666':'it-atm','mdb-895':'it-arst','mdb-2373':'it-palermo','mdb-2008':'it-aspo','mdb-855':'it-trenord','mdb-1294':'it-roma','mdb-3718':'it-trenitalia','mdb-3719':'it-italo','mdb-1047':'it-sard-mare','mdb-3779':'it-messina','mdb-3791':'it-catania','tld-47':'mdb-893','mdb-3740':'mdb-893'};
 wanted=candidate.filter(f=>{let p=candidate.find(x=>x.id===mirror[f.id]);return !p||p.trips!==f.trips||p.routes!==f.routes||p.stops!==f.stops||JSON.stringify(p.bounds)!==JSON.stringify(f.bounds)});
 const ids=new Set(wanted.map(f=>f.id));
 for(const k of cache.keys())if(!ids.has(k))cache.delete(k);
 requestPaint();pump();
}
function pump(){
 while(pending.size<4){const f=wanted.find(f=>!cache.has(f.id)&&!pending.has(f.id)&&(!failed.has(f.id)||Date.now()-failed.get(f.id)>180000));if(!f)break;
 const version=index.updated;pending.add(f.id);get(f.id+'.json').then(d=>{if(index.updated===version&&wanted.some(x=>x.id===f.id)&&d.dates&&d.departures&&d.stops&&d.patterns&&d.routes)cache.set(f.id,d);failed.delete(f.id)}).catch(()=>failed.set(f.id,Date.now())).finally(()=>{pending.delete(f.id);requestPaint();pump()})}
}
function occurrences(d,c){let result=[];for(let o of [-1,0,1]){let i=d.dates.indexOf(day(c.d,o));if(i>=0)result.push([i,c.s-o*86400,o])}return result}
function stopName(op,id){if(!id)return '';let found='';const group=norm(op);for(const f of wanted){if(!group.includes('trenitalia')&&!norm(f.provider).includes(group)&&!group.includes(norm(f.provider)))continue;let d=cache.get(f.id);if(!d)continue;if(group.includes('trenitalia')&&!/trenitalia/i.test(f.provider))continue;let s=d.stops.find(s=>s[4]===id);if(s){found=s[0];break}}return found}
function stopRows(d,p,start,serviceOffset){return p[2].map(x=>{const s=d.stops[x[0]];return '<tr><td>'+esc(s?.[0])+(s?.[3]?'<br><small>Nástupiště '+esc(s[3])+'</small>':'')+'</td><td>'+h(start+x[1]+serviceOffset*86400)+'</td><td>'+h(start+x[2]+serviceOffset*86400)+'</td></tr>'}).join('')}
function board(refs,at){
 let title=refs[0]?.d.stops[refs[0].i]?.[0]||'Zastávka',out=[],seen=new Set();
 for(const {f,d,i} of refs){let c=clock(d.tz),pats=new Map();
 for(let p=0;p<d.patterns.length;p++){const seq=d.patterns[p][2],rows=seq.filter(s=>s[0]===i);if(rows.length)pats.set(p,rows)}
 for(const dep of d.departures){const [pid,start,mask,trip]=dep,rows=pats.get(pid);if(!rows)continue;const p=d.patterns[pid],r=d.routes[p[0]],op=nameOf(f,r);
 for(const [di,sec,offset] of occurrences(d,c)){if(!(mask&(1<<di)))continue;for(const s of rows){let t=start+s[2]-sec;if(t< -30||t>12*3600)continue;let tm=h(start+s[2]),key=[norm(op),norm(r[0]),norm(p[1]||r[1]),tm].join('|');if(seen.has(key))continue;seen.add(key);out.push({t,tm,r,p,op,platform:d.stops[i][3],trip})}}}
 }
 out.sort((a,b)=>a.t-b.t);
 cfg.panel('<h2>'+esc(title)+'</h2><p>Nejbližší odjezdy podle JŘ · místní čas · zpoždění neznámé</p><table><thead><tr><th>Odj.</th><th>Linka / směr</th><th>Nást.</th></tr></thead><tbody>'+out.slice(0,50).map(x=>'<tr><td>'+x.tm+'</td><td>'+esc(x.r[0]+' · '+(x.p[1]||x.r[1]||x.op))+'<br><small>'+esc(x.op)+'</small></td><td>'+esc(x.platform||'—')+'</td></tr>').join('')+'</tbody></table>'+(out.length?'':'<p>Žádný další odjezd v dostupných datech.</p>'),at)
}
// Reservation and ferry timetable records are stationary origin pins, never vehicles.
function reservationGroups(d,b){
 const c=clock(d.tz),groups=new Map();
 for(const dep of d.departures){
  const [pi,start,mask]=dep,p=d.patterns[pi];if(!p||!p[2]?.length)continue;
  const r=d.routes[p[0]],first=p[2][0],last=p[2].at(-1),origin=d.stops[first[0]],dest=d.stops[last[0]];
  if(!r||!origin||!dest||!Number.isFinite(origin[1])||!Number.isFinite(origin[2])||!b.contains([origin[1],origin[2]]))continue;
  let key=origin[1].toFixed(4)+'|'+origin[2].toFixed(4),v=groups.get(key);
  for(let di=0;di<d.dates.length;di++){
   let day=d.dates[di];if(day<c.d||!(mask&(1<<di)))continue;
   if(!v){v={lat:origin[1],lon:origin[2],rows:[],seen:new Set()};groups.set(key,v)}
   let t=start+first[2],a=start+last[1],id=[day,t,a,r[3],r[2],origin[0],dest[0]].join('|');
   if(v.seen.has(id))continue;v.seen.add(id);
   v.rows.push({date:day,t,a,origin:origin[0],dest:dest[0],operator:r[3],mode:r[2],line:r[0],p,start});
  }
 }
 for(const v of groups.values())v.rows.sort((a,b)=>a.date.localeCompare(b.date)||a.t-b.t);
 return groups;
}
const fmtDate=d=>d.slice(8,10)+'. '+d.slice(5,7)+'. '+d.slice(0,4);
const fmtServiceTime=t=>h(t)+(t>=86400?' +'+Math.floor(t/86400)+' d':'');
function reservationBoard(pin,at){
 let names=[...new Set(pin.rows.map(x=>x.origin))],title=names.length===1?names[0]:'Rezervační odjezdy v této oblasti';
 let body='',date='';
 for(const x of pin.rows){
  if(x.date!==date){if(date)body+='</tbody></table>';date=x.date;body+='<h3 style="margin:12px 0 3px">'+esc(fmtDate(date))+'</h3><table><thead><tr><th>Odj.</th><th>Spoj / směr</th><th>Příj.</th></tr></thead><tbody>'}
  body+='<tr><td>'+fmtServiceTime(x.t)+'</td><td><span style="color:'+esc(cfg.colors[x.mode]||'#64748b')+'">●</span> '+esc(x.dest)+'<br><small>'+esc(x.operator||'')+' · '+esc(x.line||'')+'<br>'+esc(x.origin)+'</small></td><td>'+fmtServiceTime(x.a)+'</td></tr>';
 }
 if(date)body+='</tbody></table>';
 cfg.panel('<h2>'+esc(title)+'</h2><p>Rezervační odjezdy a lodní JŘ · pevná orientační poloha nástupu, nikoli poloha vozidla.</p><p class="muted">Všechny dostupné odjezdy od dneška podle zveřejněných dat. Volná místa a skutečné zpoždění neověřeny.</p>'+body,at);
}
function paintReservations(b,zoom){
 let d=cache.get('reservations'),groups=d?reservationGroups(d,b):new Map();
 for(const [key,g] of groups){
  let marker=reservationPins.get(key);
  if(!marker){
   marker=L.circleMarker([g.lat,g.lon],{renderer,pane:'scheduled',interactive:false,bubblingMouseEvents:false,radius:zoom>=11?9:6.5,color:'#b7791f',weight:2.5,fillColor:'#ffffff',fillOpacity:.75}).addTo(layer);
   cfg.registerTap(marker,'reservation',at=>reservationBoard(marker.group,at));reservationPins.set(key,marker);
  }
  marker.group=g;marker.setRadius(zoom>=11?9:6.5);
 }
 for(const [key,marker] of reservationPins)if(!groups.has(key)){layer.removeLayer(marker);reservationPins.delete(key)}
 return groups.size;
}
function render(){
 if(!cfg||!index)return;
 const b=cfg.map.getBounds().pad(.03),zoom=cfg.map.getZoom(),showStops=zoom>=13,stopRefs=new Map();
 let loaded=0,availableToday=false;
 for(const f of wanted){const d=cache.get(f.id);if(!d)continue;loaded++;let c=clock(d.tz);if(d.dates.includes(c.d))availableToday=true;
 if(showStops&&f.id!=='reservations')for(let i=0;i<d.stops.length;i++){let p=d.stops[i];if(!b.contains([p[1],p[2]]))continue;let key=norm(p[0])+'|'+p[1].toFixed(4)+'|'+p[2].toFixed(4),v=stopRefs.get(key);if(!v){v={s:p,refs:[]};stopRefs.set(key,v)}v.refs.push({f,d,i})}
 }
 for(const [k,m] of markers){layer.removeLayer(m);markers.delete(k)}
 const reservationCount=paintReservations(b,zoom);
 for(const [key,v] of stopRefs){let m=stations.get(key);if(!m){m=L.circleMarker([v.s[1],v.s[2]],{renderer:stationRenderer,pane:'stations',interactive:false,bubblingMouseEvents:false,radius:3.5,color:'#45576a',weight:1,fillColor:'#fff',fillOpacity:1}).addTo(stopLayer);m.bindTooltip(esc(v.s[0]));cfg.registerTap(m,'station',at=>board(m.refs,at));stations.set(key,m)}m.refs=v.refs}
 for(const [k,m] of stations)if(!stopRefs.has(k)){stopLayer.removeLayer(m);stations.delete(k)}
 cfg.status(!showStops?(reservationCount?'Rezervační odjezdy · pevné body':'Rezervační data: '+(pending.has('reservations')?'načítám':'bez platných odjezdů')):pending.size?'JŘ: načítám další oblasti':!loaded?'JŘ: mimo dostupný katalog':!availableToday?'JŘ: čeká na aktuální datum':'JŘ a rezervace u zastávek');
}
window.ItalySchedule={init(c){cfg=c;c.map.createPane('stations');c.map.getPane('stations').style.zIndex=410;renderer=L.canvas({pane:'scheduled',padding:.12,tolerance:4});stationRenderer=L.canvas({pane:'stations',padding:.1,tolerance:3});layer=L.layerGroup().addTo(c.map);stopLayer=L.layerGroup().addTo(c.map);
 c.map.on('moveend',()=>{clearTimeout(moveTimer);moveTimer=setTimeout(load,180)});load();setInterval(()=>{if(!document.hidden){render();if(!index||Date.now()-lastIndex>900000)load(true);else pump()}},15000)},render,load,stopName};
})();
