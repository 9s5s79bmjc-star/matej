/* USA: published GTFS schedules; never represent interpolation as GPS. */
(function(){
'use strict';
let cfg,index=null,cache=new Map(),pending=new Set(),failed=new Map(),wanted=[],layer,stopLayer,renderer,stationRenderer,moveTimer,paintTimer,lastIndex=0,loadingIndex=false;
let markers=new Map(),stations=new Map();
const esc=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clocks=new Map(),h=s=>String(Math.floor(((s%86400)+86400)%86400/3600)).padStart(2,'0')+':'+String(Math.floor(((s%3600)+3600)%3600/60)).padStart(2,'0');
function clock(tz){try{if(!clocks.has(tz))clocks.set(tz,new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));let p=Object.fromEntries(clocks.get(tz).formatToParts(new Date()).map(x=>[x.type,x.value]));return {d:p.year+'-'+p.month+'-'+p.day,s:(+p.hour%24)*3600+(+p.minute)*60+(+p.second)}}catch{return clock('America/New_York')}}
function day(d,n){let t=new Date(d+'T12:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)}
async function get(name){let err;for(let u of [new URL('usa-data/'+name,location.href).href,'https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/usa-data/'+name])try{let r=await fetch(u,{cache:'no-cache',signal:AbortSignal.timeout(45000)});if(!r.ok)throw Error('HTTP '+r.status);if(name.endsWith('.gz')){let buf=await r.arrayBuffer();if(new Uint8Array(buf)[0]===31&&new Uint8Array(buf)[1]===139){const z=new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));return JSON.parse(await new Response(z).text())}return JSON.parse(new TextDecoder().decode(buf))}return await r.json()}catch(e){err=e}throw err}
const overlap=(b,v)=>Array.isArray(b)&&b[0]<=v.getNorth()&&b[2]>=v.getSouth()&&b[1]<=v.getEast()&&b[3]>=v.getWest();
function routeTZ(d,r){return r?.[5]||d.tz}
function rclock(d,r,cache){const tz=routeTZ(d,r);if(!cache.has(tz))cache.set(tz,clock(tz));return cache.get(tz)}
function nightTrip(d,p,start,sec,r){
 if(/night|overnight|sleeper|nightbus/i.test(r.join(' ')+' '+p[1]))return true;
 const seq=p[2];
 // Use each stop's advertised local timezone, not UTC or the departure timezone.
 for(let i=0;i<seq.length;i++){
  const x=seq[i],st=d.stops[x[0]],tm=stopTime(d,st,start+x[2],sec,r),hh=parseInt(tm,10);
  if(hh>=22||hh<5)return true;
  const nxt=seq[i+1];if(nxt&&Number.isFinite(hh)){const mm=Number(tm.split(':')[1])||0,until22=(22-hh)*3600-mm*60;if(until22>=0&&nxt[1]-x[2]>until22)return true;}
 }
 return false
}
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const nameOf=(f,r)=>r[3]||f.provider||f.name;
function requestPaint(){clearTimeout(paintTimer);paintTimer=setTimeout(render,250)}

let flix=null;
function fallbackFlix(){
 try{
 const raw=(window.FLIX_DATA||[]).find(x=>x.region==='us');if(!raw)return null;
 const dates=[...new Set(Object.values(raw.days).flat().map(x=>x[0]))].sort().map(x=>x.slice(0,4)+'-'+x.slice(4,6)+'-'+x.slice(6,8));
 if(dates.length>30||!dates.length)return null;
 const stops=[],si=new Map(),routes=[],ri=new Map(),patterns=[],departures=[];
 for(const [id,s] of Object.entries(raw.stops)){si.set(id,stops.length);stops.push([s[0],s[1],s[2],s[3],id,s[4]])}
 for(const tr of raw.trips){const [id,label,tz,key,seq]=tr;if(tz!=='UTC'||!seq||seq.length<2)continue;
 if(!ri.has(label)){ri.set(label,routes.length);routes.push([label,'','bus','FlixBus',label])}
 const datesFor=raw.days[key]||[];let mask=0;for(const [date] of datesFor){let di=dates.indexOf(date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8));if(di>=0)mask|=1<<di}
 const start=seq[0][3],rows=seq.filter(x=>si.has(x[1])).map(x=>[si.get(x[1]),x[2]-start,x[3]-start]);if(!mask||rows.length<2)continue;
 const pid=patterns.length;patterns.push([ri.get(label),stops[rows.at(-1)[0]][0],rows]);departures.push([pid,start,mask,id]);
 }
 const f={id:'flix-existing',name:'FlixBus',provider:'FlixBus',national:true,overview:true,status:'ok',bounds:[15,-180,75,-50],trips:departures.length};
 return {f,d:{tz:'UTC',dates,stops,routes,patterns,departures}}
 }catch(e){return null}
}
async function load(force=false){
 if(!cfg)return;
 if(!flix)flix=fallbackFlix();if(!index&&flix){index={updated:'existing-flix',feeds:[flix.f]};cache.set(flix.f.id,flix.d);wanted=[flix.f];requestPaint()}
 if((!index||index.updated==='existing-flix'||force)&&!loadingIndex){loadingIndex=true;try{const next=await get('index.json');if(!Array.isArray(next.feeds))throw Error('Katalog');if(index?.updated!==next.updated){cache.clear();failed.clear()}index=next;if(flix){cache.set(flix.f.id,flix.d);index.feeds=index.feeds.filter(f=>f.id!==flix.f.id).concat(flix.f)}lastIndex=Date.now()}catch(e){if(!index)cfg.status('JŘ: import katalogu zatím nedokončen')}finally{loadingIndex=false}}
 if(!index)return;
 let b=cfg.map.getBounds().pad(.1);
 // Every available intersecting dataset is loaded automatically. No top-N or manual switch.
 const z=cfg.map.getZoom();wanted=index.feeds.filter(f=>f.status==='ok'&&overlap(f.bounds,b)&&(f.national||z>=7||(z>=5&&f.overview)));if(flix&&!cache.has(flix.f.id)&&wanted.some(f=>f.id===flix.f.id))cache.set(flix.f.id,flix.d);
 const ids=new Set(wanted.map(f=>f.id));
 for(const k of cache.keys())if(!ids.has(k))cache.delete(k);
 requestPaint();pump();
}
function pump(){
 while(pending.size<4){const f=wanted.find(f=>!cache.has(f.id)&&!pending.has(f.id)&&(!failed.has(f.id)||Date.now()-failed.get(f.id)>180000));if(!f)break;
 const version=index.updated;pending.add(f.id);get(f.id+'.json.gz').then(d=>{if(index.updated===version&&wanted.some(x=>x.id===f.id)&&d.dates&&d.departures&&d.stops&&d.patterns&&d.routes)cache.set(f.id,d);failed.delete(f.id)}).catch(()=>failed.set(f.id,Date.now())).finally(()=>{pending.delete(f.id);requestPaint();pump()})}
}
function hasDay(mask,i){return typeof mask==='string' ? (BigInt(mask)&(1n<<BigInt(i)))!==0n : i<31 && (mask&(1<<i))!==0}
function occurrences(d,c){let result=[];for(let o of [-3,-2,-1,0,1]){let i=d.dates.indexOf(day(c.d,o));if(i>=0)result.push([i,c.s-o*86400,o])}return result}
function stopName(op,id){if(!id)return '';let found='';const group=norm(op);for(const f of wanted){if(!norm(f.provider).includes(group)&&!group.includes(norm(f.provider)))continue;let d=cache.get(f.id);if(!d)continue;let s=d.stops.find(s=>s[4]===id);if(s){found=s[0];break}}return found}
const getv=(o,...keys)=>{for(const k of keys)if(o?.[k]!=null)return o[k]};
const number=x=>x==null||x===''||!Number.isFinite(Number(x))?null:Number(x);
const signed=x=>{let n=number(x);return n!=null&&n>2147483647?n%4294967296-4294967296:n};
const skip=u=>[1,'1','SKIPPED'].includes(getv(u,'scheduleRelationship','schedule_relationship'));
function findStop(u,id){const rows=(u?.times||[]).filter(s=>String(getv(s,'stopId','stop_id'))===String(id));return rows.length===1?rows[0]:null}
function eventDelay(event,scheduled,sec){
 let n=signed(event?.delay);if(n!=null)return n;
 let t=number(event?.time);if(t==null)return null;if(t>1e12)t/=1000;
 let delay=Math.round(t-(Math.floor(Date.now()/1000)+scheduled-sec));return Math.abs(delay)<=21600?delay:null;
}
function stopDelay(u,d,x,start,sec){
 const q=findStop(u,d.stops[x[0]]?.[4]);if(skip(q))return {skip:true,delay:null,arrival:null,departure:null};
 const arrival=eventDelay(q?.arrival,start+x[1],sec),departure=eventDelay(q?.departure,start+x[2],sec);
 return {delay:departure??arrival??null,arrival,departure};
}
function liveShift(u,d,p,start,sec){
 if(!u||u.cancelled)return null;
 const next=p[2].find(x=>start+x[2]>=sec-60&&stopDelay(u,d,x,start,sec).delay!=null);
 if(next)return stopDelay(u,d,next,start,sec).delay;
 let prev=[...p[2]].reverse().find(x=>start+x[2]<sec&&stopDelay(u,d,x,start,sec).delay!=null);
 return u.delay??(prev?stopDelay(u,d,prev,start,sec).delay:null);
}
function stopTime(d,s,t,sec,r){const tz=s?.[5]||routeTZ(d,r);try{return new Date((Date.now()/1000+t-sec)*1000).toLocaleTimeString('en-US',{timeZone:tz,hour:'2-digit',minute:'2-digit',hour12:false})}catch{return h(t)}}
function stopRows(d,p,start,offset,u,sec,r){
 return p[2].map(x=>{const s=d.stops[x[0]],v=stopDelay(u,d,x,start,sec);
 const rt=v.skip?'Neobsloužena':v.delay!=null?cfg.delayText(v.delay):'—';
 return '<tr><td>'+esc(s?.[0])+(s?.[3]?'<br><small>Nástupiště '+esc(s[3])+'</small>':'')+'</td><td>'+stopTime(d,s,start+x[1],sec,r)+(v.arrival!=null?'<br><small>→ '+stopTime(d,s,start+x[1]+v.arrival,sec,r)+'</small>':'')+'</td><td>'+stopTime(d,s,start+x[2],sec,r)+(v.departure!=null?'<br><small>→ '+stopTime(d,s,start+x[2]+v.departure,sec,r)+'</small>':'')+'</td><td>'+esc(rt)+'</td></tr>'}).join('')
}
function detail(f,d,p,start,trip,at,offset,from,to,u,shift,sec,approx,num){
 let r=d.routes[p[0]],op=nameOf(f,r);
 let night=nightTrip(d,p,start,sec,r),sleeps=r[2]==='rail'&&cfg.sleeper?.(r[1]+' '+r[0]+' '+p[1]);
 let category=(sleeps?'<p><b>🌙 Noční dálkový vlak · lůžkové vozy</b><br>Roomette / Bedroom podle nabídky Amtraku; dostupnost ověřit v rezervaci.</p>':night?'<p><b>🌙 Noční / časně ranní '+(r[2]==='bus'?'autobus':'spoj')+'</b>'+(r[2]==='bus'?' · lůžko není doloženo':'')+'</p>':'')+(approx?'<p>Frekvenční spoj: orientační čas, dopravce nepublikuje přesnou minutu odjezdu.</p>':'');
 let line=shift!=null?'Živé zpoždění: '+cfg.delayText(shift)+' · GPS není zveřejněna':'Zpoždění: neznámé · skutečná rychlost: neznámá';
 cfg.panel('<h2>'+esc((num?num+' · ':'')+r[0]+' · '+(p[1]||r[1]||d.stops[p[2].at(-1)[0]]?.[0]||''))+'</h2><p>'+esc(op)+' · poloha vypočtená z JŘ'+(shift!=null?' a živého zpoždění':'')+', nikoli GPS</p><p>'+esc(from?.[0])+(to&&to!==from?' → '+esc(to[0]):'')+'</p><p>'+esc(line)+'</p>'+category+(trip?'<p>Spoj: '+esc(trip)+'</p>':'')+'<table><thead><tr><th>Zastávka</th><th>Příj.</th><th>Odj.</th><th>Živě</th></tr></thead><tbody>'+stopRows(d,p,start,offset,u,sec,r)+'</tbody></table>'+cfg.booking(op,r[0],p[1],r[7]||r[6])+(window.USAReservations?.matchSchedule(op,d,p,start,sec,r)||'')+'<p class="muted">Dle časů dopravce · místní čas zastávky, pokud je známý · pohyb mezi zastávkami je přibližný, není průběhem skutečné trasy.</p>',at)
}
function board(refs,at){
 let title=refs[0]?.d.stops[refs[0].i]?.[0]||'Zastávka',out=[],seen=new Set();
 for(const {f,d,i} of refs){let clocksHere=new Map(),pats=new Map();
 for(let p=0;p<d.patterns.length;p++){const seq=d.patterns[p][2],rows=seq.filter(s=>s[0]===i);if(rows.length)pats.set(p,rows)}
 for(const dep of d.departures){const [pid,start,mask,trip]=dep,rows=pats.get(pid);if(!rows)continue;const p=d.patterns[pid],r=d.routes[p[0]],op=nameOf(f,r);
 for(const [di,sec,offset] of occurrences(d,rclock(d,r,clocksHere))){if(!hasDay(mask,di))continue;for(const s of rows){let u=trip?cfg.realtime(f,op,trip,d.dates[di]):null,v=stopDelay(u,d,s,start,sec),delay=v.delay??u?.delay??null;let t=start+s[2]+(delay??0)-sec;if(t< -30||t>12*3600)continue;let tm=stopTime(d,d.stops[i],start+s[2],sec,r),key=[norm(op),norm(r[0]),norm(p[1]||r[1]),tm].join('|');if(seen.has(key))continue;seen.add(key);out.push({t,tm,r,p,op,platform:d.stops[i][3],trip,delay,actual:delay!=null?stopTime(d,d.stops[i],start+s[2]+delay,sec,r):null,cancelled:u?.cancelled||v.skip})}}}
 }
 out.sort((a,b)=>a.t-b.t);
 cfg.panel('<h2>'+esc(title)+'</h2><p>Nejbližší odjezdy · místní čas · živé údaje, kde jsou dostupné</p><table><thead><tr><th>Odj.</th><th>Linka / směr</th><th>Nást.</th><th>Živě</th></tr></thead><tbody>'+out.slice(0,50).map(x=>'<tr><td>'+x.tm+'</td><td>'+esc(x.r[0]+' · '+(x.p[1]||x.r[1]||x.op))+'<br><small>'+esc(x.op)+'</small></td><td>'+esc(x.platform||'—')+'</td><td>'+esc(x.cancelled?'Zrušen / vynechán':x.actual?x.actual+' ('+cfg.delayText(x.delay)+')':'—')+'</td></tr>').join('')+'</tbody></table>'+(out.length?'':'<p>Žádný další odjezd v dostupných datech.</p>')+(window.USAReservations?.nearStation(refs[0]?.d.stops[refs[0]?.i])||''),at)
}
function render(){
 if(!cfg||!index)return;
 const b=cfg.map.getBounds().pad(.03),zoom=cfg.map.getZoom(),showStops=zoom>=13,keep=new Set(),stopRefs=new Map(),dedup=new Set();
 
 let loaded=0,availableToday=false,activeHere=0;
 for(const f of wanted){if(f.id==='flix-existing'&&cache.has('us-flix-greyhound'))continue;const d=cache.get(f.id);if(!d)continue;loaded++;let clocksHere=new Map(),dayCache=new Map();if(d.dates.includes(clock(d.tz).d))availableToday=true;
 if(showStops)for(let i=0;i<d.stops.length;i++){let s=d.stops[i];if(!b.contains([s[1],s[2]]))continue;let key=norm(s[0])+'|'+s[1].toFixed(4)+'|'+s[2].toFixed(4),v=stopRefs.get(key);if(!v){v={s,refs:[]};stopRefs.set(key,v)}v.refs.push({f,d,i})}
 for(const dep of d.departures){
  const [pid,start,mask,trip,num,approx]=dep,p=d.patterns[pid];if(!p)continue;const r=d.routes[p[0]],seq=p[2];if(!r||!seq?.length)continue;let op=nameOf(f,r),tz=routeTZ(d,r);if(!dayCache.has(tz))dayCache.set(tz,occurrences(d,rclock(d,r,clocksHere)));let days=dayCache.get(tz);
  for(let [di,sec,offset] of days){if(!hasDay(mask,di))continue;let t=sec-start;const pad=trip?21600:0;if(t<seq[0][1]-pad||t>seq.at(-1)[2]+pad)continue;
   const u=trip?cfg.realtime(f,op,trip,d.dates[di]):null;if(u?.cancelled||cfg.hasLive(f,op,trip,d.dates[di],num))continue;const shift=liveShift(u,d,p,start,sec);t-=shift??0;if(t<seq[0][1]||t>seq.at(-1)[2])continue;
   let lo=0,hi=seq.length-1;while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(seq[mid][1]<=t)lo=mid;else hi=mid-1}
   const x=seq[lo],y=seq[lo+1],s=d.stops[x[0]],n=y?d.stops[y[0]]:null;if(!s)continue;
   // Between timed stops, calculate an explicitly approximate position, not a road/rail shape.
   let k=n&&t>x[2]&&y[1]>x[2]?Math.max(0,Math.min(1,(t-x[2])/(y[1]-x[2]))):0;
   let lat=s[1]+(n?n[1]-s[1]:0)*k,lon=s[2]+(n?n[2]-s[2]:0)*k;
   if(!b.contains([lat,lon]))continue;
   let key=[r[2],norm(r[0]),norm(p[1]||r[1]),start+offset*86400,lat.toFixed(3),lon.toFixed(3)].join('|');
   if(dedup.has(key))continue;dedup.add(key);activeHere++;
   const night=nightTrip(d,p,start,sec,r),sleeps=r[2]==='rail'&&cfg.sleeper?.(r[0]+' '+r[1]+' '+p[1]);
   let id=f.id+'|'+pid+'|'+start+'|'+offset+'|'+(trip||''),mark=markers.get(id);keep.add(id);
   if(!mark){mark=L.circleMarker([lat,lon],{renderer,pane:'scheduled',interactive:false,bubblingMouseEvents:false,radius:zoom>=11?7:4.5,color:cfg.colors[r[2]]||'#64748b',weight:2,fillColor:cfg.colors[r[2]]||'#64748b',fillOpacity:.27,dashArray:'2 2'}).addTo(layer);mark.bindTooltip('',{direction:'right',offset:[7,0],className:'live-delay'});cfg.registerTap(mark,'planned',at=>{let z=mark.record;detail(z.f,z.d,z.p,z.start,z.trip,at,z.offset,z.s,z.n,z.u,z.shift,z.sec,z.approx,z.num)});markers.set(id,mark)}
   mark.record={f,d,p,start,trip,offset,s,n,u,shift,sec,approx,num};mark.setLatLng([lat,lon]);mark.setRadius((zoom>=11?7:4.5)+(sleeps?2.5:night?1.5:0));mark.setStyle({color:shift!=null?cfg.delayColor(shift):cfg.colors[r[2]]||'#64748b',weight:shift!=null?3:2,fillOpacity:shift!=null?.52:.27});mark.setTooltipContent(esc(shift!=null?cfg.delayText(shift)+' · odhad':(night?'🌙 ':'')+op+' '+r[0]+' · odhad JŘ'));if(zoom>=11&&(shift!=null||night&&f.national))mark.openTooltip();else mark.closeTooltip();
  }
 }
 }
 for(const [k,m] of markers)if(!keep.has(k)){layer.removeLayer(m);markers.delete(k)}
 for(const [key,v] of stopRefs){let m=stations.get(key);if(!m){m=L.circleMarker([v.s[1],v.s[2]],{renderer:stationRenderer,pane:'stations',interactive:false,bubblingMouseEvents:false,radius:3.5,color:'#45576a',weight:1,fillColor:'#fff',fillOpacity:1}).addTo(stopLayer);m.bindTooltip(esc(v.s[0]));cfg.registerTap(m,'station',at=>board(m.refs,at));stations.set(key,m)}m.refs=v.refs}
 for(const [k,m] of stations)if(!stopRefs.has(k)){stopLayer.removeLayer(m);stations.delete(k)}
 cfg.status(pending.size?'JŘ: načítám další oblasti':!loaded?'JŘ: import / mimo dostupná data':!availableToday?'JŘ: čeká na aktuální datum':activeHere?'JŘ: '+activeHere+' odhadů · '+loaded+' zdrojů':'JŘ: nyní žádné aktivní spoje'+(cfg.map.getZoom()<7?' · přibliž pro místní spoje':''));
}
function modeFor(ids,route){for(const id of ids||[]){const d=cache.get(id);if(!d)continue;const r=d.routes.find(r=>String(r[4])===String(route));if(r)return r[2]}return null}
function operatorCovered(op){let k=norm(op);if(!k||k.length<4)return false;const matches=x=>{let n=norm(x);return n.length>=4&&(n===k||n.includes(k)||k.includes(n))};return Boolean(index?.feeds?.some(f=>f.status==='ok'&&(matches(f.name)||matches(f.provider)))||[...cache.values()].some(d=>d.routes.some(r=>matches(r[3]))))}
window.USASchedule={modeFor,operatorCovered,init(c){cfg=c;c.map.createPane('stations');c.map.getPane('stations').style.zIndex=410;renderer=L.canvas({pane:'scheduled',padding:.12,tolerance:4});stationRenderer=L.canvas({pane:'stations',padding:.1,tolerance:3});layer=L.layerGroup().addTo(c.map);stopLayer=L.layerGroup().addTo(c.map);
 c.map.on('moveend',()=>{clearTimeout(moveTimer);moveTimer=setTimeout(load,180)});load();setInterval(()=>{if(!document.hidden){render();if(!index||index.updated==='existing-flix'||Date.now()-lastIndex>300000)load(true);else pump()}},15000)},render,load,stopName};
})();
