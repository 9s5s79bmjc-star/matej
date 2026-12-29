'use strict';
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


// Parse large public timetable files off the map's UI thread.
const airport=/flughafen wien|vienna airport|wien airport|airport vienna|city airport train|(^|\s)CAT($|\s)|\bVA[LB]\s?[1-5]\b/i;
const now=()=>Date.now()/1000;
const valid=p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180;
function kind(mode,name,from,to){if(airport.test([name,from,to].join(' ')))return 'airport';if(/SUBWAY|METRO/.test(mode))return 'metro';if(mode==='TRAM')return 'tram';if(mode==='COACH'||/NIGHT_RAIL|HIGHSPEED|LONG_DISTANCE/.test(mode))return 'coach';if(/RAIL|SUBURBAN/.test(mode))return 'rail';if(/BUS|FLEX/.test(mode))return 'bus';if(mode==='FERRY')return 'ferry';return 'other';}
function within(p){return valid(p)&&p[0]>=47.65&&p[0]<=48.9&&p[1]>=15.4&&p[1]<=17.9;}
function viennaDay(offset){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Vienna',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));const noon=new Date(Date.UTC(+parts.year,+parts.month-1,+parts.day+offset,12)),day=noon.toISOString().slice(0,10),tz=new Intl.DateTimeFormat('en',{timeZone:'Europe/Vienna',timeZoneName:'shortOffset'}).formatToParts(noon).find(p=>p.type==='timeZoneName').value,h=Number(tz.replace('GMT',''))||0;return {day,epoch:(noon.getTime()-43200000-h*3600000)/1000};}
async function fetchSnapshot(key){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000);let r,bytes;try{r=await fetch('./viden-data/'+key+'.json.gz',{cache:'default',signal:controller.signal});if(!r.ok)throw Error('GTFS '+r.status);bytes=new Uint8Array(await r.arrayBuffer());}finally{clearTimeout(timer);}
 const plain=bytes[0]===31&&bytes[1]===139?await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json():JSON.parse(new TextDecoder().decode(bytes));
 if(!Array.isArray(plain.trips)||!Array.isArray(plain.starts)||!Array.isArray(plain.stops)||!plain.dates?.includes(viennaDay(0).day.replace(/-/g,'')))throw Error('Neaktuální záložní GTFS');
 return plain;
}
function officialTrips(data){
 const rows=[],time=now(),min=time-3600,max=time+7200,stamp=viennaDay(0).day;
 for(const trip of data.trips){
  const [id,name,agency,mode,days,shape,st,freq,head]=trip;
  if(!Array.isArray(st)||st.length<2||!Array.isArray(days)||mode==='AIRPLANE')continue;
  if(stamp>='2026-09-07'&&stamp<='2027-10-31'&&/RAIL|SUBURBAN/.test(mode)&&/^CAT(?:\s|$)/i.test(name))continue;
  let offsets=[{shift:0,frequency:false}];
  if(freq?.length){offsets=[];for(const [a,b,h,exact] of freq){if(h<=0)continue;for(let start=a;start<b;start+=h)offsets.push({shift:start-st[0][2],frequency:!exact});}}
  for(const d of days){const epoch=data.starts[d];if(!Number.isFinite(epoch))continue;
   for(const {shift,frequency} of offsets){
    const fromTime=epoch+shift+st[0][2],toTime=epoch+shift+st.at(-1)[1];
    if(toTime<min||fromTime>max)continue;
    const details=st.map(a=>{const p=data.stops[a[0]];return {name:p?.[0]||'?',point:p?[p[1],p[2]]:null,track:p?.[3],arrival:epoch+shift+a[1],departure:epoch+shift+a[2]};});
    if(!details.some(a=>within(a.point)))continue;
    const t={id:'GTFS:'+data.key+':'+id+':'+d+':'+shift,name,agency,mode,kind:kind(mode,name,details[0].name,details.at(-1).name),official:true,officialKey:data.key,source:data.source,sourceUrl:data.key==='wienerlinien'?'https://www.wienerlinien.at/de/open-data':data.key.startsWith('idsbk')?'https://www.idsbk.sk/system/open-data/':data.key==='idsjmk'?'https://www.idsjmk.cz/':data.key==='czptt'?'https://motis.obehy.cz/':'https://data.mobilitaetsverbuende.at/',details,start:fromTime,end:toTime,stops:st.map(a=>[null,null,null,null,null,a[3]]),shape:data.shapes?.[shape],frequency,head};
    rows.push(t);
   }
  }
 }
 return rows;
}

self.onmessage=async()=>{
 const keys=['vor','rail','wienerlinien','idsbk-city','idsbk-region','idsjmk','czptt','hu-mav','hu-gysev','hu-bus','hu-regional','hu-gyor','hu-sopron','hu-moson'];
 let eastNames=null,huBus=false;
 for(const key of keys){
  if(huBus&&['hu-regional','hu-gyor','hu-sopron','hu-moson'].includes(key))continue;
  try{
   let data=await fetchSnapshot(key);
   if(key==='vor')eastNames=new Set(data.trips.map(t=>t[1]+'|'+t[3]));
   if(key==='wienerlinien'&&eastNames)data.trips=data.trips.filter(t=>!eastNames.has(t[1]+'|'+t[3]));
   const rows=officialTrips(data);
   if(key==='hu-bus')huBus=true;
   self.postMessage({key,rows});
  }catch(e){self.postMessage({key,error:String(e)});}
 }
 self.postMessage({done:true});
};
