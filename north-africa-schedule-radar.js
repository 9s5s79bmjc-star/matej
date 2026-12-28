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
const color={rail:"#1768bc",sleeper:"#7951c1",bus:"#d97706",ferry:"#0d9488"};
const isNight=s=>s.mode==="sleeper"||s.stops.at(-1)[3]>=1440||s.stops[0][3]<300||s.stops[0][3]>=1260;
const tally=()=>({total:0,bus:0,rail:0,ferry:0,other:0,night:0,international:0,bed:0});
function addCount(c,s){c.total++;const m=s.mode==="sleeper"?"rail":s.mode;c[["bus","rail","ferry"].includes(m)?m:"other"]++;if(isNight(s))c.night++;if(s.international)c.international++;if(s.mode==="sleeper"||(s.mode==="bus"&&/sal[oó]n cama|cama premium|cama suite|leito|lůžkov/i.test(s.note||"")))c.bed++;}
const breakdown=c=>"🚌 "+c.bus+" · 🚆 "+c.rail+(c.ferry?" · ⛴ "+c.ferry:"")+(c.other?" · ostatní "+c.other:"");
const subsets=c=>"Noční "+c.night+" · mezinárodní "+c.international+" · lůžkové "+c.bed;
function popup(s,d){return '<h3>'+esc(s.operator)+'</h3><div><b>'+esc(type[s.mode]||"Spoj")+(s.international?" · mezinárodní":"")+(s.mode==="sleeper"||s.stops.at(-1)[3]>=1440||s.stops[0][3]<300||s.stops[0][3]>=1260?" · noční":"")+' · '+esc(s.name)+'</b></div><p>'+esc(d)+(s.tz?" · časy v pásmu "+esc(s.tz):"")+' · poloha vypočtená z jízdních časů (nikoli GPS). Zpoždění neznámé.</p>'+ (s.estimatedArrival?'<p>Příjezd je pouze orientační odhad, nejde o potvrzený čas.</p>':'')+'<table style="width:100%;font-size:12px;border-collapse:collapse">'+s.stops.map((x,idx)=>'<tr><td style="padding:4px 3px;border-top:1px solid #ddd">'+esc(x[0])+'</td><td style="text-align:right;padding:4px 3px;border-top:1px solid #ddd;white-space:nowrap">'+esc((s.estimatedArrival&&idx>0&&!x[4]?'≈ ':'')+(x[4]||show(x[3])))+'</td></tr>').join("")+'</table><p>'+esc(s.note)+'</p><p>Zdroj časů: '+esc((()=>{try{return new URL(s.source).hostname}catch{return "veřejný jízdní řád"}})())+'</p>'}
window.mountPublishedSchedules=async function(map,url,statusEl,extraUrl){let cfg;
try{let r=await fetch(url,{cache:"no-cache"});if(!r.ok)throw Error(r.status);cfg=await r.json();}catch(e){if(statusEl)statusEl.textContent="Jízdní řády se nepodařilo načíst.";return}
let extraFailed=false;
if(extraUrl){try{const r=await fetch(extraUrl,{cache:"no-cache"});if(!r.ok)throw Error(r.status);const additional=await r.json();if(!Array.isArray(additional.services))throw Error("data");cfg.services.push(...additional.services);}catch(e){extraFailed=true;}}
const official=cfg.services.filter(s=>s.trainNo), byNo=new Map(official.map(s=>[String(s.trainNo).toUpperCase(),s]));
const normalize=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
window.northAfricaHasOfficialTrain=r=>{if(r.route.mode!=="rail")return false;const day=Number(r.id.split(":").at(-2))||0, d=dateShift(clock(cfg.tz)[0],-day), num=String(r.trip).split("_")[0].toUpperCase();const found=byNo.get(num);if(found&&valid(found,d))return true;const first=r.stops?.[0],last=r.stops?.at(-1);if(!first||!last)return false;return official.some(s=>valid(s,d)&&normalize(s.stops[0][0])===normalize(first.name)&&normalize(s.stops.at(-1)[0])===normalize(last.name)&&Math.abs(s.stops[0][3]-first.d/60)<=30);};
for(const s of cfg.services){if(!Array.isArray(s.days))s.days=[];if(!Array.isArray(s.dates))s.dates=[];if(s.mode==="ferry"&&/Aqaba.*→.*Nuweiba/i.test(s.name)&&!s.tz)s.tz="Asia/Amman";}
let markers=new Map(),layer=L.layerGroup().addTo(map),renderer=L.canvas({padding:.15,tolerance:7});
function draw(){let active=0,keep=new Set(),available=0,clocks=new Map(),nowCounts=tally(),dayCounts=tally();for(let s of cfg.services){let zone=s.tz||cfg.tz;if(!clocks.has(zone))clocks.set(zone,clock(zone));let [today,minute]=clocks.get(zone);if(valid(s,today)){available++;addCount(dayCounts,s);}for(let back=0,maxBack=Math.max(0,Math.floor((s.stops.at(-1)[3]-1)/1440));back<=maxBack;back++){let d=dateShift(today,-back),t=minute+back*1440;if(!valid(s,d)||t<s.stops[0][3]||t>=s.stops.at(-1)[3])continue;
let anchors=s.stops.filter(x=>Number.isFinite(x[1])&&Number.isFinite(x[2]));let i=anchors.findIndex(x=>x[3]>t);if(i<1)continue;let a=anchors[i-1],b=anchors[i],f=Math.max(0,Math.min(1,(t-a[3])/(b[3]-a[3]))),pos=[a[1]+(b[1]-a[1])*f,a[2]+(b[2]-a[2])*f],key=s.id+"|"+d;active++;addCount(nowCounts,s);if(!map.getBounds().pad(.15).contains(pos))continue;keep.add(key);let night=s.mode==="sleeper"||s.stops.at(-1)[3]>=1440||(s.stops[0][3]<300||s.stops[0][3]>=1260),radius=(map.getZoom()>=10?7:5)+(night?2:0);let m=markers.get(key);
if(!m){m=L.circleMarker(pos,{renderer,radius,color:s.international?"#283b50":"#f5f5f5",weight:s.international?2.4:1.6,fillColor:color[s.mode]||"#607d8b",fillOpacity:.9}).addTo(layer).bindTooltip(esc(s.operator+" · "+s.name));m.bindPopup(()=>popup(s,d),{maxWidth:330,maxHeight:400});markers.set(key,m)}else{m.setLatLng(pos);m.setRadius(radius)}}}
for(let [k,m] of markers)if(!keep.has(k)){layer.removeLayer(m);markers.delete(k)}
if(statusEl){statusEl.style.whiteSpace="pre-line";statusEl.textContent="Dálkové nyní (JŘ): "+active+" | "+breakdown(nowCounts)+"\n"+subsets(nowCounts)+"\nDnes plán: "+available+" | "+breakdown(dayCounts)+"\n"+subsets(dayCounts)+"\nZáznamů: "+cfg.services.length+" · odhady, nikoli GPS."+(extraFailed?" Doplňková data nedostupná.":"");}
}
draw();map.on("moveend zoomend",draw);setInterval(()=>{if(!document.hidden)draw()},12000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)draw()});
};
})();