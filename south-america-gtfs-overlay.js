/* Additional publicly published GTFS sources; no GPS or real-time delay. */
(function(){
"use strict";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const tm=s=>String(Math.floor(s/3600)%24).padStart(2,"0")+":"+String(Math.floor(s/60)%60).padStart(2,"0")+(s>=86400?" (+"+Math.floor(s/86400)+" d.)":"");
window.mountExtraGtfs=function(map,status,cfg,options={}){let rows=[],worker,markers=new Map(),layer=L.layerGroup().addTo(map),renderer=options.renderer||L.canvas({padding:.15,tolerance:7});
const popup=r=>"<h3>"+esc(r.route.agency||cfg.name)+" · "+esc(r.route.name)+"</h3><p>"+esc(r.head||r.route.long||"")+"</p><p>"+esc(r.interval?"Odhad podle zveřejněného intervalu.":r.quality||"Odhad podle jízdního řádu.")+" Nejde o GPS; zpoždění neznámé.</p>"+(cfg.note&&!cfg.stopsOnly?"<p>"+esc(cfg.note)+"</p>":"")+"<table style='width:100%;font-size:12px'>"+(r.stops||[]).map(s=>"<tr><td>"+esc(s.name)+"</td><td>"+tm(s.a)+" / "+tm(s.d)+"</td></tr>").join("")+"</table><p>"+esc(cfg.credit)+" – GTFS</p>";
function render(){const keep=new Set(),bounds=map.getBounds().pad(.15),zoom=map.getZoom();for(let r of rows){if(!Number.isFinite(r.lat)||!Number.isFinite(r.lon)||!bounds.contains([r.lat,r.lon]))continue;keep.add(r.id);let m=markers.get(r.id),radius=(zoom>=10?6:5)+((r.stops?.[0]?.d>=75600||r.stops?.[0]?.d<18000||r.stops?.at(-1)?.a>=86400)?2:0),fill=cfg.modeColors?.[r.route.mode]||(r.route.mode==="metro"?"#8152be":r.route.mode==="rail"?"#1768bc":"#d97706");if(!m){m=L.circleMarker([r.lat,r.lon],{renderer,radius,fillColor:fill,fillOpacity:.9,color:"#fff",weight:1.3}).addTo(layer).bindTooltip(esc(r.route.agency||cfg.name)+" · "+esc(r.route.name));m._row=r;m.bindPopup(()=>popup(m._row),{maxWidth:330,maxHeight:400});markers.set(r.id,m)}else{m._row=r;m.setLatLng([r.lat,r.lon]);m.setRadius(radius)}}for(let [id,m] of markers)if(!keep.has(id)){layer.removeLayer(m);markers.delete(id)}}
function countRows(){let c={bus:0,rail:0,metro:0,tram:0,ferry:0,other:0,stops:0};for(const r of rows){let k=r.route?.mode;if(k==="stop")c.stops++;else if(Object.hasOwn(c,k))c[k]++;else c.other++;}if(cfg.stopsOnly)return cfg.name+": "+c.stops+" zastávek (ne vozidla).";let parts=[["bus","🚌"],["rail","🚆"],["metro","🚇"],["tram","🚋"],["ferry","⛴"],["other","ostatní"]].filter(([k])=>c[k]>0).map(([k,label])=>label+" "+c[k]);return "GTFS "+cfg.name+": "+rows.length+" odhadů"+(parts.length?" · "+parts.join(" · "):"");}
let settleFirst, firstDone=false, loadTimer=null;
const ready=new Promise(resolve=>{settleFirst=resolve;});
function finish(){clearTimeout(loadTimer);loadTimer=null;if(!firstDone){firstDone=true;settleFirst();}}
function failure(label){if(worker){worker.terminate();worker=null;}status.textContent=cfg.name+": "+label;finish();}
function start(){clearTimeout(loadTimer);if(worker)worker.terminate();rows=[];render();status.textContent=cfg.name+": načítám veřejné GTFS…";
try{worker=new Worker("./south-america-gtfs-worker.js?v=20270101-br4");}catch(e){failure("GTFS nyní nedostupné.");return;}
worker.onmessage=e=>{let v=e.data;if(v.status?.startsWith("Nový místní den")||v.status?.startsWith("Obnovuji časové okno")){start();return}if(v.rows){rows=v.rows;render();status.textContent=countRows();finish();}else if(v.error){failure("GTFS nyní nedostupné.");}else if(v.status){status.textContent=cfg.name+": "+v.status;}};
worker.onerror=()=>failure("GTFS nyní nedostupné.");
if(cfg.loadTimeoutMs)loadTimer=setTimeout(()=>failure("GTFS – vypršel čas načítání."),cfg.loadTimeoutMs);
worker.postMessage({type:"load",cfg});}
map.on("moveend zoomend",render);start();const ticker=setInterval(()=>{if(!document.hidden)worker?.postMessage({type:"tick"})},20000);map.once("unload",()=>{clearInterval(ticker);clearTimeout(loadTimer);worker?.terminate();finish();});return ready;
};
})();