/* Actual GTFS Flex coverage; areas and stop symbols are not moving vehicles. */
(()=>{
'use strict';
const statusEl=document.getElementById('flex-status');
if(!statusEl||typeof map==='undefined'||typeof L==='undefined')return;
const safe=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const href=x=>{try{const u=new URL(x);return ['https:','http:'].includes(u.protocol)?u.href:''}catch{return ''}};
const pane=map.createPane('flexCoverage');pane.style.zIndex=410;
const flexRenderer=L.svg({pane:'flexCoverage'});
const coverage=L.layerGroup().addTo(map),requests=L.layerGroup();
const dateFor=tz=>{try{return new Intl.DateTimeFormat('sv-SE',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}catch{return ''}};
const datesOf=(s,q)=>q.dates||s.calendars?.[q.calendar]||[];
const t=x=>String(x||'').slice(0,5);
function link(url,label){url=href(url);return url?' <a href="'+safe(url)+'" target="_blank" rel="noopener noreferrer">'+safe(label)+'</a>':''}
function ruleHTML(r){if(!r)return ''; const kinds={'0':'Objednání v den jízdy / okamžitá poptávka','1':'Objednat předem (časové pravidlo)','2':'Objednat předem (předchozí den)'};return '<p>'+safe(kinds[r.booking_type]||'Podmínky objednání')+(r.prior_notice_duration_min?' · nejméně '+safe(r.prior_notice_duration_min)+' min předem':'')+(r.prior_notice_last_day?' · nejpozději '+safe(r.prior_notice_last_day)+' dnů předem':'')+(r.prior_notice_last_time?' do '+safe(t(r.prior_notice_last_time)):'')+(r.phone_number?' · tel. '+safe(r.phone_number):'')+'</p>'+[r.message,r.pickup_message,r.drop_off_message].filter(Boolean).map(x=>'<p>'+safe(x)+'</p>').join('')+link(r.booking_url,'Objednání')+link(r.info_url,'Podrobnosti');}
function popup(s,f,day){const p=f.properties;const entries=p.services.filter(q=>datesOf(s,q).some(d=>d>=day)); const rows=entries.slice(0,15).map(q=>{const dates=datesOf(s,q).filter(d=>d>=day);const date=dates[0]===day?'dnes':dates[0]; const times=q.start&&q.end?t(q.start)+'–'+t(q.end):q.departure||q.arrival?t(q.departure||q.arrival):'bez pevného času'; return '<tr><td>'+safe(q.route)+'<br><small>'+safe(date)+'</small></td><td>'+safe(times)+(q.pickup==='1'?'<br><small>jen výstup</small>':q.dropoff==='1'?'<br><small>jen nástup</small>':'')+'</td></tr>'}).join('');
const ruleIds=[...new Set(entries.flatMap(q=>[q.pickupRule,q.dropoffRule]).filter(Boolean))]; return '<h3>'+safe(p.name)+'</h3><p><b>Doprava na zavolání</b> · '+safe(s.provider)+'</p><p class="muted">Toto je zveřejněná oblast nebo zastávka obsluhy, nikoli poloha vozidla. Cesta může vyžadovat rezervaci. Časy jsou místní.</p>'+(p.description?'<p>'+safe(p.description)+'</p>':'')+'<table><thead><tr><th>Služba / nejbližší datum</th><th>Časové okno / čas</th></tr></thead><tbody>'+rows+'</tbody></table>'+(entries.length>15?'<p>Další zveřejněné varianty: '+(entries.length-15)+'</p>':'')+ruleIds.slice(0,8).map(id=>ruleHTML(s.rules[id])).join('')+(s.phone?' <p>Kontakt dopravce: '+safe(s.phone)+'</p>':'')+'<p>'+link(s.website,'Web dopravce')+link(s.source,'GTFS zdroj')+link(s.license,'Licence')+'</p><p class="muted">Data ověřena '+safe(s.updated.slice(0,10))+' · zveřejněné služby do '+safe(s.validTo)+'.</p>'}
function zoom(){if(map.getZoom()>=8){if(!map.hasLayer(requests))requests.addTo(map)}else if(map.hasLayer(requests))map.removeLayer(requests)}
map.on('zoomend',zoom);zoom();
async function load(){let data;try{if(typeof DecompressionStream==='function'){try{const r=await fetch('./usa-data/flex.json.gz',{cache:'no-cache',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('HTTP '+r.status);const buf=await r.arrayBuffer();const b=new Uint8Array(buf);data=b[0]===31&&b[1]===139?await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).json():JSON.parse(new TextDecoder().decode(buf))}catch(e){data=null}}
if(!data){const r=await fetch('./usa-data/flex.json',{cache:'no-cache',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('HTTP '+r.status);data=await r.json()}if(![1,2].includes(data.schema)||!Array.isArray(data.sources))throw Error('schema')}catch(e){if(!coverage.getLayers().length&&!requests.getLayers().length)statusEl.textContent='Na zavolání: ověřená data zatím nedostupná';return}
coverage.clearLayers();requests.clearLayers();
let count=0,providers=0;
for(const s of data.sources){const day=dateFor(s.timezone);if(!day||s.validTo<day)continue;let n=0;
for(const f of s.features){if(!f.properties.services.some(q=>datesOf(s,q).some(d=>d>=day)))continue;
const opts={pane:'flexCoverage',bubblingMouseEvents:false};
let layer;if(f.geometry.type==='Point'){const [lon,lat]=f.geometry.coordinates;layer=L.marker([lat,lon],{...opts,icon:L.divIcon({className:'flex-request-stop',html:'<span style="display:block;width:9px;height:9px;background:#fff;border:2px solid #0f766e;border-radius:2px;box-shadow:0 0 2px #fff"></span>',iconSize:[13,13],iconAnchor:[6,6]})}).addTo(requests)}
else{layer=L.geoJSON(f,{...opts,renderer:flexRenderer,style:{color:'#0f766e',weight:1.5,opacity:.8,fillColor:'#14b8a6',fillOpacity:.09,dashArray:'4 3',bubblingMouseEvents:false}}).addTo(coverage)}
layer.bindPopup(()=>popup(s,f,day),{maxWidth:330,closeOnClick:false});n++}
if(n){providers++;count+=n}}
statusEl.textContent=count?'Na zavolání: '+providers+' zdrojů · '+count+' oblastí / zastávek (ne GPS)':'Na zavolání: bez aktuálně ověřených oblastí';
zoom()
}
load();setInterval(()=>{if(!document.hidden)load()},600000);
})();
