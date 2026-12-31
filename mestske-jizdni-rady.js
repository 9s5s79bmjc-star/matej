/* Italy: public timetable-based estimated positions, clearly separate from GPS. */
(function(){
'use strict';
let cfg,index=null,cache=new Map(),pending=new Set(),failed=new Map(),wanted=[],layer,stopLayer,renderer,stationRenderer,moveTimer,paintTimer,lastIndex=0,loadingIndex=false;
let markers=new Map(),stations=new Map(),reservationPins=new Map();
const esc=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clocks=new Map(),h=s=>String(Math.floor(((s%86400)+86400)%86400/3600)).padStart(2,'0')+':'+String(Math.floor(((s%3600)+3600)%3600/60)).padStart(2,'0');
function clock(tz){try{if(!clocks.has(tz))clocks.set(tz,new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));let p=Object.fromEntries(clocks.get(tz).formatToParts(new Date()).map(x=>[x.type,x.value]));return {d:p.year+'-'+p.month+'-'+p.day,s:(+p.hour%24)*3600+(+p.minute)*60+(+p.second)}}catch{return clock('Europe/Rome')}}
function day(d,n){let t=new Date(d+'T12:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)}
async function getJSON(url){
 const paths=[url];
 if(url.startsWith('./mestske-data/'))paths.unshift('https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/'+url.slice(2));
 let last;
 for(const p of paths)try{const r=await fetch(p,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(p===url?60000:25000)});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}catch(e){last=e}
 throw last||Error('Jízdní řády nedostupné');
}
async function cachedSNCF(){
 const r=await fetch('./nove-radary/fr/sncf.json.gz',{cache:'no-cache',signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error('SNCF '+r.status);
 const raw=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
 const now=clock(raw.zone||'Europe/Paris').d,dates=Array.from({length:5},(_,i)=>day(now,i-2));
 const valid=(s,d)=>{const k=+d.replace(/-/g,''),w=(new Date(d+'T12:00:00Z').getUTCDay()+6)%7;return s&&!(s[4]||[]).includes(k)&&((s[3]||[]).includes(k)||(s[0]<=k&&k<=s[1]&&(s[2]&(1<<w))))};
 const modes=n=>n===2||n>=100&&n<200||n>=300&&n<400?'rail':n===4?'ferry':n===0?'tram':n===1?'metro':'bus';
 const routes=raw.routes.map(r=>[r[0],r[1],modes(r[2]),r[3]]),patterns=[],departures=[];
 for(const t of raw.trips){const seq=Array.isArray(t[4])?t[4]:raw.patterns[t[4]];
  if(!seq||seq.length<2||!seq.some(q=>{const st=raw.stops[q[0]];return st&&st[1]>=43.55&&st[1]<=44.1&&st[2]>=7&&st[2]<=8}))continue;
  const mask=dates.reduce((m,d,i)=>m+(valid(raw.services[t[1]],d)?2**i:0),0);if(!mask)continue;
  const start=seq[0][2]+(t[6]||0),p=seq.map(q=>[q[0],q[1]+(t[6]||0)-start,q[2]+(t[6]||0)-start]);
  const pi=patterns.length;patterns.push([t[0],t[2],p,-1]);
  if(t[5]?.length){for(const [a,b,h,exact] of t[5])if(exact&&h>0)for(let st=a;st<b;st+=h)departures.push([pi,st,mask,t[3]])}
  else departures.push([pi,start,mask,t[3]]);
 }
 return {dates,tz:raw.zone||'Europe/Paris',stops:raw.stops,routes,patterns,departures,shapes:[]}
}
async function get(name){
 if(name==='city-sncf-cache.json')return cachedSNCF();
 if(name==='index.json'){
  const [national,supp]=await Promise.all([getJSON('./italie-data/index.json'),getJSON('./mestske-data/index.json').catch(()=>({updated:'pending',feeds:[]}))]);
  const city=window.CITY.key,cityDate=clock('Europe/Rome').d;
  // STA republishes the same Bologna/Brenner regional services already provided by Trenitalia. Keep it as a fallback on days with no primary rail coverage.
  const primaryRailAvailable=(national.feeds||[]).some(f=>['it-trenitalia','mdb-3718'].includes(f.id)&&f.status==='ok'&&f.active_dates?.includes(cityDate));
  const regionalPisa=(supp.feeds||[]).find(f=>f.id==='city-pisa-regional'&&f.status==='ok'&&f.active_dates?.includes(cityDate));
  const feeds=(supp.feeds||[]).filter(f=>f.city===city&&!(f.id==='city-sta-rail'&&primaryRailAvailable)&&!(regionalPisa&&['city-pisa-urban','city-pisa-extra'].includes(f.id)));

  // Do not display the standard Nightjet seed alongside a fresh dated feed: coupled train portions share the same physical train through Bologna.
  const cityToday=clock('Europe/Rome').d;
  if(city==='bologna'&&!feeds.some(f=>['city-oebb','city-delfi-rail'].includes(f.id)&&f.status==='ok'&&f.active_dates?.includes(cityToday)))feeds.push({id:'city-nightjet-seed',name:'ÖBB Nightjet · standardní JŘ (TrainVenture, CC BY 4.0; kontrolní výřez)',provider:'ÖBB Nightjet',status:'ok',bounds:[41.9,11.3,48.3,16.5],bytes:4000,active_through:'2027-01-03'});
  if(city==='monaco'&&!feeds.some(f=>f.id==='city-sncf'&&f.status==='ok'))feeds.push({id:'city-sncf-cache',name:'SNCF Voyageurs (francouzský import)',provider:'SNCF',status:'ok',bounds:[43.5,6.8,44.1,8.2],bytes:1782355,active_through:'2027-06-25'});
  const el=document.getElementById('coverage');if(el)el.textContent=feeds.filter(f=>f.status==='ok').length+' doplňkových zdrojů · '+(feeds.some(f=>f.status!=='ok')?'další zdroje čekají / nedostupné':'úplnost není zaručena');
  // Prefer official fresh regional feeds over corresponding mirrors.
  const replace=new Set();for(const f of feeds)if(f.status==='ok'&&f.active_dates?.includes(cityDate)){if(['city-pisa-urban','city-pisa-regional'].includes(f.id))replace.add('tld-6970');if(['city-pisa-extra','city-pisa-regional'].includes(f.id))replace.add('tld-6967')}
  return {...national,updated:national.updated+'|'+supp.updated,feeds:[...feeds,...national.feeds.filter(f=>!replace.has(f.id))]};
 }
 const folder=name.startsWith('city-')?'mestske-data':'italie-data';
 return getJSON('./'+folder+'/'+name);
}
const overlap=(b,v)=>Array.isArray(b)&&b[0]<=v.getNorth()&&b[2]>=v.getSouth()&&b[1]<=v.getEast()&&b[3]>=v.getWest();
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const nameOf=(f,r)=>r[3]||f.provider||f.name;
const isRivieraRail=(op,r)=>window.CITY.key==='monaco'&&r?.[2]==='rail'&&/^(C[0-9]+|K[0-9]+|L[0-9]+)$/i.test(r[0])&&/sncf|zou/i.test(op);
const nightBus=(f,r)=>window.CITY.key==='monaco'&&r[2]==='bus'&&((f.id==='city-cam'&&/^N[12]$/.test(r[0]))||(f.id==='city-zou-local'&&r[0]==='601'));
function requestPaint(){clearTimeout(paintTimer);paintTimer=setTimeout(render,250)}
async function load(force=false){
 if(!cfg)return;
 if((!index||force)&&!loadingIndex){loadingIndex=true;try{const next=await get('index.json');if(!Array.isArray(next.feeds))throw Error('Katalog');if(!next.feeds.some(f=>f.id==='reservations'))next.feeds.unshift({"id":"reservations","name":"Veřejné odjezdy z rezervací a lodních JŘ","provider":"Veřejné rezervační a lodní jízdní řády","status":"ok","bounds":[35,5,55,22],"dates":["2026-12-22","2026-12-23","2026-12-24","2026-12-25","2026-12-26","2026-12-27","2026-12-28","2026-12-29","2026-12-30","2026-12-31"]});if(index?.updated!==next.updated){cache.clear();failed.clear()}index=next;lastIndex=Date.now()}catch(e){if(!index){index={updated:'reservations-only',feeds:[{"id":"reservations","name":"Veřejné odjezdy z rezervací a lodních JŘ","provider":"Veřejné rezervační a lodní jízdní řády","status":"ok","bounds":[35,5,55,22],"dates":["2026-12-22","2026-12-23","2026-12-24","2026-12-25","2026-12-26","2026-12-27","2026-12-28","2026-12-29","2026-12-30","2026-12-31"]}]};cfg.status('JŘ: pouze ověřené rezervační odjezdy')}}finally{loadingIndex=false}}
 if(!index)return;
 let b=cfg.map.getBounds().pad(.1);
 // Every available intersecting dataset is loaded automatically. No top-N or manual switch.
 const nationwide=new Set(['it-flixbus','it-italo','it-trenitalia','it-trenord','it-bla','it-sic-coaches','it-sard-mare','it-thello','it-fce','mdb-3569','mdb-3571','mdb-1052','mdb-1063','mdb-1068','mdb-891','tld-7005']);
 const candidate=index.feeds.filter(f=>f.status==='ok'&&(f.id==='reservations'||(overlap(f.bounds,b)&&(f.id.startsWith('city-')||nationwide.has(f.id)||cfg.map.getZoom()>=12||(cfg.map.getZoom()>=10&&(f.bytes||0)<=3000000)))));
 // Disable only known mirrored feeds when the primary dataset has exactly the same timetable dimensions and extent.
 const mirror={'mdb-2666':'it-atm','mdb-895':'it-arst','mdb-2373':'it-palermo','mdb-2008':'it-aspo','mdb-855':'it-trenord','mdb-1294':'it-roma','mdb-3718':'it-trenitalia','mdb-3719':'it-italo','mdb-1047':'it-sard-mare','mdb-3779':'it-messina','mdb-3791':'it-catania','tld-47':'mdb-893','mdb-3740':'mdb-893'};
 wanted=candidate.filter(f=>{let p=candidate.find(x=>x.id===mirror[f.id]);return !p||p.trips!==f.trips||p.routes!==f.routes||p.stops!==f.stops||JSON.stringify(p.bounds)!==JSON.stringify(f.bounds)});
 // The compact official Pisa subset covers every trip touching its extraction box.
 // Keep the full regional mirror when panning outside the box or when local coverage is older.
 if(window.CITY.key==='pisa'&&b.getSouth()>=43.15&&b.getWest()>=10.15&&b.getNorth()<=44.0&&b.getEast()<=11.1){
  const local=wanted.find(f=>f.id==='city-pisa-regional'&&f.active_dates?.includes(clock('Europe/Rome').d)),full=wanted.find(f=>f.id==='mdb-3563');
  if(local&&full&&!failed.has(local.id)&&local.active_through>=full.active_through)wanted=wanted.filter(f=>f!==full);
 }
 const ids=new Set(wanted.map(f=>f.id));
 for(const k of cache.keys())if(!ids.has(k))cache.delete(k);
 requestPaint();pump();
}
function pump(){
 while(pending.size<4){const f=wanted.find(f=>!cache.has(f.id)&&!pending.has(f.id)&&(!failed.has(f.id)||Date.now()-failed.get(f.id)>180000));if(!f)break;
 const version=index.updated;pending.add(f.id);get(f.id+'.json').then(d=>{if(index.updated===version&&wanted.some(x=>x.id===f.id)&&d.dates&&d.departures&&d.stops&&d.patterns&&d.routes){if(f.id==='city-cam')for(const r of d.routes)if(r[0]==='BB')r[2]='ferry';cache.set(f.id,d);}failed.delete(f.id)}).catch(()=>{failed.set(f.id,Date.now());if(f.id==='city-pisa-regional')queueMicrotask(()=>load())}).finally(()=>{pending.delete(f.id);requestPaint();pump()})}
}
// Backward compatible with old short numeric masks and long hexadecimal calendar masks.
const calendarMasks=new Map();
function hasDay(mask,i){
 if(!Number.isInteger(i)||i<0)return false;
 if(typeof mask==='number')return i<31&&Boolean(mask & (1 << i));
 if(typeof mask!=='string')return false;
 try{let value=calendarMasks.get(mask);if(value===undefined){value=BigInt(mask);if(calendarMasks.size>20000)calendarMasks.clear();calendarMasks.set(mask,value)}return Boolean(value&(1n<<BigInt(i)))}catch{return false}
}
function occurrences(d,c){let result=[];for(let o of [-1,0,1]){let i=d.dates.indexOf(day(c.d,o));if(i>=0)result.push([i,c.s-o*86400,o])}return result}
function stopName(op,id){if(!id)return '';let found='';const group=norm(op);for(const f of wanted){if(!group.includes('trenitalia')&&!norm(f.provider).includes(group)&&!group.includes(norm(f.provider)))continue;let d=cache.get(f.id);if(!d)continue;if(group.includes('trenitalia')&&!/trenitalia/i.test(f.provider))continue;let s=d.stops.find(s=>s[4]===id);if(s){found=s[0];break}}return found}
function stopRows(d,p,start,serviceOffset){return p[2].map(x=>{const s=d.stops[x[0]];return '<tr><td>'+esc(s?.[0])+(s?.[3]?'<br><small>Nástupiště '+esc(s[3])+'</small>':'')+'</td><td>'+h(start+x[1]+serviceOffset*86400)+'</td><td>'+h(start+x[2]+serviceOffset*86400)+'</td></tr>'}).join('')}
function board(refs,at){
 let title=refs[0]?.d.stops[refs[0].i]?.[0]||'Zastávka',out=[],seen=new Set();
 for(const {f,d,i} of refs){let c=clock(d.tz),pats=new Map();
 for(let p=0;p<d.patterns.length;p++){const seq=d.patterns[p][2],rows=seq.filter(s=>s[0]===i);if(rows.length)pats.set(p,rows)}
 for(const dep of d.departures){const [pid,start,mask,trip]=dep,rows=pats.get(pid);if(!rows)continue;const p=d.patterns[pid],r=d.routes[p[0]],op=nameOf(f,r);
 for(const [di,sec,offset] of occurrences(d,c)){if(!(hasDay(mask,di)))continue;for(const s of rows){let isFirst=p[2][0]===s,isLast=p[2].at(-1)===s;let arr=isFirst?null:start+s[1],dep=isLast?null:start+s[2];let t=Math.min(...[arr,dep].filter(v=>v!==null&&v>=sec-30).map(v=>v-sec));if(t< -30||t>12*3600)continue;let tm=(arr===null?'—':h(arr))+' / '+(dep===null?'—':h(dep)),key=[isRivieraRail(op,r)?'riviera-ter':canonical(op)==='tper'?'tper':norm(op),canonical(op)==='tper'?String(r[0]).trim().toUpperCase():norm(r[0]),canonical(op)==='tper'?d.stops[p[2].at(-1)[0]].slice(1,3).map(v=>v.toFixed(3)).join(','):norm(p[1]||r[1]),tm].join('|');if(seen.has(key))continue;seen.add(key);out.push({t,tm,r,p,op,platform:d.stops[i][3],trip,d,start,date:d.dates[di],f})}}}
 }
 out.sort((a,b)=>a.t-b.t);
 cfg.panel('<h2>'+esc(title)+'</h2><p>Nejbližší příjezdy a odjezdy dle JŘ · místní čas · zpoždění neznámé</p><table><thead><tr><th>Příj. / odj.</th><th>Linka / směr</th><th>Nást.</th></tr></thead><tbody>'+out.slice(0,50).map((x,i)=>'<tr data-trip="'+i+'" tabindex="0" role="button"><td>'+x.tm+'</td><td>'+esc(x.r[0]+' · '+(x.p[1]||x.r[1]||x.op))+'<br><small>'+esc(x.op)+'</small></td><td>'+esc(x.platform||'—')+'</td></tr>').join('')+'</tbody></table>'+(out.length?'':'<p>Žádný další odjezd v dostupných datech.</p>'),at);bindRows(out.slice(0,50),at,false)
}
// Fixed reservation origin pins remain available alongside estimated moving vehicles.
function reservationGroups(d,b){
 const c=clock(d.tz),groups=new Map();
 for(const dep of d.departures){
  const [pi,start,mask]=dep,p=d.patterns[pi];if(!p||!p[2]?.length)continue;
  const r=d.routes[p[0]],first=p[2][0],last=p[2].at(-1),origin=d.stops[first[0]],dest=d.stops[last[0]];
  if(!r||!origin||!dest||!Number.isFinite(origin[1])||!Number.isFinite(origin[2])||!b.contains([origin[1],origin[2]]))continue;
  let key=origin[1].toFixed(4)+'|'+origin[2].toFixed(4),v=groups.get(key);
  for(let di=0;di<d.dates.length;di++){
   let day=d.dates[di];if(day<c.d||!(hasDay(mask,di)))continue;
   if(!v){v={lat:origin[1],lon:origin[2],rows:[],seen:new Set()};groups.set(key,v)}
   let t=start+first[2],a=start+last[1],id=[day,t,a,r[3],r[2],origin[0],dest[0]].join('|');
   if(v.seen.has(id))continue;v.seen.add(id);
   v.rows.push({date:day,t,a,origin:origin[0],dest:dest[0],operator:r[3],mode:r[2],line:r[0],p,start,d,r});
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
 for(const [i,x] of pin.rows.entries()){
  if(x.date!==date){if(date)body+='</tbody></table>';date=x.date;body+='<h3 style="margin:12px 0 3px">'+esc(fmtDate(date))+'</h3><table><thead><tr><th>Odj.</th><th>Spoj / směr</th><th>Příj.</th></tr></thead><tbody>'}
  body+='<tr data-trip="'+i+'" tabindex="0" role="button"><td>'+fmtServiceTime(x.t)+'</td><td><span style="color:'+esc(cfg.colors[x.mode]||'#64748b')+'">●</span> '+esc(x.dest)+'<br><small>'+esc(x.operator||'')+' · '+esc(x.line||'')+'<br>'+esc(x.origin)+'</small></td><td>'+fmtServiceTime(x.a)+'</td></tr>';
 }
 if(date)body+='</tbody></table>';
 cfg.panel('<h2>'+esc(title)+'</h2><p>Rezervační odjezdy a lodní JŘ · pevné místo nástupu.</p><p class="muted">Klepni na konkrétní spoj. Volná místa a skutečné zpoždění neověřeny.</p>'+body,at);
 bindRows(pin.rows,at,true);
}
function paintReservations(b,zoom){
 let d=cache.get('reservations'),groups=d?reservationGroups(d,b):new Map();
 for(const [key,g] of groups){
  let marker=reservationPins.get(key);
  if(!marker){
   marker=L.circleMarker([g.lat,g.lon],{renderer,pane:'scheduled',interactive:false,bubblingMouseEvents:false,radius:zoom>=11?9:6.5,color:cfg.colors[g.rows[0]?.mode]||cfg.colors.unknown,weight:2.5,fillColor:'#ffffff',fillOpacity:.75}).addTo(layer);
   cfg.registerTap(marker,'reservation',at=>reservationBoard(marker.group,at));reservationPins.set(key,marker);
  }
  marker.group=g;marker.setStyle({color:cfg.colors[g.rows[0]?.mode]||cfg.colors.unknown});marker.setRadius(zoom>=11?9:6.5);
 }
 for(const [key,marker] of reservationPins)if(!groups.has(key)){layer.removeLayer(marker);reservationPins.delete(key)}
 return groups.size;
}

const valid=(s)=>Array.isArray(s)&&Number.isFinite(s[1])&&Number.isFinite(s[2])&&Math.abs(s[1])<=90&&Math.abs(s[2])<=180;
// Reuse a published TPER path only when the exact line and full ordered stop coordinates match,
// and the official feed has only one geometry for that stop sequence.
let tperShapeFeed=null,tperShapeIndex=new Map(),tperShapeMatches=new WeakMap();
function tperShapeKey(d,p){return String(d.routes[p[0]]?.[0]||'').trim().toUpperCase()+'|'+p[2].map(q=>{const s=d.stops[q[0]];return s&&valid(s)?s[1].toFixed(4)+','+s[2].toFixed(4):'?' }).join(';')}
function borrowedTperShape(f,d,p){
 if(window.CITY.key!=='bologna'||f.id!=='mdb-3785'||p[3]>=0)return null;
 const primary=cache.get('city-tper');if(!primary)return null;
 if(primary!==tperShapeFeed){
  tperShapeFeed=primary;tperShapeIndex=new Map();tperShapeMatches=new WeakMap();
  for(const a of primary.patterns){
   if(a[3]<0||!primary.shapes?.[a[3]]||a[4]?.length!==a[2].length)continue;
   const k=tperShapeKey(primary,a);if(k.includes('?'))continue;
   if(!tperShapeIndex.has(k))tperShapeIndex.set(k,a);
   else {const old=tperShapeIndex.get(k);if(old&&old[3]!==a[3])tperShapeIndex.set(k,null)}
  }
 }
 if(tperShapeMatches.has(p))return tperShapeMatches.get(p);
 const a=tperShapeIndex.get(tperShapeKey(d,p));const match=a?{geo:primary.shapes[a[3]],projections:a[4]}:null;
 tperShapeMatches.set(p,match);return match;
}
function position(d,p,start,sec,borrowed=null){
 const seq=p?.[2];if(!Array.isArray(seq)||seq.length<2)return null;
 const first=seq[0],last=seq.at(-1),elapsed=sec-start;
 if(!Number.isFinite(elapsed)||elapsed<first[2]||elapsed>=last[1]||last[1]<=first[2])return null;
 const geo=borrowed?.geo||d.shapes?.[p[3]],projections=borrowed?.projections||p[4];
 function pointAt(target){if(!Array.isArray(geo)||geo.length<3)return null;let lo=0,hi=geo.length-1;target=Math.max(0,Math.min(geo[hi][2],target));while(hi-lo>1){let m=(lo+hi)>>1;if(geo[m][2]<=target)lo=m;else hi=m}const a=geo[lo],b=geo[hi],f=b[2]>a[2]?(target-a[2])/(b[2]-a[2]):0;return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]}
 for(let i=0;i<seq.length-1;i++){
  const a=seq[i],z=seq[i+1],st=d.stops[a[0]],e=d.stops[z[0]];
  if(!valid(st)||!valid(e))continue;
  if(elapsed>=a[1]&&elapsed<=a[2])return {lat:st[1],lon:st[2],quality:'Plánovaný pobyt v zastávce podle jízdního řádu; bez GPS.'};
  if(elapsed>=a[2]&&elapsed<z[1]&&z[1]>a[2]){
   if(Array.isArray(projections)&&projections.length===seq.length&&projections[i+1]>=projections[i]){const k=(elapsed-a[2])/(z[1]-a[2]),pt=pointAt(projections[i]+(projections[i+1]-projections[i])*k);if(pt)return {lat:pt[0],lon:pt[1],quality:borrowed?'Odhad podle JŘ a zveřejněné trasy se shodnou linkou a zastávkami TPER; nikoli GPS.':'Odhad podle JŘ a ověřené publikované geometrie GTFS; nikoli GPS.'}}
   // Bologna: a straight chord can cross buildings. Use the last published stop if route geometry is unavailable.
   if(window.CITY.key==='bologna')return {lat:st[1],lon:st[2],lastStop:true,quality:'Poslední plánovaná zastávka podle JŘ. Průběh trasy ani GPS nejsou dostupné; tečka neukazuje aktuální přesnou polohu.'};
   const f=(elapsed-a[2])/(z[1]-a[2]);return {lat:st[1]+(e[1]-st[1])*f,lon:st[2]+(e[2]-st[2])*f,quality:'Přímkový odhad mezi zastávkami podle JŘ; skutečná trasa ani GPS nejsou dostupné.'};
  }
 }
 return null;
}
function modeGroup(r){return cfg.colors[r[2]]?r[2]:'unknown'}
function canonical(op){let n=norm(op);if(window.CITY.key==='bologna'&&(/tper|trasportopasseggeriemiliaromagna/.test(n)))return 'tper';for(const x of ['trenitalia','trenord','italo','flixbus','blablacar','marinobus','itabus','actv','toremar'])if(n.includes(x))return x;return n}
function showTrip(x,at,reservation=false,quality=''){
 const {d,p,r,start,date}=x;if(!d||!p||!r)return;
 const seq=p[2],origin=d.stops[seq[0][0]],dest=d.stops[seq.at(-1)[0]],op=x.op||x.operator||r[3]||'';
 const table=seq.map((a,i)=>{const s=d.stops[a[0]];return '<tr><td>'+esc(s?.[0])+(s?.[3]?'<br><small>Nástupiště '+esc(s[3])+'</small>':'')+'</td><td>'+(i===0?'—':fmtServiceTime(start+a[1]))+'</td><td>'+(i===seq.length-1?'—':fmtServiceTime(start+a[2]))+'</td></tr>'}).join('');
 cfg.panel('<h2>'+esc(r[0]||op)+' · '+esc(dest?.[0])+'</h2><p>'+esc(op)+' · '+esc(origin?.[0])+' → '+esc(dest?.[0])+'</p><p>'+esc(fmtDate(date))+' · místní čas</p>'+(quality?'<p><strong>Odhad polohy:</strong> '+esc(quality)+'</p>':'')+(reservation?'<p>Rezervační jízdní řád · volná místa neověřena. Mezilehlé zastávky nejsou u všech spojů zveřejněné.</p>':'')+'<table><thead><tr><th>Zastávka</th><th>Příj.</th><th>Odj.</th></tr></thead><tbody>'+table+'</tbody></table><p class="muted">Zpoždění a skutečná rychlost: neznámé. Zdroj: '+esc(x.f?.name||op||'zveřejněný jízdní řád')+'</p>'+(x.f?.id==='city-nightjet-seed'?'<p class="muted">Kontrolní výřez vybraných stanic. Standardní plán, nikoli rezervace; změny na konkrétní den mohou chybět. Zdroj: ÖBB CC BY 4.0, úprava TrainVenture (27. 12. 2026).</p>':'')+(window.TransportBooking?.linksHTML(op,origin&&[origin[1],origin[2]],dest&&[dest[1],dest[2]])||''),at);
}
function bindRows(rows,at,isReservation){
 const el=cfg.map._popup?.getElement();
 for(const tr of el?.querySelectorAll('[data-trip]')||[]){
  const click=()=>{const x=rows[Number(tr.dataset.trip)];if(x)showTrip(x,at,isReservation)};
  tr.addEventListener('click',click);tr.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();click()}});
 }
}
function paintEstimates(b,zoom){
 const keep=new Set(),seen=new Set(),gps=new Set((cfg.live?.()||[]).filter(v=>v.trip).map(v=>canonical(v.operator)+'|'+String(v.trip)));
 for(const f of wanted){
  const d=cache.get(f.id);if(!d)continue;const c=clock(d.tz),active=occurrences(d,c),reservation=f.id==='reservations';if(overviewValid()&&!reservation)continue;
  if(!active.length)continue;
  for(let di=0;di<d.departures.length;di++){
   const [pid,start,mask,trip]=d.departures[di],p=d.patterns[pid];if(!p)continue;
   const r=d.routes[p[0]];if(!r)continue;const mode=modeGroup(r),op=nameOf(f,r);
   if(zoom<10&&!reservation&&!['rail','coach','ferry'].includes(mode))continue;
   if(trip&&gps.has(canonical(op)+'|'+String(trip)))continue;
   for(const [dateIndex,sec] of active){
    if(!(hasDay(mask,dateIndex)))continue;
    const q=position(d,p,start,sec,borrowedTperShape(f,d,p));if(!q)continue;
    const date=d.dates[dateIndex],a=d.stops[p[2][0][0]],z=d.stops[p[2].at(-1)[0]],isTper=canonical(op)==='tper';
    const dedup=[isRivieraRail(op,r)?'riviera-ter|'+r[0]:isTper?'tper|'+String(r[0]).trim().toUpperCase():canonical(op),mode,date,start+p[2][0][2],start+p[2].at(-1)[1],a?.[1]?.toFixed(3),a?.[2]?.toFixed(3),z?.[1]?.toFixed(3),z?.[2]?.toFixed(3)].join('|');
    // Official city-tper is loaded before the mirror. Suppress matching mirror even if the primary estimate is outside the viewport.
    if(isTper){if(seen.has(dedup))continue;seen.add(dedup)}
    if(!b.contains([q.lat,q.lon]))continue;
    if(!isTper){if(seen.has(dedup))continue;seen.add(dedup)}
    const key=[f.id,di,date].join('|');keep.add(key);let m=markers.get(key);
    const nightRail=mode==='rail'&&(/nightjet|euronight|intercity notte|intercit[eé]s? de nuit|\bNJ\b|\bEN\b/i.test([r[0],r[1],op].join(' '))||p[2].some(s=>/intercit[eé]s? de nuit/i.test(d.stops[s[0]]?.[4]||'')));
    const col=nightRail?'#5c2d91':nightBus(f,r)?'#273477':cfg.colors[mode]||cfg.colors.unknown;
    if(!m){m=L.circleMarker([q.lat,q.lon],{renderer,pane:'scheduled',interactive:false,bubblingMouseEvents:false,radius:zoom>=11?7.5:6,color:col,dashArray:'2 2',weight:1.6,fillColor:col,fillOpacity:.48}).addTo(layer);cfg.registerTap(m,'estimate',at=>showTrip(m.record,at,m.reservation,m.quality));markers.set(key,m)}
    m.record={d,p,r,start,date,op,f};m.reservation=reservation;m.quality=q.quality+(reservation?' Rezervační spoj: skutečná poloha neověřená.':'');m.setLatLng([q.lat,q.lon]);m.setRadius(zoom>=11?7.5:6);if(window.CITY.key==='bologna')m.setStyle({dashArray:q.lastStop?'1 3':'2 2',fillOpacity:q.lastStop ? 0.18 : 0.48});
   }
  }
 }
 for(const [k,m] of markers)if(!keep.has(k)){layer.removeLayer(m);markers.delete(k)}
 return keep.size;
}


let overview=null,overviewLoading=false,overviewTry=0,overviewCanvas=null,overviewPoints=[],overviewFrame=null;
const epochHour=()=>Math.floor(Date.now()/3600000)*3600;
const overviewValid=()=>overview?.key===epochHour()&&overview.manifest?.dataUpdated===index?.updated&&overview.manifest?.positionMode==='last_stop'&&cfg.map.getZoom()<10;
async function overviewFetch(path){
 let err;for(const base of [new URL('italie-data/overview/',location.href).href,'https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/italie-data/overview/']){
  try{const r=await fetch(base+path,{cache:'no-cache',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('HTTP '+r.status);return r}catch(e){err=e}
 }throw err
}
async function loadOverview(){
 if(!cfg||!index||cfg.map.getZoom()>=10||overviewLoading||overviewValid()||Date.now()-overviewTry<90000||typeof DecompressionStream==='undefined')return;
 overviewLoading=true;overviewTry=Date.now();
 try{
  const m=await (await overviewFetch('index.json')).json(),key=epochHour(),hour=m.hours?.[key];
  if(!hour||!Array.isArray(m.sources)||m.dataUpdated!==index.updated||!/^[0-9]+\.jsonl\.gz$/.test(hour.file))return;
  const response=await overviewFetch(hour.file);
  const raw=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text();
  const lines=raw.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x));
  if(!lines.every(a=>Array.isArray(a)&&Array.isArray(a[1])&&m.sources[a[0]]))return;
  overview={key,manifest:m,lines};requestPaint();
 }catch{}finally{overviewLoading=false}
}
function overviewPosition(pts,sec){
 if(!Array.isArray(pts)||pts.length<6||sec<pts[0]||sec>=pts[pts.length-3])return null;
 let lo=0,hi=pts.length/3-1;while(hi-lo>1){let mid=(lo+hi)>>1;if(pts[mid*3]<=sec)lo=mid;else hi=mid}
 const a=lo*3;return [pts[a+1]/10000,pts[a+2]/10000]
}
function setupOverview(){
 overviewCanvas=L.DomUtil.create('canvas','italy-overview-dots',cfg.map.getPane('scheduled'));overviewCanvas.style.position='absolute';overviewCanvas.style.pointerEvents='none';overviewCanvas.setAttribute('aria-hidden','true');
 cfg.map.on('move zoom resize',()=>{if(!overviewFrame)overviewFrame=requestAnimationFrame(()=>{overviewFrame=null;paintOverview()})});
}
function paintOverview(){
 if(!overviewCanvas||!cfg)return;
 overviewPoints=[];const map=cfg.map,size=map.getSize(),dpr=Math.min(window.devicePixelRatio||1,2);
 if(overviewCanvas.width!==Math.round(size.x*dpr)||overviewCanvas.height!==Math.round(size.y*dpr)){
  overviewCanvas.width=Math.round(size.x*dpr);overviewCanvas.height=Math.round(size.y*dpr);overviewCanvas.style.width=size.x+'px';overviewCanvas.style.height=size.y+'px';
 }
 L.DomUtil.setPosition(overviewCanvas,map.containerPointToLayerPoint([0,0]));
 const ctx=overviewCanvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,size.x,size.y);
 if(!overviewValid())return;
 const sec=Date.now()/1000-overview.key,zoom=map.getZoom(),groups=new Map();
 for(const [sid,rows] of overview.lines){
  for(const row of rows){
   const ll=overviewPosition(row[5],sec);if(!ll)continue;const pixel=map.latLngToContainerPoint(ll);if(pixel.x<-8||pixel.y<-8||pixel.x>size.x+8||pixel.y>size.y+8)continue;
   const mode=overview.manifest.modes[row[4]]||'unknown',major=['rail','coach','ferry'].includes(mode),radius=zoom<9?(major?4.6:2.5):zoom<11?(major?5:3.7):5.6,col=cfg.colors[mode]||cfg.colors.unknown;
   const group=mode+'|'+radius;let g=groups.get(group);if(!g){g={col,radius,points:[]};groups.set(group,g)}
   const obj={x:pixel.x,y:pixel.y,ll,sid,row,radius};g.points.push(obj);overviewPoints.push(obj);
  }
 }
 const batches=[...groups.values()].sort((a,b)=>a.radius-b.radius);
 for(const g of batches){ctx.fillStyle=g.col;ctx.strokeStyle=g.col;ctx.globalAlpha=.48;ctx.beginPath();for(const p of g.points){ctx.moveTo(p.x+g.radius,p.y);ctx.arc(p.x,p.y,g.radius,0,Math.PI*2)}ctx.fill();ctx.globalAlpha=.9;ctx.lineWidth=.85;ctx.stroke()}ctx.globalAlpha=1;
}
function hitOverview(point){
 if(!overviewValid())return null;let best=null,score=Infinity;
 for(const p of overviewPoints){const d=Math.hypot(p.x-point.x,p.y-point.y);if(d<=Math.max(14,p.radius+8)&&d<score){score=d;best=p}}
 return best&&{distance:score,open:()=>openOverviewTrip(best)};
}
async function openOverviewTrip(p){
 const snap=overview;if(!snap||!snap.manifest.sources[p.sid])return;
 const f=snap.manifest.sources[p.sid],[di,day,pi,start]=p.row,at=p.ll;
 cfg.panel('<h2>'+esc(f.name)+'</h2><p>Odhad podle jízdního řádu · načítám zastávky a časy…</p>',at);
 const popup=cfg.map._popup;
 try{
  const d=cache.get(f.id)||await get(f.id+'.json');
  if(cfg.map._popup!==popup)return;
  const dep=d.departures?.[di],date=f.dates[day];
  if(!dep||dep[0]!==pi||dep[1]!==start||d.dates[day]!==date||!(hasDay(dep[2],day)))throw Error('Data se aktualizovala');
  const pat=d.patterns[pi],r=d.routes[pat[0]];
  showTrip({d,p:pat,r,start,date,op:r[3]||f.provider,f},at,false,'Poslední plánovaná zastávka podle jízdního řádu; bez GPS.');
 }catch{if(cfg.map._popup===popup)popup.setContent('<h2>'+esc(f.name)+'</h2><p>Odhad podle JŘ · podrobné časy se nepodařilo načíst. Zkus spoj znovu za chvíli.</p>')}
}

function render(){
 if(!cfg||!index)return;
 const b=cfg.map.getBounds().pad(.03),zoom=cfg.map.getZoom(),showStops=zoom>=12,showMajor=window.CITY.key==='monaco'&&zoom>=10,stopRefs=new Map();
 let loaded=0,availableToday=false;
 for(const f of wanted){const d=cache.get(f.id);if(!d)continue;loaded++;let c=clock(d.tz);if(d.dates.includes(c.d))availableToday=true;
 if((showStops||showMajor)&&f.id!=='reservations')for(let i=0;i<d.stops.length;i++){let p=d.stops[i];if(!b.contains([p[1],p[2]])||(!showStops&&!/monaco.monte.carlo|nice.ville|nice.saint.augustin|vintimille|ventimiglia|a[eé]roport|airport|menton(?: gare|$)/i.test(p[0])))continue;let key=norm(p[0])+'|'+p[1].toFixed(4)+'|'+p[2].toFixed(4),v=stopRefs.get(key);if(!v){v={s:p,refs:[]};stopRefs.set(key,v)}v.refs.push({f,d,i})}
 }
 const reservationCount=paintReservations(b,zoom),estimateCount=cfg.showEstimated?paintEstimates(b,zoom):0;
 for(const [key,v] of stopRefs){let m=stations.get(key);if(!m){m=L.circleMarker([v.s[1],v.s[2]],{renderer:stationRenderer,pane:'stations',interactive:false,bubblingMouseEvents:false,radius:3.5,color:'#45576a',weight:1,fillColor:'#fff',fillOpacity:1}).addTo(stopLayer);m.bindTooltip(esc(v.s[0]));cfg.registerTap(m,'station',at=>board(m.refs,at));stations.set(key,m)}m.refs=v.refs}
 for(const [k,m] of stations)if(!stopRefs.has(k)){stopLayer.removeLayer(m);stations.delete(k)}
 cfg.status(pending.size?'JŘ: načítám další oblasti'+(estimateCount?' · odhady polohy':''):!loaded?'JŘ: mimo dostupný katalog':!availableToday?'JŘ: čeká na aktuální datum':(estimateCount||overviewValid())?'JŘ: odhad podle jízdního řádu':reservationCount?'Rezervační odjezdy · pevné body':'JŘ a rezervace u zastávek');
}
window.ItalySchedule={init(c){cfg=c;c.map.createPane('stations');c.map.getPane('stations').style.zIndex=410;renderer=L.canvas({pane:'scheduled',padding:.12,tolerance:4});stationRenderer=L.canvas({pane:'stations',padding:.1,tolerance:3});layer=L.layerGroup().addTo(c.map);stopLayer=L.layerGroup().addTo(c.map);
 c.map.on('moveend',()=>{clearTimeout(moveTimer);moveTimer=setTimeout(load,180)});load();setInterval(()=>{if(!document.hidden){render();if(!index||Date.now()-lastIndex>900000)load(true);else pump()}},10000)},render,load,stopName,hitOverview};
})();
