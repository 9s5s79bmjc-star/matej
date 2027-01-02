"use strict";
const status=document.querySelector("#status span"), map=L.map("map",{zoomControl:false,preferCanvas:true,touchZoom:true,scrollWheelZoom:true,minZoom:5,maxZoom:19}).setView([59.39,18.05],10);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'© OpenStreetMap · <a href="https://trafiklab.se">Trafiklab</a> · SL'}).addTo(map);
const vehiclePane=map.createPane("vehicleDots");vehiclePane.style.zIndex=445;
const stopPane=map.createPane("stopDots");stopPane.style.zIndex=410;
const vr=L.canvas({pane:"vehicleDots",padding:.3,tolerance:7}),sr=L.canvas({pane:"stopDots",padding:.3,tolerance:5});
const veh=L.layerGroup().addTo(map),station=L.layerGroup().addTo(map);
const colors={bus:"#e38617",coach:"#22934e",airport:"#00978d",metro:"#9649c5",suburban:"#3186bc",rail:"#2162b5",high:"#123f93",night:"#313079",tram:"#d94e54",ferry:"#009db3",other:"#758595"};
const labels={bus:"Autobus",coach:"Dálkový autobus",airport:"Letištní spoj",metro:"Metro",suburban:"Příměstský vlak",rail:"Vlak",high:"Rychlovlak",night:"Noční / lůžkový vlak",tram:"Tramvaj / lehká železnice",ferry:"Trajekt / loď",other:"Doprava"};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const API="https://transport.integration.sl.se/v1/", RAW="https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/stockholm-data/";
const local=(a,b)=>a>=58.73&&a<=60.15&&b>=16.9&&b<=19.8;
const norm=s=>String(s??"").toLocaleLowerCase("sv").replace(/[^\p{L}\p{N}]/gu,"");
const tf=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Stockholm",hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"});
const getClock=()=>{const p=Object.fromEntries(tf.formatToParts(new Date()).map(x=>[x.type,x.value]));return {day:p.year+p.month+p.day,sec:(+p.hour)*3600+(+p.minute)*60+(+p.second)}};
const dayNum=s=>Date.UTC(+s.slice(0,4),+s.slice(4,6)-1,+s.slice(6,8))/86400000;
const time=s=>String(Math.floor(((s%86400)+86400)%86400/3600)).padStart(2,"0")+":"+String(Math.floor(((s%3600)+3600)%3600/60)).padStart(2,"0");
const civil=s=>{let m=String(s??"").match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?/);return m?dayNum(m[1]+m[2]+m[3])*86400+(+m[4])*3600+(+m[5])*60+(+(m[6]||0)):null};
const diff=(a,b)=>{const x=civil(a),y=civil(b);return x===null||y===null?null:Math.round((x-y)/60)};
const delayText=d=>d===null?"Neověřeno":d===0?"Včas":(d>0?"+":"")+d+" min";
const mode=(r,t)=>{const n=Number(r[2]), s=(r[0]+" "+r[1]+" "+r[3]+" "+t[2]+" "+t[3]).toLowerCase();
if(/nattåg|night train|sleeper|sovvagn/.test(s)||n===105)return "night";
if(/arlanda express|flygbuss|airport coach|airport express/.test(s))return "airport";
if(n===1||n===401||n===402||n===403||(n>=400&&n<500))return "metro";
if(n===0||n===5||(n>=900&&n<1000))return "tram";
if(n===4||(n>=1000&&n<1200))return "ferry";
if(n===109||n===300||(n>=300&&n<400)||/pendeltåg/.test(s))return "suburban";
if(n===101)return "high";
if(n===2||(n>=100&&n<200))return "rail";
if(n>=200&&n<300||/flixbus|bus4you|ybuss|masexpress/.test(s))return "coach";
if(n===3||(n>=700&&n<800)||(n>=800&&n<900))return "bus";return "other"};
const booking=r=>{const s=String(r[3]).toLowerCase();if(/flix/.test(s))return ["FlixBus","https://www.flixbus.se/"];if(/snälltåget|snalltaget/.test(s))return ["Snälltåget","https://www.snalltaget.se/"];if(/^sj\b|sj ab/.test(s))return ["SJ","https://www.sj.se/"];if(/arlanda express/.test(s))return ["Arlanda Express","https://www.arlandaexpress.com/"];if(/flygbuss/.test(s))return ["Flygbussarna","https://www.flygbussarna.se/"];if(/vy|bus4you/.test(s))return ["Vy","https://www.vy.se/"];if(/mälartåg|malartag/.test(s))return ["Mälartåg","https://malartag.se/"];if(/destination gotland/.test(s))return ["Destination Gotland","https://www.destinationgotland.se/"];if(/waxholms/.test(s))return ["Waxholmsbolaget","https://waxholmsbolaget.se/"];if(/stockholms|^sl$|storstockholms/.test(s))return ["SL","https://sl.se/"];try{const u=new URL(r[4]);if(u.protocol==="https:"||u.protocol==="http:")return [r[3]||"Dopravce",u.href]}catch{}return null};
let data=null,sites=[],active=[],daysKey="",dots=new Map(),stopDots=new Map(),selected=null,selection=null,boardToken=0,departuresCache=new Map(),delays=new Map(),siteNames=new Map();
async function request(url,ms=15000){const c=new AbortController(),timer=setTimeout(()=>c.abort(),ms);try{const r=await fetch(url,{cache:"no-cache",signal:c.signal});if(!r.ok)throw Error("HTTP "+r.status);return r}finally{clearTimeout(timer)}}
async function fromSources(name,gz=false){
  let last;for(const url of [RAW+name+"?v="+Math.floor(Date.now()/3600000),"stockholm-data/"+name+"?v="+Math.floor(Date.now()/3600000)]){
    try{const r=await request(url,45000);if(gz){if(!window.DecompressionStream)throw Error("Prohlížeč nepodporuje gzip");return await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).json()}return await r.json()}catch(e){last=e}
  }throw last;
}
function setStatus(){const c=getClock();if(!data||!data.dates.includes(c.day)){status.textContent=sites.length?"Zastávky SL · živé odjezdy po klepnutí · jízdní řády vozidel čekají na data":"Čekám na data SL a Trafiklab…";return}
status.textContent="Barevné tečky = odhad podle JŘ · odjezdy SL živě po klepnutí · data "+data.archive}
function setSites(j){if(!Array.isArray(j))return;sites=j.filter(s=>s.id!=null&&Number.isFinite(+s.lat)&&Number.isFinite(+s.lon)&&local(+s.lat,+s.lon));siteNames=new Map();for(const s of sites){const k=norm(s.name);if(!siteNames.has(k))siteNames.set(k,[]);siteNames.get(k).push(s)}paintStops();setStatus()}
function siteFor(stop){const l=siteNames.get(norm(stop[0]))||[];let best=null,dist=Infinity;for(const s of l){const d=map.distance([stop[1],stop[2]],[s.lat,s.lon]);if(d<dist){dist=d;best=s}}return dist<900?best:null}
async function loadSites(){try{setSites(await (await request(API+"sites?expand=true")).json())}catch{try{setSites(await fromSources("sl-sites.json"))}catch{setStatus()}}}
async function loadData(){try{const j=await fromSources("timetable.json.gz",true);if(!j||!j.trips||!j.stops||!j.routes||!j.dates||!j.dates.includes(getClock().day))throw Error("neplatná data");data=j;daysKey="";rebuild();paintStops();draw();setStatus()}catch{setStatus()}}
function rebuild(){if(!data)return;const now=getClock();if(daysKey===now.day)return;daysKey=now.day;active=[];const dn=dayNum(now.day);
for(const t of data.trips){const r=data.routes[t[1]],ss=t[5];if(!r||!ss||ss.length<2)continue;for(const d of t[4]){const shift=(dayNum(d)-dn)*86400;if(shift>86400||shift< -172800)continue;active.push({t,r,ss,shift,day:d,id:t[0]+"@"+d,mode:mode(r,t)})}}}
function position(v,s){const ss=v.ss,n=ss.length, first=ss[0],last=ss[n-1],s0=s-v.shift; if(s0<first[1]||s0>last[2])return null;
let lo=0,hi=n-1;while(lo<hi){const mid=Math.floor((lo+hi+1)/2);if(ss[mid][1]<=s0)lo=mid;else hi=mid-1}const i=lo,one=ss[i],a=data.stops[one[0]];if(!a)return null;if(i===n-1||s0<=one[2])return {lat:a[1],lon:a[2],i,next:i,speed:0};
const two=ss[i+1],b=data.stops[two[0]];if(!b)return null;const span=two[1]-one[2],f=span>0?Math.max(0,Math.min(1,(s0-one[2])/span)):1;
return {lat:a[1]+(b[1]-a[1])*f,lon:a[2]+(b[2]-a[2])*f,i,next:i+1,speed:span>0?Math.round(map.distance([a[1],a[2]],[b[1],b[2]])*3.6/span):0}}
function routeTitle(v){return [v.t[2]||v.r[0],v.t[3]||v.r[1]||data.stops[v.ss.at(-1)[0]]?.[0]].filter(Boolean).join(" · ")||labels[v.mode]}
function getDeparture(site){if(!site)return Promise.resolve(null);const old=departuresCache.get(site.id);if(old&&Date.now()-old.at<45000)return old.promise;const promise=request(API+"sites/"+encodeURIComponent(site.id)+"/departures",12000).then(r=>r.json()).catch(()=>null);departuresCache.set(site.id,{at:Date.now(),promise});return promise}
function el(tag,html,cls){const x=document.createElement(tag);if(cls)x.className=cls;x.innerHTML=html;return x}
function popup(v,p){const box=el("div","<h3>"+esc(routeTitle(v))+"</h3><p>"+esc(labels[v.mode])+" · "+esc(v.r[3]||"Neznámý dopravce")+"</p><p class='muted'>Odhad podle jízdního řádu, nikoli GPS. Poloha mezi zastávkami je přibližná.</p><p>Odhad rychlosti: <b>"+(p.speed==null?"—":p.speed+" km/h")+"</b></p>");
const line=el("p","Zpoždění: <b>neověřeno</b>");box.append(line);
const a=data.stops[v.ss[0][0]],b=data.stops[v.ss.at(-1)[0]];
box.append(el("p","<b>"+esc(a?.[0])+" → "+esc(b?.[0])+"</b>"));
const board=el("div","","board");v.ss.forEach((s,i)=>{const stop=data.stops[s[0]];board.append(el("div","<span>"+esc(stop?.[0])+(stop?.[3]?"<br><small class='muted'>Nástupiště "+esc(stop[3])+"</small>":"")+"</span><time>"+time(s[1])+(s[2]!==s[1]?" / "+time(s[2]):"")+"</time>","stop"+(i===p.next?" next":"")))});box.append(board);
const book=booking(v.r);if(book){const a=document.createElement("a");a.href=book[1];a.target="_blank";a.rel="noopener noreferrer";a.className="link";a.textContent="Jízdní řád / rezervace: "+book[0];box.append(a);box.append(el("p","Volná místa a cena nejsou ověřeny.","muted"))}
const next=v.ss[p.next],site=next&&siteFor(data.stops[next[0]]);if(site){
  getDeparture(site).then(j=>{if(!j||!Array.isArray(j.departures))return;
    const target=dayNum(v.day)*86400+next[2], name=norm(v.r[0]), matches=j.departures.filter(d=>d.state!=="CANCELLED"&&name&&norm(d.line?.designation||d.line?.id)===name&&civil(d.scheduled)!==null&&Math.abs(civil(d.scheduled)-target)<=60);
    if(matches.length!==1)return;const d=matches[0],delta=diff(d.expected,d.scheduled);if(delta===null)return;
    const hasForecast=d.journey?.prediction_state!=="NO_PREDICTION"&&d.state!=="NOTEXPECTED";
    if(!hasForecast)return;
    line.innerHTML="Zpoždění u "+esc(site.name)+": <b class='"+(delta>0?"delay":"")+"'>"+esc(delayText(delta))+"</b> · odhad SL"+(d.stop_point?.designation?"<br>Nástupiště: "+esc(d.stop_point.designation):"");
    delays.set(v.id,{value:delta,at:Date.now()});
  });
}
return box}
function openTrip(v){const p=position(v,getClock().sec);if(!p)return;selected=v.id;selection=L.popup({maxWidth:360,autoPan:true}).setLatLng([p.lat,p.lon]).setContent(popup(v,p)).openOn(map)}
map.on("popupclose",e=>{if(e.popup===selection){selected=null;selection=null}});
function draw(){if(!data)return;const clock=getClock();if(!data.dates.includes(clock.day)){veh.clearLayers();dots.clear();setStatus();return}rebuild();const bounds=map.getBounds().pad(.12),keep=new Set(),r=map.getZoom()>=12?6.7:5;
for(const v of active){const p=position(v,clock.sec);if(!p||!local(p.lat,p.lon)||!bounds.contains([p.lat,p.lon]))continue;keep.add(v.id);const stored=delays.get(v.id),late=stored&&Date.now()-stored.at<120000&&stored.value>0;let m=dots.get(v.id);
if(!m){m=L.circleMarker([p.lat,p.lon],{renderer:vr,radius:r,weight:late?3:1.75,color:late?"#c31c32":"#fff",fillColor:colors[v.mode],fillOpacity:.9}).on("click",()=>openTrip(v)).addTo(veh);dots.set(v.id,m)}
else{m.setLatLng([p.lat,p.lon]);m.setRadius(r);m.setStyle({color:late?"#c31c32":"#fff",weight:late?3:1.75})}
m.worldRadarKey=v.id;m.worldRadarRecord={mode:({suburban:"rail",high:"rail",night:"rail",coach:"bus"})[v.mode]||(v.mode==="airport"?((+v.r[2]===2||+v.r[2]>=100&&+v.r[2]<200||/arlanda express/i.test(v.r.join(" ")))?"rail":"bus"):v.mode),name:routeTitle(v),operator:v.r[3],head:v.t[3],positionKind:"Odhad podle jízdního řádu · nikoli GPS"};if(selected===v.id&&selection)selection.setLatLng([p.lat,p.lon])}
for(const [id,m] of dots){if(!keep.has(id)){veh.removeLayer(m);dots.delete(id)}}}
function scheduledBoard(stop,site){if(!data)return [];const clock=getClock(),hits=new Set();for(const [id,s] of Object.entries(data.stops)){if(stop&&s===stop||site&&norm(s[0])===norm(site.name)&&map.distance([s[1],s[2]],[site.lat,site.lon])<900)hits.add(id)}if(!hits.size)return [];
let items=[];for(const v of active){for(const stop of v.ss){if(hits.has(stop[0])){const delta=stop[2]+v.shift-clock.sec;if(delta>=-60&&delta<=7200)items.push({v,stop,delta})}}}return items.sort((a,b)=>a.delta-b.delta)}
function stationPopup(site,stop){const node=el("div","<h3>"+esc(site?.name||stop?.[0])+"</h3>"),realtime=el("div",""),scheduled=el("div","","board");
node.append(realtime,scheduled);const items=scheduledBoard(stop,site);
let title=el("p","<b>Plánované odjezdy – příští 2 hodiny</b>");scheduled.append(title);
if(!items.length)scheduled.append(el("p","Žádné načtené plánované odjezdy.","muted"));
for(const x of items){const row=el("div","<span><b>"+esc(x.v.t[2]||x.v.r[0])+"</b> "+esc(x.v.t[3]||data.stops[x.v.ss.at(-1)[0]]?.[0])+"<br><small>"+esc(x.v.r[3]||labels[x.v.mode])+"</small></span><time>"+time(x.stop[2])+"</time>","stop");row.tabIndex=0;row.setAttribute("role","link");row.addEventListener("click",()=>{const p=position(x.v,getClock().sec);if(p&&local(p.lat,p.lon)){map.panTo([p.lat,p.lon]);openTrip(x.v)}else L.popup({maxWidth:360}).setLatLng([site?.lat||stop[1],site?.lon||stop[2]]).setContent(popup(x.v,{next:0,speed:null})).openOn(map)});row.onkeydown=e=>{if(e.key==="Enter")row.click()};scheduled.append(row)}
if(site){realtime.innerHTML="<p class='muted'>Načítám aktuální odjezdy SL…</p>";getDeparture(site).then(j=>{realtime.innerHTML="<p><b>Aktuální odjezdy SL</b></p>";
if(!j||!Array.isArray(j.departures)){realtime.append(el("p","Aktuální data nedostupná.","muted"));return}
const list=el("div","","board");if(!j.departures.length)list.append(el("p","SL nehlásí žádné odjezdy.","muted"));
for(const d of j.departures){const dl=diff(d.expected,d.scheduled),dest=d.destination||d.direction||"";
const date=d.expected||d.scheduled;
list.append(el("div","<span><b>"+esc(d.line?.designation||d.line?.id)+"</b> "+esc(dest)+(d.stop_point?.designation?"<br><small>Nástupiště "+esc(d.stop_point.designation)+"</small>":"")+"</span><time>"+esc(d.state==="CANCELLED"?"Zrušeno":String(date||"").slice(11,16))+"<br><small class='"+(dl>0?"delay":"muted")+"'>"+esc(d.state==="CANCELLED"?"":delayText(dl))+"</small></time>","stop"))}
realtime.append(list)})
}return node}
function paintStops(){const zoom=map.getZoom(),bounds=map.getBounds().pad(.10),keep=new Set();const put=(key,lat,lon,fn)=>{if(!bounds.contains([lat,lon]))return;keep.add(key);if(!stopDots.has(key))stopDots.set(key,L.circleMarker([lat,lon],{renderer:sr,radius:zoom>=12?3.5:2.5,stroke:true,color:"#75889b",weight:1,fillColor:"#fff",fillOpacity:1}).on("click",()=>L.popup({maxWidth:360}).setLatLng([lat,lon]).setContent(fn()).openOn(map)).addTo(station))};
const majors=/central|terminal|arlanda|norrtälje|nynäshamn|södertälje|uppsala|slussen|odenplan|t-centralen|stockholm city/i;
for(const s of sites){if(zoom>=12||majors.test(s.name))put("sl"+s.id,+s.lat,+s.lon,()=>stationPopup(s,null))}
if(data&&zoom>=12){for(const [id,s] of Object.entries(data.stops)){if(!local(s[1],s[2])||siteFor(s))continue;put("gt"+id,s[1],s[2],()=>stationPopup(null,s))}}
for(const [id,m] of stopDots){if(!keep.has(id)){station.removeLayer(m);stopDots.delete(id)}}
}
map.on("moveend zoomend",()=>{draw();paintStops()});setInterval(()=>{if(!document.hidden){draw();setStatus()}},2000);
setInterval(()=>{if(!document.hidden)loadData()},900000);loadSites();loadData();
