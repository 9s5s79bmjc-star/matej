/* Italy: official GTFS timetables (estimates, never GPS). */
(function(){
'use strict';
let cfg,index=null,cache=new Map(),pending=new Set(),failed=new Map(),wanted=[],layer,stopLayer,renderer,stationRenderer,moveTimer,paintTimer,lastIndex=0,loadingIndex=false;
let markers=new Map(),stations=new Map();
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
 const candidate=index.feeds.filter(f=>f.status==='ok'&&overlap(f.bounds,b));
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
function detail(f,d,p,start,trip,at,offset,from,to){
 let r=d.routes[p[0]],op=nameOf(f,r);
 cfg.panel('<h2>'+esc(r[0]+' · '+(p[1]||r[1]||d.stops[p[2].at(-1)[0]]?.[0]||''))+'</h2><p>'+esc(op)+(f.id==='reservations'?' · veřejný rezervační nebo lodní jízdní řád; dostupnost míst neověřena; přibližné souřadnice města či přístavu':' · poloha vypočtená z JŘ, nikoli GPS')+'</p><p>'+esc(from?.[0])+(to&&to!==from?' → '+esc(to[0]):'')+'</p><p>Zpoždění: neznámé · skutečná rychlost: neznámá</p>'+(trip?'<p>Spoj: '+esc(trip)+'</p>':'')+'<table><thead><tr><th>Zastávka</th><th>Příj.</th><th>Odj.</th></tr></thead><tbody>'+stopRows(d,p,start,offset)+'</tbody></table>'+cfg.booking(op,r[0],p[1])+'<p class="muted">Dle časů dopravce · '+esc(d.tz)+' · pohyb mezi zastávkami je přibližný, není průběhem skutečné trasy.</p>',at)
}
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
function render(){
 if(!cfg||!index)return;
 const b=cfg.map.getBounds().pad(.03),zoom=cfg.map.getZoom(),showStops=zoom>=13,keep=new Set(),stopRefs=new Map(),dedup=new Set();
 let liveTrip=new Set((cfg.live?.()||[]).filter(v=>v.trip).map(v=>norm(v.operator).includes('trenitalia')?'trenitalia:'+v.trip:norm(v.operator)+':'+v.trip));
 let loaded=0,availableToday=false,activeHere=0;
 for(const f of wanted){const d=cache.get(f.id);if(!d)continue;loaded++;let c=clock(d.tz),days=occurrences(d,c);if(d.dates.includes(c.d))availableToday=true;
 if(showStops)for(let i=0;i<d.stops.length;i++){let s=d.stops[i];if(!b.contains([s[1],s[2]]))continue;let key=norm(s[0])+'|'+s[1].toFixed(4)+'|'+s[2].toFixed(4),v=stopRefs.get(key);if(!v){v={s,refs:[]};stopRefs.set(key,v)}v.refs.push({f,d,i})}
 for(const dep of d.departures){
  const [pid,start,mask,trip]=dep,p=d.patterns[pid];if(!p)continue;const r=d.routes[p[0]],seq=p[2];if(!r||!seq?.length)continue;let op=nameOf(f,r);
  if(f.id==='reservations'&&/flixbus/i.test(op)&&cache.get('it-flixbus')?.dates.includes(c.d))continue;
  if(f.id==='reservations'&&/blablacar/i.test(op)&&cache.get('it-bla')?.dates.includes(c.d))continue;
  if(f.id==='reservations'&&r[2]==='rail'&&/trenitalia/i.test(op)&&cache.get('it-trenitalia')?.dates.includes(c.d))continue;
  if(f.id==='reservations'&&r[2]==='rail'&&/italo/i.test(op)&&cache.get('it-italo')?.dates.includes(c.d))continue;
  if(trip&&liveTrip.has((/trenitalia/i.test(op+' '+f.provider)?'trenitalia':norm(op))+':'+trip))continue;
  for(let [di,sec,offset] of days){if(!(mask&(1<<di)))continue;let t=sec-start;if(t<seq[0][1]||t>seq.at(-1)[2])continue;
   let lo=0,hi=seq.length-1;while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(seq[mid][1]<=t)lo=mid;else hi=mid-1}
   const x=seq[lo],y=seq[lo+1],s=d.stops[x[0]],n=y?d.stops[y[0]]:null;if(!s)continue;
   // Between timed stops, calculate an explicitly approximate position, not a road/rail shape.
   let k=n&&t>x[2]&&y[1]>x[2]?Math.max(0,Math.min(1,(t-x[2])/(y[1]-x[2]))):0;
   let lat=s[1]+(n?n[1]-s[1]:0)*k,lon=s[2]+(n?n[2]-s[2]:0)*k;
   if(!b.contains([lat,lon]))continue;
   let key=[r[2],norm(op),norm(r[0]),norm(p[1]||r[1]),start+offset*86400,lat.toFixed(3),lon.toFixed(3)].join('|');
   if(dedup.has(key))continue;dedup.add(key);activeHere++;
   let id=f.id+'|'+pid+'|'+start+'|'+offset,mark=markers.get(id);keep.add(id);
   if(!mark){mark=L.circleMarker([lat,lon],{renderer,pane:'scheduled',interactive:false,bubblingMouseEvents:false,radius:zoom>=11?7:4.5,color:cfg.colors[r[2]]||'#64748b',weight:2,fillColor:cfg.colors[r[2]]||'#64748b',fillOpacity:.27,dashArray:'2 2'}).addTo(layer);mark.bindTooltip('');cfg.registerTap(mark,'planned',at=>{let z=mark.record;detail(z.f,z.d,z.p,z.start,z.trip,at,z.offset,z.s,z.n)});markers.set(id,mark)}
   mark.record={f,d,p,start,trip,offset,s,n};mark.setLatLng([lat,lon]);mark.setRadius(zoom>=11?7:4.5);mark.setTooltipContent(esc(op+' '+r[0]+' · odhad JŘ'));
  }
 }
 }
 for(const [k,m] of markers)if(!keep.has(k)){layer.removeLayer(m);markers.delete(k)}
 for(const [key,v] of stopRefs){let m=stations.get(key);if(!m){m=L.circleMarker([v.s[1],v.s[2]],{renderer:stationRenderer,pane:'stations',interactive:false,bubblingMouseEvents:false,radius:3.5,color:'#45576a',weight:1,fillColor:'#fff',fillOpacity:1}).addTo(stopLayer);m.bindTooltip(esc(v.s[0]));cfg.registerTap(m,'station',at=>board(m.refs,at));stations.set(key,m)}m.refs=v.refs}
 for(const [k,m] of stations)if(!stopRefs.has(k)){stopLayer.removeLayer(m);stations.delete(k)}
 cfg.status(pending.size?'JŘ: načítám další oblasti':!loaded?'JŘ: mimo dostupný katalog':!availableToday?'JŘ: čeká na aktuální datum':activeHere?'JŘ: odhadované polohy': 'JŘ: nyní žádné aktivní spoje v záběru');
}
window.ItalySchedule={init(c){cfg=c;c.map.createPane('stations');c.map.getPane('stations').style.zIndex=410;renderer=L.canvas({pane:'scheduled',padding:.12,tolerance:4});stationRenderer=L.canvas({pane:'stations',padding:.1,tolerance:3});layer=L.layerGroup().addTo(c.map);stopLayer=L.layerGroup().addTo(c.map);
 c.map.on('moveend',()=>{clearTimeout(moveTimer);moveTimer=setTimeout(load,180)});load();setInterval(()=>{if(!document.hidden){render();if(!index||Date.now()-lastIndex>900000)load(true);else pump()}},15000)},render,load,stopName};
})();
