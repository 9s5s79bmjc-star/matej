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
async function live(){if(!cfg?.rt||rtBusy)return;rtBusy=true;try{let ok=false;for(const url of [cfg.rt,cfg.rtFallback].filter(Boolean)){try{const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('HTTP '+r.status);const fresh=parse(new Uint8Array(await r.arrayBuffer()));if(!fresh.size)continue;realtime=fresh;rtState=(url===cfg.rt?'GTFS-RT':'GTFS-RT záloha')+': '+realtime.size+' čerstvých hlášení';ok=true;break}catch(e){}}if(!ok)throw Error('Bez čerstvých hlášení')}catch(e){realtime.clear();rtState='bez dostupných čerstvých živých hlášení'}finally{rtBusy=false;tick()}}
function match(id,date,start,back,frequency){if(!id)return null;const a=(realtime.get(id)||[]).filter(u=>Date.now()/1000-u.stamp<=600&&(u.date===date||(!u.date&&!back&&!frequency))&&(!frequency||u.start===start));return a.length===1?a[0]:null}
function startText(n){return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':')}
function delayInfo(u,calls,j){if(!u)return {delay:null,pred:null};let d=Number.isFinite(u.delay)?u.delay:null,pred=null;for(let k=0;k<calls.length;k++){const c=calls[k];const a=u.st.find(v=>v.seq!=null?c[3]===v.seq:(v.stop&&v.stop===c[4]&&calls.filter(z=>z[4]===v.stop).length===1));if(!a||a.relationship===1||a.relationship===2)continue;const v=a.d?.delay??a.a?.delay;if(!Number.isFinite(v))continue;if(k<=j)d=v;else if(pred==null)pred=v}return {delay:d,pred,rtStamp:u.stamp}}
let cfg, data;const fmt=new Map();function tick(){if(!data)return;const d=new Date(),p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:data.zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(d).map(x=>[x.type,x.value]));const key=p.year+p.month+p.day;const day=data.dates.indexOf(key);if(day<0){postMessage({rows:[],status:'Platnost dat skončila'});return}const now=+p.hour*3600+ +p.minute*60+ +p.second,out=[];for(let i=0;i<data.trips.length;i++){const [ri,head,short,mask,calls,freq,tripId]=data.trips[i],r=data.routes[ri],first=calls[0][2],last=calls.at(-1)[1];for(let back=0;back<=Math.max(1,Math.floor(last/86400));back++){if(!mask[day-back])continue;const n=now+back*86400,shifts=[];if(freq.length){for(const [a,b,step,exact] of freq){if(!exact||step<=0)continue;let k0=Math.max(0,Math.ceil((n-(last-first)-a)/step)),k1=Math.floor((n-a)/step);for(let k=k0;k<=k1&&k-k0<200;k++)if(a+k*step<b)shifts.push([a+k*step-first,!exact])}}else shifts.push([0,false]);for(const [shift,interval] of shifts){const u=match(tripId,data.dates[day-back],startText(first+shift),back,!!freq.length);if(u?.cancel)continue;const baseDelay=Number.isFinite(u?.delay)?u.delay:0;const t=n-shift-baseDelay;if(t<first||t>last)continue;let j=0;while(j<calls.length-1&&t>=calls[j+1][1])j++;const s=data.stops[calls[j][0]],next=data.stops[calls[Math.min(j+1,calls.length-1)][0]];const di=delayInfo(u,calls,j);const outsideSI=stop=>{const lat=Number(stop?.[1]),lon=Number(stop?.[2]);return Number.isFinite(lat)&&Number.isFinite(lon)&&(lat<45.42||lat>46.89||lon<13.37||lon>16.62)};const international=r[3]==='bus'&&calls.some(c=>outsideSI(data.stops[c[0]]));let night=false;for(let day=Math.floor((first+shift)/86400)-1;day<=Math.floor((last+shift)/86400);day++)if(first+shift<day*86400+108000&&last+shift>day*86400+79200)night=true;out.push({id:i+':'+back+':'+shift,lat:s[1],lon:s[2],quality:'Poslední plánovaná zastávka; skutečná poloha neznámá',interval,night,international,...di,sleeper:r[3]==='rail'&&[short,r[0]].some(x=>/^(?:EN\\s*)?(414|415|40414|40465|40237)$/i.test(String(x).trim())),trainName:short,route:{name:r[0],long:r[1],agency:r[2],mode:r[3]},head,next:next[0],stops:calls.map(c=>({name:data.stops[c[0]][0],platform:data.stops[c[0]][3],a:c[1]+shift,d:c[2]+shift}))})}}}postMessage({rows:out,status:'Připravená data: '+out.length+' spojů'+(cfg.rt?' · '+rtState:'')})}onmessage=async e=>{try{if(e.data.type==='tick'){tick();return}cfg=e.data.cfg;if(e.data.buffer){throw Error('Pro import ZIP použij původní verzi')}postMessage({status:'Načítám připravený jízdní řád…'});let last;data=null;const key=new Intl.DateTimeFormat('sv-SE',{timeZone:cfg.zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).replace(/-/g,'');const path=cfg.snapshot.replace(/^\.\//,'');for(const url of ['https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/'+path,cfg.snapshot])try{let r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(!d.dates?.includes(key))throw Error('Kalendář nezahrnuje dnešek');data=d;break}catch(e){last=e}if(!data)throw last;tick();if(cfg.rt){clearInterval(rtTimer);live();rtTimer=setInterval(live,30000)}}catch(e){postMessage({status:'Připravená data nedostupná: '+e.message,error:true})}};