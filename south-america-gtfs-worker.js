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
    return {raw,opts:{method:'GET',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',headers,signal:init?.signal??input?.signal,cache:init?.cache??input?.cache??'default'}};
  }
  g.fetch=async function(input,init){
    const c=candidate(input,init);
    if(c){
      try{
        const r=await nativeFetch(c.raw,c.opts);
        if(r.ok)return r;
      }catch(e){
        if(c.opts.signal?.aborted)throw e;
      }
    }
    return nativeFetch(input,init);
  };
})();

importScripts('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js','https://cdn.jsdelivr.net/npm/papaparse@5.4.1/papaparse.min.js');
let stops={},routes={},agency={},trips={},times={},shapes={},freq={},services={},loaded=false;const num=s=>s!==''&&s!=null?Number(s):NaN;const sec=s=>{if(!s||!/^\d{1,3}:\d\d:\d\d$/.test(s))return NaN;const [h,m,z]=s.split(':').map(Number);return h*3600+m*60+z};
let cfg={};
function local(d){const parts=new Intl.DateTimeFormat('en-GB',{timeZone:cfg.zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(d));return Object.fromEntries(parts.map(p=>[p.type,p.value]))}const dateAt=(d,offset=0)=>{const a=local(d),v=new Date(Date.UTC(+a.year,+a.month-1,+a.day+offset));return [v.toISOString().slice(0,10).replace(/-/g,''),v.getUTCDay()]};const days=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];let dayKey='',windowStart=0;
function mode(r){let n=Number(r.route_type);return n===0||n>=900&&n<1000?'tram':n===1||n>=400&&n<500?'metro':n===2||n>=100&&n<200?'rail':n===4||n>=1000&&n<1200?'ferry':n===3||n===11||n>=200&&n<300||n>=700&&n<900?'bus':'other'}
async function start(buf){loaded=false;stops={};routes={};agency={};trips={};times={};shapes={};freq={};services={};let zip=await JSZip.loadAsync(buf);async function read(name,fn){let f=zip.file(name+'.txt')||Object.values(zip.files).find(x=>x.name.endsWith('/'+name+'.txt'));if(!f)return;if(!cfg.compactMobile){let s=await f.async('string');Papa.parse(s,{header:true,skipEmptyLines:true,step:r=>fn(r.data)});return;}
/* Stream CSV from the ZIP in bounded chunks, preserving quoted newlines. */
await new Promise((resolve,reject)=>{
  let fields=null,carry='',quoted=false;
  function consume(block){if(!block)return;let parsed=Papa.parse(block,{header:false,delimiter:',',skipEmptyLines:true});for(let vals of parsed.data){if(!fields){fields=vals;fields[0]=fields[0].replace(/^\uFEFF/,'');continue;}let row={};for(let i=0;i<fields.length;i++)row[fields[i]]=vals[i]??'';fn(row);}}
  const stream=f.internalStream('string');
  stream.on('data',chunk=>{try{let boundary=-1;for(let i=0;i<chunk.length;i++){if(chunk[i]==='"')quoted=!quoted;else if(chunk[i]==='\n'&&!quoted)boundary=i;}if(boundary>=0){consume(carry+chunk.slice(0,boundary+1));carry=chunk.slice(boundary+1);}else carry+=chunk;}catch(e){stream.pause();reject(e);}})
  .on('error',reject).on('end',()=>{try{consume(carry);resolve();}catch(e){reject(e);}}).resume();
});}
postMessage({status:'Zpracovávám zastávky a kalendář…'});await read('stops',r=>{let lat=num(r.stop_lat),lon=num(r.stop_lon);if(Number.isFinite(lat)&&Number.isFinite(lon))stops[r.stop_id]={lat,lon,name:r.stop_name,platform:r.platform_code||''}});if(cfg.stopsOnly){postMessage({rows:Object.entries(stops).map(([id,s])=>({id,lat:s.lat,lon:s.lon,quality:cfg.note,route:{name:s.name,agency:cfg.name,mode:'stop'},stops:[],next:''})),ready:true,status:'Zastávky načteny – nejde o vozidla'});return}await read('agency',r=>agency[r.agency_id||'']=r.agency_name);await read('routes',r=>routes[r.route_id]={name:r.route_short_name||r.route_long_name||r.route_id,long:r.route_long_name,agency:agency[r.agency_id||''],mode:mode(r)});
const now=Date.now(),dates=[dateAt(now),dateAt(now,-1),dateAt(now,-2),dateAt(now,-3)];dayKey=dates[0][0];await read('calendar',r=>{services[r.service_id]=dates.map(([d,w])=>r.start_date<=d&&d<=r.end_date&&r[days[w]]==='1')});await read('calendar_dates',r=>{let a=services[r.service_id]||[false,false,false,false];dates.forEach(([d],i)=>{if(r.date===d)a[i]=r.exception_type==='1'});services[r.service_id]=a});await read('trips',r=>{const s=services[r.service_id],route=routes[r.route_id];if(s?.some(Boolean)&&route)trips[r.trip_id]={id:r.trip_id,r:route,shape:r.shape_id,head:r.trip_headsign,service:s}});
postMessage({status:'Zpracovávám skutečné jízdní řády…'});await read('frequencies',r=>{if(trips[r.trip_id]){(freq[r.trip_id]||=[]).push({start:sec(r.start_time),end:sec(r.end_time),step:num(r.headway_secs),exact:r.exact_times==='1'})}});
if(cfg.compactMobile){
  /* Retain every trip that can run during the next hour, plus a buffer.
     The calendar and overnight rules are the same as the full worker. */
  const ranges=Object.create(null),dt=local(Date.now()),clock=+dt.hour*3600+ +dt.minute*60+ +dt.second;
  windowStart=Date.now();
  await read('stop_times',r=>{if(!trips[r.trip_id]||!stops[r.stop_id])return;let a=sec(r.arrival_time),d=sec(r.departure_time);if(!Number.isFinite(a))a=d;if(!Number.isFinite(d))d=a;if(!Number.isFinite(a)||!Number.isFinite(d))return;let range=ranges[r.trip_id];if(!range)ranges[r.trip_id]=[Math.min(a,d),Math.max(a,d)];else{range[0]=Math.min(range[0],a,d);range[1]=Math.max(range[1],a,d);}});
  for(const [id,t] of Object.entries(trips)){let r=ranges[id],keep=false;
    if(r){let spans=freq[id]?.length?freq[id].map(f=>[f.start,f.end+Math.max(0,r[1]-r[0])]):[r];for(let day=0;day<4&&!keep;day++){if(!t.service[day])continue;let n=clock+day*86400;keep=spans.some(x=>x[0]<=n+5400&&x[1]>=n-600);}}
    if(!keep){delete trips[id];delete freq[id];}
  }
}
await read('stop_times',r=>{if(!trips[r.trip_id]||!stops[r.stop_id])return;let a=sec(r.arrival_time),d=sec(r.departure_time);if(!Number.isFinite(a))a=d;if(!Number.isFinite(d))d=a;if(!Number.isFinite(a)||!Number.isFinite(d))return;(times[r.trip_id]||=[]).push({s:r.stop_id,a,d,q:Number(r.stop_sequence),dist:num(r.shape_dist_traveled)})});
for(const [id,t] of Object.entries(times))t.sort((a,b)=>a.q-b.q);
const used=new Set(Object.values(trips).map(t=>t.shape).filter(Boolean));postMessage({status:'Načítám skutečné tvary tras…'});if(!cfg.compactMobile)await read('shapes',r=>{if(!used.has(r.shape_id))return;let lat=num(r.shape_pt_lat),lon=num(r.shape_pt_lon);if(Number.isFinite(lat)&&Number.isFinite(lon))(shapes[r.shape_id]||=[]).push({lat,lon,q:Number(r.shape_pt_sequence),d:num(r.shape_dist_traveled)})});for(const a of Object.values(shapes))a.sort((x,y)=>x.q-y.q);loaded=true;postMessage({status:'Jízdní řády načteny',ready:true});tick()}
function pos(t,a,b,p){const s=stops[a.s],e=stops[b.s],sh=shapes[t.shape];if(!sh||sh.length<2)return {lat:s.lat+(e.lat-s.lat)*p,lon:s.lon+(e.lon-s.lon)*p,quality:'přibližný odhad mezi dvěma plánovanými zastávkami'};if(Number.isFinite(a.dist)&&Number.isFinite(b.dist)&&b.dist>a.dist&&Number.isFinite(sh[0].d)&&Number.isFinite(sh[sh.length-1].d)&&a.dist>=sh[0].d&&b.dist<=sh[sh.length-1].d){const x=a.dist+p*(b.dist-a.dist);let l=0,h=sh.length-1;while(h-l>1){let m=(l+h)>>1;if(sh[m].d<=x)l=m;else h=m}const A=sh[l],B=sh[h],f=B.d>A.d?Math.min(1,Math.max(0,(x-A.d)/(B.d-A.d))):0;return {lat:A.lat+(B.lat-A.lat)*f,lon:A.lon+(B.lon-A.lon)*f,quality:'odhad po tvaru trasy'}}return {lat:s.lat+(e.lat-s.lat)*p,lon:s.lon+(e.lon-s.lon)*p,quality:'přibližný odhad mezi dvěma plánovanými zastávkami'}}
function tick(){if(!loaded)return;const now=Date.now(),d=dateAt(now)[0];if(cfg.compactMobile&&now-windowStart>3600000){loaded=false;postMessage({status:'Obnovuji časové okno'});return;}if(d!==dayKey){loaded=false;postMessage({status:'Nový místní den, obnov stránku.'});return}const dt=local(now),clock=+dt.hour*3600+ +dt.minute*60+ +dt.second,out=[];for(const t of Object.values(trips)){const a=times[t.id];if(!a||a.length<2)continue;const first=a[0].d,last=a[a.length-1].a;if(last<first)continue;for(let day=0;day<4;day++){if(!t.service[day])continue;const n=clock+day*86400;let shifts=[];if(freq[t.id]){for(const f of freq[t.id]){if(!Number.isFinite(f.step)||f.step<=0)continue;let k0=Math.max(0,Math.ceil((n-(last-first)-f.start)/f.step)),k1=Math.floor((n-f.start)/f.step);for(let k=k0;k<=k1&&k-k0<200;k++){let x=f.start+k*f.step;if(x<f.end)shifts.push({v:x-first,interval:!f.exact})}}}else shifts=[{v:0,interval:false}];for(const shift of shifts){const n0=n-shift.v;if(n0<first||n0>=last)continue;let j=0;while(j<a.length-1&&n0>a[j+1].a)j++;const A=a[j],B=a[Math.min(j+1,a.length-1)];if(!A||!B)continue;let v=n0<=A.d?{...stops[A.s],quality:'plánovaná zastávka'}:pos(t,A,B,Math.max(0,Math.min(1,(n0-A.d)/Math.max(1,B.a-A.d))));out.push({id:t.id+':'+day+':'+shift.v,lat:v.lat,lon:v.lon,quality:v.quality,interval:shift.interval,route:t.r,head:t.head,trip:t.id,shift:shift.v,next:stops[B.s].name,stops:a.map(x=>({name:stops[x.s].name,platform:stops[x.s].platform,a:x.a+shift.v,d:x.d+shift.v}))})}}}postMessage({rows:out})}
onmessage=async e=>{try{if(e.data.type==='tick'){tick();return}cfg=e.data.cfg;let b=e.data.buffer;if(!b){for(const u of cfg.urls){try{postMessage({status:'Stahuji data…'});let r=await fetch(u,{signal:AbortSignal.timeout(u.startsWith('./')?45000:90000)});if(!r.ok)throw Error('HTTP '+r.status);b=await r.arrayBuffer();const v=new Uint8Array(b,0,Math.min(4,b.byteLength));if(v[0]!==80||v[1]!==75){b=null;throw Error('Není ZIP')}break}catch(err){b=null;}}}if(!b)throw Error('Zdroj nedostupný. Ve Zdroje lze ručně importovat ZIP.');await start(b)}catch(e){postMessage({status:'Chyba: '+e.message,error:true})}};