let realtime=new Map(),rtState='čeká na živá data',rtBusy=false,rtTimer=null;
function* fields(b){let i=0;function vi(){let n=0,m=1,lo=0;for(let k=0;i<b.length&&k<10;k++){const x=b[i++];n+=(x&127)*m;m*=128;if(k<5)lo|=(x&127)<<(k*7);if(x<128)return [n,lo|0]}throw Error('protobuf')}while(i<b.length){let k=vi()[0],n=Math.floor(k/8),w=k%8;if(!n)throw Error('protobuf');if(w===0){const [v,lo]=vi();yield {n,v,lo}}else if(w===2||w===5||w===1){const l=w===2?vi()[0]:w===5?4:8;if(i+l>b.length)throw Error('protobuf');yield {n,b:b.subarray(i,i+l)};i+=l}else throw Error('protobuf')}}const dec=new TextDecoder(),str=b=>b?dec.decode(b):'';
function event(b){let o={};for(const f of fields(b)){if(f.n===1)o.delay=f.lo;if(f.n===2)o.time=f.v}return o}
function parse(b){let stamp=0,updates=[];for(const f of fields(b)){if(f.n===1&&f.b)for(const x of fields(f.b))if(x.n===3)stamp=x.v;if(f.n!==2||!f.b)continue;for(const e of fields(f.b)){if(e.n!==3||!e.b)continue;let u={id:'',date:'',start:'',cancel:false,st:[],stamp:0};for(const x of fields(e.b)){if(x.n===1&&x.b)for(const d of fields(x.b)){if(d.n===1)u.id=str(d.b);if(d.n===2)u.start=str(d.b);if(d.n===3)u.date=str(d.b);if(d.n===4)u.cancel=d.v===3||d.v===7;}if(x.n===2&&x.b){let s={};for(const a of fields(x.b)){if(a.n===1)s.seq=a.v;if(a.n===2&&a.b)s.a=event(a.b);if(a.n===3&&a.b)s.d=event(a.b);if(a.n===4)s.stop=str(a.b);if(a.n===5)s.relationship=a.v}u.st.push(s)}if(x.n===4)u.stamp=x.v;if(x.n===5)u.delay=x.lo}if(u.id)updates.push(u)}}let map=new Map(),now=Date.now()/1000;for(const u of updates){u.stamp=u.stamp||stamp;if(!u.stamp||u.stamp<now-600||u.stamp>now+60)continue;let a=map.get(u.id)||[];a.push(u);map.set(u.id,a)}return map}


