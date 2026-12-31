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
