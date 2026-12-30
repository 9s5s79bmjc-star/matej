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

async function freshRadarFetch(input,options={}){const u=new URL(input,location.href);const prefix="/matej/";let urls=[u.href];if(u.hostname==="9s5s79bmjc-star.github.io"&&u.pathname.startsWith(prefix)){const r="https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/"+u.pathname.slice(prefix.length)+u.search;urls=[r,u.href]}let last;for(const url of urls)try{const r=await fetch(url,{...options,cache:"no-store",signal:AbortSignal.timeout(options.timeout||60000)});if(r.ok)return r;last=Error("HTTP "+r.status)}catch(e){last=e}throw last||Error("Data nedostupná")}
let data,source,clockFormatter,usedStops;
const D=86400,dayKeys=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
function dates(ms,more=false){let p=Object.fromEntries(clockFormatter.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));let ds=Date.UTC(+p.year,+p.month-1,+p.day),clock=+p.hour*3600+ +p.minute*60+ +p.second;return (source?.id==="ktz-legacy"?(more?[-1,0,1,2,3,4,5]:[0,1,2,3,4,5]):(more?[-1,0,1,2]:[0,1,2])).map(n=>{let d=new Date(ds-n*86400000);return {key:+d.toISOString().slice(0,10).replace(/-/g,""),weekday:(d.getUTCDay()+6)%7,clock:clock+n*D}});}
function valid(s,d){return !s[4].includes(d.key)&&(s[3].includes(d.key)||s[0]<=d.key&&d.key<=s[1]&&(s[2]&(1<<d.weekday)))}
function replacedTRA(t,d){return source?.id==="tdx"&&data.routes[t[0]][2]===2&&data.routes[t[0]][3]==="交通部臺灣鐵路管理局"&&source.traOfficialDates?.includes(d.key)}
function mode(n){return n===2||n>=100&&n<200||n>=300&&n<400?"rail":n===0||n>=900&&n<1000?"tram":n===1||n>=400&&n<500?"metro":n===4||n>=1000&&n<1100||n>=1200&&n<1300?"ferry":n===6||n===7||n>=1300&&n<1500?"cable":"bus"}
function seq(t){return Array.isArray(t[4])?t[4]:data.patterns[t[4]]}function base(t){return t[6]||0}function shifts(t,clock){let s=seq(t),a=s[0][2]+base(t),b=s.at(-1)[1]+base(t);if(!t[5].length)return clock>=a&&clock<b?[0]:[];let out=[];for(let [s,e,h,exact] of t[5]){if(!exact)continue;for(let k=Math.max(0,Math.floor((clock-(b-a)-s)/h)+1);s+k*h<e&&s+k*h<=clock;k++)out.push(s+k*h-a)}return out}
function kindOf(t,r){let k=mode(r[2]),s=seq(t),a=s[0][2]+base(t),b=s.at(-1)[1]+base(t),night=false;for(let day=Math.floor(a/D)-1;day<=Math.floor(b/D);day++)if(a<day*D+108000&&b>day*D+79200)night=true;const label=(r[0]+' '+r[1]+' '+t[2]);if(k==='rail'&&night&&(b-a>=3600||/night|夜車/i.test(label)))return 'nightrail';if(k==='bus'&&(/night|夜間|夜班/i.test(label)||night&&b-a>=5400))return 'nightbus';if(k==='bus'&&(r[2]===200||r[2]>=200&&r[2]<300))return 'coach';return k}
function location(t,n){let st=seq(t);n-=base(t);for(let j=0;j<st.length-1;j++){let a=st[j],b=st[j+1],A=data.stops[a[0]],B=data.stops[b[0]];if(n<=a[2])return [A[1],A[2],j];if(n<b[1]){if(source?.interpolate&&b[1]>a[2]){let f=Math.max(0,Math.min(1,(n-a[2])/(b[1]-a[2])));return [A[1]+(B[1]-A[1])*f,A[2]+(B[2]-A[2])*f,j+1]}return [A[1],A[2],j+1]}}return null}
function inside(lat,lon,b){return lat>=b[0]&&lat<=b[2]&&(b[1]<=b[3]?lon>=b[1]&&lon<=b[3]:lon>=b[1]||lon<=b[3])}
function tick(m){let days=dates(m.ms),rows=[],count=0,counts={},stops=[];let run=days.map(d=>data.services.map(s=>valid(s,d)));for(let i=0;i<data.trips.length;i++){let t=data.trips[i],r=data.routes[t[0]],kind=kindOf(t,r);for(let n=0;n<days.length;n++){if(!run[n][t[1]]||replacedTRA(t,days[n]))continue;for(let shift of shifts(t,days[n].clock)){let p=location(t,days[n].clock-shift);if(!p)continue;count++;counts[kind]=(counts[kind]||0)+1;if(inside(p[0],p[1],m.bounds))rows.push([i,n,shift,p[0],p[1],kind,r[0],t[2]||data.stops[seq(t).at(-1)[0]][0],p[2]])}}}if(m.zoom>=12||['tdx','tra-ods'].includes(source.id)){for(let i of usedStops){let s=data.stops[i];if(m.zoom<12&&!/^(taipei|banqiao|taoyuan|hsinchu|taichung|changhua|chiayi|tainan|kaohsiung|zuoying|hualien|taitung|yilan|keelung)( main| station| hsr| railway| train station)?$/i.test(s[0]))continue;if(inside(s[1],s[2],m.bounds)){stops.push([i,s[0],s[1],s[2]]);if(stops.length>=400)break}}}postMessage({type:"tick",rows,count,counts,stops,ms:m.ms})}
function detail(m){let t=data.trips[m.i],r=data.routes[t[0]];postMessage({type:"detail",id:m.id,route:r,head:t[2],number:t[3],source:source.name,detailNote:source.detailNote||"",stops:seq(t).map(s=>[data.stops[s[0]][0],s[1]+base(t)+m.shift,s[2]+base(t)+m.shift,data.stops[s[0]][3]]),next:m.next})}
function board(m){let ds=dates(m.ms),rows=[];for(let t of data.trips){let r=data.routes[t[0]],st=seq(t),matches=st.filter((s,i)=>s[0]===m.i&&i<st.length-1);if(!matches.length)continue;for(let d of ds){if(!valid(data.services[t[1]],d)||replacedTRA(t,d))continue;for(let s of matches){if(t[5].length){for(let f of t[5]){if(!f[3])continue;let off=s[2]-st[0][2];let at=f[0]+Math.max(0,Math.ceil((d.clock-f[0]-off)/f[2]))*f[2]+off;if(at-off<f[1]&&at>=d.clock&&at-d.clock<=7200)rows.push([at-d.clock,at,r[0],t[2],r[3]])}}else if(s[2]+base(t)>=d.clock&&s[2]+base(t)-d.clock<=7200)rows.push([s[2]+base(t)-d.clock,s[2]+base(t),r[0],t[2],r[3]])}}}rows.sort((a,b)=>a[0]-b[0]);postMessage({type:"board",id:m.id,station:data.stops[m.i][0],rows:rows.slice(0,30)})}

