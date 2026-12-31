/* Extra public timetable sources; only dated, validated trips, never GPS. */
(function(){
"use strict";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const hh=s=>String(Math.floor(s/3600)%24).padStart(2,"0")+":"+String(Math.floor(s/60)%60).padStart(2,"0");
const colors={train:"#2563eb",rail:"#2563eb",metro:"#8b5cf6",tram:"#d97706",bus:"#16a34a",ferry:"#0891b2"};
window.mountRadarSupplement=async function(map,code,target){
if(!target)return;
const loc=new URL("/matej/public-extra-gtfs/supplements/"+code+"/manifest.json",location.origin);
const v=L.layerGroup().addTo(map), stops=L.layerGroup().addTo(map), states=[];
const pending=new Map();let seq=0, unavailable=0, total=0;
function status(){
 const ready=states.filter(x=>x.ready), count=ready.reduce((a,x)=>a+x.visible,0);
 target.textContent="Doplňkové JŘ: "+ready.length+"/"+total+" zdrojů · "+count.toLocaleString("cs-CZ")+" odhadovaných poloh"+(unavailable?" · "+unavailable+" nedostupných":"")+" · nikoli GPS";
}
function ask(st,m,marker){let id=++seq;pending.set(id,marker);st.w.postMessage({...m,id});setTimeout(()=>pending.delete(id),20000)}
function tick(st){if(!st.ready||st.busy)return;st.busy=true;const b=map.getBounds();st.w.postMessage({type:"tick",ms:Date.now(),bounds:[b.getSouth(),b.getWest(),b.getNorth(),b.getEast()],zoom:map.getZoom()})}
function paint(st,m){
 st.busy=false;st.visible=m.rows.length;let seen=new Set(), ss=new Set();
 for(const r of m.rows){if(!Number.isFinite(r[3])||!Number.isFinite(r[4]))continue;let key=r.slice(0,3).join(":");seen.add(key);let mark=st.markers.get(key);if(!mark){let c=colors[r[5]]||"#16a34a";mark=L.circleMarker([r[3],r[4]],{radius:5,weight:1.5,color:c,fillColor:c,fillOpacity:.75}).addTo(v);mark.bindPopup("Načítám zastávky dle JŘ…",{maxWidth:320});mark.on("popupopen",()=>{const x=mark._trip;ask(st,{type:"detail",i:x[0],shift:x[2],next:x[8]},mark)});st.markers.set(key,mark)}mark._trip=r;mark.setLatLng([r[3],r[4]])}
 for(let [k,mark] of st.markers)if(!seen.has(k)&&!mark.isPopupOpen()){v.removeLayer(mark);st.markers.delete(k)}
 for(const r of m.stops||[]){ss.add(r[0]);if(st.stops.has(r[0]))continue;const mark=L.circleMarker([r[2],r[3]],{radius:3,color:"#64748b",weight:1,fillColor:"#fff",fillOpacity:1}).addTo(stops);mark.bindPopup("Načítám odjezdy…",{maxWidth:320});mark.on("popupopen",()=>ask(st,{type:"board",i:r[0],ms:Date.now()},mark));st.stops.set(r[0],mark)}
 for(let [k,mark] of st.stops)if(!ss.has(k)&&!mark.isPopupOpen()){stops.removeLayer(mark);st.stops.delete(k)}status();
}
try{
 target.textContent="Načítám doplňkové jízdní řády…";
 let r=await fetch(loc,{cache:"no-cache"});if(!r.ok)throw Error("HTTP "+r.status);let manifest=await r.json();total=manifest.sources.length;
 if(!total){target.textContent=manifest.note||"Doplňkové jízdní řády ještě nebyly importovány.";return}
 let details=document.createElement("div");const list=document.getElementById("sources");if(list){list.parentElement.appendChild(details);details.className="fine";details.style.maxHeight="22vh";details.style.overflow="auto"}
 for(let s of manifest.sources){
  let line=document.createElement("div");line.textContent=s.name+" · "+(s.from||"—")+" – "+(s.to||"—")+" · "+s.status+" · "+(s.license||"");if(s.info&&/^https:\/\//.test(s.info)){let a=document.createElement("a");a.href=s.info;a.textContent=" · Zdroj";a.target="_blank";a.rel="noopener";line.append(a)}details.append(line);
  if(!s.file||!["ok","stale"].includes(s.status)){unavailable++;continue}
  const w=new Worker("/matej/nove-radary/radar-worker.js?v=20261230-calendar"), st={w,ready:false,busy:false,visible:0,markers:new Map(),stops:new Map()};states.push(st);
  function failed(){if(st.failed)return;st.failed=true;st.ready=false;st.busy=false;unavailable++;for(const m of st.markers.values())v.removeLayer(m);for(const m of st.stops.values())stops.removeLayer(m);st.markers.clear();st.stops.clear();status()}
  w.onerror=failed;
  w.onmessage=e=>{let m=e.data;if(m.type==="ready"){st.ready=true;status();tick(st)}else if(m.type==="tick")paint(st,m);else if(m.type==="error"){failed()}else if(m.type==="detail"||m.type==="board"){let mark=pending.get(m.id);pending.delete(m.id);if(!mark||!mark.isPopupOpen())return;let html;if(m.type==="detail"){html="<strong>"+esc(m.route[0])+" · "+esc(m.head)+"</strong><div class='fine'>"+esc(m.source)+" · přímkový odhad dle JŘ, nikoli GPS</div><div class='stops'>"+m.stops.map((x,i)=>"<div class='stop "+(i===m.next?"next":"")+"'><span>"+esc(x[0])+(x[3]?" · "+esc(x[3]):"")+"</span><span>"+hh(x[1])+" / "+hh(x[2])+"</span></div>").join("")+"</div>"}else{html="<strong>"+esc(m.station)+"</strong><div class='fine'>Plánované odjezdy během 2 hodin</div><div class='stops'>"+(m.rows.map(x=>"<div class='stop'><span>"+esc(x[2])+" "+esc(x[3])+"</span><span>"+hh(x[1])+"</span></div>").join("")||"Žádné další odjezdy v tomto zdroji.")+"</div>"}mark.setPopupContent(html)}};
  w.postMessage({type:"load",source:s,url:new URL(s.file,loc).href});
 }
 status();let refresh=()=>states.forEach(tick);map.on("moveend zoomend",refresh);setInterval(refresh,10000);
}catch(e){target.textContent="Doplňkové jízdní řády nyní nedostupné."}
};
})();
