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

let realtime=new Map(),rtState='čeká na živá data',rtBusy=false,rtTimer=null;
function* fields(b){let i=0;function vi(){let n=0,m=1,lo=0;for(let k=0;i<b.length&&k<10;k++){const x=b[i++];n+=(x&127)*m;m*=128;if(k<5)lo|=(x&127)<<(k*7);if(x<128)return [n,lo|0]}throw Error('protobuf')}while(i<b.length){let k=vi()[0],n=Math.floor(k/8),w=k%8;if(!n)throw Error('protobuf');if(w===0){const [v,lo]=vi();yield {n,v,lo}}else if(w===2||w===5||w===1){const l=w===2?vi()[0]:w===5?4:8;if(i+l>b.length)throw Error('protobuf');yield {n,b:b.subarray(i,i+l)};i+=l}else throw Error('protobuf')}}const dec=new TextDecoder(),str=b=>b?dec.decode(b):'';
function event(b){let o={};for(const f of fields(b)){if(f.n===1)o.delay=f.lo;if(f.n===2)o.time=f.v}return o}
function parse(b){let stamp=0,updates=[];for(const f of fields(b)){if(f.n===1&&f.b)for(const x of fields(f.b))if(x.n===3)stamp=x.v;if(f.n!==2||!f.b)continue;for(const e of fields(f.b)){if(e.n!==3||!e.b)continue;let u={id:'',date:'',start:'',cancel:false,st:[],stamp:0};for(const x of fields(e.b)){if(x.n===1&&x.b)for(const d of fields(x.b)){if(d.n===1)u.id=str(d.b);if(d.n===2)u.start=str(d.b);if(d.n===3)u.date=str(d.b);if(d.n===4)u.cancel=d.v===3||d.v===7;}if(x.n===2&&x.b){let s={};for(const a of fields(x.b)){if(a.n===1)s.seq=a.v;if(a.n===2&&a.b)s.a=event(a.b);if(a.n===3&&a.b)s.d=event(a.b);if(a.n===4)s.stop=str(a.b);if(a.n===5)s.relationship=a.v}u.st.push(s)}if(x.n===4)u.stamp=x.v;if(x.n===5)u.delay=x.lo}if(u.id)updates.push(u)}}let map=new Map(),now=Date.now()/1000;for(const u of updates){u.stamp=u.stamp||stamp;if(!u.stamp||u.stamp<now-600||u.stamp>now+60)continue;let a=map.get(u.id)||[];a.push(u);map.set(u.id,a)}return map}

let manifest=null,datasets=[],active=new Map(),hour='',loading=false,rtBusy2=false,rtStatus='čeká na živá data';
const root='./japonsko-data/',raw='https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/japonsko-data/';
function hourKey(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).format(new Date()).replace(/-/g,'').replace(' ','-').slice(0,11)}
async function fetchFile(name,kind,hourKeyRequired=null){let err;for(const prefix of [raw,root])try{const r=await fetch(prefix+name,{cache:'no-cache',signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error('HTTP '+r.status);if(kind==='json'){const d=await r.json();if(hourKeyRequired&&!d.hours?.[hourKeyRequired])throw Error('Kalendář bez aktuální hodiny');return d;}const stream=r.body.pipeThrough(new DecompressionStream('gzip'));return await new Response(stream).text()}catch(e){err=e}throw err}
async function load(force=false){if(loading)return;loading=true;try{const key=hourKey();if(!manifest||force||!manifest.hours[key]){manifest=await fetchFile('manifest.json','json',key);postMessage({manifest})}if(!manifest.hours[key])throw Error('Pro aktuální hodinu nejsou data');const text=await fetchFile(manifest.hours[key],'gzip');datasets=text.trim().split('\n').filter(Boolean).map(JSON.parse);hour=key;tick()}catch(e){postMessage({error:String(e.message||e)});}finally{loading=false}}
async function liveJP(){if(rtBusy2)return;rtBusy2=true;try{const r=await fetch('https://mkuran.pl/gtfs/tokyo/rail_positions.pb',{cache:'no-store',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('HTTP '+r.status);realtime=parse(new Uint8Array(await r.arrayBuffer()));rtStatus=realtime.size+' čerstvých hlášení Tokio'}catch(e){realtime.clear();rtStatus='živá data Tokio nedostupná'}finally{rtBusy2=false;tick()}}
function matchJP(k,date,base,interval){if(interval)return null;const arr=(realtime.get(k)||[]).filter(u=>u.date===date&&Date.now()/1000-u.stamp<=600);return arr.length===1?arr[0]:null}
function calcDelay(u,calls,j){if(!u)return null;let d=Number.isFinite(u.delay)?u.delay:null;for(let i=0;i<=j;i++){const c=calls[i];const x=u.st.find(v=>v.seq===c[3]||(v.seq==null&&v.stop===c[4]));if(x&&x.relationship!==1&&x.relationship!==2){const n=x.d?.delay??x.a?.delay;if(Number.isFinite(n))d=n}}return d}
function category(r,short,head,begin,finish){const n=(r[0]+' '+r[1]+' '+short+' '+head);let night=false;for(let d=Math.floor(begin/86400)-1;d<=Math.floor(finish/86400);d++)if(begin<d*86400+108000&&finish>d*86400+79200)night=true;if(r[3]==='rail'&&/新幹線|shinkansen/i.test(n))return 'shinkansen';if(r[3]==='rail'&&/サンライズ|sunrise|寝台/i.test(n))return 'sleeper';if(r[3]==='bus'&&/空港|airport|limousine/i.test(n))return 'airportbus';if(r[3]==='bus'&&night)return 'nightbus';if(r[3]==='bus'&&/高速|highway|express bus/i.test(n))return 'coach';return r[3]}
function tick(){if(hour!==hourKey()){if(!loading)load();return}const now=Date.now()/1000,out=[];active.clear();for(const d of datasets){for(const t of d.trips){const [ri,head,short,k,date,base,interval,calls]=t,r=d.routes[ri],first=calls[0][2],last=calls.at(-1)[1];const u=d.source==='tokyo-rail'?matchJP(k,date,base,interval):null;if(u?.cancel)continue;const local=now-base;const initial=Number.isFinite(u?.delay)?u.delay:0;if(local<first+initial-1800||local>last+initial+1800)continue;let j=0;while(j<calls.length-1&&local-initial>=calls[j+1][1])j++;let delay=calcDelay(u,calls,j),n=local-(delay??initial);if(n<first||n>last)continue;j=0;while(j<calls.length-1&&n>=calls[j+1][1])j++;const s=d.stops[calls[j][0]],next=d.stops[calls[Math.min(j+1,calls.length-1)][0]];const id=d.source+'|'+k+'|'+base;const cat=category(r,short,head,first+(base%86400+32400)%86400,last+(base%86400+32400)%86400);out.push({id,lat:s[1],lon:s[2],cat,delay,next:next[0],source:d.source});active.set(id,{d,t,delay,cat,next:next[0]})}}postMessage({rows:out,rtStatus})}
onmessage=e=>{const m=e.data;if(m.type==='load'){load(true);liveJP()}if(m.type==='tick')tick();if(m.type==='live')liveJP();if(m.type==='detail'){const x=active.get(m.id);if(!x)return;const {d,t,delay,cat,next}=x;const [ri,head,short,k,date,base,interval,calls]=t;postMessage({detail:{id:m.id,route:d.routes[ri],head,short,source:d.source,cat,next,delay,interval,stops:calls.map(c=>[d.stops[c[0]][0],base+c[1],base+c[2],d.stops[c[0]][3]])}})}};