'use strict';
const ROOT='./turecko-svycarsko-data/', RAW='https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/turecko-svycarsko-data/';
let manifest, cache=new Map(), currentKey='', loading=false, boards=new Map(), trips=new Map(), updates=new Map(), rtStatus='Čekám na hlášení zpoždění', scheduleStatus='Načítám jízdní řády', lastManifest=0, lastRT=0;
const MIN=60, now=()=>Date.now()/1000, validCoord=(lat,lon)=>Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=34&&lat<=48.5&&lon>=17&&lon<=46;
const getKey=t=>new Date(t*1000).toISOString().slice(0,13).replace(/-/g,'').replace('T','-');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function get(name){
 let error;
 for(const base of [ROOT,RAW])try{let r=await fetch(base+name,{cache:'no-cache',signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error('HTTP '+r.status);return r}catch(e){error=e}
 throw error;
}
async function loadDay(){
 manifest=await (await get('manifest.json')).json();lastManifest=Date.now();
 if(!manifest.hours||!Array.isArray(manifest.sources))throw Error('Neplatný katalog');
 postMessage({type:'coverage',generated:manifest.generated,sources:manifest.sources.filter(s=>s.id.startsWith('tr-')).map(s=>({id:s.id,name:s.name,license:s.license})),failed:(manifest.failed||[]).filter(s=>s.id.startsWith('tr-')).map(s=>({id:s.id,name:s.name,error:s.error}))});
}
async function snapshot(key){
 if(cache.has(key))return cache.get(key);
 if(!manifest.hours[key])return [];
 let file=await get(manifest.hours[key]),reader=file.body.pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream()).getReader(),tail='',out=[];
 // JSONL contains one provider per line; skip non-Turkish sources without parsing.
 function line(s){if(/^\s*\{"source":"tr-/.test(s)){let x=JSON.parse(s);if(Array.isArray(x.trips)&&Array.isArray(x.stops)&&Array.isArray(x.routes)){delete x.shapes;out.push(x)}}}
 while(true){let {value,done}=await reader.read();if(done)break;tail+=value;let i;while((i=tail.indexOf('\n'))!==-1){line(tail.slice(0,i));tail=tail.slice(i+1)}}
 if(tail.trim())line(tail);
 cache.set(key,out);return out;
}
function category(r,t) {
 const label=[r[0],r[1],t[1],t[2],r[2]].join(' '), mode=r[3];
 if(mode==='rail'&&/yatakl[ıi]|sleeper|kuşet|kuset|couchette/i.test(label))return 'sleeper';
 if(mode==='rail'&&/\bYHT\b|yüksek hızlı|high.speed/i.test(label))return 'highspeed';
 if(mode==='rail'&&t[8])return 'intlrail';
 if(mode==='bus'&&t[8])return 'intlbus';
 if(mode==='bus'&&/flixbus|kamil\s*ko[cç]|şehirleraras/i.test(label))return 'coach';
 if(mode==='bus'&&/airport|havaliman[ıi]|havaalan[ıi]/i.test(label))return 'airportbus';
 return mode||'unknown'
}
function stopName(s){return s[4]||s[0]||'—'}
function keyForStop(source,s,c){return source+'|'+String(c[4]??s[0])+'|'+s[1]+'|'+s[2]}
function build(){
 const n=now(),finish=n+2*3600;boards=new Map();trips=new Map();
 let seen=new Set(), sourcesUsed=new Set();
 for(const ds of cache.values())for(const d of ds){
  sourcesUsed.add(d.source);
  for(const t of d.trips){
   const [ri,head,short,k,date,base,interval,calls,cross,zone]=t;
   if(!Array.isArray(calls)||calls.length<2||!Number.isFinite(base))continue;
   const tripKey=d.source+'|'+k+'|'+base;
   if(seen.has(tripKey))continue;seen.add(tripKey);
   const r=d.routes[ri];if(!r)continue;
   const cat=category(r,t),reservation=d.source==='tr-tcdd'||d.source==='tr-flixbus'||d.source==='tr-rayatlas';
   const first=base+calls[0][2],last=base+calls.at(-1)[1];const night=last-first>=3600&&Math.floor((first+10800)/86400)!==Math.floor((last+10800)/86400);let entry={id:tripKey,d,t,r,cat,reservation,night};
   for(let i=0;i<calls.length-1;i++){
    const c=calls[i], s=d.stops[c[0]], departure=base+c[2];
    if(!s||!validCoord(s[1],s[2])||departure<n-900||departure>finish)continue;
    let id=keyForStop(d.source,s,c);
    let b=boards.get(id);
    if(!b){b={id,lat:s[1],lon:s[2],name:stopName(s),source:d.source,platform:s[3]||'',departures:[],cat,reservation};boards.set(id,b)}
    b.departures.push({trip:tripKey,index:i,departure});
    trips.set(tripKey,entry);
   }
  }
 }
 scheduleStatus=boards.size?'Jízdní řády: odjezdy na následující 2 h':'Pro tuto dobu nejsou dostupné odjezdy';
 const points=[...boards.values()].map(({id,lat,lon,name,cat,reservation,source})=>({id,lat,lon,name,cat,reservation,source}));
 postMessage({type:'stations',points,status:scheduleStatus});
}
async function load(force=false){
 if(loading)return;loading=true;
 try{
  if(!manifest||force||Date.now()-lastManifest>3600000)await loadDay();
  const key=getKey(now());currentKey=key;
  let keys=[key,getKey(now()+3600),getKey(now()+7200)];
  for(const k of [...cache.keys()])if(!keys.includes(k))cache.delete(k);
  let success=false;
  for(const k of keys){
   if(!manifest.hours[k])continue;
   try{await snapshot(k);success=true;build()}catch(e){if(!success)postMessage({type:'schedule',status:'Jeden zdroj časů se nenačetl'})}
  }
  if(!success){boards.clear();trips.clear();postMessage({type:'stations',points:[],status:'Aktuální soubor jízdních řádů nedostupný'})}
 }catch(e){postMessage({type:'schedule',status:'Jízdní řády nedostupné: '+String(e.message).slice(0,110)})}finally{loading=false}
}
function delayFor(entry,c){
 const t=entry.t;
 if(entry.d.source!=='tr-flixbus'||t[6])return null;
 const matches=(updates.get(t[3])||[]).filter(u=>u.date===t[4]&&now()-u.stamp<=600&&u.stamp<=now()+60&&(!u.start||u.start.split(':').reduce((n,s)=>n*60+Number(s),0)===t[7][0][2]));
 if(matches.length!==1)return null;let u=matches[0];
 if(u.cancel)return {cancelled:true,stamp:u.stamp};
 const x=u.st.find(v=>v.seq===c[3]||(v.seq==null&&v.stop===c[4]));
 if(x?.relationship===1)return {skipped:true,stamp:u.stamp};
 if(x?.relationship===2)return null;
 let delay=x?.d?.delay??x?.a?.delay??(Number.isFinite(x?.d?.time)?x.d.time-t[5]-c[2]:Number.isFinite(x?.a?.time)?x.a.time-t[5]-c[1]:u.delay);
 return Number.isFinite(delay)?{delay,stamp:u.stamp}:null;
}
function summary(x){
 const e=trips.get(x.trip);if(!e)return null;const t=e.t,r=e.r,d=e.d,c=t[7][x.index],dest=d.stops[t[7].at(-1)[0]],prev=delayFor(e,c);
 return {id:e.id,title:r[0],name:r[2],head:t[1]||stopName(dest),origin:stopName(d.stops[t[7][0][0]]),destination:stopName(dest),departure:x.departure,cat:e.cat,reservation:e.reservation,night:e.night,interval:t[6],zone:t[9],cross:t[8],short:t[2],delay:prev,platform:d.stops[c[0]][3]||''};
}
function openBoard(ids){
 const b=ids.map(k=>boards.get(k)).filter(Boolean);if(!b.length)return;
 const n=now(), dep=b.flatMap(v=>v.departures.map(summary).filter(Boolean)).filter(v=>v.departure>=n-900).sort((a,b)=>a.departure-b.departure);
 const seen=new Set(),unique=dep.filter(x=>{const key=[x.id,x.departure].join('|');if(seen.has(key))return false;seen.add(key);return true});
 postMessage({type:'board',ids,station:b[0].name,rows:unique,sourceNames:[...new Set(b.map(x=>manifest?.sources.find(s=>s.id===x.source)?.name||x.source))]})
}
function openTrip(id){
 const e=trips.get(id);if(!e)return;
 const t=e.t,r=e.r,d=e.d;
 postMessage({type:'trip',trip:{id,route:r[0],routeName:r[1],agency:r[2],head:t[1],short:t[2],cat:e.cat,reservation:e.reservation,interval:t[6],cross:t[8],zone:t[9],source:d.source,calls:t[7].map(c=>{const s=d.stops[c[0]];return {name:stopName(s),arr:t[5]+c[1],dep:t[5]+c[2],platform:s[3]||'',delay:delayFor(e,c)}})}})
}
async function refreshDelay(){
 if(Date.now()-lastRT<60000)return;lastRT=Date.now();
 try{
  const r=await fetch('https://rt.flix.baguette.pirnet.si/rt.pb',{cache:'no-store',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('HTTP '+r.status);
  updates=parse(new Uint8Array(await r.arrayBuffer()));rtStatus=updates.size?'Hlášení FlixBus při přesné shodě':'Čerstvá zpoždění nejsou dostupná';
 }catch(e){updates.clear();rtStatus='Zpoždění: zdroj momentálně nedostupný'}
 postMessage({type:'rt',status:rtStatus});
}
let eshotView=null,eshotCatalog=null,eshotPositions=new Map(),eshotBusy=false,eshotCursor=0,eshotLast=0,eshotState='ESHOT: přiblížit İzmir';
function eshotCSV(text){
  text=text.replace(/^\uFEFF/,'');const line=text.split(/\r?\n/,1)[0],sep=[';',',','\t'].sort((a,b)=>line.split(b).length-line.split(a).length)[0];
  const rows=[];let row=[],field='',q=false;
  for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'){if(q&&text[i+1]==='"'){field+='"';i++}else q=!q}
    else if(!q&&ch===sep){row.push(field);field=''}
    else if(!q&&ch==='\n'){row.push(field.replace(/\r$/,''));if(row.some(Boolean))rows.push(row);row=[];field=''}
    else field+=ch}
  if(field||row.length){row.push(field.replace(/\r$/,''));rows.push(row)}
  const keys=(rows.shift()||[]).map(x=>x.trim().toUpperCase());return rows.map(r=>Object.fromEntries(keys.map((k,i)=>[k,(r[i]||'').trim()])));
}
async function eshotText(url){const r=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('HTTP '+r.status);return r.text()}
const eshotNum=v=>v==null||String(v).trim()===''?NaN:Number(String(v).replace(',','.'));
async function eshotLoadCatalog(){
  const prefix='https://openfiles.izmir.bel.tr/211488/docs/eshot-otobus-';
  const [lines,stops]=await Promise.all([eshotText(prefix+'hatlari.csv'),eshotText(prefix+'duraklari.csv')]);
  const names=new Map(eshotCSV(lines).filter(r=>/^\d+$/.test(r.HAT_NO||'')).map(r=>[String(Number(r.HAT_NO)),r.HAT_ADI||r.HAT_NO]));
  const list=[];for(const r of eshotCSV(stops)){const lat=eshotNum(r.ENLEM),lon=eshotNum(r.BOYLAM);if(!(lat>37&&lat<40&&lon>26&&lon<29))continue;const ids=(r.DURAKTAN_GECEN_HATLAR||'').match(/\d+/g)||[];const routes=[...new Set(ids.map(x=>String(Number(x))).filter(x=>names.has(x)))];if(routes.length)list.push({lat,lon,routes})}
  if(!names.size||!list.length)throw Error('formát seznamu linek nebo zastávek');
  return {names,list};
}
async function eshotRefresh(){
  const v=eshotView;if(!v||v.zoom<9||v.n<37||v.s>40||v.e<26||v.w>29){eshotState='ESHOT: přiblížit İzmir';eshotPositions.clear();emitLive();return}
  if(eshotBusy||Date.now()-eshotLast<45000)return;eshotBusy=true;eshotLast=Date.now();
  try{
    if(!eshotCatalog)eshotCatalog=await eshotLoadCatalog();
    const routes=new Set();for(const s of eshotCatalog.list)if(s.lat>=v.s&&s.lat<=v.n&&s.lon>=v.w&&s.lon<=v.e)for(const id of s.routes)routes.add(id);
    const all=[...routes].sort((a,b)=>Number(a)-Number(b));if(!all.length){eshotState='ESHOT: žádná linka v zobrazení';eshotPositions.clear();return}
    const batch=[];for(let i=0;i<Math.min(12,all.length);i++)batch.push(all[(eshotCursor+i)%all.length]);eshotCursor=(eshotCursor+batch.length)%all.length;
    let ok=0;
    for(let i=0;i<batch.length;i+=3)await Promise.all(batch.slice(i,i+3).map(async id=>{
      try{
        const r=await fetch('https://openapi.izmir.bel.tr/api/iztek/hatotobuskonumlari/'+encodeURIComponent(id),{cache:'no-store',signal:AbortSignal.timeout(10000)});
        if(r.status===204){ok++;for(const [k,p] of eshotPositions)if(p.line===id)eshotPositions.delete(k);return}
        if(!r.ok)throw Error('HTTP '+r.status);const data=await r.json();if((data.HataMesaj||data.HataMesajı)||!Array.isArray(data.HatOtobusKonumlari))throw Error('neplatná odpověď');
        ok++;const read=Date.now()/1000;
        for(const [k,p] of eshotPositions)if(p.line===id)eshotPositions.delete(k);
        for(const b of data.HatOtobusKonumlari){const lat=eshotNum(b.KoorX),lon=eshotNum(b.KoorY),vehicle=String(b.OtobusId??'');if(!vehicle||!(/^[\w-]{1,60}$/.test(vehicle))||!(lat>37&&lat<40&&lon>26&&lon<29))continue;
          eshotPositions.set(vehicle,{id:'eshot-live|'+vehicle,line:id,lat,lon,read,cat:'bus',source:'eshot-live',delay:null,next:'neznámá',quality:'Poloha vozidla vrácená oficiálním API; čas měření zdroj neuvádí',name:eshotCatalog.names.get(id)||id});
        }
      }catch(e){}
    }));
    eshotState='ESHOT: '+ok+'/'+batch.length+' dotázaných linek; výřez z '+all.length;
  }catch(e){eshotState='ESHOT API nedostupné: '+String(e.message||e).slice(0,90)}
  finally{eshotBusy=false;emitLive()}
}
function eshotRows(){
  const now=Date.now()/1000,out=[];for(const [k,p] of eshotPositions){if(now-p.read>90){eshotPositions.delete(k);continue}if(!eshotView||eshotView.zoom<9)continue;out.push(p)}return out;
}



function emitLive(){postMessage({type:'live',points:eshotRows(),status:eshotState})}
onmessage=e=>{
 const m=e.data;
 if(m.type==='load'){load(true);refreshDelay()}
 if(m.type==='tick'){if(currentKey!==getKey(now()))load();else if(manifest&&cache.size)build();emitLive()}
 if(m.type==='live'){refreshDelay();eshotRefresh()}
 if(m.type==='view'){eshotView=m.view;eshotRefresh()}
 if(m.type==='board')openBoard(m.ids);
 if(m.type==='trip')openTrip(m.id);
};
