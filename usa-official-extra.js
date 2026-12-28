/* Supplemental published timetables, not live GPS or confirmed bookings. */
(function(){
'use strict';
let services=[],marks=new Map(),last=0;
const e=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safe=x=>{try{const u=new URL(x);return u.protocol==='https:'?u.href:null}catch{return null}};
const fmt=new Map();
function clock(tz){if(!fmt.has(tz))fmt.set(tz,new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));const p=Object.fromEntries(fmt.get(tz).formatToParts(new Date()).map(x=>[x.type,x.value]));return [p.year+'-'+p.month+'-'+p.day,+p.hour*60+ +p.minute+ +p.second/60]}
function prev(d){return new Date(Date.parse(d+'T00:00:00Z')-86400000).toISOString().slice(0,10)}
function runs(s,d){return d>=s.start&&d<=s.through&&!s.exceptDates?.includes(d)&&(s.dates.includes(d)||s.weekdays.includes(new Date(d+'T00:00:00Z').getUTCDay()))}
function display(t){return String(Math.floor(t/60)%24).padStart(2,'0')+':'+String(t%60).padStart(2,'0')+(t>=1440?' (+1 den)':'')}
const night=s=>s.stops.at(-1)[3]>=1320||s.stops[0][3]<300;
function details(s,date,at){panel('<h2>'+e(s.operator)+(night(s)?' 🌙':'')+'</h2><p><b>'+e(s.name)+'</b> · '+e(date)+'</p><p>Poloha podle zveřejněných časů, nikoli GPS. Zpoždění neznámé.</p><table><thead><tr><th>Zastávka</th><th>Místní čas</th></tr></thead><tbody>'+s.stops.map(x=>'<tr><td>'+e(x[0])+'</td><td>'+e(x[4]||display(x[3]))+'</td></tr>').join('')+'</tbody></table><p>'+e(s.note)+'</p><p><a href="'+e(safe(s.source))+'" target="_blank" rel="noopener">Zdroj jízdních časů</a> · <a href="'+e(safe(s.booking))+'" target="_blank" rel="noopener">Jízdenky / rezervace u dopravce či prodejce</a></p>'+(safe(s.tracker)?'<p><a href="'+e(safe(s.tracker))+'" target="_blank" rel="noopener">Oficiální živé sledování dopravce</a> · živá data nejsou napojena do této tečky.</p>':'')+(safe(s.timeZoneSource)?'<p><a href="'+e(safe(s.timeZoneSource))+'" target="_blank" rel="noopener">PDF: potvrzení místních časových pásem</a></p>':'')+'<p class="muted">Odhad mezi orientačními souřadnicemi zastávek či měst; trasa, obsazenost a volná místa nejsou ověřeny. Zdroj zkontrolován '+e(s.verified)+'.</p>',at)}
map.createPane('official-extra');map.getPane('official-extra').style.zIndex=424;
const renderer=L.canvas({pane:'official-extra',padding:.12,tolerance:4}),layer=L.layerGroup().addTo(map);
function render(){const keep=new Set(),bounds=map.getBounds().pad(.1),clocks=new Map();
 for(const s of services){if(window.USASchedule?.operatorCovered(s.operator))continue;
  if(!clocks.has(s.tz))clocks.set(s.tz,clock(s.tz));const [today,sec]=clocks.get(s.tz);
  for(const [date,t] of [[today,sec],[prev(today),sec+1440]]){if(!runs(s,date)||t<s.stops[0][3]||t>=s.stops.at(-1)[3])continue;
   const anchors=s.stops.filter(x=>Number.isFinite(x[1])&&Number.isFinite(x[2]));let i=anchors.findIndex(x=>x[3]>t);
   if(i<1)continue;const a=anchors[i-1],b=anchors[i],f=Math.min(1,Math.max(0,(t-a[3])/(b[3]-a[3]))),p=[a[1]+(b[1]-a[1])*f,a[2]+(b[2]-a[2])*f];if(!bounds.contains(p))continue;
   const id=s.id+'|'+date,rad=(map.getZoom()>=11?7:5)+(night(s)?2:0);keep.add(id);
   let m=marks.get(id);if(!m){m=L.circleMarker(p,{renderer,pane:'official-extra',interactive:false,bubblingMouseEvents:false,radius:rad,color:'#64748b',weight:2,fillColor:colors[s.mode]||'#64748b',fillOpacity:.42,dashArray:'3 3'}).addTo(layer);m.bindTooltip('',{direction:'right',offset:[7,0],className:'live-delay'});registerTap(m,'planned',at=>details(s,date,at));marks.set(id,m)}m.setLatLng(p);m.setRadius(rad);m.setTooltipContent(e((night(s)?'🌙 ':'')+s.operator+' · odhad JŘ'));
  }
 }
 for(const [id,m] of marks)if(!keep.has(id)){layer.removeLayer(m);marks.delete(id)}
}
async function refresh(){for(const url of [new URL('usa-official-extra.json',location.href).href,'https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/usa-official-extra.json'])try{const r=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(15000)});if(!r.ok)continue;const json=await r.json();if(!Array.isArray(json.services))continue;services=json.services.filter(s=>safe(s.source)&&safe(s.booking)&&s.stops?.length>1);last=Date.now();render();return}catch{}}

// Only hide a dated booking marker if the supplemental trip covers the same
// operator, nearby boarding/alighting stops and matching local clocks.
function matchesBooking(r,a,b){
 const norm=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^(martz)(bus|trailways)$/,'martz').replace(/^redcoachflorida$/,'redcoach');
 const near=(s,p)=>Number.isFinite(s[1])&&Number.isFinite(s[2])&&Math.hypot((s[1]-p[1])*111,(s[2]-p[2])*111*Math.cos((s[1]+p[1])*Math.PI/360))<=35;
 function local(epoch,tz){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(epoch*1000)).map(x=>[x.type,x.value]));return [parts.year+'-'+parts.month+'-'+parts.day,+parts.hour*60+ +parts.minute]}
 for(const s of services){if(norm(s.operator)!==norm(r.operator)||window.USASchedule?.operatorCovered(s.operator))continue;
  const [d,t]=local(r.departureEpoch,s.tz),[e,u]=local(r.arrivalEpoch,s.tz),m=(Date.parse(e)-Date.parse(d))/86400000*1440+u;
  for(const [date,off] of [[d,0],[prev(d),1440]]){if(!runs(s,date))continue;
   const i=s.stops.findIndex(p=>near(p,a)&&Math.abs(p[3]-t-off)<=15);
   if(i>=0&&s.stops.slice(i+1).some(p=>near(p,b)&&Math.abs(p[3]-m-off)<=15))return true;
  }
 }
 return false;
}
window.USAOfficialExtra={matchesBooking};

map.on('moveend',render);refresh();setInterval(()=>{if(!document.hidden){render();if(Date.now()-last>300000)refresh()}},15000);
})();