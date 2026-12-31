/* Fixed departure-only markers from Taiwan Highway Bureau. */
(function(){
"use strict";
const status=document.getElementById("highwayStatus"), group=L.layerGroup().addTo(map), vehicleLayer=L.layerGroup().addTo(map), vehicles=new Map();
let data=null,markers=new Map(),busy=false;
const fmt=t=>String(Math.floor(t/60)%24).padStart(2,"0")+":"+String(t%60).padStart(2,"0")+(t>=1440?" (+1 den)":"");
function now(){let p=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).map(x=>[x.type,x.value]));let d=p.year+"-"+p.month+"-"+p.day;return {date:d,min:+p.hour*60+ +p.minute,week:(new Date(d+"T00:00:00Z").getUTCDay()+6)%7}}
function priorDay(n){const date=new Date(Date.parse(n.date+"T00:00:00Z")-86400000).toISOString().slice(0,10);return {date,min:n.min+1440,week:(n.week+6)%7}}
function live(r,n){return !!(r[6]&&r[7]&&r[6]<=n.date&&n.date<=r[7]&&(r[5]&(1<<n.week)))}
function regular(r,n){return !r[6]&&!r[7]&&!!(r[5]&(1<<n.week))}
function snapshot(r,n){return data?.snapshot_date===n.date&&regular(r,n)}
function text(el,tag,s){let x=document.createElement(tag);x.textContent=s;el.append(x);return x}
function popup(s){let el=document.createElement("div");el.style.maxHeight="45vh";el.style.overflowY="auto";text(el,"strong",s[0]);const n=now(),weekly=data.status==="weekly-reference";text(el,"p",weekly?"Zveřejněný týdenní rozpis 26. 12. 2026; platnost dnešního spoje není ověřena. Pevná zastávka, nikoli vozidlo.":"Pevná zastávka · zveřejněné plánované odjezdy. U týdenního rozpisu bez dat nelze potvrdit dnešní jízdu. GPS ani obsazenost nejsou ověřeny.");
let rows=weekly?s[3]:s[3].filter(r=>live(r,n)||regular(r,n));if(!weekly)rows=rows.filter(r=>r[4]>=n.min);rows=rows.slice().sort((a,b)=>a[4]-b[4]);
for(const r of rows.slice(0,100)){const line=text(el,"div","");line.style.borderTop="1px solid #e5e7eb";line.style.padding="5px 0";text(line,"b",fmt(r[4])+" · "+r[1]+" · "+r[3]);text(line,"div",r[0]+(weekly?(r[5]===127?" · každý den":" · po–pá"):(!r[6]?" · týdenní rozpis, datum konce neznámé":" · platný kalendář")));line.insertAdjacentHTML("beforeend",window.TaiwanBooking.booking(r[0],3,r[1]))}
if(!rows.length)text(el,"p","Žádný další odjezd ve zveřejněném kalendáři.");const a=text(el,"a","Zdroj jízdních řádů");a.href=data.source;a.target="_blank";a.rel="noopener noreferrer";return el}
function paint(){if(!data)return;const n=now(),weekly=data.status==="weekly-reference",today=weekly?0:data.stops.reduce((a,s)=>a+s[3].filter(r=>live(r,n)).length,0),weekcount=weekly?0:data.stops.reduce((a,s)=>a+s[3].filter(r=>regular(r,n)).length,0);status.textContent=weekly?"🟣 iBus: 21 zveřejněných odjezdových časů (týdenní referenční rozpis, dnešní platnost neověřena). Celostátní import čeká.":"🟣 Silniční úřad: "+today.toLocaleString("cs")+" datovaných odjezdů · "+weekcount.toLocaleString("cs")+" týdenních časů dnes · "+data.routes+" linek · "+data.operators+" dopravců. Pevné body, ne GPS.";const b=map.getBounds().pad(.1),near=map.getZoom()>=9,seen=new Set();for(const [i,s] of data.stops.entries()){if(!b.contains([s[1],s[2]])||(!weekly&&!near)||(!weekly&&!s[3].some(r=>live(r,n)||regular(r,n))))continue;seen.add(i);if(!markers.has(i)){let m=L.circleMarker([s[1],s[2]],{radius:6,color:"#7837b3",weight:2,fillColor:"#fff",fillOpacity:1}).addTo(group);m.bindPopup(()=>popup(s),{maxWidth:360});markers.set(i,m)}}for(const [i,m] of markers)if(!seen.has(i)){group.removeLayer(m);markers.delete(i)}}
async function refresh(){if(busy)return;busy=true;try{const r=await freshRadarFetch("./highway-departures.json",{timeout:30000}),d=await r.json();if(!Array.isArray(d.stops)||!d.stops.length||!["ok","weekly-reference"].includes(d.status))throw Error("Neplatný zdroj");group.clearLayers();markers.clear();vehicleLayer.clearLayers();vehicles.clear();data=d;paint();moving()}catch(e){console.warn("Taiwan highway timetable:",e);status.textContent="Silniční úřad: jízdní řády se nepodařilo zobrazit."}finally{busy=false}}
function moving(){
 if(!data?.trips)return;
 const n=now(),days=[n,priorDay(n)],seen=new Set(),bounds=map.getBounds().pad(.1);let count=0;
 for(let i=0;i<data.trips.length;i++){
 const t=data.trips[i],seq=t[8];if(!Array.isArray(seq)||seq.length<2)continue;
 // Only one snapshot day for undated weekly records. Never extend the calendar.
 const current=[t[0],t[1],t[2],t[3],0,t[4],t[5],t[6]];
 for(const day of days){
 if(!live(current,day)&&!snapshot(current,day))continue;
 if(day.min<seq[0][1]||day.min>=seq.at(-1)[1])continue;
 let next=seq.findIndex(x=>x[1]>day.min);if(next<1)continue;
 const left=seq[next-1],right=seq[next],p=data.stops[left[0]],q=data.stops[right[0]];if(!p||!q||right[1]<=left[1])continue;
 const f=(day.min-left[1])/(right[1]-left[1]),pos=[p[1]+(q[1]-p[1])*f,p[2]+(q[2]-p[2])*f];count++;
 if(!bounds.contains(pos))continue;const key=i+":"+day.date;seen.add(key);let marker=vehicles.get(key);
 if(!marker){marker=L.circleMarker(pos,{radius:6,color:"#8e43c4",weight:1.6,fillColor:"#b47bde",fillOpacity:.65,dashArray:"3 2"}).addTo(vehicleLayer);marker.bindPopup(()=>{const el=document.createElement("div");text(el,"strong",t[1]+" · "+t[3]);text(el,"p",t[0]+" · "+(t[5]?"Datovaný jízdní řád":"Týdenní rozpis právě staženého dne; skutečná jízda neověřena")+". Přímkový odhad mezi zveřejněnými odjezdy, nikoli GPS, zpoždění ani potvrzená rezervace.");for(const [id,m] of seq){const s=data.stops[id];if(s)text(el,"div",fmt(m)+" · "+s[0])}el.insertAdjacentHTML("beforeend",window.TaiwanBooking.booking(t[0],3,t[1]));return el},{maxHeight:370,maxWidth:360});vehicles.set(key,marker)}
 marker.setLatLng(pos);
 }
 }
 for(const [id,m] of vehicles)if(!seen.has(id)){vehicleLayer.removeLayer(m);vehicles.delete(id)}
 const previous=status.textContent.split(" · odhad:")[0];status.textContent=previous+" · odhad: "+count+" busů (ne GPS)";
}
map.on("moveend zoomend",()=>{paint();moving()});refresh();setInterval(()=>{if(!document.hidden){paint();moving();refresh()}},300000);setInterval(()=>{if(!document.hidden)moving()},15000);
})();
