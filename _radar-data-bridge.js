/* The public website contains code and small snapshots; larger/current public
 * transit datasets remain in the original repository. No synthetic data. */
(function installRadarDataBridge(){
  'use strict';
  const g=globalThis;
  if(g.__matejDataBridge||typeof g.fetch!=='function'||!g.location)return;
  g.__matejDataBridge=true;
  const nativeFetch=g.fetch.bind(g);
  const prefix='/matej/';
  const published='https://9s5s79bmjc-star.github.io';
  const rawBase='https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/';
  const dataFile=/\.(?:json|jsonl|geojson|gz|zip|csv|tsv|txt|pb|pbf|bin|parquet|xml)$/i;
  function candidate(input,init){
    let u;try{u=new URL(typeof input==='string'||input instanceof URL?input:input.url,g.location.href)}catch(e){return null}
    if((u.origin!==g.location.origin&&u.origin!==published)||!u.pathname.startsWith(prefix)||!dataFile.test(u.pathname))return null;
    const method=String(init?.method??input?.method??'GET').toUpperCase();
    if(method!=='GET'||init?.integrity||input?.integrity)return null;
    const headers=new Headers(init?.headers??input?.headers??{});
    // Never transfer credentials or custom request tokens to another host.
    for(const [name] of headers)if(!['accept','range','cache-control','pragma'].includes(name.toLowerCase()))return null;
    const raw=new URL(rawBase+u.pathname.slice(prefix.length));
    raw.search=u.search;
    const path=u.pathname.slice(prefix.length);
    // These timetable collections are refreshed in the repo and large files
    // are intentionally excluded from Pages. Request the current data first.
    const rawFirst=/^(?:booking-data|nove-radary|dublin-data|london-data|andorra-data|cz-radar-data|presun-2027|kolumbie-data|coach-world-radar\/data|italie-data|spain-data|uk-complete-data|nizozemsko-data|published-radar-data|usa-data|public-extra-gtfs|polsko-ukrajina-data|slovensko-data|nemecko-recko-data|chorvatsko-data|thajsko-data|viden-data|flex-world|turecko-svycarsko-data|japonsko-data|radary-2027\/kuvajt)\//.test(path)
      || /^(?:uk-flixbus-data|national-express-data|cerny-most-liberec-data)\.json$/.test(path);
    return {rawFirst,raw,opts:{method:'GET',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',headers,signal:init?.signal??input?.signal,cache:init?.cache??input?.cache??'default'}};
  }
  g.fetch=async function(input,init){
    const c=candidate(input,init);
    if(c){
      const sources=c.rawFirst?[[c.raw,c.opts],[input,init]]:[[input,init],[c.raw,c.opts]];
      let lastResponse,lastError;
      for(const [url,opts] of sources){
        try{
          const r=await nativeFetch(url,opts);
          if(r.ok)return r;
          lastResponse=r;
        }catch(e){
          if(c.opts.signal?.aborted)throw e;
          lastError=e;
        }
      }
      if(lastResponse)return lastResponse;
      throw lastError||new Error('No data source available');
    }
    return nativeFetch(input,init);
  };
})();

/* Unified map adapter. Active only in a same-origin frame opened by the world radar. */
(function worldRadarChild(){
'use strict';
if(typeof window==='undefined'||window===parent||!window.name.startsWith('matej-world:'))return;
try{if(parent.location.origin!==location.origin)return}catch{return}
const id=window.name.slice('matej-world:'.length),tag='matej-world-v1';
let Lref,map,frameView,nativeView,marks=new Map(),previousMarks=new Map(),seq=0,detailSeq=0,sendTimer=null,lastSent=0,worldPaused=false;
const plain=v=>typeof v==='string'||typeof v==='number'?String(v).slice(0,200):'';
const post=(type,v={})=>parent.postMessage({tag,id,type,...v},location.origin);
const points=(m)=>{try{return m.getLatLng()}catch{return null}};
function captureLeaflet(L){
 if(!L?.Map||Lref===L)return;
 Lref=L;
 // Hidden source maps never need background tiles. The transport data still loads.
 if(L.TileLayer)L.TileLayer.prototype.getTileUrl=function(){return 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs='};
 L.Map.addInitHook(function(){const m=this;if(map)return;map=m;m.on('layeradd layerremove',queueSend);m.whenReady(()=>{nativeView={center:m.getCenter(),zoom:m.getZoom()};post('ready');setTimeout(applyView,100);queueSend()})});
}
if(window.L?.Map)captureLeaflet(window.L);
else {let value=window.L;try{Object.defineProperty(window,'L',{configurable:true,get(){return value},set(v){value=v;captureLeaflet(v)}})}catch{}}
function kind(value){
 let s=String(value??'').toLowerCase();
 if(/sleeper|nighttrain|railbed|lůžkov|^dart$|^suburban$/.test(s))return 'rail';
 if(/train|vlak|rail|železnic|^ice$|^ic$|^ec$/.test(s))return 'rail';
 if(/tram|streetcar/.test(s))return 'tram';
 if(/metro|subway|underground/.test(s))return 'metro';
 if(/ferry|ship|boat|trajekt|loď|lodě|^lod$/.test(s))return 'ferry';
 if(/bus|coach|autobus|trolej|trolley/.test(s))return 'bus';
 if(/cable|lanovk/.test(s))return 'other';
 return '';
}
function gtfsKind(n){if(n==null||n==='')return '';n=Number(n);if(n===0||n===900||n>=900&&n<1000)return 'tram';if(n===1||n>=400&&n<500)return 'metro';if(n===2||n>=100&&n<200)return 'rail';if(n===3||n===11||n>=200&&n<300||n>=700&&n<800)return 'bus';if(n===4||n===1000||n>=1000&&n<1100)return 'ferry';return ''}
function classify(m){
 const opt=m.options||{},radius=Number(opt.radius||0);
 const paneName=String(opt.pane||'');
 // The booking layer has fixed station pins and distinct moving estimates. Never count the former as vehicles.
 if(paneName==='publicBookingPins'&&!(m.record&&!Array.isArray(m.record)&&m.record.tz&&m.record.arrivalTz&&!m.record.fixedOnly))return null;
 const d=m.worldRadarRecord||m.record||m.current||m.trip||m.vehicle||m.data||m.row||m.v||m.item||m._x||m._trip||m.__trip||null;
 let title='',mode='',operator='',booking='',delay=null,speed=null,platform='',positionKind='',gps=/^gps(?:Pane)?$/i.test(opt.pane||'');
 if(Array.isArray(d)){if(typeof d[5]==='string'&&typeof d[3]==='number'&&typeof d[4]==='number'){mode=kind(d[5]);title=[plain(d[6]),plain(d[7])].filter(Boolean).join(' · ')}}
 else if(d&&typeof d==='object'){
  title=[plain(d.label||d.name||d.route||d.line||d.rlabel||d.number||d.headsign||d.id),plain(d.destination||d.head||d.toName)].filter(Boolean).join(' · ');
  operator=plain(d.operator||d.agency||d.carrier);
  booking=plain(d.booking||d.bookingUrl||d.reservationUrl);
  mode=kind(d.mode||d.kind||d.type||d.cat||d.k||d.vehicleType);
  if(!mode&&m._x===d)mode=gtfsKind(d.mode);
  if(m._trip===d&&m._feed&&Array.isArray(d.p)){const route=m._feed.routes?.[d.p[0]];if(route){mode=gtfsKind(route[2]);operator=plain(route[3]);title=[plain(route[0]||route[1]),plain(d.p[1])].filter(Boolean).join(' · ');positionKind='Odhad podle jízdního řádu · nikoli GPS'}}
  if(d.t&&typeof d.t==='object'&&!Array.isArray(d.t)){mode=mode||kind(d.t.mode);operator=operator||plain(d.t.operator);title=plain(d.t.name||d.t.number||d.t.id)||title;booking=booking||plain(d.t.booking||d.t.bookingUrl);}
  if(paneName==='publicBookingPins'){mode=kind(d.kind||d.mode);title=[operator,plain(d.number),plain(d.from)+' → '+plain(d.to)].filter(Boolean).join(' · ');booking=plain(d.url);positionKind='Odhad z nabídky / jízdního řádu · nikoli GPS';}
  gps=gps||d.gps===true||d.isGPS===true;
  if(Number.isFinite(d.delay))delay=d.delay;
  if(Number.isFinite(d.speed))speed=d.speed;
  platform=plain(d.platform||d.track);positionKind=positionKind||plain(d.positionKind)||(m._x===d||m._trip===d||m.__trip===d&&!d.gps||d.t&&!Array.isArray(d.t)?'Odhad podle jízdního řádu · nikoli GPS':'');
 }
 let tip='';try{let v=m.getTooltip()?.getContent();if(typeof v==='string')tip=new DOMParser().parseFromString(v,'text/html').body.textContent?.trim().slice(0,180)||''}catch{}
 const cls=String(opt.className||opt.icon?.options?.className||'');
 const pane=String(opt.pane||'');
 const color=String(opt.fillColor||opt.color||'').toLowerCase();
 const border=String(opt.color||'').toLowerCase();
 if(/station|stop[-_ ]?marker|terminal|parking|airport|reference|depot|stationPane/i.test(cls+' '+pane))return null;
 if(!mode)mode=kind(title+' '+tip+' '+cls);
 // The Czech map uses noninteractive canvas dots with a conventional color palette.
 if(location.pathname.endsWith('radar-cesko-praha-jedna-mapa.html')&&!mode){
  const c={'#d12d40':'rail','#da790a':'tram','#1478d2':'bus','#7938ba':'metro','#15835a':'bus','#174783':'rail'};
  mode=c[color]||c[border]||'';
 }
 const isCircle=Lref.CircleMarker&&m instanceof Lref.CircleMarker&&!(Lref.Circle&&m instanceof Lref.Circle);
 const isMarker=Lref.Marker&&m instanceof Lref.Marker;
 if(!isCircle&&!isMarker)return null;
 if(!d&&!mode&&!gps){
  if(!isCircle||radius<4||/^(#fff|white|#ffffff|#aaa|#999|#ccc|#64748b|#657a8f|#6b7280|#888|#94a3b8|#ddd)$/.test(color))return null;
  if(!m.listens?.('click')&&!m.getTooltip?.()&&!m.getPopup?.()&&opt.interactive!==false)return null;
 }
 if(isMarker&&!d&&!mode&&!gps&&!/vehicle|train|bus|tram|metro|ferry|vlak|moving|coach/i.test(cls))return null;
 if(isCircle&&radius<=3&&!d&&!gps&&!mode)return null;
 if(!gps&&!mode&&/stanice|zastávka|station|stop|terminal/i.test(tip)&&!d)return null;
 const route=m.worldRadarRecord?{from:plain(d.from),to:plain(d.to),dep:plain(d.dep),arr:plain(d.arr),depZone:plain(d.depZone),arrZone:plain(d.arrZone),gpsTs:Number.isFinite(d.gpsTs)?d.gpsTs:null}:{};
 return {title:title||tip,mode:mode||'other',operator,booking,gps,delay,speed,platform,positionKind,...route,color:/^#[0-9a-f]{6}$/.test(color)?color:''};
}
function queueSend(){if(worldPaused||sendTimer)return;sendTimer=setTimeout(()=>{sendTimer=null;if(!worldPaused)send()},Math.max(150,4000-(Date.now()-lastSent)))}
function send(){
 if(worldPaused||!map||!map._loaded)return;
 lastSent=Date.now();let rows=[],bookings=[],next=new Map();
 map.eachLayer(m=>{
  if(rows.length>=6500&&bookings.length>=1000)return;
  const p=points(m);
  if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lng)||Math.abs(p.lat)>90||Math.abs(p.lng)>180)return;
  if(m.options?.pane==='publicBookingPins'&&Array.isArray(m.record)&&m.record.length){
   if(bookings.length>=1000)return;const k='booking:'+String(Lref.stamp(m));next.set(k,m);bookings.push({k,lat:p.lat,lng:p.lng,count:m.record.length});return;
  }
  if(rows.length>=6500)return;
  let info;try{info=classify(m)}catch{return}if(!info)return;
  const key=m.worldRadarKey;const k=key!=null?'record:'+String(key):String(Lref.stamp(m));next.set(k,m);rows.push({k,lat:p.lat,lng:p.lng,...info});
 });
 previousMarks=marks;marks=next;
 const status=document.querySelector('#status,#detailstatus,.status,[role=status]')?.textContent?.trim().slice(0,240)||'';
 post('snapshot',{rows,bookings,status,seq:++seq,at:Date.now()});
}
function applyView(){
 if(!map||!map._loaded||!frameView)return;
 try{map.invalidateSize({pan:false});if(frameView.zoom>=5)map.setView(frameView.center,Math.min(15,Math.max(5,frameView.zoom)),{animate:false});else if(nativeView)map.setView(nativeView.center,nativeView.zoom,{animate:false});queueSend()}catch{}
}
function detail(m){
 if(!map)return;
 let layer=marks.get(m.k)||previousMarks.get(m.k);
 if(!layer&&/^(booking:|record:)/.test(String(m.k)))return;
 if(!layer){
  let nearest=Infinity;for(let x of marks.values()){let p=points(x);if(!p)continue;let d=Math.hypot(p.lat-m.lat,p.lng-m.lng);if(d<nearest&&d<.025){nearest=d;layer=x}}
 }
 if(!layer)return;
 const q=++detailSeq,p=points(layer);
 if(typeof layer._worldDetailData==='function'){
  Promise.resolve().then(()=>layer._worldDetailData()).then(data=>{if(q!==detailSeq||!data)return;post('detail',{request:m.request,text:String(data.text||'').slice(0,3500),stopRows:(Array.isArray(data.stopRows)?data.stopRows:[]).slice(0,600),links:Array.isArray(data.links)?data.links.slice(0,12):[]})}).catch(()=>{if(q===detailSeq)post('detail',{request:m.request,text:'Jízdní řád se nepodařilo načíst. Zkuste značku otevřít znovu.',links:[]})});return;
 }
 try{map.closePopup();const e={latlng:p,layerPoint:map.latLngToLayerPoint(p),containerPoint:map.latLngToContainerPoint(p),originalEvent:{stopPropagation(){},preventDefault(){}}};
  if(typeof layer._worldDetail==='function')layer._worldDetail();else if(layer.options?.interactive===false)map.fire('click',e);else{layer.fire('click',e);if(layer.getPopup?.())layer.openPopup?.()}
 }catch{}
 const reply=()=>{if(q!==detailSeq)return;let node=document.querySelector('.leaflet-popup-content');
  if(!node)node=[...document.querySelectorAll('#detail,#panel,#info,#details,#trip-detail,.detail-panel,.vehicle-detail')].find(x=>!x.hidden&&getComputedStyle(x).display!=='none'&&x.getBoundingClientRect().height>0&&x.innerText?.trim().length>12);
  if(!node)return;let text=(node.innerText||node.textContent||'').trim().slice(0,12000);if(/načítám (zastávky|jízdní řád|odjezdy)/i.test(text)&&!node.querySelector('.stops,table'))return;
  let links=[...node.querySelectorAll('a[href]')].flatMap(a=>{try{let u=new URL(a.href);return u.protocol==='https:'&&a.textContent.trim()?[{label:a.textContent.trim().slice(0,100),url:u.href}]:[]}catch{return []}}).slice(0,12);
  if(text)post('detail',{request:m.request,text,links});
 };setTimeout(reply,350);setTimeout(reply,1500);setTimeout(reply,3400);
}
window.addEventListener('message',e=>{
 if(e.source!==parent||e.origin!==location.origin||e.data?.tag!==tag||e.data.id!==id)return;
 if(e.data.type==='view'){frameView=e.data;applyView()}else if(e.data.type==='pause'){worldPaused=!!e.data.paused;if(!worldPaused)queueSend()}else if(e.data.type==='detailRequest')detail(e.data);
});
setInterval(queueSend,4000);
setTimeout(()=>{if(!map&&window.L?.Map)captureLeaflet(window.L);if(!map)post('waiting',{status:'Čekám na kompatibilní mapu zdroje'})},12000);
})();

/* Regional source documents are not independent public radars. */
(function protectInternalWorldSource(){
  if(typeof window==='undefined'||window!==window.top)return;
  if(!/\/world-source(?:-[^/]+)?\.html$/.test(location.pathname))return;
  // Development and scripted source verification are intentional maintenance uses.
  if(location.hostname==='127.0.0.1'||location.hostname==='localhost'||window.name==='matej-world-audit')return;
  location.replace('/matej/');
})();
