"use strict";
const map=L.map("map",{zoomControl:false,preferCanvas:true,touchZoom:true,tapHold:false,minZoom:5,maxZoom:19}).setView([45.474,9.19],12);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap contributors · <a href=\"https://busone.app\">BusOne</a> + original providers where applicable"}).addTo(map);
const routePane=map.createPane("selectedRoute");routePane.style.zIndex=430;routePane.style.pointerEvents="none";
const vehiclePane=map.createPane("vehicleDots");vehiclePane.style.zIndex=445;
// One non-interactive canvas, with click hit-testing on the map itself.
const canvas=L.DomUtil.create("canvas","leaflet-zoom-hide",vehiclePane);canvas.style.cssText="position:absolute;pointer-events:none;";canvas.setAttribute("aria-hidden","true");const ctx=canvas.getContext("2d");
const status=document.getElementById("status"), feedNames={atm:"ATM",trenord:"Trenord",trenitalia:"Trenitalia",italo:"Italo",airpullman:"AirPullman",movibus:"Movibus",star:"STAR",stav:"STAV",net:"NET",varesine:"Varesine",flix:"FlixBus",arriva:"Arriva",autoguidovie:"Autoguidovie",brescia:"Brescia Trasporti",asf:"ASF Como",piemonte:"Piemonte TPL",setapc:"SETA Piacenza",blabla:"BlaBlaCar Bus",sncf:"SNCF",thello:"Trenitalia France",swiss:"SBB / TILO",tep:"TEP Parma",atv:"ATV Verona / Lake Garda",db:"Deutsche Bahn international rail",trentino:"Trentino Trasporti",sta:"STA / Südtirolmobil",nap:"Lombardia NAP"};
const colors={BUS:"#e98216",COACH:"#18a34a",AIRPORT:"#008b85",TRAM:"#e34f4f",SUBWAY:"#a73ccc",TROLLEY:"#ca4cab",RAIL:"#1768d0",HIGHSPEED_RAIL:"#0a409c",REGIONAL_RAIL:"#277ac9",SUBURBAN:"#2678a9",NIGHT_RAIL:"#25327b",FERRY:"#0891b2",CABLE:"#8b6a36",OTHER:"#596d7d"};
const labels={BUS:"Autobus",COACH:"Dálkový autobus",AIRPORT:"Letištní autobus",TRAM:"Tramvaj",SUBWAY:"Metro",TROLLEY:"Trolejbus",RAIL:"Vlak",HIGHSPEED_RAIL:"Rychlovlak",REGIONAL_RAIL:"Regionální vlak",SUBURBAN:"Příměstský vlak",NIGHT_RAIL:"Noční vlak",FERRY:"Loď",CABLE:"Lanovka",OTHER:"Doprava"};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const local=p=>p&&p[1]>=44.75&&p[1]<=46.65&&p[2]>=8.25&&p[2]<=11.05;
const tf=new Intl.DateTimeFormat("cs-CZ",{timeZone:"Europe/Rome",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const df=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit",day:"2-digit"});
const dateNow=()=>df.format(new Date()).replace(/-/g,""),tm=t=>tf.format(new Date(t*1000));
const safeLink=s=>{try{let u=new URL(s);return (u.protocol==="https:"||u.protocol==="http:")?u.href:null}catch{return null}};
const feeds=new Map();let stations=new Map(),byId=new Map(), visibleHits=[], viewVersion=0, moving=false,touching=false,drawing=false,drawPending=false,redrawFrame=0;
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
const interacting=()=>moving||touching||document.hidden;
async function breathe(){while(interacting())await new Promise(r=>setTimeout(r,60));await pause();}
function queueDraw(){if(redrawFrame)return;redrawFrame=requestAnimationFrame(()=>{redrawFrame=0;void draw()})}
let building=false,rebuildPending=false,feedRefresh=false,bookingRefresh=false;
let manifest=null, napManifest=null, all=[], active=[], selected=null,popup=null,rt=new Map(),live=new Map(),rtStatus="zpoždění jen při dostupném hlášení",loading=true,loadingFiles=new Set(),lastBuilt=0;
function km(a,b){let r=Math.PI/180;return 111.2*Math.hypot(a[0]-b[0],(a[1]-b[1])*Math.cos((a[0]+b[0])/2*r))}
// Conservative geographic guard for unsupported straight-line ground positions at MXP.
const mxpBox=p=>Array.isArray(p)&&p[0]>=45.604&&p[0]<=45.657&&p[1]>=8.69&&p[1]<=8.76;
// Approximate airfield exclusion envelope, not a surveyed airfield boundary.
const mxpAirside=[[45.607,8.722],[45.616,8.717],[45.636,8.716],[45.646,8.722],[45.646,8.738],[45.631,8.748],[45.608,8.751]];
function inMxpAirside(p){if(!mxpBox(p))return false;let inside=false;for(let i=0,j=mxpAirside.length-1;i<mxpAirside.length;j=i++){const [y,x]=mxpAirside[i],[yy,xx]=mxpAirside[j];if((y>p[0])!==(yy>p[0])&&p[1]<(xx-x)*(p[0]-y)/(yy-y)+x)inside=!inside}return inside}
function mxpTerminal(st){if(!st||!mxpBox(st.slice(1,3)))return null;const n=String(st[0]);if(!/malpensa|\bmxp\b|aeroporto|airport|terminal/i.test(n))return null;const m=n.match(/\b(?:terminal|term\.?|t)\s*[-.]?\s*([12])\b/i);return m?m[1]:null}
function mxpUnknown(st){if(!st||!mxpBox(st.slice(1,3))||mxpTerminal(st))return false;const n=String(st[0]);return /(?:malpensa|\bmxp\b)/i.test(n)&&/(?:airport|aeroporto|termin[aá]l|\bmxp\b)/i.test(n)&&!/(?:logistic|cargo|hotel)/i.test(n)}
const mxpGround=v=>/RAIL|BUS|COACH|AIRPORT|TRAM|SUBWAY|TROLLEY/.test(v.mode);
const mxpRoad=v=>/BUS|COACH|AIRPORT|TROLLEY/.test(v.mode);
function safeMxpEstimate(v,p,a,b,shapeUsed){if(!mxpGround(v)||!mxpBox(p))return true;if((mxpUnknown(a)||mxpUnknown(b))&&!shapeUsed)return false;return !inMxpAirside(p)||(!mxpRoad(v)&&shapeUsed)}
const mxpBoardStop=terminal=>["Malpensa Airport T"+terminal+" – autobusy a vlaky",...(terminal==="1"?[45.6291,8.7118]:[45.6493,8.7211]),"",""];
const mxpShuttleSource="https://resourcesols3cms.seamilano.eu/Resources/C_1_document_135_file_it.pdf#page=15";
function airportShuttle(terminal){const night=terminal==="1"?"02:30–04:00":"02:15–03:45",stop=terminal==="1"?"Před hotelem Sheraton":"U železniční stanice (směr T1)";return '<p><b>Bezplatný shuttle T1 ↔ T2</b><br>'+stop+' · přibližně každých 15 min, v noci ('+night+') přibližně každých 30 min. Bez pevných časů a bez teček GPS. <a href="'+mxpShuttleSource+'" target="_blank" rel="noopener">Zdroj letiště</a></p>'}
function cityMode(t,f){let s=(t[1]+" "+t[2]+" "+t[8]).toLowerCase(),m=t[3];if((m==="RAIL"||m==="REGIONAL_RAIL")&&/intercity notte|nightjet|euro.?night/.test(s))return "NIGHT_RAIL";if(m==="RAIL"&&/frecciarossa|frecciargento|italo/.test(s))return "HIGHSPEED_RAIL";if(m==="RAIL"&&/trenord/.test(s)&&/^s\d/i.test(t[1]))return "SUBURBAN";if((m==="BUS"||m==="COACH")&&/malpensa|linate|orio al serio|airport|aeroporto|shuttle/.test(s))return "AIRPORT";if(["flix","blabla"].includes(f.key))return "COACH";return m}
function addFeed(f){
 if(!f||!Array.isArray(f.trips)||!Array.isArray(f.stops)||!Array.isArray(f.dates))return;
 const usable=new Set(),assetsByDate=new Map(),modesByDate=new Map();for(const t of f.trips){const mode=f.key==="atm"?cityMode(t,f):null;for(const d of t[4]||[])if(f.dates[d]){const day=f.dates[d];usable.add(day);if(mode){if(!modesByDate.has(day))modesByDate.set(day,new Set());modesByDate.get(day).add(mode);}if(f.key==="nap"&&t[11]?.asset){if(!assetsByDate.has(day))assetsByDate.set(day,new Set());assetsByDate.get(day).add(t[11].asset)}}}f.serviceDates=usable;f.assetsByDate=assetsByDate;f.modesByDate=modesByDate;const prev=feeds.get(f.key);if(prev&&prev.source_url!==f.source_url){rt.delete(f.key);live.delete(f.key)}feeds.set(f.key,f);
}
// Large and frequently refreshed datasets live in the repository, not the Pages build.
async function milanDataResponse(url){
 const local=new URL(url,location.href);
 const prefix="/matej/milan-data/";
 const raw=new URL("https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/milan-data/"+local.pathname.slice(prefix.length));
 raw.search=local.search;
 let last;
 for(const target of local.pathname.startsWith(prefix)?[raw,local]:[local]){
  try{const response=await fetch(target.href,{cache:"no-cache",credentials:"omit",signal:AbortSignal.timeout(60000)});if(response.ok)return response;last=Error("HTTP "+response.status)}catch(error){last=error}
 }
 throw last||Error("Data nedostupná");
}
async function getJSON(url,gz=false){
 const r=await milanDataResponse(url);
 if(!gz)return r.json();
 if(!window.DecompressionStream)throw Error("Prohlížeč nepodporuje kompresi");
 return new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).json();
}
async function getFeed(key){if(loadingFiles.has(key))return;loadingFiles.add(key);try{const f=await getJSON("milan-data/"+key+".json.gz?v="+Math.floor(Date.now()/3600000),true);addFeed(f);if(!f.serviceDates.has(dateNow())&&!Array.from(f.serviceDates).some(d=>d>dateNow()))feeds.delete(key);}catch(e){console.debug(key,e.message)}finally{loadingFiles.delete(key)}}
// Translate wall clock times to Rome epoch, including overnight services and DST.
const rf=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
const epochCache=new Map();
function romeEpoch(date,seconds){const k=date+"|"+seconds;if(epochCache.has(k))return epochCache.get(k);const v=computeRomeEpoch(date,seconds);if(epochCache.size>100000)epochCache.clear();epochCache.set(k,v);return v;}
function computeRomeEpoch(date,seconds){
 const wall=Date.parse(date+"T00:00:00Z")+seconds*1000;let epoch=wall-3600000;
 for(let k=0;k<4;k++){const parts=Object.fromEntries(rf.formatToParts(new Date(epoch)).map(p=>[p.type,p.value]));const got=Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second);const delta=wall-got;if(!delta)return epoch/1000;epoch+=delta;}
 // Nonexistent local times during the spring transition are not published as vehicles.
 return NaN;
}
async function bookingFeed(seed){
 const f={key:"booking",source:"Datované veřejné výpisy prodeje / jízdní řád dopravce",stops:[],trips:[],dates:[],starts:[],shapes:{}},di=new Map(),si=new Map();
 let work=performance.now();for(const x of seed.trips||[]){if(performance.now()-work>10){await breathe();work=performance.now();}
   if(!/^\d{4}-\d{2}-\d{2}$/.test(x.date)||!Array.isArray(x.stops)||x.stops.length<2)continue;
   const d=x.date.replace(/-/g,""),base=romeEpoch(x.date,0);if(!Number.isFinite(base))continue;
   if(!di.has(d)){di.set(d,f.dates.length);f.dates.push(d);f.starts.push(base);}
   const ss=[];for(const p of x.stops){if(!Number.isFinite(p.lat)||!Number.isFinite(p.lon))continue;let key=[p.name,p.lat,p.lon,p.platform].join("|");if(!si.has(key)){si.set(key,f.stops.length);f.stops.push([p.name,p.lat,p.lon,p.platform||"",""]);}let [h,m]=p.time.split(":").map(Number);let v=h*3600+m*60;let dep=v;if(p.departure){const [dh,dm]=p.departure.split(":").map(Number);dep=dh*3600+dm*60;}let va=romeEpoch(x.date,v)-base,vd=romeEpoch(x.date,dep)-base;ss.push([si.get(key),va,Math.max(va,vd),null]);}
   if(ss.length<2||ss.some((p,i)=>!Number.isFinite(p[1])||!Number.isFinite(p[2])||(i>0&&p[1]<ss[i-1][2])))continue;
   f.trips.push(["b"+f.trips.length,x.line,x.op,x.mode,[di.get(d)],"",ss,[],"",[],[],{kind:x.kind,source:x.source,additionalSources:x.additionalSources||[],fullStopTimes:x.fullStopTimes||[],estimatedArrival:!!x.estimatedArrival,estimatedStops:x.estimatedStops||[],note:x.note||"",marketplace:!!x.marketplace,evidenceOnly:!!x.evidenceOnly}]);
 }
 return f;
}
function seasonalRows(data, now=new Date()){
 const today=df.format(now), base=Date.parse(today+"T12:00:00Z"), rows=[];
 const fmt=n=>String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
 const minute=s=>{const [h,m]=String(s).split(":").map(Number);return h*60+m};
 for(let day=-2;day<=2;day++){
  const dt=new Date(base+day*86400000),date=dt.toISOString().slice(0,10),dow=dt.getUTCDay(),legs=[];
  for(const g of data.groups||[]){
   const cal=g.calendar;if(!cal||date<cal.from||date>cal.to||!cal.weekdays.includes(dow)||cal.exclude?.includes(date))continue;
   if(g.stops.length!==g.offsets.length||g.stops.length<2)continue;
   for(const [line,time] of g.runs){
    const start=minute(time);if(!Number.isFinite(start))continue;
    const stops=g.stops.map(([name,lat,lon,platform],i)=>({name,lat,lon,platform,time:fmt(start+g.offsets[i])}));
    legs.push({date,op:g.op,mode:g.mode,line,source:g.source,kind:g.kind||"published",estimatedArrival:!!g.estimatedArrival,estimatedStops:g.estimatedStops||[],additionalSources:g.additionalSources||[],fullStopTimes:g.fullStopTimes||[],note:g.note||"",stops});
   }
  }
  // Merge connecting published ferry legs with the same operator/service ID.
  // Never connect geographically different terminals with unverified legs.
  const bundles=new Map();
  for(const t of legs){if(t.mode!=="FERRY"){rows.push(t);continue}const k=t.source+"|"+t.line;const a=bundles.get(k)||[];a.push(t);bundles.set(k,a)}
  for(const a of bundles.values()){
   a.sort((x,y)=>minute(x.stops[0].time)-minute(y.stops[0].time));
   let prev=null;
   for(const t of a){
    if(prev){
     const last=prev.stops.at(-1),first=t.stops[0],gap=minute(first.time)-minute(last.time);
     if(last.name===first.name&&gap>=0&&gap<=15){last.departure=first.time;prev.stops=prev.stops.concat(t.stops.slice(1));continue}
     // Conflicting departure intervals from an identical published service ID
     // are not rendered twice; retain the earlier explicitly published leg.
     if(gap<0)continue;
    }
    prev=t;rows.push(t);
   }
  }
 }
 return rows;
}
// Comazzi's official winter timetable is reservation-dependent; keep public offers
// in the departure boards unless the same trip is already supported by a timetable feed.
function comazziRows(now=new Date()){
 const base=Date.parse(df.format(now)+"T12:00:00Z"),rows=[],src="https://www.comazzibus.com/wp/wp-content/uploads/2024/10/DOMO-MALPENSA-24_10.pdf",book="https://comazzialibus.com/ComazziAlibus/";
 const inward=[["06:00","06:13","06:30","07:20"],["08:35","08:48","09:05","10:00"],["09:35","09:48","10:05","11:00"],["11:35","11:48","12:05","13:00"],["13:25","13:38","13:55","14:50"],["16:25","16:38","16:55","17:50"],["19:35","19:48","20:05","20:50"]];
 const outward=[["07:20","07:25","08:10","08:27","08:40"],["10:00","10:05","10:55","11:12","11:25"],["11:00","11:05","11:55","12:12","12:25"],["13:00","13:05","13:55","14:12","14:25"],["14:50","14:55","15:45","16:02","16:15"],["17:50","17:55","18:45","19:02","19:15"],["20:50","20:55","21:35","21:52","22:05"]];
 const dom=["Domodossola FS",46.115842,8.296319],terminal1=["Malpensa Airport T1",45.6291,8.7118],terminal2=["Malpensa Airport T2",45.6493,8.7211],unknown=["Malpensa Airport – terminál neurčen",45.6291,8.7118];
 const point=([name,lat,lon],time)=>({name,lat,lon,time});
 for(let day=-2;day<=2;day++){const date=new Date(base+day*86400000).toISOString().slice(0,10);if(date<"2026-09-14"||date>"2027-06-10"||date.endsWith("-12-25"))continue;
 const row=(line,stops,names,times)=>({date,op:"Autoservizi Comazzi",line,mode:"AIRPORT",source:src,additionalSources:[book],kind:"published",evidenceOnly:true,marketplace:true,stops,fullStopTimes:names.map((name,i)=>[name,times[i]]),note:"Comazzi Alibus: pouze na rezervaci; zveřejněný čas nepotvrzuje objednávku ani skutečný provoz. Mezi zastávkami nevytváříme novou tečku. Některé mezilehlé zastávky nejsou samostatně geolokalizované."});
 for(const t of inward)rows.push(row("Alibus 003 · Domodossola → Malpensa",[point(dom,t[0]),point(unknown,t[3])],["Domodossola FS","Piedimulera Zona industriale","Gravellona Toce","Malpensa (terminál neurčen)"],t));
 for(const t of outward)rows.push(row("Alibus 003 · Malpensa → Domodossola",[point(terminal1,t[0]),point(terminal2,t[1]),point(dom,t[4])],["Malpensa T1","Malpensa T2","Gravellona Toce","Piedimulera Zona industriale","Domodossola FS"],t));
 }return rows;
}
async function getBookings(){
 if(bookingRefresh)return;bookingRefresh=true;try{
 const results=await Promise.allSettled([getJSON("milan-data/booking-snapshot.json"),getJSON("milan-data/seasonal-timetables.json"),getJSON("milan-data/terravision-daily.json"),getJSON("milan-data/christmas-timetables.json"),getJSON("milan-data/marketplace-snapshot.json"),getJSON("milan-data/marketplace-extra.json"),getJSON("milan-data/marketplace-extended.json"),getJSON("milan-data/marketplace-crossborder.json"),getJSON("milan-data/marketplace-south.json"),getJSON("milan-data/marketplace-alpine.json"),getJSON("milan-data/marketplace-airports.json")]);
 const rows=[];
 if(results[0].status==="fulfilled")rows.push(...(results[0].value.trips||[]));
 for(const result of results.slice(1,4))if(result.status==="fulfilled")rows.push(...seasonalRows(result.value));
 const publicRows=results.slice(4).filter(r=>r.status==="fulfilled").flatMap(r=>r.value.trips||[]);for(const x of publicRows){if(x.date==="2026-12-25"&&/BUS|COACH|AIRPORT/.test(x.mode)&&/dopravce neuveden/i.test(x.op)&&x.stops?.some(p=>/malpensa|\bmxp\b/i.test(p.name))){x.evidenceOnly=true;x.note=(x.note||"")+" Vánoční veřejný výpis bez potvrzeného dopravce; provoz 25. 12. nelze ověřit, bez samostatné tečky."}}publicRows.push(...comazziRows());if(publicRows.length){const market=await bookingFeed({trips:publicRows});market.key="market";market.source="Datované veřejné výpisy Omio / Trainline / Rome2Rio / BusMaps a jízdní řády dopravců";addFeed(market);}
 // Prefer dated sale evidence over an identical published departure. Preserve distinct lines.
 const unique=new Map();for(const t of rows){const a=t.stops?.[0],z=t.stops?.at(-1);if(!a||!z)continue;const key=[t.date,t.op,t.line,a.name,a.time,z.name,z.time].join("|");if(!unique.has(key)||t.kind==="booking"&&unique.get(key).kind!=="booking")unique.set(key,t)}
 if(results.some(r=>r.status==="fulfilled")){addFeed(await bookingFeed({trips:[...unique.values()]}));void rebuild()}
 }finally{bookingRefresh=false}
}
function convertFlix(d){
 const f={key:"flix",source:"FlixBus – veřejný evropský GTFS",stops:[],trips:[],dates:[],starts:[],shapes:{}},dayMap=new Map(),stopMap=new Map();
 for(const t of d.trips||[]){
  const [id,line,tz,dk,ss,meta]=t;if(tz!=="Europe/Rome"&&!(ss||[]).some(s=>local(d.stops[s[1]])))continue;
  if(!ss.some(s=>local(d.stops[s[1]])))continue;
  if(ss.some(s=>!d.stops[s[1]]))continue;
  let days=[];for(const [date,epoch] of d.days[dk]||[]){const k=date+"|"+epoch;if(!dayMap.has(k)){dayMap.set(k,f.dates.length);f.dates.push(date);f.starts.push(epoch)}days.push(dayMap.get(k));}
  if(!days.length)continue;
  const st=ss.map(([seq,sid,a,b])=>{if(!stopMap.has(sid)){stopMap.set(sid,f.stops.length);f.stops.push(d.stops[sid])}return [stopMap.get(sid),a,b,null]});
  f.trips.push([id,line,"FlixBus","COACH",days,"",st,[],"",ss.map(s=>s[0]),ss.map(s=>s[1]),meta||null]);
 }return f;
}
async function fallbackFlix(){
 if(feeds.get("flix")?.serviceDates.has(dateNow()))return;
 window.FLIX_DATA=[];
 try{await new Promise((ok,no)=>{const s=document.createElement("script");s.src="flixbus/data-eu.js";s.onload=ok;s.onerror=no;document.head.appendChild(s)});const d=window.FLIX_DATA.find(f=>f.region==="eu");if(d){if(!feeds.get("flix")?.serviceDates.has(dateNow())){addFeed(convertFlix(d));rebuild()}}}catch(e){console.warn("FlixBus fallback",e)}finally{window.FLIX_DATA=[]}
}
function instances(f,t,now){
 let res=[],ss=t[6];if(!ss||ss.length<2)return res;
 for(const i of t[4]){
  const epoch=f.starts[i],date=f.dates[i];if(!Number.isFinite(epoch)||epoch>now+25*3600)continue; // do not expand future-quarter frequency windows
  let offsets=[[0,false]];
   // ATM publishes interval-based services as well as exact scheduled departures.
   // Expand only published service windows; non-exact departures remain explicitly approximate.
   if(t[7]?.length){offsets=[];for(const [start,end,step,exact] of t[7]){if((!exact&&f.key!=="atm")||!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(step)||step<30)continue;for(let s=start;s<end&&offsets.length<1500;s+=step)offsets.push([s-ss[0][2],!exact]);}}
   for(const [off,uncertain] of offsets){
   const a=epoch+off+ss[0][1],b=epoch+off+ss.at(-1)[1];
   if(b<now-3*3600||a>now+86400)continue;
   res.push({f,t,epoch:epoch+off,date,id:f.key+"|"+t[0]+"|"+date+"|"+off,mode:cityMode(t,f),start:a,end:b,off,uncertain});
  }
 }return res;
}
function sig(v){
 const t=v.t, ss=t[6],a=v.f.stops[ss[0][0]],b=v.f.stops[ss.at(-1)[0]];
 const op=String(t[2]).toLowerCase().replace(/[^a-z]/g,""),line=String(t[1]).toLowerCase().replace(/[^0-9a-z]/g,"");
 return [op,line,Math.round(v.start/60),a[1].toFixed(3),a[2].toFixed(3),b[1].toFixed(3),b[2].toFixed(3)].join("|");
}
// Match dated public offers to the underlying timetable to avoid duplicate dots.
const marketGroup=v=>/RAIL/.test(v.mode)?"rail":/BUS|COACH|AIRPORT/.test(v.mode)?"road":null;
function knownCarrier(v){const op=(v.t[2]+" "+v.t[1]+" "+v.f.key).toLowerCase();if(/dopravce neuveden|euroticket/.test(op))return null;if(/freccia|intercity|eurocity|trenitalia/.test(op))return "trenitalia";for(const k of ["trenord","italo","flix","flibco","autostradale","terravision","itabus","blablacar","marino","salemi","busitalia","livigno express","goopti","comazzi"])if(op.includes(k))return k;return null;}
function indexMarketVehicle(idx,v,wanted){const grp=marketGroup(v);if(!grp||v.offerOnly||v.referenceOnly)return;const ss=v.t[6];for(let i=0;i<ss.length;i++){const st=v.f.stops[ss[i][0]];if(!local(st))continue;for(const [kind,secs] of [["a",ss[i][1]],["d",ss[i][2]]]){const k=[grp,kind,Math.round((v.epoch+secs)/60)].join("|");if(wanted&&!wanted.has(k))continue;let a=idx.get(k);if(!a){a=[];idx.set(k,a)}a.push({v,st});}}}
async function buildMarketIndex(all,wanted){const idx=new Map();let work=performance.now();for(const v of all){indexMarketVehicle(idx,v,wanted);if(performance.now()-work>10){await breathe();work=performance.now()}}return idx;}
function marketKeys(f,now){const wanted=new Set();if(!f)return wanted;for(const t of f.trips)for(const v of instances(f,t,now)){const grp=marketGroup(v),ss=t[6];if(!grp||!ss?.length)continue;for(const [kind,x,secs] of [["d",ss[0],ss[0][2]],["a",ss.at(-1),ss.at(-1)[1]]]){if(!local(f.stops[x[0]]))continue;const m=Math.round((v.epoch+secs)/60);for(let n=m-1;n<=m+1;n++)wanted.add([grp,kind,n].join("|"))}}return wanted;}
function marketMatch(v,idx){const ss=v.t[6],first=v.f.stops[ss[0][0]],last=v.f.stops[ss.at(-1)[0]],group=marketGroup(v);if(!group)return {exact:null,local:false};const operator=knownCarrier(v),candidates=new Set();
 for(const [kind,st,time] of [["d",first,v.epoch+ss[0][2]],["a",last,v.epoch+ss.at(-1)[1]]]){if(!local(st))continue;const m=Math.round(time/60);for(let n=m-1;n<=m+1;n++){for(const e of idx.get([group,kind,n].join("|"))||[]){if(km(st.slice(1,3),e.st.slice(1,3))>.65)continue;if(operator&&knownCarrier(e.v)!==operator)continue;candidates.add(e.v);}}}
 const exact=[];for(const w of candidates){const stops=w.t[6];let i=stops.findIndex(s=>Math.abs(w.epoch+s[2]-v.epoch-ss[0][2])<=60&&km(first.slice(1,3),w.f.stops[s[0]].slice(1,3))<=.65);if(i<0)continue;let j=stops.findIndex((s,k)=>k>i&&Math.abs(w.epoch+s[1]-v.epoch-ss.at(-1)[1])<=60&&km(last.slice(1,3),w.f.stops[s[0]].slice(1,3))<=.65);if(j>=0)exact.push(w)}
 return {exact:exact.length===1?exact[0]:null,covered:exact.length>0,local:candidates.size>0};
}
// An operator-wide calendar match does not prove that the two feeds contain the same trip.
const napMode=v=>/RAIL/.test(v.mode)?"rail":/BUS|COACH|AIRPORT/.test(v.mode)?"road":v.mode;
function buildNapPrimaryIndex(all,primaries){
 const idx=new Map();for(const v of all){if(!primaries.has(v.f.key))continue;const key=[v.f.key,napMode(v),Math.round(v.start/60)].join("|");let a=idx.get(key);if(!a){a=[];idx.set(key,a)}a.push(v)}return idx;
}
function napMatch(v,primary,idx){
 const ss=v.t[6],first=v.f.stops[ss[0][0]],last=v.f.stops[ss.at(-1)[0]],group=napMode(v),m=Math.round(v.start/60);let possible=false;
 for(let n=m-2;n<=m+2;n++)for(const w of idx.get([primary,group,n].join("|"))||[]){
  if(v.date!==w.date||Math.abs(v.start-w.start)>90)continue;const ws=w.t[6],a=w.f.stops[ws[0][0]],b=w.f.stops[ws.at(-1)[0]],da=km(first.slice(1,3),a.slice(1,3)),db=km(last.slice(1,3),b.slice(1,3));if(da>.2||db>.2)continue;
  if(Math.abs(v.end-w.end)<=90){const sameRoute=String(v.t[1]).replace(/[^a-z0-9]/gi,"").toLowerCase()===String(w.t[1]).replace(/[^a-z0-9]/gi,"").toLowerCase();if(sameRoute||(da<=.08&&db<=.08&&Math.abs(v.start-w.start)<=30&&Math.abs(v.end-w.end)<=30))return {exact:true,possible:true};possible=true;}
 }return {exact:false,possible};
}
async function rebuild(){
 if(building){rebuildPending=true;return}building=true;rebuildPending=false;try{
 const now=Date.now()/1000,newAll=[],seen=new Set(),regular=new Set(),matchedDates=new Set(),numbered=new Map();let marketIndex=null,napPrimaryIndex=null,work=performance.now();const wanted=marketKeys(feeds.get("market"),now);
 const priority=f=>f.key==="market"?3:f.key==="booking"?2:f.key==="nap"?1:0;const order=[...feeds.values()].sort((a,b)=>priority(a)-priority(b));
 for(const f of order)for(const t of f.trips){
  if(performance.now()-work>10){await breathe();work=performance.now()}
  const ss=t[6];if(!ss?.length||ss.some(s=>!f.stops[s[0]]))continue;
  for(const v of instances(f,t,now)){
   if(f.key==="nap"&&t[11]?.primary){if(!napPrimaryIndex)napPrimaryIndex=buildNapPrimaryIndex(newAll,new Set(f.trips.map(x=>x[11]?.primary).filter(Boolean)));const match=napMatch(v,t[11].primary,napPrimaryIndex);if(match.exact)continue;if(match.possible)v.possibleOverlap=true;}
   let signature=sig(v);
   // Suppress dated booking snippets if the same numbered train is already present
   // on that service day; an exact full GTFS trip takes precedence over a partial row.
   const op=(t[2]+" "+t[1]).toLowerCase();const number=(String(t[1]).match(/\b\d{2,6}\b/g)||[]).at(-1);
   const carrier=op.includes("italo")?"italo":op.includes("trenitalia")||/freccia|intercity|eurocity/.test(op)?"trenitalia":null;
   const trainKey=carrier&&number?carrier+"|"+number+"|"+v.date:null;
   if(f.key==="market"){
    if(!marketIndex)marketIndex=await buildMarketIndex(newAll,wanted);
    const match=marketMatch(v,marketIndex);const numMatch=trainKey&&numbered.get(trainKey);const target=match.exact||numMatch;
    if(target){target.marketSources=[...new Set([...(target.marketSources||[]),t[11]?.source,...(t[11]?.additionalSources||[])].filter(Boolean))];continue;}
    if(t[11]?.evidenceOnly){v.offerOnly=true;newAll.push(v);continue;}
    // Multiple exact timetable matches already provide dots; retain evidence without inventing another vehicle.
    if(match.covered){v.referenceOnly=true;newAll.push(v);continue;}
    // A one-endpoint match is not proof of a duplicate. Show this dated itinerary as an estimated dot.
    if(match.local)v.possibleOverlap=true;
   }
   if(seen.has(signature))continue;
   if(f.key==="booking"&&trainKey&&regular.has(trainKey))continue;
   if(f.key!=="booking"&&f.key!=="market"&&trainKey)regular.add(trainKey);
   if(trainKey&&!numbered.has(trainKey))numbered.set(trainKey,v);
   seen.add(signature);newAll.push(v);if(f.key==="market")indexMarketVehicle(marketIndex,v,wanted);matchedDates.add(f.key+"|"+v.date);
  }
 }
 all=newAll;byId=new Map(all.map(v=>[v.id,v]));active=all.filter(v=>v.start<=now+3*3600&&v.end>=now-3*3600);
 lastBuilt=now;queueDraw();await buildStations();queueDraw();if(rt.size)void refreshCorridorSamples();
 }finally{building=false;if(rebuildPending){rebuildPending=false;setTimeout(()=>void rebuild(),100)}}
}
// GTFS-RT delay events are cumulative. Cache a prefix once per trip and update packet.
const delayCache=new WeakMap();
function delayFor(v,i){
  if(v.uncertain)return null; // No exact departure identity for interval-based estimates.
  const u=rt.get(v.f.key)?.get(v.t[0]+"|"+v.date)||rt.get(v.f.key)?.get(v.t[0]+"|");
 if(!u||Math.abs(Date.now()/1000-u.stamp)>900)return null;
 if(u.cancelled)return "cancelled";
 let cached=delayCache.get(v);if(!cached||cached.u!==u){
  let d=Number.isFinite(u.delay)?u.delay:null;const prefix=[];
  for(let j=0;j<v.t[6].length;j++){let e=u.ev.get(v.t[9]?.[j])||u.byStop?.get(v.t[10]?.[j]);if(e&&(!e.sid||e.sid===v.t[10]?.[j])){if(Number.isFinite(e.time))d=e.time-(v.epoch+v.t[6][j][e.arrivalOnly?1:2]);else if(Number.isFinite(e.delay))d=e.delay;}prefix.push(d)}
  cached={u,prefix};delayCache.set(v,cached);
 }return cached.prefix[Math.max(0,Math.min(i,cached.prefix.length-1))]??null;
}
// A reference delay is never applied to a different vehicle's timetable or location.
const corridorCache=new WeakMap();let corridorSamples=new Map(),corridorBuilding=false;
const corridorRoad=v=>/^(AIRPORT|COACH|BUS)$/.test(v.mode);
function corridorStop(st){
 if(!st)return null;let n=String(st[0]).toLowerCase(),p=st.slice(1,3);
 if(mxpBox(p)&&(/malpensa|\bmxp\b/.test(n))&&!/logistic|cargo|hotel/.test(n))return "mxp";
 if(p[0]<45.43||p[0]>45.54||p[1]<9.08||p[1]>9.26)return null;
 if(/centrale|sammartini|savoia|iv novembre|central station/.test(n))return "centrale";
 if(/lampugnano/.test(n))return "lampugnano";
 if(/lotto|monte bianco|vigliani/.test(n))return "lotto";
 return null;
}
function airportCorridor(v){
 if(!corridorRoad(v))return null;if(corridorCache.has(v.t))return corridorCache.get(v.t);
 const ss=v.t[6],airport=[],city=[];for(let i=0;i<ss.length;i++){const h=corridorStop(v.f.stops[ss[i][0]]);if(h==="mxp")airport.push(i);else if(h)city.push({i,h})}
 let result=null;
 if(airport.length&&city.length){
  const first=airport[0],last=airport.at(-1),inbound=city.filter(c=>c.i>last),outbound=city.filter(c=>c.i<first);
  if(inbound.length&&!outbound.length){const c=inbound.findLast(c=>c.h==="centrale")||inbound.at(-1);result={key:"mxp>"+c.h,from:last,to:c.i}}
  else if(outbound.length&&!inbound.length){const c=outbound.find(c=>c.h==="centrale")||outbound[0];result={key:c.h+">mxp",from:c.i,to:first}}
 }
 corridorCache.set(v.t,result);return result;
}
function corridorFingerprint(v,c){const ss=v.t[6],carrier=knownCarrier(v)||String(v.t[2]).toLowerCase().replace(/[^a-z0-9]/g,"");return [carrier,Math.round((v.epoch+ss[c.from][2])/60),Math.round((v.epoch+ss[c.to][1])/60)].join("|")}
function rtPacket(v){const m=rt.get(v.f.key);return m?.get(v.t[0]+"|"+v.date)||m?.get(v.t[0]+"|")}
async function refreshCorridorSamples(){
 if(corridorBuilding)return;corridorBuilding=true;try{
 const now=Date.now()/1000,snapshot=active,next=new Map();let work=performance.now();
 for(const v of snapshot){
  if(performance.now()-work>8){await breathe();work=performance.now()}
  if(v.off!==0||v.offerOnly||v.referenceOnly||!corridorRoad(v))continue;
  const u=rtPacket(v),obs=live.get(v.f.key)?.get(v.t[0]+"|"+v.date)||live.get(v.f.key)?.get(v.t[0]+"|");
  const hasRT=u&&Number.isFinite(u.stamp)&&Math.abs(now-u.stamp)<=600&&!u.cancelled,hasGPS=obs?.gps&&Math.abs(now-obs.stamp)<180;
  if((!hasRT&&!hasGPS)||u?.cancelled)continue;
  const c=airportCorridor(v);if(!c)continue;
  let a=timing(v,c.from)[1],b=timing(v,c.to)[0],d=hasRT?delayFor(v,c.to):null,stamp=u?.stamp,kind="hlášení";
  if(!Number.isFinite(d)&&hasGPS){const p=position(v,now);if(p?.gpsEstimate&&p.i>=c.from&&p.i<=c.to){d=p.gpsEstimate.value;stamp=obs.stamp;kind="GPS"}}
  // Only live observations or predictions for an operating airport–city leg.
  if(!Number.isFinite(d)||!Number.isFinite(stamp)||Math.abs(d)>7200||now<a-300||now>b+900)continue;
  let group=next.get(c.key);if(!group){group=[];next.set(c.key,group)}
  const key=corridorFingerprint(v,c);if(!group.some(x=>x.key===key))group.push({id:v.id,key,d,stamp,end:b,source:(feedNames[v.f.key]||v.f.key)+" ("+kind+")"});
 }
 corridorSamples=next;
 }finally{corridorBuilding=false}
}
function corridorDelay(v,now){
 if(v.offerOnly||v.referenceOnly||!corridorRoad(v))return null;
 const c=airportCorridor(v);if(!c)return null;const ss=v.t[6],a=v.epoch+ss[c.from][2],b=v.epoch+ss[c.to][1];
 if(now<a-300||now>b+900)return null;
 const key=corridorFingerprint(v,c),rows=(corridorSamples.get(c.key)||[]).filter(x=>x.id!==v.id&&x.key!==key&&Math.abs(now-x.stamp)<=600&&now<=x.end+900);
 if(!rows.length)return null;
 const values=rows.map(x=>x.d).sort((x,y)=>x-y),mid=Math.floor(values.length/2),d=values.length%2?values[mid]:(values[mid-1]+values[mid])/2;
 return {value:d,kind:"corridor",count:rows.length,min:values[0],max:values.at(-1),sources:[...new Set(rows.map(x=>x.source))]};
}
function gpsDelayAtStop(v,obs,ix){
 // GTFS-RT VehiclePosition.current_status = STOPPED_AT has enum value 1.
 if(!obs?.gps||obs.status!==1||!Number.isInteger(ix)||ix<0||ix>=v.t[6].length)return null;
 const s=v.t[6][ix],st=v.f.stops[s[0]];if(!st||km(obs.p,st.slice(1,3))>.15)return null;
 const a=v.epoch+s[1],b=v.epoch+s[2],d=obs.stamp<a?obs.stamp-a:obs.stamp>b?obs.stamp-b:0;
 if(!Number.isFinite(d)||Math.abs(d)>7200)return null;
 return {value:d,kind:"gps"};
}
const gpsShapeCache=new WeakMap();
function gpsDelayAlongShape(v,obs,ix){
 if(!obs)return null;if(gpsShapeCache.has(obs))return gpsShapeCache.get(obs);
 const result=calculateGPSShapeDelay(v,obs,ix);gpsShapeCache.set(obs,result);return result;
}
function calculateGPSShapeDelay(v,obs,ix){
 if(!obs?.gps||obs.status!==2||!Number.isInteger(ix)||ix<1||ix>=v.t[6].length)return null;
 const ss=v.t[6],a=ss[ix-1],b=ss[ix],sh=v.f.shapes?.[v.t[5]],d0=a[3],d1=b[3];
 if(!sh?.length||!Number.isFinite(d0)||!Number.isFinite(d1)||d1<=d0||d0<sh[0][2]||d1>sh.at(-1)[2]+1e-6||b[1]<=a[2])return null;
 const p0=atDist(sh,d0),p1=atDist(sh,d1),s0=v.f.stops[a[0]].slice(1,3),s1=v.f.stops[b[0]].slice(1,3);
 if(km(p0,s0)>.35||km(p1,s1)>.35||km(s0,s1)<.25)return null;
 let near=Infinity,at=-1;const distances=[],n=32;
 for(let j=0;j<=n;j++){const q=j/n,d=km(obs.p,atDist(sh,d0+(d1-d0)*q));distances.push(d);if(d<near){near=d;at=j}}
 if(near>.12||distances.some((d,j)=>Math.abs(j-at)>5&&d<near+.025))return null;
 let lo=Math.max(0,(at-1)/n),hi=Math.min(1,(at+1)/n);
 for(let j=0;j<12;j++){const l=lo+(hi-lo)/3,h=hi-(hi-lo)/3;if(km(obs.p,atDist(sh,d0+(d1-d0)*l))<km(obs.p,atDist(sh,d0+(d1-d0)*h)))hi=h;else lo=l}
 const q=(lo+hi)/2,expected=v.epoch+a[2]+q*(b[1]-a[2]),d=obs.stamp-expected;
 if(!Number.isFinite(d)||Math.abs(d)>7200)return null;
 return {value:d,kind:"gpsShape"};
}
function delayInfo(v,p,now=Date.now()/1000){
 const d=p?.delay??delayFor(v,p?.i??0);if(d==="cancelled")return {kind:"cancelled"};
 if(Number.isFinite(d))return {value:d,kind:"reported"};
 if(p?.gpsEstimate)return p.gpsEstimate;
 return p?corridorDelay(v,now):null;
}
const minuteDelay=d=>{const m=Math.round(d/60);return (m>0?"+":"")+m+" min"};
function delayText(info){if(info?.kind==="cancelled")return "zrušeno";if(!info)return "neznámé – bez živého podkladu";if(info.kind==="reported")return minuteDelay(info.value)+" (hlášené zdrojem)";if(info.kind==="gps")return "≈ "+minuteDelay(info.value)+" (odhad z GPS u zastávky)";if(info.kind==="gpsShape")return "≈ "+minuteDelay(info.value)+" (odhad z GPS na trase)";return "≈ "+minuteDelay(info.value)+" (orientační odhad z "+info.count+" jiných spojů ve stejném směru)";}
function timing(v,i){let d=delayFor(v,i),s=v.t[6][i];return [v.epoch+s[1]+(Number.isFinite(d)?d:0),v.epoch+s[2]+(Number.isFinite(d)?d:0),d]}
function atDist(shape,d){
 let lo=0,hi=shape.length-1;if(d<=shape[0][2])return shape[0].slice(0,2);if(d>=shape[hi][2])return shape[hi].slice(0,2);
 while(hi-lo>1){let x=(lo+hi)>>1;if(shape[x][2]<d)lo=x;else hi=x;}
 let a=shape[lo],b=shape[hi],q=(d-a[2])/Math.max(1e-10,b[2]-a[2]);return [a[0]+(b[0]-a[0])*q,a[1]+(b[1]-a[1])*q];
}
// Keep published distance references and raw GPS intact. Only round sparse city tram corners.
const tramCurves=new WeakMap();
function displayShape(v){
 const sh=v.f.shapes?.[v.t[5]];
 if(v.mode!=="TRAM"||!String(v.t[5]).startsWith("comune:")||!sh||sh.length<3)return sh;
 if(tramCurves.has(sh))return tramCurves.get(sh);
 const out=[sh[0]],mix=(a,b,t)=>[0,1,2].map(k=>a[k]+(b[k]-a[k])*t);
 for(let i=1;i<sh.length-1;i++){
  const a=sh[i-1],b=sh[i],c=sh[i+1],u=km(a,b),w=km(b,c);
  if(u>=.012&&w>=.012&&a[2]<b[2]&&b[2]<c[2]){
   const cos=(km(a,c)**2-u*u-w*w)/(2*u*w);
   if(cos<.87&&cos>-.5){
    const trim=Math.min(.016,.4*u,.4*w),p=mix(b,a,trim/u),q=mix(b,c,trim/w);
    for(let j=0;j<=10;j++){
     const t=j/10;
     out.push(mix(mix(p,b,t),mix(b,q,t),t));
    }
    continue;
   }
  }
  out.push(b);
 }
 out.push(sh.at(-1));tramCurves.set(sh,out);return out;
}
// Reject missing or mismatched tram stop references before interpolating.
function tramSegmentOK(sh,left,right,a,b){
 const start=left[3],end=right[3];
 return a&&b&&sh?.length>=2&&Number.isFinite(start)&&Number.isFinite(end)&&end>start&&
 start>=sh[0][2]&&end<=sh.at(-1)[2]+1e-6&&
 km(atDist(sh,start),a.slice(1,3))<=.15&&km(atDist(sh,end),b.slice(1,3))<=.15;
}
function scheduledPosition(v,now){
 const s=v.t[6],f=v.f,sh=displayShape(v),first=timing(v,0),last=timing(v,s.length-1);
 if(first[2]==="cancelled"||now<first[1]||now>last[0])return null;
 for(let i=1;i<s.length;i++){
  const a=f.stops[s[i-1][0]],b=f.stops[s[i][0]],ta=timing(v,i-1),tb=timing(v,i);
  if(now<=Math.max(ta[1],tb[0])){
   if(v.mode==="TRAM"&&!tramSegmentOK(sh,s[i-1],s[i],a,b))return null;
   let duration=Math.max(1,tb[0]-ta[1]),q=Math.max(0,Math.min(1,(now-ta[1])/duration)),p,dist,shapeUsed=false;
   if(sh?.length>=2&&Number.isFinite(s[i-1][3])&&Number.isFinite(s[i][3])&&s[i][3]>=s[i-1][3]){
     dist=s[i][3]-s[i-1][3];p=atDist(sh,s[i-1][3]+q*dist);shapeUsed=true;
     // Near MXP accept rail geometry only when its referenced slice actually matches both stops.
     if(mxpBox(p)&&!mxpRoad(v)){const x=atDist(sh,s[i-1][3]),y=atDist(sh,s[i][3]);if(s[i][3]<=s[i-1][3]||s[i-1][3]<sh[0][2]||s[i][3]>sh.at(-1)[2]+1e-6||km(x,a.slice(1,3))>.35||km(y,b.slice(1,3))>.35){p=null;shapeUsed=false}}
   }
   if(!p){
    // Do not move ATM vehicles through buildings if the route geometry is missing.
    if(v.mode==="TRAM"||(f.key==="atm"&&["SUBWAY","BUS","TROLLEY"].includes(v.mode)))return null;
    dist=km(a.slice(1,3),b.slice(1,3));p=[a[1]+(b[1]-a[1])*q,a[2]+(b[2]-a[2])*q]
   }
   if(!safeMxpEstimate(v,p,a,b,shapeUsed))return null;
   return {p,speed:Math.round(dist*3600/duration),i,delay:tb[2],shape:shapeUsed};
  }
  if(now<=tb[1]){const p=b.slice(1,3);if(!safeMxpEstimate(v,p,b,b,false))return null;return {p,speed:0,i,delay:tb[2],shape:false};}
 }return null;
}
function position(v,now){
 if(v.offerOnly||v.referenceOnly)return null;
 const est=scheduledPosition(v,now), m=live.get(v.f.key);
 // A reported location is accepted only for an unambiguous date and matching trip ID.
 const obs=m?.get(v.t[0]+"|"+v.date)||m?.get(v.t[0]+"|");
 if(obs&&!v.uncertain&&v.off===0&&(!obs.date?!!est:true)&&Math.abs(now-obs.stamp)<180&&delayFor(v,0)!=="cancelled"){
  // A provider's inferred position is not GPS; suppress unsupported points on the airfield.
  if(!obs.gps&&mxpGround(v)&&inMxpAirside(obs.p))return est;
  let i=est?.i,ix=-1;
  if(Number.isFinite(obs.seq)){ix=v.t[9]?.indexOf(obs.seq)??-1;}if(ix<0&&obs.stopId){const ids=v.t[10]||[];const j=ids.indexOf(obs.stopId);if(j>=0&&j===ids.lastIndexOf(obs.stopId))ix=j}if(ix>=0)i=ix;
  let delay=delayFor(v,i??0),gpsEstimate=Number.isFinite(delay)?null:(gpsDelayAtStop(v,obs,ix)||gpsDelayAlongShape(v,obs,ix));
  return {p:obs.p,speed:obs.speed,i,delay,gpsEstimate,observed:true,gps:obs.gps,shape:false};
 }
 return est;
}
// Selected route: exact published geometry where valid, otherwise a clearly marked approximation.
const routeLayer=L.layerGroup().addTo(map),roadRouteCache=new Map();
let routeSelection=null,routeDescription="",routeRequest=0,lastRoadRequest=0;
function routePoints(v){
 const ss=v.t[6],f=v.f,stops=ss.map(s=>f.stops[s[0]]?.slice(1,3)).filter(p=>p&&p.length===2&&p.every(Number.isFinite));
 const sh=displayShape(v),d0=ss[0]?.[3],d1=ss.at(-1)?.[3];
 if(sh?.length>=2&&stops.length>=2){
  let points=null;
  if(v.mode==="TRAM"&&ss.some((s,i)=>i&&!tramSegmentOK(sh,ss[i-1],s,f.stops[ss[i-1][0]],f.stops[s[0]])))return {stops,points:[],kind:"unavailable"};
  if(Number.isFinite(d0)&&Number.isFinite(d1)&&d1>d0&&d0>=sh[0][2]&&d1<=sh.at(-1)[2]+1e-6){
   points=[atDist(sh,d0),...sh.filter(x=>x[2]>d0&&x[2]<d1).map(x=>x.slice(0,2)),atDist(sh,d1)];
  }else if(km(sh[0],stops[0])<.8&&km(sh.at(-1),stops.at(-1))<.8)points=sh.map(x=>x.slice(0,2));
  if(points?.length>1&&points.every(p=>p.every(Number.isFinite))&&km(points[0],stops[0])<.8&&km(points.at(-1),stops.at(-1))<.8)return {stops,points,kind:String(v.t[5]).startsWith("comune:")?"municipal":"published"};
 }
 if(v.mode==="TRAM"||(f.key==="atm"&&["SUBWAY","BUS","TROLLEY"].includes(v.mode)))return {stops,points:[],kind:"unavailable"};
 return {stops,points:stops,kind:"schematic"};
}
function clearSelectedRoute(){routeRequest++;routeSelection=null;routeDescription="";routeLayer.clearLayers()}
function drawSelectedRoute(v,data){
 routeLayer.clearLayers();const color=colors[v.mode]||colors.OTHER,dash=["published","municipal"].includes(data.kind)?null:data.kind==="road"?"8 5":"3 7";
 if(data.points.length>=2){
  L.polyline(data.points,{smoothFactor:v.mode==="TRAM"?0:1,pane:"selectedRoute",interactive:false,color:"#fff",weight:8,opacity:.88,lineCap:"round"}).addTo(routeLayer);
  L.polyline(data.points,{smoothFactor:v.mode==="TRAM"?0:1,pane:"selectedRoute",interactive:false,color,weight:4,opacity:.94,dashArray:dash,lineCap:"round"}).addTo(routeLayer);
 }
 for(let i=0;i<data.stops.length;i++)L.circleMarker(data.stops[i],{pane:"selectedRoute",interactive:false,radius:i===0||i===data.stops.length-1?5:3,color,fillColor:"#fff",fillOpacity:1,weight:2}).addTo(routeLayer);
 routeDescription=data.kind==="municipal"?"Trasa: Comune di Milano / AMAT (CC BY 4.0)"+(v.mode==="TRAM"?" · oblouky přibližné":""):data.kind==="unavailable"?"Trasa: přesná geometrie nedostupná – pouze zastávky":data.kind==="published"?"Trasa: publikovaná geometrie":data.kind==="road"?"Trasa: odhad po silnicích (OSRM) – skutečná trasa se může lišit":"Trasa: orientační spojení známých zastávek (bez geometrie)";
}
async function selectRoute(v){
 clearSelectedRoute();routeSelection=v.id;const token=routeRequest,data=routePoints(v);drawSelectedRoute(v,data);
 if(data.kind!=="schematic"||!mxpRoad(v)||data.stops.length<2||data.stops.length>25)return;
 const key=data.stops.map(p=>p[1].toFixed(5)+","+p[0].toFixed(5)).join(";");
 const apply=points=>{if(token!==routeRequest||routeSelection!==v.id)return;drawSelectedRoute(v,{...data,points,kind:"road"});lastPopupRefresh=0;queueDraw()};
 if(roadRouteCache.has(key)){apply(roadRouteCache.get(key));return}
 // One routing request on an intentional selection, not on the radar refresh loop.
 const wait=Math.max(0,lastRoadRequest+1500-Date.now());if(wait)await new Promise(r=>setTimeout(r,wait));
 if(token!==routeRequest)return;lastRoadRequest=Date.now();
 try{
  const res=await fetch("https://router.project-osrm.org/route/v1/driving/"+key+"?overview=full&geometries=geojson&steps=false&generate_hints=false",{signal:AbortSignal.timeout(8000)});
  if(!res.ok)return;const j=await res.json(),r=j.routes?.[0],coords=r?.geometry?.coordinates;
  if(j.code!=="Ok"||!Array.isArray(coords)||coords.length<2||!j.waypoints?.every(w=>Number.isFinite(w.distance)&&w.distance<500))return;
  const points=coords.map(c=>[c[1],c[0]]);if(!points.every(p=>p.every(Number.isFinite)))return;
  if(roadRouteCache.size>=80)roadRouteCache.delete(roadRouteCache.keys().next().value);roadRouteCache.set(key,points);apply(points);
 }catch{/* Leave the explicitly marked schematic route if routing is unavailable. */}
}
function popupWidth(){return Math.max(175,Math.min(330,map.getSize().x-58))}
function details(v,p){
 const {t,f}=v,ss=t[6],a=f.stops[ss[0][0]],b=f.stops[ss.at(-1)[0]],meta=t[11],info=delayInfo(v,p),delay=delayText(info);
 const mode=labels[v.mode]||v.mode,source=meta?.kind==="nap"?"CCISS / Regione Lombardia · "+meta.asset:meta?.source?String(meta.source):f.source,link=safeLink(meta?.source||f.source_url);
 return '<h3>'+esc(t[2])+' · '+esc(t[1])+'</h3><b>'+esc(meta?.fullStopTimes?.[0]?.[0]||a[0])+' → '+esc(meta?.fullStopTimes?.at(-1)?.[0]||b[0])+'</b><p>'+esc(mode)+' · '+(meta?.kind==="booking"?"datovaný výpis prodeje":meta?.kind==="published"?"zveřejněný jízdní řád":meta?.kind==="nap"?"oficiální jízdní řád NeTEx":"jízdní řád GTFS")+'</p><p>Poloha: <b>'+(v.offerOnly?(meta?.note?.includes("Vánoční veřejný výpis")?'neověřený vánoční výpis – bez polohy':'nabídka na objednávku – bez polohy'):v.referenceOnly?'veřejný výpis – více odpovídajících vozidel':p?.observed?(p.gps?'GPS hlášená dopravcem':'poloha hlášená zdrojem, GPS nepotvrzena'):p?(v.uncertain?'odhad podle zveřejněného intervalu':'odhad podle JŘ'):'nedostupná – bez tečky')+'</b>'+(!v.offerOnly&&!v.referenceOnly&&p&&!p.observed?(p?.shape?(String(t[5]).startsWith("comune:")?(v.mode==='TRAM'?' po trase města s odhadnutými oblouky':' po oficiální geometrii města'):' po publikované geometrii'):(p.speed===0?' u zastávky':' mezi známými zastávkami')):'')+'<br>Rychlost: '+(p&&Number.isFinite(p.speed)?esc(p.speed)+" km/h"+(p.observed?" (hlášená)":" (odhad)"):"neznámá")+'<br>Zpoždění: <b>'+esc(delay)+'</b>'+(info?.kind==="corridor"?'<br><small>Podklad: '+esc(info.sources.join(", "))+(info.count>1?' · rozpětí '+esc(minuteDelay(info.min))+' až '+esc(minuteDelay(info.max)):'')+'. Nejde o zpoždění tohoto vozidla; jeho časy v seznamu zůstávají podle JŘ.</small>':info?.kind==="gps"?'<br><small>Porovnání okamžiku posledního GPS hlášení u zastávky s jízdním řádem; nejedná se o hlášený čas příjezdu.</small>':info?.kind==="gpsShape"?'<br><small>Odhad podle GPS na publikované trase a plánovaného času mezi zastávkami. Nejde o hlášení dopravce.</small>':!info&&corridorRoad(v)?'<br><small>Odhad se objeví, až bude dostupný čerstvý srovnatelný spoj nebo GPS.</small>':'')+'</p>'+(routeSelection===v.id&&routeDescription?'<p class="routeinfo"><b>'+esc(routeDescription)+'</b>'+(routeDescription.includes("Comune di Milano")?' · <a href="https://dati.comune.milano.it/dataset/ds538_atm-percorsi-linee-di-superficie-urbane" target="_blank" rel="noopener">DS538</a> · <a href="https://dati.comune.milano.it/dataset/5d24ff16-26c7-4f3a-98dd-b5b8f0b65003/resource/df024fd8-9c4e-4e22-a39e-7e91295b7a7b" target="_blank" rel="noopener">DS539</a>':routeDescription.includes("OSRM")?' · <a href="https://project-osrm.org/" target="_blank" rel="noopener">OSRM</a> · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Opravit mapu</a>':'')+'</p>':'')+'<ul class="stops">'+(meta?.fullStopTimes?.length?meta.fullStopTimes.map(([name,time])=>'<li><span>'+esc(name)+'</span><time>'+esc(time)+'</time></li>'):ss.map((s,i)=>{const st=f.stops[s[0]],time=timing(v,i),plat=st[3];return '<li class="'+(p?.i===i?"next":"")+'"><span>'+esc(st[0])+(plat?'<br><small>Nástupiště / stanoviště: '+esc(plat)+'</small>':'')+'</span><time>'+(v.uncertain||(meta?.estimatedArrival&&i===ss.length-1)||meta?.estimatedStops?.includes(i)?'≈ ':'')+esc(tm(v.epoch+s[1]))+(s[2]!==s[1]?' / '+esc(tm(v.epoch+s[2])):'')+(Number.isFinite(time[2])&&time[2]!==0?'<br>→ '+esc(tm(time[1])):'')+'</time></li>'})).join("")+'</ul><p class="muted">'+(v.uncertain?"Intervalový provoz: časy a poloha jsou orientační, nikoli potvrzené odjezdy či GPS. ":"")+(meta?.estimatedArrival?"Čas příjezdu je odhad z běžné délky jízdy zveřejněné dopravcem. ":"")+((f.key==="booking"||f.key==="market")?"Pouze doložené zastávky; neprokazuje aktuální provoz ani volná místa. Souřadnice zastávek přibližné. ":"")+(meta?.estimatedStops?.length?"Časy s ≈ jsou odhady. ":"")+(v.possibleOverlap?"Možná shoda s jiným spojem; tato tečka je odhad podle zveřejněných časů. ":"")+(meta?.note?esc(meta.note)+" ":"")+'Zdroj: '+(link?'<a rel="noopener" target="_blank" href="'+esc(link)+'">'+esc(source)+'</a>':esc(source))+[...new Set([...(meta?.additionalSources||[]),...(v.marketSources||[])])].map(u=>safeLink(u)).filter(Boolean).map(u=>' · <a rel="noopener" target="_blank" href="'+esc(u)+'">'+(u.includes("thetrainline.com")?"Trainline":u.includes("omio.")?"Omio":u.includes("rome2rio.com")?"Rome2Rio":u.includes("busmaps.com")?"BusMaps":"Další zdroj")+'</a>').join('')+'</p>';
}
let lastPopupRefresh=0,lastPopupHTML="";
function showVehicle(v,p,anchor){
 selected=null;map.closePopup();void selectRoute(v);
 const panelTop=Math.min(status.offsetHeight+20,Math.round(map.getSize().y*.28));lastPopupHTML=details(v,p);lastPopupRefresh=Date.now()/1000;
 popup=L.popup({closeButton:false,maxWidth:popupWidth(),autoPan:true,autoPanPaddingTopLeft:L.point(10,panelTop),autoPanPaddingBottomRight:L.point(10,12)}).setLatLng(p?.p||anchor||v.f.stops[v.t[6][0][0]].slice(1,3)).setContent(lastPopupHTML).openOn(map);
 popup.options.autoPan=false;selected=v.id
}
function stationKey(p){const terminal=mxpTerminal(p);return terminal?"mxp|"+terminal:p[0].trim().toLowerCase()+"|"+p[1].toFixed(3)+"|"+p[2].toFixed(3)}
let mxpUnassigned=[];
async function buildStations(){
 const next=new Map(),unassigned=[],now=Date.now()/1000;let work=performance.now();
 for(const v of all){if(performance.now()-work>10){await breathe();work=performance.now()}
  if(v.start>now+86400||v.end<now-1800)continue;
  for(let i=0;i<v.t[6].length;i++){
   const s=v.t[6][i],p=v.f.stops[s[0]];if(!local(p)||v.epoch+s[2]<now-600||v.epoch+s[2]>now+86400)continue;
   if(mxpUnknown(p)){unassigned.push([v,i]);continue}
   const terminal=mxpTerminal(p),key=stationKey(p);let z=next.get(key);
   if(!z)next.set(key,z={key,p:terminal?mxpBoardStop(terminal):p,items:[],major:!!terminal,terminal});
   z.major=z.major||(/centrale|cadorna|garibaldi|rogoredo|lampugnano|malpensa|linate|aeroporto|autostazione|monza|bergamo|como s\.? giovanni|pavia|varese/i.test(p[0])&&["RAIL","NIGHT_RAIL","HIGHSPEED_RAIL","SUBURBAN","REGIONAL_RAIL","COACH","AIRPORT"].includes(v.mode));
   z.items.push([v,i]);
  }
 }
 stations=next;mxpUnassigned=unassigned;
}
function showStation(z){
 selected=null;clearSelectedRoute();const now=Date.now()/1000;
 let div=document.createElement("div");div.innerHTML="<h3>"+esc(z.p[0])+"</h3><p>Všechny načtené odjezdy na 24 h · místní čas</p>"+(z.terminal?airportShuttle(z.terminal)+"<p class='muted'>Spoje bez ověřeného terminálu jsou označené samostatně a nepatří automaticky k T"+z.terminal+".</p>":"");
 let list=document.createElement("div");list.className="stops";list.textContent="Načítám odjezdy…";div.append(list);
 const board=L.popup({closeButton:false,maxWidth:popupWidth(),autoPan:true,autoPanPaddingTopLeft:L.point(10,Math.min(status.offsetHeight+20,Math.round(map.getSize().y*.28))),autoPanPaddingBottomRight:L.point(10,12)}).setLatLng(z.p.slice(1,3)).setContent(div).openOn(map);board.options.autoPan=false;popup=board;
 // Render long airport/rail departure boards incrementally, not as thousands of DOM nodes at once.
 void (async()=>{const items=[],seen=new Set();let work=performance.now();for(const [v,i] of (z.terminal?z.items.concat(mxpUnassigned):z.items)){const key=v.id+"|"+i;if(seen.has(key))continue;seen.add(key);if(i<v.t[6].length-1){const when=timing(v,i);if(when[1]>=now-60&&when[2]!=="cancelled")items.push({v,i,when})}if(performance.now()-work>10){await breathe();if(popup!==board)return;work=performance.now()}}
 items.sort((a,b)=>a.when[1]-b.when[1]);list.textContent=items.length?"":"Žádné načtené odjezdy v příštích 24 hodinách.";const today=dateNow();
 for(let j=0;j<items.length;j+=60){if(popup!==board)return;const fragment=document.createDocumentFragment();for(const {v,i,when} of items.slice(j,j+60)){const s=v.t[6][i],plat=v.f.stops[s[0]][3],last=v.f.stops[v.t[6].at(-1)[0]][0],el=document.createElement("a");el.href="#";el.className="boardrow";const day=df.format(new Date(when[1]*1000));el.innerHTML="<strong>"+(v.uncertain||v.t[11]?.estimatedStops?.includes(i)?"≈ ":"")+esc((today!==day.replace(/-/g,"")?day.slice(5)+" ":"")+tm(when[1]))+" · "+esc(v.t[1])+" → "+esc(last)+"</strong><small>"+esc(v.t[2])+(v.uncertain?" · odhad z intervalu":"")+(mxpUnknown(v.f.stops[s[0]])?" · terminál neurčen":"")+(v.offerOnly?(v.t[11]?.note?.includes("Vánoční veřejný výpis")?" · neověřený vánoční výpis":" · nabídka na objednávku"):v.referenceOnly?" · veřejný výpis, existující tečka":v.possibleOverlap?" · odhad, možná shoda":"")+(plat?" · stanoviště "+esc(plat):"")+(Number.isFinite(when[2])?" · "+esc(minuteDelay(when[2]))+" (hlášené)":(()=>{const estimate=corridorDelay(v,now);return estimate?" · ≈ "+esc(minuteDelay(estimate.value))+" (odhad trasy)":" · zpoždění neznámé"})())+"</small>";el.onclick=e=>{e.preventDefault();showVehicle(v,position(v,Date.now()/1000),z.p.slice(1,3))};fragment.append(el)}list.append(fragment);await breathe()}
 })();
}
let cachedStationRef=null,cachedStationView=-1,cachedStations=[],lastStatus="";
function stationPixels(bounds,zoom){
 if(cachedStationRef===stations&&cachedStationView===viewVersion)return cachedStations;
 const out=[];for(const z of stations.values()){if((zoom<13&&!z.major)||!bounds.contains(z.p.slice(1,3)))continue;const p=map.latLngToContainerPoint(z.p.slice(1,3));out.push({x:p.x,y:p.y,r:z.major?4:2.5,z})}
 cachedStationRef=stations;cachedStationView=viewVersion;cachedStations=out;return out;
}
function paint(dots,stops,zoom){
 const size=map.getSize(),dpr=Math.min(window.devicePixelRatio||1,2),w=Math.ceil(size.x*dpr),h=Math.ceil(size.y*dpr);
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;canvas.style.width=size.x+"px";canvas.style.height=size.y+"px"}
 L.DomUtil.setPosition(canvas,map.containerPointToLayerPoint([0,0]));ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,size.x,size.y);
 const groups=new Map(),hits=[];
 function add(x,y,r,fill,stroke,weight,hit){
  if(x+r<0||y+r<0||x-r>size.x||y-r>size.y)return;
  const k=[fill,stroke,weight,r].join("|");let g=groups.get(k);if(!g){g={fill,stroke,weight,r,xy:[]};groups.set(k,g)}g.xy.push(x,y);hits.push({x,y,r,...hit});
 }
 for(const s of stops)add(s.x,s.y,s.r,"#fff","#475569",1,{z:s.z});
 function render(){for(const g of groups.values()){ctx.beginPath();for(let i=0;i<g.xy.length;i+=2){ctx.moveTo(g.xy[i]+g.r,g.xy[i+1]);ctx.arc(g.xy[i],g.xy[i+1],g.r,0,Math.PI*2)}ctx.fillStyle=g.fill;ctx.fill();ctx.strokeStyle=g.stroke;ctx.lineWidth=g.weight;ctx.stroke()}groups.clear()}
 render();const radius=zoom<10?5:6.5;
  // Metro and tram remain visible over dense regional traffic at city scale.
  const cityRank=v=>v.f.key==="atm"?(v.mode==="SUBWAY"?4:v.mode==="TRAM"?3:2):0;
  if(zoom>=11)dots.sort((a,b)=>cityRank(a.v)-cityRank(b.v));
  for(const {v,p} of dots){const pix=map.latLngToContainerPoint(p.p),late=Number.isFinite(p.delay)&&p.delay>=300,approx=!Number.isFinite(p.delay)&&(p.gpsEstimate?.value??(corridorRoad(v)?corridorDelay(v,Date.now()/1000)?.value:undefined))>=300;add(pix.x,pix.y,radius,colors[v.mode]||colors.OTHER,late?"#d32727":approx?"#e59b16":p.observed?"#172a43":"#fff",late||approx?2.5:p.observed?2:1.3,{v,p})}
 render();
 if(zoom>=13||selected){
  const occupied=[];ctx.font="bold 11px system-ui";ctx.textBaseline="middle";
  const labelDots=selected?[...dots.filter(x=>x.v.id===selected),...dots.filter(x=>x.v.id!==selected)]:dots;
  for(const {v,p} of labelDots){if(occupied.length>=70)break;if(zoom<13&&v.id!==selected)continue;
   const actual=Number.isFinite(p.delay),est=actual?null:p.gpsEstimate,delay=actual?p.delay:est?.value;
   if(!Number.isFinite(delay)||(delay<300&&v.id!==selected))continue;
   const pt=map.latLngToContainerPoint(p.p),label=(actual?"":"≈")+minuteDelay(delay),x=pt.x+radius+4,y=pt.y-9,width=ctx.measureText(label).width+8;
   if(x<0||x+width>size.x||y-8<0||y+8>size.y||occupied.some(b=>x<b.x+b.w&&x+width>b.x&&Math.abs(y-b.y)<16))continue;
   occupied.push({x,y,w:width});ctx.fillStyle="#fffffff2";ctx.fillRect(x,y-8,width,16);ctx.fillStyle=actual?"#b91c1c":"#9a5709";ctx.fillText(label,x+4,y);
  }
 }
 visibleHits=hits;
}
async function draw(){
 if(interacting())return;if(drawing){drawPending=true;return}drawing=true;drawPending=false;const version=viewVersion;
 try{
 const now=Date.now()/1000,bounds=map.getBounds().pad(.1),zoom=map.getZoom(),dots=[];let work=performance.now();
 for(const v of active){
  if(performance.now()-work>9){await pause();if(interacting()||version!==viewVersion)return;work=performance.now()}
  // Scheduled-only trips outside their operating time cannot contribute dots.
  if((now<v.start||now>v.end)&&!rt.get(v.f.key)?.has(v.t[0]+"|"+v.date)&&!rt.get(v.f.key)?.has(v.t[0]+"|")&&!live.get(v.f.key)?.has(v.t[0]+"|"+v.date)&&!live.get(v.f.key)?.has(v.t[0]+"|"))continue;
  const p=position(v,now);if(!p||!local(["",...p.p])||!bounds.contains(p.p))continue;dots.push({v,p});
 }
 if(interacting()||version!==viewVersion)return;
 paint(dots,stationPixels(bounds,zoom),zoom);
 if(selected&&popup&&map.hasLayer(popup)){const v=byId.get(selected),p=v&&position(v,now);if(p&&bounds.contains(p.p)&&map.getSize().x>600)popup.setLatLng(p.p);if(v&&now-lastPopupRefresh>=12){lastPopupRefresh=now;const next=details(v,p);if(next!==lastPopupHTML){const old=popup.getElement()?.querySelector(".stops"),scroll=old?.scrollTop||0;popup.setContent(next);const list=popup.getElement()?.querySelector(".stops");if(list)list.scrollTop=scroll;lastPopupHTML=next}}}
 const current=[...feeds.values()].filter(f=>f.key!=="booking"&&f.key!=="market"&&f.serviceDates.has(dateNow())),bookings=feeds.get("booking");let b=bookings?.serviceDates.has(dateNow())||feeds.get("market")?.serviceDates.has(dateNow());
 const directKeys=Object.keys(feedNames).filter(k=>k!=="nap"),direct=current.filter(f=>f.key!=="nap"),missing=directKeys.filter(k=>!direct.some(f=>f.key===k));const regional=current.find(f=>f.key==="nap");
 const regionalAssets=regional?.assetsByDate?.get(dateNow())||new Set();
 const napTotal=napManifest?.sources?.length||0,regionalText=regional?" · NAP "+regionalAssets.size+" sad dnes":" · NAP "+(loading?"načítám":"nedostupné");
 const napDirectFallback={movibus:"MOVIBUS",net:"NET",stav:"STAV",atm:"ATM",trenord:"TRENORD",trenitalia:"TRENITALIA",star:"STAR-MOB",brescia:"BRESCIATRASP",arriva:"ARRIVA-ITA",autoguidovie:"AUTOGUIDOVIE",varesine:"VARESINE"};
 const substituted=missing.filter(k=>regionalAssets.has(napDirectFallback[k])),unconfirmed=missing.filter(k=>!substituted.includes(k)),hasGaps=missing.length||!regional||!napManifest||napManifest.sources?.some(x=>x.status==="unavailable");
 const coverage="Přímé JŘ "+direct.length+"/"+directKeys.length+regionalText+(b?" · datované doplnění":"");
  const atmModes=feeds.get("atm")?.modesByDate?.get(dateNow()),atmText=atmModes?.size?"ATM: "+["SUBWAY","TRAM","BUS","TROLLEY","AIRPORT"].filter(m=>atmModes.has(m)).map(m=>labels[m]).join(" · ")+" (JŘ)":loading?"ATM: načítám MHD…":"ATM: přímý JŘ pro dnešek nedostupný";
 const fallbackText=!loading&&missing.length?(substituted.length?"Regionální náhrada (část): "+substituted.map(k=>feedNames[k]).join(", ")+". ":"")+(unconfirmed.length?"Bez přímých dat: "+unconfirmed.map(k=>feedNames[k]).join(", ")+".":""):"";
 const html='<strong>Milán &amp; okolí</strong><small><span style="color:#e98216">●</span> bus · <span style="color:#18a34a">●</span> dálkový · <span style="color:#e34f4f">●</span> tram · <span style="color:#a73ccc">●</span> metro · <span style="color:#1768d0">●</span> vlak · <span style="color:#008b85">●</span> letiště · <span style="color:#0891b2">●</span> loď</small><small>'+esc(atmText)+'</small><small>'+esc(coverage)+'</small><small>GPS / odhad · červený okraj zpoždění ≥ 5 min, oranžový odhad · '+esc(rtStatus)+(hasGaps&&!loading?' · neúplné pokrytí':'')+'</small>'+(fallbackText?'<small>'+esc(fallbackText)+'</small>':'');
 if(html!==lastStatus){status.innerHTML=html;lastStatus=html}
 }finally{drawing=false;if(drawPending){drawPending=false;queueDraw()}}
}
map.on("popupopen",()=>document.body.classList.add("details-open"));
map.on("popupclose",e=>{document.body.classList.remove("details-open");if(e.popup===popup){selected=null;popup=null;clearSelectedRoute()}});
map.on("movestart zoomstart",()=>{moving=true;viewVersion++;visibleHits=[]});
map.on("moveend zoomend resize",()=>{moving=false;viewVersion++;queueDraw()});
const mapEl=map.getContainer();
mapEl.addEventListener("touchstart",()=>{touching=true},{passive:true});
mapEl.addEventListener("touchend",e=>{touching=e.touches.length>0;if(!touching)queueDraw()},{passive:true});
mapEl.addEventListener("touchcancel",()=>{touching=false;queueDraw()},{passive:true});
document.addEventListener("visibilitychange",()=>{if(!document.hidden){moving=false;touching=false;viewVersion++;queueDraw()}});
map.on("click",e=>{if(moving)return;const xy=e.containerPoint;let vHit=null,sHit=null,vd=Infinity,sd=Infinity;for(const h of visibleHits){const d=(h.x-xy.x)**2+(h.y-xy.y)**2;if(d>(h.r+6)**2)continue;if(h.v&&d<=vd){vHit=h;vd=d}else if(h.z&&d<sd){sHit=h;sd=d}}if(vHit&&(!sHit||vd<=sd)){const v=byId.get(vHit.v.id)||vHit.v;showVehicle(v,position(v,Date.now()/1000)||vHit.p)}else if(sHit)showStation(sHit.z)});
function fields(b){let i=0,out={};function v(){let n=0,f=1;for(let j=0;j<10&&i<b.length;j++){let x=b[i++];n+=(x&127)*f;if(!(x&128))return n;f*=128}throw Error("varint")};while(i<b.length){let tag=v(),k=tag>>>3,w=tag&7,x;if(!k)throw Error("protobuf");if(w===0)x=v();else if(w===2){let n=v();if(i+n>b.length)throw Error("length");x=b.subarray(i,i+n);i+=n}else if(w===1){i+=8;continue}else if(w===5){if(i+4>b.length)throw Error("float");x=new DataView(b.buffer,b.byteOffset+i,4).getFloat32(0,true);i+=4}else throw Error("wire");(out[k]??=[]).push(x)}return out}
const decoder=new TextDecoder(),str=x=>x instanceof Uint8Array?decoder.decode(x):"",num=x=>typeof x==="number"?x:undefined;
function signedEvent(b){let i=0;while(i<b.length){let tag=0,j=0,c;do{c=b[i++];tag|=(c&127)<<j;j+=7}while(c&128&&i<b.length);let k=tag>>>3,w=tag&7;if(w===0){let n=0,h=0;do{c=b[i++];if(h<32)n|=(c&127)<<h;h+=7}while(c&128&&i<b.length);if(k===1)return n}else if(w===2){let n=0,j=0;do{c=b[i++];n|=(c&127)<<j;j+=7}while(c&128&&i<b.length);i+=n}else if(w===1)i+=8;else if(w===5)i+=4;else break}}
const boNS={trenitalia:"trenitalia",italo:"italo",flix:"flixbus",star:"starmobility",arriva:"arriva",autoguidovie:"autoguidovie",brescia:"brescia",asf:"asf",piemonte:"piemonte",setapc:"seta-pc",tep:"tep",atv:"atv",db:"deutschebahn",trentino:"trentino",sta:"sta"};
const liveProviders=new Set(["flix","star","arriva","autoguidovie","brescia","asf","piemonte","setapc","tep","atv","db","sta"]);
const gpsProviders=new Set(["flix","star","arriva","asf"]);
const boHeaders={"X-BusOne-Client":"Milan transport radar; https://github.com/9s5s79bmjc-star/matej/issues","X-BusOne-Use":"personal"};
function rtSource(f,kind){
 if(f.source_url?.startsWith("https://proxy.busone.app/")&&boNS[f.key])return ["https://proxy.busone.app/"+boNS[f.key]+"/gtfs-rt/"+kind+".pb",boHeaders];
 if(kind==="vehicle-positions")return null;
 if(f.key==="flix")return ["https://global.api.flixbus.com/gis/v1/gtfs-rt/flavour/generic/region/eu/agency/bus_train/trip-update",{}];
 if(f.key==="sncf")return ["https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates",{}];
 if(f.key==="thello")return ["https://proxy.transport.data.gouv.fr/resource/trenitalia-gtfs-rt",{}];
 return null;
}
async function readRT(source,maxAge){
 const r=await fetch(source[0],{headers:source[1],cache:"no-store",signal:AbortSignal.timeout(14000)});
 if(!r.ok)throw Error("HTTP "+r.status);
 const data=fields(new Uint8Array(await r.arrayBuffer())),header=fields(data[1][0]),stamp=Number(header[3]?.[0]);
 if(!stamp||Math.abs(Date.now()/1000-stamp)>maxAge)throw Error("stale");
 return [data,stamp];
}
async function updates(f){
 const src=rtSource(f,"trip-updates");if(!src)return false;
 try{
  const [data,stamp]=await readRT(src,900), next=new Map();
  let work=performance.now();for(const raw of data[2]||[]){if(performance.now()-work>10){await breathe();work=performance.now()}try{
    let entity=fields(raw);if(!entity[3]?.[0])continue;
    let u=fields(entity[3][0]),d=fields(u[1][0]),id=str(d[1]?.[0]),date=str(d[3]?.[0]);if(!id)continue;
    let ev=new Map(),byStop=new Map(),rel=num(d[4]?.[0])||0;
    for(const x of u[2]||[]){let e=fields(x),seq=num(e[1]?.[0]),sid=str(e[4]?.[0]),a=e[3]?.[0]||e[2]?.[0];
      if(!a||(num(e[5]?.[0])||0)!==0)continue;
      let val={sid,delay:signedEvent(a),time:num(fields(a)[2]?.[0]),arrivalOnly:!e[3]?.[0]};if(seq!==undefined)ev.set(seq,val);if(sid&&!byStop.has(sid))byStop.set(sid,val);
    }
    const delayRaw=num(u[5]?.[0]);next.set(id+"|"+date,{ev,byStop,stamp:num(u[4]?.[0])||stamp,cancelled:rel===3||rel===7,delay:Number.isFinite(delayRaw)&&delayRaw<2147483648?delayRaw:null});
  }catch{}}
  rt.set(f.key,next);return next.size>0;
 }catch{return false}
}
async function locations(f){
 if(!liveProviders.has(f.key))return false;
 const src=rtSource(f,"vehicle-positions");if(!src)return false;
 try{
   const [data,stamp]=await readRT(src,180),next=new Map();
   for(const raw of data[2]||[]){try{
     const e=fields(raw);if(!e[4]?.[0])continue;const v=fields(e[4][0]),t=fields(v[1][0]),p=fields(v[2][0]);
     const id=str(t[1]?.[0]),date=str(t[3]?.[0]),lat=num(p[1]?.[0]),lon=num(p[2]?.[0]),speed=num(p[5]?.[0]),ts=num(v[5]?.[0])||stamp;
     if(!id||!Number.isFinite(lat)||!Number.isFinite(lon)||!local(["",lat,lon])||Math.abs(Date.now()/1000-ts)>180)continue;
     next.set(id+"|"+date,{p:[lat,lon],date,stamp:ts,seq:num(v[3]?.[0]),status:num(v[4]?.[0]),stopId:str(v[7]?.[0]),speed:Number.isFinite(speed)&&speed>=0?Math.round(speed*3.6):null,gps:gpsProviders.has(f.key)});
   }catch{}}
   live.set(f.key,next);return next.size>0;
 }catch{return false}
}
let polling=false;
async function refreshRT(){
 if(polling)return;polling=true;
 try{
  const eligible=[...feeds.values()].filter(f=>rtSource(f,"trip-updates")||rtSource(f,"vehicle-positions"));
  const result=[];let i=0;await Promise.all(Array.from({length:3},async()=>{while(i<eligible.length){await breathe();const f=eligible[i++];if(!f)break;result.push([f.key,...await Promise.all([updates(f),locations(f)])])}}));
  const delays=result.filter(x=>x[1]).length, observed=result.filter(x=>x[2]).length;
  rtStatus=(delays?"zpoždění z "+delays+" zdrojů":"živá zpoždění momentálně nedostupná")+(observed?" · polohy z "+observed+" zdrojů":"");
  await refreshCorridorSamples();queueDraw();
 }finally{polling=false}
}
let initialCityLoad=true;
async function refreshFeeds(){
 if(feedRefresh)return;feedRefresh=true;loading=true;try{
 const manifestLoad=Promise.allSettled([getJSON("milan-data/manifest.json?v="+Math.floor(Date.now()/3600000)).then(m=>{manifest=m}),getJSON("milan-data/nap-manifest.json?v="+Math.floor(Date.now()/3600000)).then(m=>{napManifest=m})]);
 // Always load and render city transport before the large regional and booking feeds.
  await getFeed("atm");
  if(initialCityLoad){initialCityLoad=false;await rebuild();void getBookings();}
  await manifestLoad;
  // Do not request non-existent direct feeds when their published manifest marks them unavailable.
 const unavailable=new Set((manifest?.sources||[]).filter(s=>s.status==="unavailable").map(s=>s.key));
 const keys=Object.keys(feedNames).filter(k=>k!=="atm"&&!unavailable.has(k));let next=0,done=0;await Promise.all(Array.from({length:3},async()=>{while(next<keys.length){await breathe();const key=keys[next++];if(!key)break;await getFeed(key);if(++done===4)void rebuild()}}));
 if(!feeds.get("flix")?.serviceDates.has(dateNow()))await fallbackFlix();
 loading=false;void rebuild();void refreshRT()
 }finally{feedRefresh=false;loading=false}
}
refreshFeeds();
setInterval(queueDraw,2000);setInterval(()=>void rebuild(),180000);setInterval(refreshRT,60000);setInterval(refreshFeeds,15*60000);setInterval(getBookings,15*60000);