function stations(){let used=new Set;for(let t of data.trips)for(let s of seq(t))used.add(s[0]);postMessage({type:"stationList",stations:[...used].map(i=>[i,data.stops[i][0]]).sort((a,b)=>a[1].localeCompare(b[1],"en"))})}
function stationBoard(m){const days=dates(m.ms,true),run=days.map(d=>data.services.map(s=>valid(s,d))),out=[];for(let t of data.trips){const st=seq(t),r=data.routes[t[0]],b=base(t);for(let i=0;i<st.length;i++){const s=st[i];if(s[0]!==m.i)continue;for(let j=0;j<days.length;j++){let d=days[j];if(!run[j][t[1]]||replacedTRA(t,d))continue;
function emit(shift){let arr=i===0?null:s[1]+b+shift-d.clock,dep=i===st.length-1?null:s[2]+b+shift-d.clock;if((arr===null||arr<0||arr>21600)&&(dep===null||dep<0||dep>21600))return;let delta=Math.min(arr===null||arr<0?Infinity:arr,dep===null||dep<0?Infinity:dep);out.push({delta,arr,dep,line:r[0],number:t[3],head:t[2]||data.stops[st.at(-1)[0]][0],origin:data.stops[st[0][0]][0],agency:r[3],platform:data.stops[s[0]][3]})}
if(!t[5].length)emit(0);else for(let f of t[5]){if(!f[3])continue;let a=st[0][2]+b,off=s[1]+b-a;for(let n=f[0]+Math.max(0,Math.floor((d.clock-f[0]-off)/f[2]))*f[2];n<f[1]&&n+off-d.clock<=21600;n+=f[2])emit(n-a)}}}}out.sort((a,b)=>a.delta-b.delta);postMessage({type:"stationBoard",station:data.stops[m.i][0],rows:out.slice(0,120),ms:m.ms,id:m.id})}
onmessage=async e=>{try{let m=e.data;if(m.type==="load"){source=m.source;let r=await freshRadarFetch(m.url);if(!r.ok)throw Error("HTTP "+r.status);if(!source.format&&!globalThis.DecompressionStream)throw Error("Prohlížeč nepodporuje rozbalení gzip");if(source.format==="json"){data=await r.json()}else if(source.format==="il-snapshot"){let d=await r.json();let parts=await Promise.all(source.parts.map(async p=>{let f=await freshRadarFetch(new URL(p,m.url));if(!f.ok)throw Error("HTTP "+f.status);return f.json()}));let [groups,pa,pb]=parts;d.patterns=pa.concat(pb);d.trips=[];for(let i=0;i<d.groups.length;i++){let [route,p]=d.groups[i],seq=d.patterns[p];if(seq.length<2||seq.some((x,j)=>x[2]<x[1]||j>0&&x[1]<seq[j-1][2]))continue;for(let [mask,delta] of groups[i]){let at=0;for(let dt of delta){at+=dt;d.trips.push([route,mask,"","",p,[],at])}}}delete d.groups;data=d}else{let buf=await r.arrayBuffer();data=await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).json();}usedStops=new Set();for(const t of data.trips)for(const s of seq(t))usedStops.add(s[0]);clockFormatter=new Intl.DateTimeFormat("en-GB",{timeZone:data.zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});postMessage({type:"ready"})}else if(data&&m.type==="tick")tick(m);else if(data&&m.type==="detail")detail(m);else if(data&&m.type==="board")board(m);else if(data&&m.type==="stationList")stations();else if(data&&m.type==="stationBoard")stationBoard(m)}catch(e){postMessage({type:"error",error:String(e.message||e)})}};
