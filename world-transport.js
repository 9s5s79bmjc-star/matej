
'use strict';
const catalog = [["Česko a Praha","world-source-radar-cesko-praha-jedna-mapa.html",48.4,12,51.2,19,1],["České kraje","world-source-cesko-regionalni-radar.html",48.4,12,51.2,19,4],["Slovensko","world-source-slovensko-radar.html",47.6,16.6,49.7,22.7],["Německo","world-source-nemecko-radar.html",47,5.5,55.2,15.2],["Rakousko a Vídeň","world-source-viden-radar.html",46.3,9.5,49.1,17.2],["Švýcarsko","world-source-svycarsko-radar.html",45.7,5.8,48,10.6],["Lichtenštejnsko","presun-2027/world-source-lichtenstejnsko.html",47,9.4,47.4,9.8],["Francie","nove-radary/fr/world-source.html",41,-5.3,51.4,10],["Belgie","nove-radary/be/world-source.html",49.4,2.4,51.7,6.6],["Nizozemsko","world-source-nizozemsko-novy-radar.html",50.7,3.2,53.8,7.3],["Dánsko","nove-radary/dk/world-source.html",54.4,7.8,58,15.5],["Polsko a Ukrajina","world-source-polsko-ukrajina-radar.html",44,14,55.2,40.5],["Gdańsk","radary-2027/gdansk/world-source.html",54.1,18,54.8,19.1,1],["Pobaltí","world-source-pobalti-radar.html",53.8,20.8,59.8,28.5],["Riga","radary-2027/riga/world-source.html",56.7,23.5,57.4,24.6],["Bělorusko","world-source-belorusko-radar.html",51.1,23,56.2,32.9],["Rusko","nove-radary/ru/world-source.html",41,27,81,180],["Norsko","world-source-norsko-radar.html",57.5,4,71.5,32],["Špicberky","world-source-norsko-radar.html?view=svalbard",76,10,81,33],["Švédsko a Stockholm","world-source-stockholm-radar.html",55,11,69.2,24.5],["Finsko","world-source-finsko-radar.html",59.5,19,70.2,32],["Velká Británie","world-source-britanie-coach-radar.html?full=1",49.8,-8.8,60.9,2,1],["Londýn","world-source-london-radar.html",51.1,-0.8,51.9,0.5],["Irsko","world-source-dublin-radar.html",51.3,-10.7,55.5,-5.3],["Itálie","world-source-italie-radar.html",35.4,6.5,47.3,18.8],["Milán","world-source-milan-radar.html",45,8.2,46,10],["Pisa","world-source-pisa-radar.html",43.3,10,44.1,11.3],["Bologna","world-source-bologna-radar.html",44,10.7,45,12.1],["Řím","world-source-rim-mhd-radar.html",41.5,12,42.2,13],["Monako","world-source-monaco-radar.html",43.55,7,44,7.8],["Andorra","world-source-andorra-radar.html",42,0.5,43,2.9],["Španělsko","world-source-spanelsko-radar.html",27.5,-18.5,44,4.7],["Toledo","world-source-toledo-radar.html",39.5,-4.5,40.1,-3.6],["Portugalsko","presun-2027/bg-ro-pt/world-source-portugalsko.html",36.8,-9.6,42.3,-6.1],["Maďarsko","nove-radary/hu/world-source.html",45.7,16,48.7,23],["Slovinsko","world-source-slovinsko-radar.html",45.3,13.2,46.9,16.8],["Chorvatsko","world-source-chorvatsko-radar.html",42.3,13.4,46.7,19.5],["Bosna a Hercegovina","world-source-bosna-radar.html",42.4,15.5,45.4,19.7],["Sarajevo","world-source-sarajevo-radar.html",43.6,18,44.2,18.9],["Rumunsko","world-source-rumunsko-radar.html",43.5,20,48.4,30],["Bulharsko","presun-2027/bg-ro-pt/world-source-bulharsko.html",41.1,22.2,44.4,28.7],["Řecko","radary-2027/recko/world-source.html",34.7,19.3,42.2,28.5],["Severní Makedonie","nove-radary/mk/world-source.html",40.8,20.3,42.5,23.1],["Albánie","nove-radary/al/world-source.html",39.5,19,42.7,21.2],["Kosovo","nove-radary/xk/world-source.html",41.8,20,43.3,21.9],["Turecko","world-source-turecko-radar.html",35.8,25.5,42.3,45],["Kypr","presun-2027/world-source-kypr.html",34.3,32,35.8,34.8],["Maroko","world-source-maroko-radar.html",27,-13.5,36,-0.9],["Alžírsko","nove-radary/dz/world-source.html",18.8,-9,37.3,12],["Tunisko","world-source-tunisko-radar.html",30,7.3,37.6,12],["Egypt","world-source-egypt-radar.html",21.7,24.5,31.8,36.9],["Ghana","world-source-ghana-radar.html",4.6,-3.3,11.3,1.3],["Keňa","world-source-kena-radar.html",-4.9,33.8,5.5,42.2],["Etiopie","world-source-etiopie-radar.html",3.1,32.5,15,48],["Jihoafrická republika","world-source-jihoafricka-republika-radar.html",-35,16,-22,33],["Gruzie","nove-radary/ge/world-source.html",41,39.8,43.8,46.9],["Arménie","nove-radary/am/world-source.html",38.7,43.4,41.4,46.8],["Ázerbájdžán","nove-radary/az/world-source.html",38.2,44.6,42,51],["Izrael","nove-radary/il/world-source.html",29.2,34,33.5,36],["Jordánsko","nove-radary/jo/world-source.html",29,34.8,33.6,39.5],["Saúdská Arábie","world-source-saudska-arabie-radar.html",16,34.4,32.3,56],["Kuvajt","radary-2027/kuvajt/world-source.html",28.4,46.4,30.2,49],["Katar","nove-radary/qa/world-source.html",24.3,50.5,26.3,52],["SAE","nove-radary/ae/world-source.html",22.5,51.4,26.3,56.5],["Omán","nove-radary/om/world-source.html",16.5,51.6,26.5,60],["Kazachstán","nove-radary/kz/world-source.html",40,46,55.5,88],["Indie","presun-2027/indie/world-source.html",6.5,68,35.8,98],["Srí Lanka","presun-2027/sri-lanka/world-source.html",5.5,79,10.2,82],["Čína","nove-radary/cn/world-source.html",18,73,54,135],["Japonsko","world-source-japonsko-radar.html",24,123,46.5,146,1],["Jižní Korea","nove-radary/kr/world-source.html",32.8,124.5,39,132],["Tchaj-wan","nove-radary/tw/world-source.html",21.7,118,25.5,122.4],["Vietnam","world-source-vietnam-radar.html",8,102,24,110],["Laos","world-source-laos-radar.html",13.8,100,23,108],["Kambodža","world-source-cambodia-radar.html",9.5,102,15,108],["Thajsko","world-source-thajsko-radar.html",5.5,97,21,106],["Malajsie","nove-radary/my/world-source.html",0.7,99,7.6,120],["Indonésie","nove-radary/id/world-source.html",-11,94,6,141,1],["Filipíny","nove-radary/ph/world-source.html",4.5,116,21.5,127],["Austrálie","australie/world-source.html",-44,112,-10,154,1],["Austrálie GPS","australie-live/world-source.html",-44,112,-10,154,3],["Nový Zéland","novy-zeland/world-source.html",-48,165,-33,179],["Kanada","kanada-radar/world-source.html",41,-141,83,-52],["USA","world-source-usa-radar.html",18,-170,72,-65,1],["Mexiko","nove-radary/mx/world-source.html",14,-118,33,-86],["Kuba","nove-radary/cu/world-source.html",19.6,-85.5,23.5,-73.8],["Kolumbie","world-source-kolumbie-radar.html",-4.5,-79,13,-66],["Peru","world-source-peru-radar.html",-19,-82,0.2,-68],["Bolívie","nove-radary/bo/world-source.html",-23,-70,-9.5,-57],["Brazílie","world-source-brazilie-novy-radar.html",-34,-74,5.5,-34],["Chile","world-source-chile-radar.html",-56,-76,-17,-66],["Paraguay","world-source-paraguay-radar.html",-28,-63,-19,-54],["Uruguay","world-source-uruguay-radar.html",-35.2,-59,-30,-53],["Argentina","nove-radary/ar/world-source.html",-56,-74,-21,-53],["RegioJet a FlixBus","world-source-regiojet-flixbus-cz-radar.html",40,-7,61,34,5],["Mezinárodní autobusy","coach-world-radar/world-source.html",35,-11,63,41,5],["Noční vlaky a busy","coach-world-radar/world-source.html?night=1",35,-11,63,41,6],["RegioJet","world-source-regiojet-radar.html",42,8,56,25,5],["National Express","world-source-national-express-radar-live.html",49.7,-8.5,59,2,5]].map((r,i)=>({id:'s'+i,name:r[0],path:r[1],s:r[2],w:r[3],n:r[4],e:r[5],priority:r[6]||2}));
const globalFlix={id:'flixbus-global',name:'FlixBus – svět',path:'flixbus/index.html?v=world-20270102-3',s:-85,w:-180,n:85,e:180,global:true};
const $=id=>document.getElementById(id);
const compactScreen=()=>innerWidth<700;
let gesturing=false,settleTimer=null,lastRender=0,bookingRenderKey='',bookingRenderCount=0;
const tag='matej-world-v1';
const colors={rail:'#c52d4c',bus:'#1e73c4',tram:'#a05ac9',metro:'#e28b21',ferry:'#058f83',other:'#66788a'};
const labels={rail:'Vlak',bus:'Autobus',tram:'Tramvaj',metro:'Metro',ferry:'Loď / trajekt',other:'Doprava – typ neurčen'};
const map=L.map('map',{preferCanvas:true,zoomControl:false,zoomSnap:.25,zoomDelta:.75,minZoom:.25,maxZoom:18,worldCopyJump:false,attributionControl:true,maxBounds:[[-85,-180],[85,180]],maxBoundsViscosity:.7});
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,noWrap:true,attribution:'© OpenStreetMap contributors'}).addTo(map);
map.fitBounds([[-58,-170],[74,175]],{padding:[6,6]});
const plotted=L.layerGroup().addTo(map),bookingLayer=L.layerGroup().addTo(map),bookingDrawn=new Map(),canvas=L.canvas({padding:.15,tolerance:7});
map.createPane('worldReservations');map.getPane('worldReservations').style.zIndex=450;
const bookingRenderer=L.canvas({pane:'worldReservations',padding:.15,tolerance:6});
const bookingCacheRoot='https://raw.githubusercontent.com/9s5s79bmjc-star/matej/world-booking-cache-v1/';
let bookingIndex=null,bookingIndexBusy=false,bookingIndexStatus='načítám';
const bookingDetails=new Map();
let movingBookingIndex=null,movingBookingBusy=false;
async function loadMovingBookings(){
 if(movingBookingBusy)return;movingBookingBusy=true;
 try{
  const res=await fetch(bookingCacheRoot+'moving.json',{cache:'no-cache',signal:AbortSignal.timeout(12000)});if(!res.ok)throw Error('HTTP '+res.status);
  const d=await res.json();if(d.version!==1||!Number.isFinite(d.generated)||!Number.isFinite(d.through)||!Array.isArray(d.rows))throw Error('Formát');
  movingBookingIndex=d;
 }catch{}finally{movingBookingBusy=false;scheduleDraw()}
}
function bookingTripRows(now,b){
 const cache=movingBookingIndex,t=now/1000;
 if(!cache||cache.generated>t+60||cache.through<=t||t-cache.generated>8*3600)return [];
 const rows=[];
 for(const x of cache.rows){
  if(typeof x.id!=='string'||!Number.isFinite(x.start)||!Number.isFinite(x.end)||x.start>=x.end||t<x.start||t>=x.end||!Array.isArray(x.a)||!Array.isArray(x.b)||![...x.a,...x.b].every(Number.isFinite)||Math.abs(x.a[0])>90||Math.abs(x.b[0])>90||Math.abs(x.a[1])>180||Math.abs(x.b[1])>180)continue;
  let A=x.a,B=x.b,start=x.start,end=x.end;
  if(Array.isArray(x.stops)&&x.stops.length>=2){
   for(let j=0;j<x.stops.length-1;j++){
    const a=x.stops[j],q=x.stops[j+1];
    if(!Array.isArray(a)||!Array.isArray(q)||a.length<4||q.length<4||!a.every(Number.isFinite)||!q.every(Number.isFinite))continue;
    if(t>=a[2]&&t<=a[3]){A=a.slice(0,2);B=A;start=t;end=t+1;break}
    if(t>=a[3]&&t<q[2]){A=a.slice(0,2);B=q.slice(0,2);start=a[3];end=q[2];break}
   }
  }
  const f=Math.max(0,Math.min(1,(t-start)/Math.max(1,end-start))),dx=((B[1]-A[1]+540)%360)-180,lat=A[0]+(B[0]-A[0])*f,lng=((A[1]+dx*f+540)%360)-180;
  if(!visible({lat,lng},b))continue;
  rows.push({key:'booking-trip:'+x.id,lat,lng,mode:colors[x.mode]?x.mode:'other',gps:false,estimated:true,bookingEstimate:true,title:[x.operator,x.number].filter(Boolean).join(' · '),source:x.network==='national-express'?'National Express – JŘ':x.network==='australian-rail'?'Austrálie – dálkové vlaky':'Datovaný rozpis / rezervace',operator:x.operator,from:x.from,to:x.to,dep:x.start*1000,arr:x.end*1000,depZone:x.tz,arrZone:x.arrivalTz,bookingData:x});
 }
 return rows;
}
function bookingNorm(x){return txt(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'')}
function bookingOperator(x){const n=bookingNorm(x);return /^chitpasong(?:bus|cps|nyortninyom)?$/.test(n)?'chitpasong':n}
function bookingMatchIndex(existing){
 const by=new Map(),unlabeled=[];
 for(const x of existing){
  if(x.overview||x.bookingEstimate)continue;
  const n=bookingOperator(x.operator||x.schedule?.operator),item={lat:x.lat,lng:x.lng,dep:Number(x.dep),from:bookingNorm(x.from||x.schedule?.stops?.[0]?.[0]),to:bookingNorm(x.to||x.schedule?.stops?.at(-1)?.[0]),title:n?'':bookingNorm(x.title)};
  if(n){if(!by.has(n))by.set(n,[]);by.get(n).push(item)}else if(item.title)unlabeled.push(item);
 }
 return {by,unlabeled};
}
function bookingAlreadyShown(r,index){
 const op=bookingOperator(r.operator);if(!op)return false;
 const a=bookingNorm(r.from),b=bookingNorm(r.to),candidates=(index.by.get(op)||[]).concat(op.length>4?index.unlabeled.filter(x=>x.title.includes(op)):[]);
 return candidates.some(x=>{
  const from=x.from,to=x.to;
  const matchRoute=from&&to&&a&&b&&(from===a||from.includes(a)||a.includes(from))&&(to===b||to.includes(b)||b.includes(to));
  const closeTime=x.dep>0&&Math.abs(x.dep-r.dep)<5*60000;
  const closePos=Math.hypot((x.lat-r.lat)*111,(x.lng-r.lng)*111*Math.cos(r.lat*Math.PI/180))<15;
  return !!(closeTime&&(matchRoute||closePos)||matchRoute&&closePos);
 });
}
async function loadBookingIndex(){
 if(bookingIndexBusy)return;bookingIndexBusy=true;
 try{const r=await fetch(bookingCacheRoot+'index.json',{cache:'no-cache',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(d.version!==1||!Array.isArray(d.places)||!Number.isFinite(d.generated))throw Error('Formát');
  if(bookingIndex?.generated!==d.generated)bookingDetails.clear();
  bookingIndex=d;bookingIndexStatus='načteny';
 }catch{bookingIndexStatus='čeká na zdroj'}finally{bookingIndexBusy=false;scheduleDraw()}
}
async function bookingDetail(key){
 if(!/^[0123456789bcdefghjkmnpqrstuvwxyz]{4,5}$/.test(key))throw Error('Místo');
 if(bookingDetails.has(key))return bookingDetails.get(key);
 const promise=fetch(bookingCacheRoot+'places/'+key+'.json',{cache:'no-cache',signal:AbortSignal.timeout(12000)}).then(async r=>{if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(d.version!==1||d.id!==key||!Array.isArray(d.rows))throw Error('Formát');return d.rows});
 bookingDetails.set(key,promise);try{return await promise}catch(e){bookingDetails.delete(key);throw e}
}
function bookingLocalDay(zone){try{return new Intl.DateTimeFormat('sv-SE',{timeZone:zone||'UTC',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}catch{return new Date().toISOString().slice(0,10)}}
function bookingDates(r){return (r.dates||[]).filter(d=>typeof d==='string'&&d>=bookingLocalDay(r.tz))}
function dateCz(d){return /^\d{4}-\d{2}-\d{2}$/.test(d)?d.slice(8)+'. '+d.slice(5,7)+'. '+d.slice(0,4):d}
function sourceHost(url){try{return new URL(url).hostname.replace(/^www\./,'')}catch{return 'prodejce'}}
function bookingCard(r){
 const dates=bookingDates(r),url=safeURL(r.url);if(!url||(!r.search&&!dates.length))return '';
 const dest=[r.origin,r.destination].filter(Boolean).join(' → ')||r.label||'Vyhledat spoj';
 const type=r.kind==='train'||r.kind==='rail'?'Vlak':r.kind==='ferry'?'Loď':r.kind==='bus'?'Autobus':'Spoj';
 const caption=[type,r.operator,r.number].filter(Boolean).join(' · ');
 const times=[r.dep,r.arr].filter(Boolean).join(' → ')+(r.arrivalDay?' ('+(r.arrivalDay>0?'+':'')+r.arrivalDay+' d.)':'');
 const note=r.search?'Trasa k vyhledání · žádný konkrétní odjezd nepotvrzen.':r.evidence==='gtfs-schedule'?(r.stopRole==='intermediate'?'Datovaný čas na mezilehlé zastávce · nástup a rezervaci dopravce nepotvrdil.':'Datovaný jízdní řád dopravce · dostupnost rezervace a volná místa nejsou ověřeny.'):r.evidence==='published-recurring'?'Zveřejněný pravidelný rozpis · datum a dostupnost ověřte.':'Datovaný odjezd ze zdroje · místo není potvrzené.';
 const dateList=dates.slice(0,5).map(dateCz).join(', ');
 const more=dates.length>5?'<details><summary>Dalších '+(dates.length-5)+' termínů</summary>'+esc(dates.slice(5).map(dateCz).join(', '))+'</details>':'';
 let price='';if(typeof r.price==='number'&&Number.isFinite(r.price)&&typeof r.currency==='string')price='<div>Uvedená cena: '+esc(r.price)+' '+esc(r.currency)+'</div>';
 return '<div class="booking-card"><strong>'+esc(dest)+'</strong><div class="muted">'+esc(caption)+(r.nightService?' · noční spoj':'')+'</div>'+(times?'<div class="booking-times">'+esc(times)+' · místní čas</div>':'')+(dateList?'<div>'+esc(dateList)+'</div>':'')+more+price+'<div class="muted">'+esc(note)+'</div><a class="reservation-link" target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+(r.search?'Vyhledat odjezdy':r.evidence==='gtfs-schedule'?'Informace dopravce':'Ověřit rezervaci')+' · '+esc(sourceHost(url))+'</a></div>';
}
async function openBookingPlace(r){
 const req=++serial;
 L.popup({maxWidth:350,maxHeight:410,autoPan:true}).setLatLng([r.lat,r.lng]).setContent('<div class="trip-title">Odjezdy a rezervace</div><div class="mode-note">Pevné místo odjezdu · nikoli vozidlo. Zobrazené termíny nejsou potvrzením volných míst.</div><div id="booking-details-'+req+'" class="remote muted">Načítám odjezdy…</div>').openOn(map);
 try{
  const records=(await Promise.all(r.keys.map(bookingDetail))).flat();
  const valid=records.filter(x=>x.search||bookingDates(x).length).sort((a,b)=>Number(!!a.search)-Number(!!b.search)||(bookingDates(a)[0]||'').localeCompare(bookingDates(b)[0]||'')||txt(a.dep).localeCompare(txt(b.dep)));
  const node=$('booking-details-'+req);if(!node)return;
  node.className='booking-results';node.innerHTML='<div class="muted">Dostupné záznamy: '+valid.length+' · dostupnost rezervace není potvrzena.</div>';
  if(!valid.length)node.insertAdjacentHTML('beforeend','<p>Žádný další datovaný odjezd ani vyhledávací odkaz.</p>');
  function appendPage(container,start){
   const end=Math.min(start+35,valid.length);
   container.insertAdjacentHTML('beforeend',valid.slice(start,end).map(bookingCard).join(''));
   if(end<valid.length){
    const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Další odjezdy ('+(valid.length-end)+')';details.append(summary);container.append(details);
    details.addEventListener('toggle',()=>{if(details.open&&!details.dataset.loaded){details.dataset.loaded='1';appendPage(details,end);map._popup?.update()}})
   }
  }
  appendPage(node,0);map._popup?.update();
 }catch{const node=$('booking-details-'+req);if(node)node.textContent='Přehled se nepodařilo načíst. Zkuste značku otevřít znovu.'}
}

const sourceFrames=new Map(),drawn=new Map(),direct=new Map(),publishedRows=[];
const directFiles=[
 ['brazilie','Brazílie','America/Sao_Paulo'],['chile','Chile','America/Santiago'],['egypt','Egypt','Africa/Cairo'],['jar','Jihoafrická republika','Africa/Johannesburg'],['kena','Keňa','Africa/Nairobi'],['kolumbie','Kolumbie','America/Bogota'],['maroko','Maroko','Africa/Casablanca'],['paraguay','Paraguay','America/Asuncion'],['peru','Peru','America/Lima'],['uruguay','Uruguay','America/Montevideo'],['north-africa-extra-egypt','Egypt – doplněk','Africa/Cairo']
];
const txt=v=>String(v??'');
const esc=v=>txt(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function safeURL(s){try{let u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u.href:''}catch{return ''}}

// Reservation portals: source link first; operator match or clearly marked regional alternatives.
const bookingRegions={"Česko a Praha":["CZ"],"České kraje":["CZ"],"Slovensko":["SK"],"Německo":["DE"],"Rakousko a Vídeň":["AT"],"Švýcarsko":["CH"],"Lichtenštejnsko":["LI"],"Francie":["FR"],"Belgie":["BE"],"Nizozemsko":["NL"],"Dánsko":["DK"],"Polsko a Ukrajina":["PL","UA"],"Gdańsk":["PL"],"Pobaltí":["EE","LV","LT"],"Riga":["LV"],"Bělorusko":["BY"],"Rusko":["RU"],"Norsko":["NO"],"Špicberky":["SJ"],"Švédsko a Stockholm":["SE"],"Finsko":["FI"],"Velká Británie":["GB"],"Londýn":["GB"],"Irsko":["IE"],"Itálie":["IT"],"Milán":["IT"],"Pisa":["IT"],"Bologna":["IT"],"Řím":["IT"],"Monako":["MC"],"Andorra":["AD"],"Španělsko":["ES"],"Toledo":["ES"],"Portugalsko":["PT"],"Maďarsko":["HU"],"Slovinsko":["SI"],"Chorvatsko":["HR"],"Bosna a Hercegovina":["BA"],"Sarajevo":["BA"],"Rumunsko":["RO"],"Bulharsko":["BG"],"Řecko":["GR"],"Severní Makedonie":["MK"],"Albánie":["AL"],"Kosovo":["XK"],"Turecko":["TR"],"Kypr":["CY"],"Maroko":["MA"],"Alžírsko":["DZ"],"Tunisko":["TN"],"Egypt":["EG"],"Ghana":["GH"],"Keňa":["KE"],"Etiopie":["ET"],"Jihoafrická republika":["ZA"],"Gruzie":["GE"],"Arménie":["AM"],"Ázerbájdžán":["AZ"],"Izrael":["IL"],"Jordánsko":["JO"],"Saúdská Arábie":["SA"],"Kuvajt":["KW"],"Katar":["QA"],"SAE":["AE"],"Omán":["OM"],"Kazachstán":["KZ"],"Indie":["IN"],"Srí Lanka":["LK"],"Čína":["CN"],"Japonsko":["JP"],"Jižní Korea":["KR"],"Tchaj-wan":["TW"],"Vietnam":["VN"],"Laos":["LA"],"Kambodža":["KH"],"Thajsko":["TH"],"Malajsie":["MY"],"Indonésie":["ID"],"Filipíny":["PH"],"Austrálie":["AU"],"Austrálie GPS":["AU"],"Nový Zéland":["NZ"],"Kanada":["CA"],"USA":["US"],"Mexiko":["MX"],"Kuba":["CU"],"Kolumbie":["CO"],"Peru":["PE"],"Bolívie":["BO"],"Brazílie":["BR"],"Chile":["CL"],"Paraguay":["PY"],"Uruguay":["UY"],"Argentina":["AR"],"RegioJet a FlixBus":["INT"],"Mezinárodní autobusy":["INT"],"Noční vlaky a busy":["INT"],"RegioJet":["INT"],"National Express":["GB"],"FlixBus – svět":["INT"]};
const bookingProviders={"CZ":[["rail","České dráhy","https://www.cd.cz/","ceske drahy|cd|čd"],["rail","RegioJet","https://regiojet.cz/","regiojet"],["bus","RegioJet","https://regiojet.cz/","regiojet"],["rail","Leo Express","https://www.leoexpress.com/","leo express"],["bus","FlixBus","https://www.flixbus.cz/","flixbus"],["local","PID – jízdenky","https://pid.cz/"],["local","PMDP – jízdenky","https://www.pmdp.cz/"]],"SK":[["rail","ZSSK","https://www.zssk.sk/","zssk"],["bus","Slovak Lines","https://www.slovaklines.sk/","slovak lines"]],"DE":[["rail","Deutsche Bahn","https://www.bahn.de/","deutsche bahn|db"],["rail","FlixTrain","https://www.flixtrain.de/","flixtrain"],["bus","FlixBus","https://www.flixbus.com/","flixbus"]],"AT":[["rail","ÖBB","https://www.oebb.at/","obb|oebb"],["rail","WESTbahn","https://westbahn.at/","westbahn"],["rail","Nightjet – noční vlaky","https://www.nightjet.com/","nightjet"],["local","Wiener Linien","https://www.wienerlinien.at/"]],"CH":[["rail","SBB","https://www.sbb.ch/","sbb|cff|ffs"],["bus","PostAuto","https://www.postauto.ch/","postauto"]],"LI":[["local","LIEmobil – jízdenky a jízdní řády","https://liemobil.li/en/timetable/","liemobil"]],"FR":[["rail","SNCF Connect","https://www.sncf-connect.com/","sncf|tgv|ouigo"],["bus","BlaBlaCar Bus","https://www.blablacar.com/","blablacar"],["bus","FlixBus","https://www.flixbus.com/","flixbus"]],"BE":[["rail","SNCB / NMBS","https://www.belgiantrain.be/","sncb|nmbs"],["local","De Lijn","https://www.delijn.be/"],["local","STIB / MIVB","https://www.stib-mivb.be/"]],"NL":[["rail","NS","https://www.ns.nl/","ns"],["rail","NS International","https://www.nsinternational.com/","ns international"],["local","9292 – plánování","https://9292.nl/"]],"DK":[["rail","DSB","https://www.dsb.dk/","dsb"],["local","Rejseplanen – plánování","https://www.rejseplanen.dk/"]],"PL":[["rail","PKP Intercity","https://www.intercity.pl/","pkp|intercity"],["rail","POLREGIO","https://polregio.pl/","polregio"],["bus","FlixBus","https://www.flixbus.com/","flixbus"]],"UA":[["rail","Ukrzaliznytsia","https://booking.uz.gov.ua/en","ukrzaliznytsia|ukrainian railways"],["bus","INFOBUS","https://infobus.eu/"]],"EE":[["rail","Elron","https://elron.ee/","elron"],["bus","Lux Express","https://luxexpress.eu/","lux express"]],"LV":[["rail","Vivi","https://www.vivi.lv/","vivi"],["bus","Lux Express","https://luxexpress.eu/","lux express"]],"LT":[["rail","LTG Link","https://ltglink.lt/","ltg"],["bus","Lux Express","https://luxexpress.eu/","lux express"]],"BY":[["rail","Běloruské železnice","https://pass.rw.by/","belarusian railway"]],"RU":[["rail","RŽD – přístup může být omezený","https://ticket.rzd.ru/","rzd|russian railways|ržd"]],"NO":[["rail","Vy","https://www.vy.no/en/buy-tickets/train-and-bus-tickets","vy"],["bus","Vy","https://www.vy.no/en/buy-tickets/train-and-bus-tickets","vy"],["local","Entur – plánování","https://entur.no/"]],"SJ":[["bus","Visit Svalbard – doprava","https://en.visitsvalbard.com/"]],"SE":[["rail","SJ","https://www.sj.se/","sj"],["local","SL Stockholm","https://sl.se/","sl"],["bus","Vy","https://www.vy.se/","vy"]],"FI":[["rail","VR","https://www.vr.fi/","vr"],["bus","Matkahuolto","https://www.matkahuolto.fi/"]],"GB":[["rail","National Rail – vyhledat vlak","https://www.nationalrail.co.uk/"],["bus","National Express","https://www.nationalexpress.com/","national express"],["bus","FlixBus","https://www.flixbus.com/","flixbus"],["local","TfL – jízdenky","https://tfl.gov.uk/"]],"IE":[["rail","Irish Rail","https://www.irishrail.ie/","irish rail"],["bus","Bus Éireann","https://www.buseireann.ie/","bus eireann"],["bus","Dublin Express","https://www.dublinexpress.ie/","dublin express"]],"IT":[["rail","Trenitalia","https://www.trenitalia.com/","trenitalia|frecciarossa|intercity notte"],["rail","Italo","https://www.italotreno.com/","italo"],["bus","FlixBus","https://www.flixbus.com/","flixbus"],["ferry","Caronte & Tourist","https://www.carontetourist.it/","caronte"]],"MC":[["local","Compagnie des Autobus de Monaco","https://www.cam.mc/"]],"AD":[["bus","Andbus","https://www.andbus.net/","andbus"]],"ES":[["rail","Renfe","https://www.renfe.com/","renfe|ave|avlo"],["rail","OUIGO España","https://www.ouigo.com/es/","ouigo"],["rail","iryo","https://iryo.eu/","iryo"],["bus","ALSA","https://www.alsa.es/","alsa"]],"PT":[["rail","CP","https://www.cp.pt/","comboios|cp"],["bus","Rede Expressos","https://rede-expressos.pt/","rede expressos"]],"HU":[["rail","MÁV","https://www.mavcsoport.hu/","mav"],["bus","MÁV / Volán","https://www.mavcsoport.hu/","volan"]],"SI":[["rail","Slovinské železnice","https://potniski.sz.si/","slovenske zeleznice|sz"],["bus","Arriva Slovenija","https://arriva.si/","arriva"]],"HR":[["rail","HŽPP","https://www.hzpp.hr/","hzpp|hz putnicki"],["bus","Arriva Croatia","https://www.arriva.com.hr/","arriva"],["ferry","Jadrolinija","https://www.jadrolinija.hr/","jadrolinija"]],"BA":[["rail","ŽFBH – vlaky a jízdenky","https://www.zfbh.ba/","zfbh"],["bus","Centrotrans","https://centrotrans.com/","centrotrans"]],"RO":[["rail","CFR Călători","https://www.cfrcalatori.ro/","cfr"],["bus","Autogari – vyhledat autobus","https://www.autogari.ro/"]],"BG":[["rail","BDŽ","https://www.bdz.bg/","bdz"],["bus","Union Ivkoni","https://union-ivkoni.com/","union ivkoni"]],"GR":[["rail","Hellenic Train","https://www.hellenictrain.gr/","hellenic train"],["ferry","Ferryhopper – vyhledat trajekt","https://www.ferryhopper.com/"]],"MK":[["rail","MŽ Transport – informace","https://mzt.mk/"],["bus","GetByBus – vyhledat autobus","https://getbybus.com/"]],"AL":[["bus","Gjirafa Travel – vyhledat autobus","https://travel.gjirafa.com/"]],"XK":[["rail","Trainkos – informace","https://trainkos.com/"],["bus","Gjirafa Travel – vyhledat autobus","https://travel.gjirafa.com/"]],"TR":[["rail","TCDD Taşımacılık","https://www.tcddtasimacilik.gov.tr/","tcdd"],["bus","Obilet – vyhledat autobus","https://www.obilet.com/"]],"CY":[["bus","Intercity Buses – jízdní řády a jízdenky","https://intercity-buses.com/en/routes/","intercity buses"]],"MA":[["rail","ONCF Voyages","https://www.oncf-voyages.ma/","oncf"],["bus","CTM","https://ctm.ma/","ctm"],["bus","Supratours","https://www.supratours.ma/","supratours"]],"DZ":[["rail","SNTF","https://www.sntf.dz/","sntf"],["bus","SOGRAL – autobusová nádraží","https://www.sogral.dz/"]],"TN":[["rail","SNCFT","https://www.sncft.com.tn/voyageurs/reservation/","sncft"],["bus","SNTRI","https://sntri.com.tn/","sntri"]],"EG":[["rail","ENR – podmínky ověřte u dopravce","https://obs.enr.gov.eg/","egyptian national railways|enr"],["bus","Go Bus","https://www.go-bus.com/en","go bus"]],"GH":[["bus","STC","https://stcgh.com/trips","stc"],["bus","ABC Transport","https://abctransport.com/","abc transport"]],"KE":[["rail","Kenya Railways","https://metickets.krc.co.ke/","kenya railways"],["bus","Busbud – vyhledat autobus","https://www.busbud.com/"]],"ET":[["rail","Ethio-Djibouti Railway","https://passenger.edrsc.com/booking/search","ethio djibouti"],["bus","Bookaway – vyhledat autobus","https://www.bookaway.com/"]],"ZA":[["rail","Rovos Rail","https://rovos.com/","rovos"],["rail","The Blue Train","https://sa-rail.co.za/the-blue-train/","blue train"],["bus","Intercape","https://www.intercape.co.za/","intercape"]],"GE":[["rail","Georgian Railway","https://gr.com.ge/","georgian railway"],["bus","CityBus Georgia","https://www.citybus.ge/en/","citybus"]],"AM":[["rail","South Caucasus Railway","https://www.railway.am/"],["bus","12Go – vyhledat spoj","https://12go.asia/"]],"AZ":[["rail","ADY","https://ticket.ady.az/","ady|azerbaijan railways"],["bus","Baku International Bus Station","https://avtovagzal.az/en/routes"]],"IL":[["rail","Israel Railways – plánování a jízdenky","https://rail.co.il/","israel railways"],["local","Rav-Kav Online","https://ravkavonline.co.il/"]],"JO":[["bus","JETT","https://jett.com.jo/en","jett"],["bus","Sariyah Airport Express","https://sariyahexpress.com/airport-express/","sariyah"]],"SA":[["rail","SAR","https://www.sar.com.sa/","sar"],["rail","Haramain High Speed Railway","https://sar.hhr.sa/","haramain"],["bus","SAPTCO","https://saptco.com.sa/","saptco"]],"KW":[["bus","CityBus – informace","https://citygroupco.com/citybus-digital/","citybus"]],"QA":[["local","Qatar Rail / Metro – jízdenky","https://www.metrotram.qa/","qatar rail"],["bus","GCC Bus","https://gccbus.com/","gcc bus"]],"AE":[["rail","Etihad Rail – informace o dostupnosti","https://www.etihadrail.ae/","etihad rail"],["bus","Abu Dhabi Mobility – meziměstské autobusy","https://admobility.gov.ae/en/inter-emirates-services"],["local","Dubai RTA","https://www.rta.ae/"]],"OM":[["bus","Mwasalat","https://mwasalat.om/home","mwasalat"],["bus","Al Khanjry","https://www.alkhanjryonline.com/","al khanjry"]],"KZ":[["rail","Kazakhstan Railways","https://bilet.railways.kz/?lang=en","kazakhstan railways"]],"IN":[["rail","IRCTC","https://www.irctc.co.in/","indian railways|irctc"],["bus","redBus – vyhledat autobus","https://www.redbus.in/"]],"LK":[["rail","Sri Lanka Railways","https://seatreservation.railway.gov.lk/mtktwebslr/index","sri lanka railways"],["bus","12Go – vyhledat autobus","https://12go.asia/"]],"CN":[["rail","China Railway 12306","https://www.12306.cn/en/","china railway|12306"]],"JP":[["rail","Smart EX – Tokaido / Sanyo / Kyushu","https://smart-ex.jp/en/","shinkansen|smart ex"],["rail","JR East – nákup jízdenek","https://www.jreast.co.jp/en/multi/faq/index.html","jr east"],["bus","Willer Express","https://willerexpress.com/","willer"]],"KR":[["rail","Korail","https://www.korail.com/global/eng/main","korail|ktx|itx|mugunghwa"],["bus","Kobus","https://www.kobus.co.kr/"]],"TW":[["rail","TRA","https://tip.railway.gov.tw/tra-tip-web/tip?lang=EN_US","tra|taiwan railways"],["rail","THSR","https://irs.thsrc.com.tw/IMINT?locale=en","thsr|taiwan high speed rail"]],"VN":[["rail","Vietnam Railways","https://giavere.dsvn.vn/dsvn/booking/seats","vietnam railways"],["bus","FUTA","https://futabus.vn/","futa"],["bus","Vexere – vyhledat autobus","https://vexere.com/"]],"LA":[["rail","LCR Ticket – aplikace pro iPhone","https://apps.apple.com/cz/app/lcr-ticket/id6444795307","laos china railway"],["bus","Baolau – vyhledat autobus","https://www.baolau.com/"]],"KH":[["rail","Royal Railway","https://royalrailway.easybook.com/","royal railway"],["bus","Giant Ibis","https://giantibis.com/","giant ibis"],["bus","Saly VIP","https://salyvip.com/","saly"]],"TH":[["rail","SRT D-Ticket","https://dticket.railway.co.th/DTicketPublicWeb/home/Home","state railway of thailand|srt"],["bus","12Go – vyhledat autobus","https://12go.asia/"]],"MY":[["rail","KTMB","https://www.ktmb.com.my/","ktmb"],["bus","Easybook – vyhledat autobus","https://www.easybook.com/"]],"ID":[["rail","KAI","https://www.kai.id/","kai|kereta api"],["rail","Whoosh","https://ticket.kcic.co.id/","whoosh|kcic"],["bus","redBus Indonesia","https://www.redbus.id/"],["ferry","PELNI","https://www.pelni.co.id/","pelni"]],"PH":[["bus","Victory Liner","https://www.victoryliner.com/","victory liner"],["ferry","2GO Travel","https://travel.2go.com.ph/","2go"],["local","DOTr – informace","https://dotr.gov.ph/"]],"AU":[["rail","Journey Beyond – Indian Pacific, Ghan, Overland","https://bookings.journeybeyondrail.com.au/","journey beyond|indian pacific|the ghan|overland|great southern"],["rail","NSW TrainLink","https://transportnsw.info/regional-travel","nsw trainlink"],["rail","Queensland Rail Travel","https://www.queenslandrailtravel.com.au/","queensland rail|spirit of queensland"],["rail","Transwa","https://www.transwa.wa.gov.au/","transwa"],["rail","Puffing Billy Railway","https://puffingbillyrailway.org.au/buy-tickets/","puffing billy"],["bus","Greyhound Australia","https://www.greyhound.com.au/","greyhound"],["bus","Murrays","https://www.murrays.com.au/","murrays"],["bus","Firefly Express","https://www.fireflyexpress.com.au/","firefly"],["ferry","Spirit of Tasmania","https://www.spiritoftasmania.com.au/","spirit of tasmania"]],"NZ":[["rail","Great Journeys New Zealand","https://www.greatjourneysnz.com/","great journeys|tranzalpine|northern explorer|coastal pacific"],["bus","InterCity","https://www.intercity.co.nz/","intercity"]],"CA":[["rail","VIA Rail","https://www.viarail.ca/","via rail"],["bus","Busbud – vyhledat autobus","https://www.busbud.com/"]],"US":[["rail","Amtrak","https://www.amtrak.com/","amtrak"],["bus","Greyhound","https://www.greyhound.com/","greyhound"],["bus","FlixBus","https://www.flixbus.com/","flixbus"]],"MX":[["rail","Tren Maya","https://www.trenmaya.gob.mx/","tren maya"],["bus","ADO","https://www.ado.com.mx/","ado"]],"CU":[["bus","Viazul","https://viazul.wetransp.com/","viazul"],["rail","Viajando – informace o rezervacích","https://www.viajando.com.cu/"]],"CO":[["bus","Busbud – vyhledat autobus","https://www.busbud.com/"],["bus","redBus Colombia","https://www.redbus.co/"]],"PE":[["rail","PeruRail","https://book.perurail.com/","perurail"],["bus","Cruz del Sur","https://www.cruzdelsur.com.pe/","cruz del sur"]],"BO":[["bus","Tickets Bolivia","https://www.ticketsbolivia.com/"]],"BR":[["rail","Vale – osobní vlaky","https://tremdepassageiros.vale.com/","vale"],["bus","ClickBus – vyhledat autobus","https://www.clickbus.com.br/"]],"CL":[["rail","EFE","https://tren.cl/","efe"],["bus","Chilepasajes – vyhledat autobus","https://www.chilepasajes.cl/"]],"PY":[["bus","Plataforma 10","https://www.plataforma10.com.py/"]],"UY":[["bus","Tres Cruces – autobusové spoje","https://www.trescruces.com.uy/"],["ferry","Buquebus","https://www.buquebus.com/","buquebus"]],"AR":[["rail","Trenes Argentinos","https://webventas.sofse.gob.ar/","trenes argentinos"],["bus","Plataforma 10","https://www.plataforma10.com.ar/"]],"INT":[["bus","FlixBus","https://www.flixbus.com/","flixbus"],["bus","RegioJet","https://regiojet.cz/","regiojet"],["bus","National Express","https://www.nationalexpress.com/","national express"],["rail","Nightjet","https://www.nightjet.com/","nightjet"],["rail","RegioJet","https://regiojet.cz/","regiojet"],["rail","Trainline – vyhledat evropský vlak","https://www.trainline.eu/"]]};
const normalizeBooking=s=>txt(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function reservationLinks(r,detail=''){
 const raw=[r.operator,r.title,r.schedule?.operator,r.schedule?.name,detail.slice(0,350)].filter(Boolean).join(' '),hay=' '+normalizeBooking(raw)+' ';
 const modes=r.mode==='tram'||r.mode==='metro'?['local']:r.mode==='bus'?['bus','local']:r.mode==='rail'?['rail']:r.mode==='ferry'?['ferry']:['local','rail','bus','ferry'];
 const group=(bookingRegions[r.source]||bookingRegions[txt(r.source).split(' – ')[0]]||[]).flatMap(c=>bookingProviders[c]||[]);
 const pool=[...group,...(bookingProviders.INT||[])];
 const matches=pool.filter(x=>modes.includes(x[0])&&x[3]?.split('|').some(a=>hay.includes(' '+normalizeBooking(a)+' ')));
 const local=group.filter(x=>modes.includes(x[0])).sort((a,b)=>Number(b[0]==='local'&&/mhd|tram|metro|trolej|městsk/i.test(raw))-Number(a[0]==='local'&&/mhd|tram|metro|trolej|městsk/i.test(raw)));
 const direct=[r.booking,r.schedule?.booking,r.schedule?.bookingUrl,r.schedule?.reservationUrl].map(safeURL).filter(Boolean);
 const unique=arr=>[...new Map(arr.filter(x=>safeURL(x[1])).map(x=>[x[1],x])).values()];
 return {matched:unique([...direct.map(url=>['Odkaz ke spoji ze zdroje',url]),...matches.map(x=>[x[1],x[2]])]).slice(0,4),regional:unique(local.map(x=>[x[1],x[2]])).slice(0,6)};
}
function reservationHTML(r,detail=''){
 const {matched,regional}=reservationLinks(r,detail),links=matched.length?matched:regional;
 const a=links.map(x=>'<a class="reservation-link" href="'+esc(x[1])+'" target="_blank" rel="noopener noreferrer">'+esc(x[0])+'</a>').join('');
 const title=matched.length?'Jízdenky a rezervace':'Jízdenky a informace v oblasti';
 const note=matched.length?'Ověřte cenu, termín a volná místa u prodejce.':'Dopravce tohoto spoje není ověřen; odkazy jsou možnosti v oblasti.';
 return '<div class="reservation-box"><strong>'+title+'</strong>'+(a||'<div class="muted">Online odkaz pro tento druh dopravy zatím není znám.</div>')+(a?'<div class="muted">'+note+'</div>':'')+'</div>';
}

const fmtTime=n=>Number.isFinite(n)?String(Math.floor(n/60)%24).padStart(2,'0')+':'+String(Math.floor(n%60)).padStart(2,'0')+(n>=1440?' +'+Math.floor(n/1440)+' d.':''):'—';
const localTime=()=>new Date().toLocaleTimeString('cs-CZ',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const dayShift=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
let selected=null,drawTimer=null,viewTimer=null,serial=0,lastShown=[], directTimer=null;
let overview=null,overviewBusy=false,overviewStatus='čeká',regionalOverview=null,regionalBusy=false,regionalStatus='čeká';
const regionalURL='https://raw.githubusercontent.com/9s5s79bmjc-star/matej/world-regional-cache-v1/regional.json.gz';
async function fetchRegionalOverview(){
 if(map.getZoom()>=8||regionalBusy)return;
 regionalBusy=true;
 try{
  const r=await fetch(regionalURL,{cache:'no-cache',signal:AbortSignal.timeout(25000)});
  if(!r.ok||!globalThis.DecompressionStream)throw Error('Snímky zatím nedostupné');
  const next=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
  if(next.version!==1||!Array.isArray(next.regions))throw Error('Formát snímků');
  regionalOverview=next;regionalStatus='načteny';
 }catch{regionalStatus='zatím nedostupné'}finally{regionalBusy=false;scheduleDraw()}
}
function regionalRows(scheduled){
 if(map.getZoom()>=8||!regionalOverview)return [];
 const now=Date.now()/1000,b=worldBounds(),covered=new Set(scheduled.filter(r=>!r.partialMode).flatMap(r=>[r.country,...(r.aliases||[])])),partial=new Map();
 for(const r of scheduled)if(r.partialMode){if(!partial.has(r.country))partial.set(r.country,new Set());partial.get(r.country).add(r.mode)}
 for(const r of publishedRows)if(visible(r,b))covered.add(r.source);
 const local=new Map();
 for(const f of sourceFrames.values())if(f.loaded&&!f.source.global&&Date.now()-f.at<25000){
  const rs=f.rows.filter(r=>visible(r,b));local.set(f.source.name,rs);
 }
 const result=[];
 for(const c of regionalOverview.regions){
  if(covered.has(c.name)||covered.has(c.parent)||!Number.isFinite(c.captured)||now<c.captured-60||now-c.captured>2400||!Array.isArray(c.rows))continue;
  const excluded=partial.get(c.name)||partial.get(c.parent);
  const rows=c.rows.filter(r=>Number.isFinite(r[0])&&Number.isFinite(r[1])&&Number.isSafeInteger(r[3])&&r[3]>0&&visible({lat:r[0],lng:r[1]},b)&&(!excluded||colors[r[2]]&&r[2]!=='other'&&!excluded.has(r[2])));
  const n=rows.reduce((sum,r)=>sum+r[3],0),current=(local.get(c.name)||local.get(c.parent)||[]).filter(r=>!excluded||r.mode!=='other'&&!excluded.has(r.mode));
  if(!n||current.some(r=>r.gps)||current.length>=n)continue;
  for(let j=0;j<rows.length;j++){
   const [lat,lng,mode,n]=rows[j];
   result.push({key:'regional:'+c.id+':'+j,lat,lng,mode:colors[mode]?mode:'other',gps:false,weight:n,overview:true,snapshot:true,partialMode:!!excluded,country:c.name,source:c.name,parent:c.parent,title:'Poslední snímek oblasti',captured:c.captured});
  }
 }
 return result;
}
const overviewURL='https://raw.githubusercontent.com/9s5s79bmjc-star/matej/world-overview-cache-v1/world-overview.json.gz';
async function fetchOverview(){
 if(map.getZoom()>=8||overviewBusy)return;
 overviewBusy=true;
 try{
  const r=await fetch(overviewURL,{cache:'no-cache',signal:AbortSignal.timeout(25000)});
  if(!r.ok||!globalThis.DecompressionStream)throw Error('Přehled zatím nedostupný');
  const next=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
  if(next.version!==1||!Number.isFinite(next.start)||next.step!==300||!Array.isArray(next.countries))throw Error('Formát přehledu');
  overview=next;overviewStatus='načten';
 }catch{const firstFailure=overviewStatus!=='zatím nedostupný';overviewStatus='zatím nedostupný';if(firstFailure&&compactScreen()&&map.getZoom()<2.8&&!gesturing){clearTimeout(viewTimer);viewTimer=setTimeout(sync,350)}}finally{overviewBusy=false;scheduleDraw()}
}
function overviewRows(){
 if(map.getZoom()>=8||!overview)return [];
 const i=Math.floor((Date.now()/1000-overview.start)/overview.step);
 if(i<0)return [];
 const b=worldBounds();const local=new Map([...sourceFrames.values()].filter(f=>!f.source.global&&f.loaded&&Date.now()-f.at<25000&&f.rows.length).map(f=>[f.source.name,f.rows.filter(r=>visible(r,b))]));
 const result=[];
 for(const c of overview.countries){
  if(!Array.isArray(c.frames?.[i]))continue;
  const total=c.frames[i].reduce((n,r)=>n+(Number.isSafeInteger(r[3])&&visible({lat:r[0],lng:r[1]},b)?r[3]:0),0);
  const partialMode=Array.isArray(c.partialModes)&&c.partialModes.length>0;
  const localRows=[...(local.get(c.name)||[]),...(Array.isArray(c.aliases)?c.aliases.flatMap(name=>local.get(name)||[]):[])];
  if((partialMode?localRows.filter(r=>c.partialModes.includes(r.mode)).length:localRows.length)>=total)continue;
  for(let j=0;j<c.frames[i].length;j++){
   const [lat,lng,mode,n]=c.frames[i][j];
   if(!visible({lat,lng},b)||!Number.isFinite(lat)||!Number.isFinite(lng)||!Number.isSafeInteger(n)||n<1||Math.abs(lat)>90||Math.abs(lng)>180)continue;
   result.push({key:'overview:'+c.code+':'+j,lat,lng,mode:colors[mode]?mode:'other',gps:false,weight:n,overview:true,partialMode,country:c.name,aliases:Array.isArray(c.aliases)?c.aliases:[],source:c.name,title:'Souhrn jízdních řádů'});
  }
 }
 return result;
}
function clock(zone){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
 return {date:p.year+'-'+p.month+'-'+p.day,minute:+p.hour*60+ +p.minute+ +p.second/60};
}
function active(s,day){
 return typeof s.from==='string'&&typeof s.to==='string'&&day>=s.from&&day<=s.to&&!s.exceptDates?.includes(day)&&(s.dates?.includes(day)||s.days?.includes(new Date(day+'T00:00:00Z').getUTCDay()));
}
function serviceRows(cfg,meta,clocks){
 let out=[];
 for(const s of cfg.services||[]){
  if(!Array.isArray(s.stops)||s.stops.length<2)continue;
  const tz=s.tz||cfg.tz||meta[2];if(!clocks.has(tz)){try{clocks.set(tz,clock(tz))}catch{continue}}
  const {date,minute}=clocks.get(tz),st=s.stops.filter(x=>Array.isArray(x)&&Number.isFinite(x[1])&&Number.isFinite(x[2])&&Number.isFinite(x[3]));
  if(st.length<2)continue;const a0=st[0],b0=st.at(-1), maxBack=Math.min(14,Math.max(0,Math.floor((b0[3]-1)/1440)));
  for(let back=0;back<=maxBack;back++){
   const day=dayShift(date,-back),t=minute+back*1440;
   if(!active(s,day)||t<a0[3]||t>=b0[3])continue;
   let j=st.findIndex(x=>x[3]>t);if(j<1)continue;
   let a=st[j-1],b=st[j],f=Math.max(0,Math.min(1,(t-a[3])/Math.max(1,b[3]-a[3]))),lat=a[1]+(b[1]-a[1])*f,lng=a[2]+(b[2]-a[2])*f;
   const mode=['rail','sleeper','nighttrain'].includes(s.mode)?'rail':/bus|coach/.test(s.mode||'')?'bus':/ferry|ship/.test(s.mode||'')?'ferry':colors[s.mode]?s.mode:'other';
   if(Math.abs(lat)>90||Math.abs(lng)>180)continue;
   out.push({key:'d:'+meta[0]+':'+s.id+':'+day,lat,lng,mode,gps:false,title:[s.operator,s.name].filter(Boolean).join(' · '),source:meta[1],schedule:s,day});
  }
 }
 return out;
}
function tickDirect(){publishedRows.length=0;const clocks=new Map();for(let state of direct.values())if(state.data)publishedRows.push(...serviceRows(state.data,state.meta,clocks));scheduleDraw()}
async function fetchDirect(meta){let st=direct.get(meta[0])||{meta};direct.set(meta[0],st);if(st.loading||Date.now()-(st.fetched||0)<300000)return;st.loading=true;try{const r=await fetch('./published-radar-data/'+meta[0]+'.json',{cache:'no-cache',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(!Array.isArray(d.services))throw Error('neznámý formát');st.data=d;st.error=false}catch{st.error=true}finally{st.fetched=Date.now();st.loading=false;tickDirect()}}
function relevantDirect(){const b=worldBounds();return directFiles.filter(meta=>{const s=catalog.find(c=>c.name===meta[1].split(' – ')[0]);return !s||overlap(s,b)>0})}
async function loadDirect(){const files=relevantDirect();let i=0;await Promise.all(Array.from({length:Math.min(4,files.length)},async()=>{while(i<files.length){const f=files[i++];if(relevantDirect().includes(f))await fetchDirect(f)}}))}
function queueDirect(){clearTimeout(directTimer);directTimer=setTimeout(loadDirect,map.getZoom()<2.8?800:150)}
function overlap(s,b){const x=Math.max(0,Math.min(s.e,b.e)-Math.max(s.w,b.w)),y=Math.max(0,Math.min(s.n,b.n)-Math.max(s.s,b.s));return x*y}
function worldBounds(){const b=map.getBounds();return {w:Math.max(-180,b.getWest()),e:Math.min(180,b.getEast()),s:Math.max(-85,b.getSouth()),n:Math.min(85,b.getNorth())}}
function wanted(){
 const z=map.getZoom(),b=worldBounds(),c=map.getCenter(),limit=compactScreen()?3:6;
 const candidates=catalog.filter(s=>overlap(s,b)>0);
 // The Prague viewport is covered by Czech sources; broad neighboring-country bounding boxes are not geographic ownership.
 if(z>=10&&b.s>=49.80&&b.n<=50.35&&b.w>=14.0&&b.e<=14.95){
  const local=['Česko a Praha','České kraje','RegioJet a FlixBus','Mezinárodní autobusy'];
  return local.map(name=>candidates.find(s=>s.name===name)).filter(Boolean);
 }
 const score=s=>{
  const dx=Math.max(s.w-c.lng,0,c.lng-s.e),dy=Math.max(s.s-c.lat,0,c.lat-s.n),distance=Math.hypot(dx*Math.cos(c.lat*Math.PI/180),dy);
  const a=Math.max(.02,(s.e-s.w)*(s.n-s.s)),ratio=overlap(s,b)/a;
  return distance*4+Math.abs(Math.log(a/Math.max(.15,(b.e-b.w)*(b.n-b.s))))*.7+(s.priority-1)*1.8-2*ratio;
 };
 if(z<2.8){
  // At world scale a bounded sample of broad feeds plus the independently loaded
  // published timetable sets. The overview intentionally never pretends full coverage.
  let picks=['Česko a Praha','USA','Japonsko','Austrálie','Indonésie','Indie'];
  const first=picks.map(n=>candidates.find(s=>s.name===n)).filter(Boolean);
  // The validated worldwide timetable and regional cache already cover broad areas.
  // Avoid running several entire country maps on a phone while zoomed out.
  const cap=compactScreen()&&overviewStatus!=='zatím nedostupný'?1:limit;
  return [...first,...candidates.filter(s=>!first.includes(s)).sort((a,b)=>score(a)-score(b))].slice(0,cap);
 }
 const ranked=candidates.sort((a,b)=>score(a)-score(b));
 // The Czech rail/PID and regional MHD feeds are complementary. Keep both
 // when the viewport is centred on Czechia; don't replace them with neighbours.
 const cz=catalog[0],nearCZ=c.lat>=cz.s-.6&&c.lat<=cz.n+.6&&c.lng>=cz.w-.6&&c.lng<=cz.e+.6;
 const local=nearCZ?ranked.filter(s=>s===catalog[0]||s===catalog[1]):[];
 return [...local,...ranked.filter(s=>!local.includes(s))].slice(0,limit);
}
function sendView(f){
 if(!f.frame.contentWindow)return;
 const b=worldBounds(),s=f.source,z=map.getZoom(),c=map.getCenter();
 let lat=Math.max(s.s,Math.min(s.n,c.lat)),lng=Math.max(s.w,Math.min(s.e,c.lng));
 // The child starts with its native country view at world scale.
 f.frame.contentWindow.postMessage({tag,id:s.id,type:'view',center:[lat,lng],zoom:z,bounds:b},location.origin);
}
function sync(){
 if(gesturing)return;
 const list=[...wanted(),globalFlix];const pinned=selected?.sourceId&&sourceFrames.get(selected.sourceId);if(pinned&&!list.some(s=>s.id===pinned.source.id))list.push(pinned.source);const set=new Set(list.map(s=>s.id));
 for(const [id,f] of sourceFrames)if(!set.has(id)){f.frame.remove();sourceFrames.delete(id)}
 for(const s of list){
  let f=sourceFrames.get(s.id);
  if(!f){
   const frame=document.createElement('iframe');frame.name=(s.global?'matej-flixbus:':'matej-world:')+s.id;frame.title='Datový zdroj '+s.name;frame.setAttribute('aria-hidden','true');frame.tabIndex=-1;frame.loading='eager';
   let u=new URL(s.path,location.href);u.searchParams.set('worldRadar','1');if(!s.global)u.searchParams.set('v','20270102-stops1');frame.src=u.href;
   f={source:s,frame,rows:[],bookings:[],loaded:false,status:'Načítám',started:Date.now()};
   sourceFrames.set(s.id,f);frame.addEventListener('load',()=>sendView(f));$('sources').append(frame);
  }else if(selected?.sourceId!==s.id)sendView(f);
 }
 queueDirect();if(map.getZoom()<8){if(!overview)fetchOverview();if(!regionalOverview)fetchRegionalOverview()}scheduleDraw();
}
window.addEventListener('message',e=>{
 if(e.origin!==location.origin||e.data?.tag!==tag)return;
 const m=e.data,f=sourceFrames.get(m.id);if(!f||e.source!==f.frame.contentWindow)return;
 if(m.type==='ready'){f.ready=true;sendView(f)}
 if(m.type==='snapshot'&&Array.isArray(m.rows)){
  if(gesturing){f.pendingSnapshot=m;return}
  acceptSnapshot(f,m);
 }
 if(m.type==='waiting')f.status=m.status;
 if(m.type==='detail'&&selected?.sourceId===f.source.id&&selected.request===m.request){
  const node=document.getElementById('remote-detail-'+m.request);if(!node)return;node.replaceChildren();
  const pre=document.createElement('div');pre.className='remote-text';pre.textContent=txt(m.text).slice(0,12000);node.append(pre);
  if(Array.isArray(m.stopRows)&&m.stopRows.length)node.insertAdjacentHTML('beforeend',stopRowsHTML(m.stopRows));
  for(const a of m.links||[]){const url=safeURL(a.url);if(!url)continue;const link=document.createElement('a');link.textContent=txt(a.label);link.href=url;link.target='_blank';link.rel='noopener noreferrer';node.append(link,document.createTextNode(' '))}
  const reservation=$('reservation-'+m.request);if(reservation&&!selected.bookingPoint)reservation.innerHTML=reservationHTML(selected,txt(m.text));
  map._popup?.update();
 }
});
function acceptSnapshot(f,m){
  f.pendingSnapshot=null;f.loaded=true;f.at=Date.now();f.status=txt(m.status).slice(0,240);
  f.rows=m.rows.filter(r=>Number.isFinite(r.lat)&&Number.isFinite(r.lng)&&Math.abs(r.lat)<=90&&Math.abs(r.lng)<=180).map(r=>({...r,key:f.source.id+':'+r.k,source:f.source.name,sourceId:f.source.id}));
  f.bookings=(Array.isArray(m.bookings)?m.bookings:[]).filter(r=>Number.isFinite(r.lat)&&Number.isFinite(r.lng)&&Math.abs(r.lat)<=90&&Math.abs(r.lng)<=180&&Number.isSafeInteger(r.count)&&r.count>0).map(r=>({...r,bookingPoint:true,key:f.source.id+':'+r.k,source:f.source.name,sourceId:f.source.id,mode:'other'}));
  scheduleDraw();
}
function stopRowsHTML(rows){const records=rows.slice(0,600).filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&x[0].trim()).map(x=>'<tr'+(x[4]===true?' class="next-stop"':'')+'><td>'+esc(x[0].slice(0,200))+(x[3]?'<div class="muted">Stanoviště / kolej: '+esc(txt(x[3]).slice(0,60))+'</div>':'')+'</td><td>'+esc(txt(x[1]||'—').slice(0,100))+'</td><td>'+esc(txt(x[2]||'—').slice(0,100))+'</td></tr>').join('');return records?'<div class="stop-list"><strong>Zastávky a místní časy</strong><table class="times stop-times"><thead><tr><th>Zastávka</th><th>Příj.</th><th>Odj.</th></tr></thead><tbody>'+records+'</tbody></table></div>':''}
function popup(r,request){
 if(r.bookingEstimate){
  const x=r.bookingData,url=safeURL(x.url);
  const source=x.evidence==='published-recurring'?'Datovaný pravidelný rozpis (časy mohou být orientační)':x.evidence==='dated-schedule'?'Datovaný jízdní řád':'Datovaná nabídka spoje';
  return '<div class="trip-title">'+esc(r.title||'Spoj')+'</div><div class="trip-kind">'+esc(labels[r.mode]||'Spoj')+(x.night?' · noční spoj':'')+'</div><div class="mode-note">'+(Array.isArray(x.stops)&&x.stops.length>=2?'Odhad mezi časovanými zastávkami · nikoli GPS':'Přímkový odhad mezi koncovými zastávkami · nikoli GPS')+'</div><div><strong>'+esc(x.from)+' → '+esc(x.to)+'</strong></div><div>'+esc(x.day)+' · '+esc(x.dep)+' → '+esc(x.arr)+' (místní časy)</div><div class="muted">'+esc(source)+' · zpoždění a dostupnost míst nejsou potvrzeny.</div>'+(url?'<a class="reservation-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Zdroj rozpisu / informace</a>':'');
 }
 if(r.bookingPoint)return '<div class="trip-title">Odjezdy a rezervace</div><div class="trip-kind">'+esc(r.source)+'</div><div class="mode-note">Pevné místo odjezdu · nikoli poloha vozidla. Volná místa ověřuje prodejce.</div><div id="remote-detail-'+request+'" class="remote muted">Načítám dostupné odjezdy a odkazy…</div>';
 let title=esc(r.title||labels[r.mode]||'Spoj'),type=esc(labels[r.mode]||labels.other);
 let mode=r.gps?'GPS dle zdrojového radaru':r.positionKind||((r.schedule||r.estimated)?'Odhad podle jízdního řádu · nikoli GPS':'Poloha ze zdrojového radaru · GPS nepotvrzena');
 let s='<div class="trip-title">'+title+'</div><div class="trip-kind">'+type+' · zdroj: '+esc(r.source)+'</div><div class="mode-note">'+esc(mode)+'</div>';
 if(!r.schedule&&(Number.isFinite(r.delay)||r.platform||Number.isFinite(r.speed)||r.from||r.to||r.operator)){
  const tripTime=(v,tz)=>{try{return new Date(v).toLocaleTimeString('cs-CZ',{timeZone:tz||'UTC',hour:'2-digit',minute:'2-digit'})}catch{return ''}};
  s+='<div class="muted">'+(r.operator?esc(r.operator)+'<br>':'')+(r.from||r.to?esc(r.from||'—')+' → '+esc(r.to||'—')+'<br>':'')+(r.dep&&r.arr?'Časy: '+esc(tripTime(r.dep,r.depZone))+' → '+esc(tripTime(r.arr,r.arrZone))+' (místní)<br>':'')+(Number.isFinite(r.delay)?'Zpoždění: '+esc(r.delay)+' min<br>':'')+(Number.isFinite(r.speed)&&r.gps?'Hlášená rychlost: '+esc(r.speed)+' km/h<br>':'')+(r.platform?'Nástupiště / kolej: '+esc(r.platform):'')+'</div>';
 }
 if(r.schedule){let t=r.schedule;s+='<div class="muted">'+esc(r.day)+' · zpoždění neznámé</div><table class="times">'+(t.stops||[]).map(x=>'<tr><td>'+esc(x[0])+'</td><td>'+esc(x[4]||fmtTime(x[3]))+'</td></tr>').join('')+'</table>';
  if(t.note)s+='<p class="muted">'+esc(t.note)+'</p>';const url=safeURL(t.source);if(url)s+='<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Zdroj jízdního řádu / nabídky</a>';
 }else{s+='<div id="remote-detail-'+request+'" class="remote muted">Načítám dostupné podrobnosti spoje…</div>'}
 s+='<div id="reservation-'+request+'">'+reservationHTML(r)+'</div>';return s;
}
function openTrip(r){
 const request=++serial;
 L.popup({maxWidth:330,maxHeight:390,autoPan:true,closeButton:true}).setLatLng([r.lat,r.lng]).setContent(popup(r,request)).openOn(map);selected={...r,request};
 if(r.sourceId){const f=sourceFrames.get(r.sourceId);f?.frame.contentWindow?.postMessage({tag,id:r.sourceId,type:'detailRequest',request,k:r.k,lat:r.lat,lng:r.lng},location.origin);
 setTimeout(()=>{let n=$('remote-detail-'+request);if(n&&n.textContent.startsWith('Načítám'))n.textContent=r.bookingPoint?'Přehled odjezdů se nepodařilo načíst. Zkuste značku otevřít znovu.':'Podrobnosti se nepodařilo načíst. Zkuste spoj otevřít znovu.'},10000)}
}
function visible(p,b){return p.lat>=b.s&&p.lat<=b.n&&p.lng>=b.w&&p.lng<=b.e}
function tidy(s){return txt(s).toLowerCase().replace(/[\s·→–—-]+/g,' ').trim()}
// Match the exact FlixBus GTFS trip and service-day epoch in the legacy European feed.
// Do not discard other buses by proximity alone, or suppress working fallback sources.
function flixIdentity(r){
 if(r.sourceId===globalFlix.id&&r.tripId&&Number.isFinite(r.serviceEpoch))return r.tripId+'|'+r.serviceEpoch;
 const m=txt(r.title).match(/^cz-flix(?:-gb)?\|(.+)\|(\d+)$/);return m?m[1]+'|'+m[2]:'';
}
function rows(){
 const now=Date.now(),b=worldBounds(),scheduled=overviewRows(),snapshots=regionalRows(scheduled),fallback=scheduled.concat(snapshots),suppressed=new Set(fallback.filter(r=>!r.partialMode).flatMap(r=>[r.country,r.parent,...(r.aliases||[])].filter(Boolean))),all=publishedRows.concat(fallback),partial=new Map();
 for(const r of fallback)if(r.partialMode)for(const name of [r.country,r.parent].filter(Boolean)){if(!partial.has(name))partial.set(name,new Set());partial.get(name).add(r.mode)}
 for(let f of sourceFrames.values())if(f.loaded&&now-f.at<25000&&!suppressed.has(f.source.name)){
  const modes=partial.get(f.source.name);
  all.push(...f.rows.filter(r=>!modes||r.mode!=='other'&&!modes.has(r.mode)));
 }
 const detailed=bookingMatchIndex(all.filter(r=>!r.overview&&visible(r,b)));
 for(const r of bookingTripRows(now,b))if(!bookingAlreadyShown(r,detailed))all.push(r);
 const seen=new Set(),flixSeen=new Set(),out=[];
 all.sort((a,b)=>Number(b.gps)-Number(a.gps)||Number(b.sourceId===globalFlix.id)-Number(a.sourceId===globalFlix.id));
 for(const r of all){if(!visible(r,b))continue;const fx=flixIdentity(r);let key=r.overview||r.sourceId===globalFlix.id?r.key:r.title?Math.round(r.lat*2000)+'|'+Math.round(r.lng*2000)+'|'+tidy(r.title):r.key;if(seen.has(key)||(fx&&flixSeen.has(fx)))continue;seen.add(key);if(fx)flixSeen.add(fx);out.push(r)}
 return out;
}
function renderBookings(){
 const keep=new Set(),places=new Map(),b=worldBounds(),z=map.getZoom(),buckets=new Map();
 const keySig=[bookingIndex?.generated||0,z,b.s,b.w,b.n,b.e,z>=8?Math.floor(Date.now()/12000):0].join('|');
 if(keySig===bookingRenderKey)return bookingRenderCount;
 bookingRenderKey=keySig;
 const hasCache=bookingIndex&&Array.isArray(bookingIndex.places);
 if(hasCache)for(const v of bookingIndex.places){
  const [id,lat,lng,dated,searches]=v;
  if(!/^[0123456789bcdefghjkmnpqrstuvwxyz]{4,5}$/.test(id)||!Number.isFinite(lat)||!Number.isFinite(lng)||!visible({lat,lng},b)||!Number.isSafeInteger(dated)||!Number.isSafeInteger(searches)||dated+searches<1)continue;
  const pt=map.project([lat,lng],z),size=z<4?(compactScreen()?58:44):z<7?(compactScreen()?42:28):1;
  const key=z<7?'booking-cluster:'+Math.floor(pt.x/size)+':'+Math.floor(pt.y/size):'booking-place:'+id;
  let v0=buckets.get(key);if(!v0)buckets.set(key,v0={key,keys:[],lat:0,lng:0,dated:0,searches:0,count:0,globalBooking:true});
  v0.keys.push(id);v0.lat+=lat;v0.lng+=lng;v0.dated+=dated;v0.searches+=searches;v0.count++;
 }
 for(const v of buckets.values()){v.lat/=v.count;v.lng/=v.count;places.set(v.key,v)}
 // Local source markers supplement areas absent from the dedicated global index,
 // but not near a cached station, and never inflate the vehicle count.
 if(z>=8)for(const f of sourceFrames.values())if(f.loaded&&Date.now()-f.at<25000)for(const r of f.bookings||[]){
  if(!visible(r,b)||[...buckets.values()].some(p=>Math.hypot((p.lat-r.lat)*111,(p.lng-r.lng)*111*Math.cos(r.lat*Math.PI/180))<5))continue;
  const key='local:'+Math.round(r.lat*1000)+'|'+Math.round(r.lng*1000),prev=places.get(key);
  if(!prev||r.count>prev.count)places.set(key,{...r,key,localKey:r.key});
 }
 const c=map.getCenter(),nearest=[...places.values()].sort((a,b)=>Math.hypot(a.lat-c.lat,a.lng-c.lng)-Math.hypot(b.lat-c.lat,b.lng-c.lng)).slice(0,z<7?900:1200);
 for(const r of nearest){
  let m=bookingDrawn.get(r.key);const cluster=r.globalBooking&&r.count>1;
  if(!m){m=L.circleMarker([r.lat,r.lng],{pane:'worldReservations',renderer:bookingRenderer,radius:8,color:'#793cba',weight:2.6,fillColor:'#ffffff',fillOpacity:.96,bubblingMouseEvents:false}).addTo(bookingLayer);m.on('click',()=>{let x=m.record;if(x.globalBooking){if(x.count>1&&map.getZoom()<7)map.setView([x.lat,x.lng],Math.min(8,map.getZoom()+2),{animate:true});else openBookingPlace(x)}else openTrip(x)});bookingDrawn.set(r.key,m)}
  m.record=r;let pos=[r.lat,r.lng];if(z<5&&r.globalBooking){const p=map.project(pos,z);pos=map.unproject([p.x+12,p.y-12],z)}m.setLatLng(pos);m.setRadius(z<5?Math.min(10,6+Math.log2(Math.max(1,r.count))*.9):cluster?Math.min(13,7+Math.log2(r.count)*1.1):8);
  if(cluster){if(!m.getTooltip())m.bindTooltip(String(r.count),{permanent:true,direction:'center',className:'booking-label',opacity:1,interactive:false});else m.setTooltipContent(String(r.count))}
  else if(m.getTooltip())m.unbindTooltip();
  keep.add(r.key);
 }
 for(const [key,m] of bookingDrawn)if(!keep.has(key)){bookingLayer.removeLayer(m);bookingDrawn.delete(key)}
 bookingRenderCount=nearest.reduce((n,r)=>n+(r.globalBooking?r.count:1),0);return bookingRenderCount;
}
function render(){
 drawTimer=null;if(gesturing)return;lastRender=Date.now();const list=rows(),z=map.getZoom(),buckets=new Map(),keep=new Set(),cluster=z<8||list.length>(compactScreen()?900:3500),cell=z<4?(compactScreen()?46:30):z<8?(compactScreen()?30:18):(compactScreen()?22:10);
 lastShown=list;
 for(let r of list){
  let key=r.key;if(cluster){let p=map.project([r.lat,r.lng],z);key='c:'+Math.floor(p.x/cell)+':'+Math.floor(p.y/cell)}
  let bucket=buckets.get(key);if(!bucket)buckets.set(key,bucket={key,rows:[],lat:0,lng:0,n:0});const n=r.weight||1;bucket.rows.push(r);bucket.lat+=r.lat*n;bucket.lng+=r.lng*n;bucket.n+=n;
 }
 for(const v of buckets.values()){
  const n=v.n,r=v.rows[0],pos=[v.lat/n,v.lng/n],key=v.key;
  const isCluster=n>1||v.rows.some(x=>x.overview),mode=isCluster?v.rows.every(x=>x.mode===r.mode)?r.mode:'other':r.mode;
  const radius=isCluster?Math.min(12,5+Math.log2(n)*1.0):z>=12?7:z>=8?5.8:4.7;
  const col=colors[mode]||colors.other;
  let m=drawn.get(key);
  if(!m){m=L.circleMarker(pos,{renderer:canvas,radius,color:'#fff',weight:1.3,fillColor:col,fillOpacity:.9,bubblingMouseEvents:false}).addTo(plotted);m.on('click',()=>{let x=m.bucket;if(x.n>1||x.rows.some(r=>r.overview)){map.setView([x.lat/x.n,x.lng/x.n],Math.min(18,map.getZoom()+2),{animate:true})}else openTrip(x.rows[0])});drawn.set(key,m)}
  m.bucket=v;const old=m.getLatLng();if(Math.abs(old.lat-pos[0])>1e-7||Math.abs(old.lng-pos[1])>1e-7)m.setLatLng(pos);if(m.options.radius!==radius)m.setRadius(radius);const style={fillColor:col,weight:r.gps?2.3:!isCluster&&r.bookingEstimate?2.2:1.1,color:r.gps?'#147650':!isCluster&&r.bookingEstimate?'#793cba':'#fff',dashArray:!isCluster&&r.bookingEstimate?'3 2':null,fillOpacity:.92};if(Object.keys(style).some(k=>m.options[k]!==style[k]))m.setStyle(style);
  if(isCluster){if(!m.getTooltip())m.bindTooltip(String(n),{permanent:true,direction:'center',className:'count-label',interactive:false,opacity:1});else if(String(m.getTooltip().getContent())!==String(n))m.setTooltipContent(String(n));
  }else if(m.getTooltip())m.unbindTooltip();
  keep.add(key);
 }
 for(let [key,m] of drawn)if(!keep.has(key)){plotted.removeLayer(m);drawn.delete(key)}
 const reservationPoints=renderBookings(),bookingVehicleCount=list.filter(r=>r.bookingEstimate).length;
 const gps=list.filter(r=>r.gps).length,frames=[...sourceFrames.values()],regional=frames.filter(f=>!f.source.global),loaded=frames.filter(f=>f.loaded&&Date.now()-f.at<25000).length,withRows=regional.filter(f=>f.loaded&&Date.now()-f.at<25000&&f.rows.length).length,relevant=relevantDirect(),directOK=relevant.filter(m=>direct.get(m[0])?.data).length,flix=sourceFrames.get(globalFlix.id),flixReady=flix?.loaded&&Date.now()-flix.at<25000;
 const loading=frames.some(f=>!f.loaded||/načít|čekám|loading/i.test(f.status))||relevant.some(m=>!direct.get(m[0])?.fetched);
 const count=list.reduce((n,r)=>n+(r.weight||1),0),overviewCountries=new Set(list.filter(r=>r.overview&&!r.snapshot).map(r=>r.country)).size,snapshotCountries=new Set(list.filter(r=>r.snapshot).map(r=>r.country)).size,flixCount=list.filter(r=>r.sourceId===globalFlix.id).length;
 $('count').textContent=count.toLocaleString('cs-CZ')+(count===1?' poloha':count>=2&&count<=4?' polohy':' poloh');
 $('status').textContent=(withRows+'/'+regional.length+' oblastních radarů')+(relevant.length?' · '+directOK+'/'+relevant.length+' JŘ':'')+(z<8?' · světové JŘ: '+(overviewCountries?overviewCountries+' oblastí':overviewBusy?'načítám':overviewStatus)+' · snímky: '+(snapshotCountries|| (regionalBusy?'načítám':regionalStatus)):'')+' · FlixBus: '+(flixReady?flixCount.toLocaleString('cs-CZ'):'načítám')+(gps?' · '+gps.toLocaleString('cs-CZ')+' GPS':'')+(bookingVehicleCount?' · '+bookingVehicleCount+' odhadů z rozpisů':'')+(reservationPoints?' · '+reservationPoints+' míst odjezdů / rezervací':!bookingIndex?' · rezervace: '+bookingIndexStatus:'');
 $('note').textContent=(z<8&&(snapshotCountries||overviewCountries)?(snapshotCountries?'JŘ po 5 min · poslední snímky do 40 min · součet zdrojů.':overviewCountries?'JŘ po 5 min · součet zdrojů · přibližte pro jednotlivé spoje.':'Světový přehled je zatím částečný · přibližte oblast.'):loading?'Načítám další zdroje této oblasti…':'Počet pouze v zobrazené oblasti · pokrytí není úplné.')+' · '+localTime();
 if(!list.length&&loaded+directOK>0&&!loading)$('note').textContent='V tomto výřezu nyní nejsou doložené polohy.';
}
function scheduleDraw(force=false){if(gesturing)return;if(force&&drawTimer){clearTimeout(drawTimer);drawTimer=null}if(!drawTimer){const interval=compactScreen()?(map.getZoom()<8?3500:1700):1200;drawTimer=setTimeout(render,force?80:Math.max(80,interval-(Date.now()-lastRender)))}}
function pauseSources(paused){for(const f of sourceFrames.values())f.frame.contentWindow?.postMessage({tag,id:f.source.id,type:'pause',paused},location.origin)}
map.on('movestart zoomstart',()=>{clearTimeout(settleTimer);clearTimeout(viewTimer);if(!gesturing){gesturing=true;pauseSources(true)}if(drawTimer){clearTimeout(drawTimer);drawTimer=null}});
map.on('moveend zoomend',()=>{clearTimeout(settleTimer);settleTimer=setTimeout(()=>{gesturing=false;for(const f of sourceFrames.values())if(f.pendingSnapshot)acceptSnapshot(f,f.pendingSnapshot);sync();pauseSources(false);scheduleDraw(true)},260)});
map.on('popupclose',()=>{selected=null;scheduleDraw()});
sync();loadBookingIndex();loadMovingBookings();setInterval(loadBookingIndex,300000);setInterval(loadMovingBookings,120000);setInterval(fetchOverview,120000);setInterval(fetchRegionalOverview,120000);setInterval(()=>{if(!gesturing)tickDirect()},compactScreen()?10000:5000);setInterval(loadDirect,300000);setInterval(()=>scheduleDraw(),5000);
