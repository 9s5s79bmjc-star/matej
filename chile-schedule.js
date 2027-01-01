/* Public timetable radar: deterministic interpolation, never GPS. */
(function(){
"use strict";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function safe(s){try{let u=new URL(s);return u.protocol==="https:"?u.href:""}catch{return ""}}
const show=t=>String(Math.floor(t/60)%24).padStart(2,"0")+":"+String(Math.floor(t%60)).padStart(2,"0")+(t>=1440?" (+"+Math.floor(t/1440)+" d.)":"");
function dateShift(d,n){return new Date(Date.parse(d+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);}
function clock(tz){let p=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).map(x=>[x.type,x.value]));return [p.year+"-"+p.month+"-"+p.day,+p.hour*60+ +p.minute+ +p.second/60]}
function valid(s,d){return d>=s.from&&d<=s.to&&(s.dates.includes(d)||s.days.includes(new Date(d+"T00:00:00Z").getUTCDay()))}
const type={rail:"Vlak",sleeper:"Lůžkový vlak",bus:"Autobus",ferry:"Trajekt"};
const color={rail:"#e12c36",sleeper:"#713aba",bus:"#236cda",ferry:"#00999f"};
const isNight=s=>s.mode==="sleeper"||s.stops.at(-1)[3]>=1440||s.stops[0][3]<300||s.stops[0][3]>=1260;
const tally=()=>({total:0,bus:0,rail:0,ferry:0,other:0,night:0,international:0,bed:0});
function addCount(c,s){c.total++;const m=s.mode==="sleeper"?"rail":s.mode;c[["bus","rail","ferry"].includes(m)?m:"other"]++;if(isNight(s))c.night++;if(s.international)c.international++;if(s.mode==="sleeper"||(s.mode==="bus"&&/sal[oó]n cama|cama premium|cama suite|leito|lůžkov/i.test(s.note||"")))c.bed++;}
const breakdown=c=>"🚌 "+c.bus+" · 🚆 "+c.rail+(c.ferry?" · ⛴ "+c.ferry:"")+(c.other?" · ostatní "+c.other:"");
const subsets=c=>"Noční "+c.night+" · mezinárodní "+c.international+" · cama/lůžkové "+c.bed;
function popup(s,d){return '<h3>'+esc(s.operator)+'</h3><div><b>'+esc(type[s.mode]||"Spoj")+(s.international?" · mezinárodní":"")+(s.mode==="sleeper"||s.stops.at(-1)[3]>=1440||s.stops[0][3]<300||s.stops[0][3]>=1260?" · noční":"")+' · '+esc(s.name)+'</b></div><p>'+esc(d)+' · poloha vypočtená z jízdních časů (nikoli GPS). Zpoždění neznámé.</p>'+ (s.estimatedArrival?'<p>Příjezd je pouze orientační odhad, nejde o potvrzený čas.</p>':'')+'<table style="width:100%;font-size:12px;border-collapse:collapse">'+s.stops.map((x,idx)=>'<tr><td style="padding:4px 3px;border-top:1px solid #ddd">'+esc(x[0])+'</td><td style="text-align:right;padding:4px 3px;border-top:1px solid #ddd;white-space:nowrap">'+esc((s.estimatedArrival&&idx>0?'≈ ':'')+(x[4]||show(x[3])))+'</td></tr>').join("")+'</table><p>'+esc(s.note)+'</p><p>Zdroj časů: '+esc((()=>{try{return new URL(s.source).hostname}catch{return "veřejný jízdní řád"}})())+'</p>'}
window.mountPublishedSchedules=async function(map,url,statusEl){let cfg;
try{let r=await fetch(url,{cache:"no-cache"});if(!r.ok)throw Error(r.status);cfg=await r.json();}catch(e){if(statusEl)statusEl.textContent="Jízdní řády se nepodařilo načíst.";return}
// Supplement is date-specific and independent of the scheduled imports.
const country=url.match(/published-radar-data\/(chile|brazilie|uruguay|paraguay)\.json/)?.[1];
const normalize=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
for(const s of cfg.services){if(s.operator?.startsWith("<Cite "))s.operator=s.operator.split("; ").at(-1);}
if(country){try{const r=await fetch("./south-america-data/dated-supplement-20261228.json?v=20261228-3",{cache:"no-cache"});if(r.ok){const additional=(await r.json())[country]||[];for(const s of additional){const dup=cfg.services.some(o=>o.mode===s.mode&&normalize(o.operator)===normalize(s.operator)&&normalize(o.name)===normalize(s.name)&&o.stops[0][3]===s.stops[0][3]&&valid(o,s.from));if(!dup)cfg.services.push(s);}}}catch(e){console.warn("Doplňkové jízdní řády nedostupné",e);}}
try{const r=await fetch("./chile-january-2027.json?v=1",{cache:"no-cache"});if(r.ok)cfg.services.push(...(await r.json()).services);else throw Error(r.status)}catch(e){window.chileReport("doplněk",null,"Doplněk nedostupný");}
let markers=new Map(),layer=L.layerGroup().addTo(map),renderer=map.options.renderer;
function draw(){let active=0,keep=new Set(),available=0,clocks=new Map(),nowCounts=tally(),dayCounts=tally();for(let s of cfg.services){let zone=s.tz||cfg.tz;if(!clocks.has(zone))clocks.set(zone,clock(zone));let [today,minute]=clocks.get(zone);if(valid(s,today)){available++;addCount(dayCounts,s);}for(let back=0,maxBack=Math.max(0,Math.floor((s.stops.at(-1)[3]-1)/1440));back<=maxBack;back++){let d=dateShift(today,-back),t=minute+back*1440;if(!valid(s,d)||t<s.stops[0][3]||t>=s.stops.at(-1)[3])continue;
let anchors=s.stops.filter(x=>Number.isFinite(x[1])&&Number.isFinite(x[2]));let i=anchors.findIndex(x=>x[3]>t);if(i<1)continue;let a=anchors[i-1],b=anchors[i],f=Math.max(0,Math.min(1,(t-a[3])/(b[3]-a[3]))),pos=[a[1]+(b[1]-a[1])*f,a[2]+(b[2]-a[2])*f],key=s.id+"|"+d;active++;addCount(nowCounts,s);if(!map.getBounds().pad(.15).contains(pos))continue;keep.add(key);let night=s.mode==="sleeper"||s.stops.at(-1)[3]>=1440||(s.stops[0][3]<300||s.stops[0][3]>=1260),radius=(map.getZoom()>=10?7:6)+(night?1:0);let m=markers.get(key);
if(!m){m=L.circleMarker(pos,{renderer,radius,color:s.international?"#283b50":"#f5f5f5",weight:s.international?2.4:1.6,fillColor:((s.mode==="rail"||s.mode==="sleeper")&&night)?"#713aba":color[s.mode]||"#607d8b",fillOpacity:.9}).addTo(layer).bindTooltip(esc(s.operator+" · "+s.name));m.bindPopup(()=>popup(s,d),{closeButton:false,maxWidth:310,maxHeight:360});markers.set(key,m)}else{m.setLatLng(pos);m.setRadius(radius)}}}
for(let [k,m] of markers)if(!keep.has(k)){layer.removeLayer(m);markers.delete(k)}
window.chileReport("Jízdní řády",nowCounts,available+" spojů dnes");
if(statusEl){statusEl.style.whiteSpace="pre-line";statusEl.textContent="Celý radar nyní (JŘ): "+active+" | "+breakdown(nowCounts)+"\n"+subsets(nowCounts)+"\nDnes plán: "+available+" | "+breakdown(dayCounts)+"\n"+subsets(dayCounts)+"\nZáznamů: "+cfg.services.length+" · odhady, nikoli GPS.";}
}
const stationPane="chileStationPins";if(!map.getPane(stationPane)){map.createPane(stationPane);map.getPane(stationPane).style.zIndex=660;}const stationRenderer=L.svg({pane:stationPane});
const termLayer=L.layerGroup().addTo(map), points=new Map();
for(const s of cfg.services.filter(x=>x.id.startsWith("cl-jan-new-"))){const a=s.stops[0],key=a[0];if(!points.has(key))points.set(key,{a,rows:[]});points.get(key).rows.push(s);}
const [today]=clock(cfg.tz);for(const {a,rows} of points.values()){const upcoming=[];for(let i=0;i<31;i++){let d=dateShift(today,i);for(const s of rows)if(valid(s,d))upcoming.push({d,s});}if(!upcoming.length)continue;const html='<h3>'+esc(a[0])+'</h3><b>Termíny vybraných spojů</b><p>Stanice / přístav, nikoli vozidlo. Obsazenost nepotvrzena.</p><div class="stops">'+upcoming.sort((a,b)=>a.d.localeCompare(b.d)||a.s.stops[0][3]-b.s.stops[0][3]).slice(0,40).map(({d,s})=>'<div class="stop"><span>'+esc(d+' · '+s.name)+'</span><span>'+show(s.stops[0][3])+'</span></div>').join('')+'</div>';L.circleMarker([a[1],a[2]],{pane:stationPane,renderer:stationRenderer,radius:7,weight:1.6,color:"#64748b",fillColor:"#fff",fillOpacity:1,bubblingMouseEvents:false,interactive:true}).addTo(termLayer).bindPopup(html,{closeButton:false,maxWidth:300});}
draw();map.on("moveend zoomend",draw);setInterval(()=>{if(!document.hidden)draw()},12000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)draw()});
};
})();