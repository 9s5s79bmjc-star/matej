/* Shared GTFS Flex layer. Published areas and stops; never faux vehicle positions. */
(function(){
'use strict';
const codes=(document.currentScript?.dataset.countries||'').split(' ').filter(Boolean);
if(!codes.length||typeof L==='undefined'||!L.Map?.addInitHook)return;
const base=new URL('/matej/flex-world/',location.href);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const href=x=>{try{const u=new URL(x);return ['https:','http:'].includes(u.protocol)?u.href:''}catch{return ''}};
const link=(url,label)=>href(url)?' <a href="'+esc(href(url))+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>':'';
const days=(s,x)=>x.dates||s.calendars?.[x.calendar]||[];
const dayFor=tz=>{try{return new Intl.DateTimeFormat('sv-SE',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}catch{return ''}};
const clock=x=>String(x||'').slice(0,5);
const booked=q=>q.pickup==='2'||q.dropoff==='2'||q.pickupRule||q.dropoffRule||q.start&&q.end;
const requested=q=>q.pickup==='3'||q.dropoff==='3';
async function get(path){const r=await fetch(new URL(path,base),{cache:'no-cache',signal:AbortSignal.timeout(35000)});if(!r.ok)throw Error('HTTP '+r.status);if(!path.endsWith('.gz'))return r.json();const b=await r.arrayBuffer(),a=new Uint8Array(b);if(a[0]===31&&a[1]===139){if(typeof DecompressionStream!=='function')throw Error('gzip unavailable');return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).json()}return JSON.parse(new TextDecoder().decode(b))}
function popup(s,f,date){const p=f.properties;
const rows=p.services.filter(q=>days(s,q).some(d=>d>=date)),ids=[...new Set(rows.flatMap(q=>[q.pickupRule,q.dropoffRule]).filter(Boolean))];
const kind=q=>booked(q)?'Objednání / pružný spoj':requested(q)?'Na znamení / dohoda s řidičem':'Pružná obsluha';
const times=q=>q.start&&q.end?clock(q.start)+'–'+clock(q.end):q.departure||q.arrival?clock(q.departure||q.arrival):'bez pevného času';
const rules=ids.slice(0,10).map(i=>{const r=s.rules?.[i];return r?'<p><b>Objednání:</b> '+esc(r.message||'')+(r.prior_notice_duration_min?' · nejméně '+esc(r.prior_notice_duration_min)+' min předem':'')+(r.prior_notice_last_day?' · '+esc(r.prior_notice_last_day)+' dnů předem':'')+(r.prior_notice_last_time?' do '+esc(clock(r.prior_notice_last_time)):'')+(r.phone_number?' · tel. '+esc(r.phone_number):'')+'</p>'+[r.pickup_message,r.drop_off_message].filter(Boolean).map(x=>'<p>'+esc(x)+'</p>').join('')+link(r.booking_url,'Rezervace')+link(r.info_url,'Podrobnosti'):''}).join('');
return '<div style="max-height:55dvh;overflow:auto;line-height:1.45;touch-action:pan-y"><h3 style="margin:0">'+esc(p.name)+'</h3><p><b>'+esc(f.geometry.type==='Point'&&!rows.some(booked)&&rows.some(requested)?'Zastávka na znamení':'Doprava na zavolání / pružná obsluha')+'</b> · '+esc(s.provider)+'</p><p style="font-size:11px;color:#526476">Zveřejněná oblast nebo zastávka obsluhy, nikoli poloha vozidla. Rezervaci vyžaduje jen označená obsluha; běžná zastávka na znamení není objednané vozidlo. Časy jsou místní.</p>'+(s.selection?'<p>'+esc(s.selection)+'</p>':'')+(p.description?'<p>'+esc(p.description)+'</p>':'')+'<table style="font-size:12px;width:100%"><thead><tr><th>Linka / datum</th><th>Časové okno / čas</th></tr></thead><tbody>'+rows.slice(0,16).map(q=>{const d=days(s,q).find(x=>x>=date);return '<tr><td>'+esc(q.route)+'<br><small>'+esc(d===date?'dnes':d)+'</small></td><td>'+esc(times(q))+'<br><small>'+esc(kind(q))+'</small>'+(q.pickup==='1'?'<br><small>jen výstup</small>':q.dropoff==='1'?'<br><small>jen nástup</small>':'')+'</td></tr>'}).join('')+'</tbody></table>'+(rows.length>16?'<p>Další varianty: '+(rows.length-16)+'</p>':'')+rules+(s.phone?'<p>Kontakt dopravce: '+esc(s.phone)+'</p>':'')+'<p>'+link(s.website,'Web dopravce')+link(s.info||s.source,'Datový zdroj')+link(s.license,'Licence')+'</p><p style="font-size:11px;color:#526476">Zdroj licence / atribuce: '+(href(s.license)?link(s.license,'podmínky'):esc(s.license||'viz zdroj'))+'. Ověřená data do '+esc(s.validTo)+', kontrola '+esc(s.updated?.slice(0,10))+'.</p></div>'}
async function attach(map){
if(map._matejWorldFlex)return;map._matejWorldFlex=true;
let status;try{status=await get('status.json')}catch{return}
const world=codes.includes('WORLD');const list=(world?Object.keys(status.countries):codes).filter(c=>status.countries[c]?.available&&status.countries[c]?.data);
if(!list.length)return;
let loaded=false;
const start=async()=>{if(loaded||(world&&map.getZoom()<4))return;loaded=true;map.off('zoomend',start);
const result=await Promise.allSettled(list.map(c=>get(status.countries[c].data)));
const sources=result.flatMap(x=>x.status==='fulfilled'&&Array.isArray(x.value.sources)?x.value.sources:[]);
if(!sources.length)return;
const pane=map.createPane('matejFlexAreas');pane.style.zIndex=410;
const render=L.svg({pane:'matejFlexAreas'}), areas=L.layerGroup().addTo(map), points=L.layerGroup();
let providers=0,count=0;
for(const s of sources){const date=dayFor(s.timezone);if(!date||s.validTo<date)continue;let n=0;
for(const f of s.features||[]){if(!f.properties?.services?.some(q=>days(s,q).some(d=>d>=date)))continue;
const opt={pane:'matejFlexAreas',bubblingMouseEvents:false};let layer;
try{if(f.geometry.type==='Point'){const [lon,lat]=f.geometry.coordinates;layer=L.marker([lat,lon],{...opt,icon:L.divIcon({className:'matej-flex-stop',html:'<span style="display:block;width:9px;height:9px;background:#fff;border:2px solid #0f766e;border-radius:2px"></span>',iconSize:[13,13],iconAnchor:[6,6]})}).addTo(points)}
else{layer=L.geoJSON(f,{...opt,renderer:render,style:{color:'#0f766e',weight:1.5,opacity:.8,fillColor:'#14b8a6',fillOpacity:.09,dashArray:'4 3',bubblingMouseEvents:false}}).addTo(areas)}
layer.bindPopup(()=>popup(s,f,date),{maxWidth:330,closeOnClick:false});n++}catch(e){continue}}
if(n){providers++;count+=n}}
if(!count){map.removeLayer(areas);return}
const zoom=()=>{if(map.getZoom()>=8){if(!map.hasLayer(points))points.addTo(map)}else if(map.hasLayer(points))map.removeLayer(points)};
map.on('zoomend',zoom);zoom();
const label=L.control({position:'bottomleft'});label.onAdd=()=>{let e=L.DomUtil.create('div');e.style.cssText='padding:4px 7px;background:#ffffffed;border:1px solid #c8dcd8;border-radius:5px;font:11px system-ui;color:#0f766e;max-width:230px;pointer-events:none';e.textContent='Pružná obsluha / na znamení: '+count.toLocaleString('cs-CZ')+' · nikoli GPS';return e};label.addTo(map);
};
map.on('zoomend',start);start()
}
L.Map.addInitHook(function(){const map=this;map.whenReady(()=>attach(map))});
})();
