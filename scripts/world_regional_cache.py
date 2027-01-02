"""Collect recent, clearly labelled regional radar snapshots for coverage gaps.
Uses only our existing public source views; no guessed departures or GPS claims.
The world timetable cache remains the preferred source when it contains positions."""
import asyncio, gzip, json, math, sys, time, urllib.parse, urllib.request, re
from collections import defaultdict
from pathlib import Path
from playwright.async_api import async_playwright

BASE="https://9s5s79bmjc-star.github.io/matej/"
COLLECTOR=BASE+"__world_cache_collector__.html"
CALENDAR="https://raw.githubusercontent.com/9s5s79bmjc-star/matej/world-overview-cache-v1/world-overview.json.gz"
BINS=0.5
MODES={"rail","bus","tram","metro","ferry"}
# National/combined feeds take precedence over overlapping city or duplicate views
# at world scale; the full local view still opens while zooming.
PARENT={"České kraje":"Česko a Praha","Gdańsk":"Polsko a Ukrajina","Riga":"Pobaltí","Londýn":"Velká Británie","Milán":"Itálie","Pisa":"Itálie","Bologna":"Itálie","Řím":"Itálie","Toledo":"Španělsko","Sarajevo":"Bosna a Hercegovina","RegioJet":"RegioJet a FlixBus","Noční vlaky a busy":"Mezinárodní autobusy","Austrálie GPS":"Austrálie"}
DIRECT={"Brazílie","Chile","Egypt","Jihoafrická republika","Keňa","Kolumbie","Maroko","Paraguay","Peru","Uruguay"}
def get_catalog():
    text=Path("world-transport.js").read_text(encoding="utf-8")
    mat=re.search(r"const catalog\s*=\s*(\[\[.*?\]\])\.map\(",text,re.S)
    if not mat:raise RuntimeError("Cannot read regional catalog")
    return [dict(id="s"+str(i),name=r[0],path=r[1],s=r[2],w=r[3],n=r[4],e=r[5]) for i,r in enumerate(json.loads(mat.group(1)))]

def calendar_coverage():
    try:
        req=urllib.request.Request(CALENDAR,headers={"User-Agent":"Matej-world-overview/1.0"})
        with urllib.request.urlopen(req,timeout=25) as f:d=json.loads(gzip.decompress(f.read()))
        i=int((time.time()-d["start"])//d["step"])
        return {c["name"] for c in d["countries"] if 0<=i<len(c["frames"]) and c["frames"][i]}
    except Exception as e:
        print("Timetable cache unavailable:",str(e)[:150],flush=True);return set()

SCRIPT=r"""async (s)=>{
 const tag='matej-world-v1';
 const frame=document.createElement('iframe');
 frame.name='matej-world:'+s.id;
 frame.style.cssText='position:absolute;inset:0;width:100%;height:100%;border:0';
 let u=new URL(s.path,location.href);
 u.searchParams.set('worldRadar','1');
 u.searchParams.set('overviewCache','1');
 let latest=null,lastChange=performance.now(),signature='',start=performance.now();
 const onmsg=e=>{
   if(e.origin!==location.origin||e.source!==frame.contentWindow||e.data?.tag!==tag||e.data.id!==s.id)return;
   const m=e.data;
   if(m.type==='snapshot'&&Array.isArray(m.rows)){
     let sig=m.rows.length+'|'+String(m.status||'');
     if(sig!==signature){signature=sig;lastChange=performance.now()}
     latest={rows:m.rows,status:String(m.status||''),at:Date.now()};
   }
 };
 window.addEventListener('message',onmsg);
 frame.src=u.href;
 document.body.append(frame);
 return await new Promise(resolve=>{
   const t=setInterval(()=>{
     const elapsed=performance.now()-start,slow=['Austrálie','Austrálie GPS','Kanada','USA','Nový Zéland','Indie','Ázerbájdžán','Švédsko a Stockholm'].includes(s.name);
     if(elapsed>=(slow?60000:35000)||(elapsed>=12000&&latest?.rows.length&&performance.now()-lastChange>=3500&&!/načít|čekám|loading/i.test(latest.status))){
       clearInterval(t);window.removeEventListener('message',onmsg);
       resolve(latest||{rows:[],status:'Bez odpovědi',at:Date.now()});
     }
   },350);
 });
}"""

def aggregate(src,snap):
    bins=defaultdict(lambda:[0,0.0,0.0])
    seen=set()
    for r in snap.get("rows",[]):
        lat,lng=r.get("lat"),r.get("lng");mode=r.get("mode")
        if not isinstance(lat,(int,float)) or not isinstance(lng,(int,float)) or not math.isfinite(lat) or not math.isfinite(lng):continue
        if not (src["s"]<=lat<=src["n"] and src["w"]<=lng<=src["e"]):continue
        # The bridge's generic "other" may be a nonvehicle marker. Keep it only
        # when the actual source explicitly describes a transport type.
        if mode not in MODES:
            if mode=="other" and (r.get("gps") or re.search(r"lanov|cable|funicular|trolley",str(r.get("title","")),re.I)):mode="other"
            else:continue
        key=str(r.get("k",""))
        if key and key in seen:continue
        if key:seen.add(key)
        g=bins[(math.floor(lat/BINS),math.floor(lng/BINS),mode)]
        g[0]+=1;g[1]+=lat;g[2]+=lng
    return [[round(v[1]/v[0],3),round(v[2]/v[0],3),k[2],v[0]] for k,v in sorted(bins.items())]

async def main(out):
    catalog=get_catalog()
    covered=await asyncio.to_thread(calendar_coverage)
    # Capture remaining missing regional coverage. Known direct published
    # timetable regions remain on their independently updated feeds.
    chosen=[]
    audit=[]
    for src in catalog:
        n=src["name"];parent=PARENT.get(n)
        if n in covered or n in DIRECT or parent in covered or parent in DIRECT:
            audit.append({"id":src["id"],"name":n,"status":"existing-overview"});continue
        chosen.append(src)
    print("Regional catalog",len(catalog),"existing coverage",len(audit),"to check",len(chosen),flush=True)
    results=[]
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(headless=True,args=["--disable-dev-shm-usage"])
        context=await browser.new_context(viewport={"width":1280,"height":920},locale="cs-CZ",timezone_id="Europe/Prague",service_workers="block")
        bridge=Path('_radar-data-bridge.js').read_text(encoding='utf-8')
        patched_paths=["world-source-pobalti-radar.html","world-source-dublin-radar.html","world-source-finsko-radar.html","stockholm-radar.js","norsko-radar.js","novy-zeland/world-source.html","nove-radary/radar.js"]
        patched={('/matej/'+p):Path(p).read_text(encoding='utf-8') for p in patched_paths if Path(p).is_file()}
        async def route(r):
            if r.request.url==COLLECTOR:
                await r.fulfill(status=200,content_type="text/html; charset=utf-8",body="<!doctype html><meta charset=utf-8><title>Regional overview collector</title><style>body{margin:0}</style><body></body>")
            elif urllib.parse.urlsplit(r.request.url).netloc=="9s5s79bmjc-star.github.io" and urllib.parse.urlsplit(r.request.url).path=="/matej/_radar-data-bridge.js":
                await r.fulfill(status=200,content_type="application/javascript; charset=utf-8",body=bridge)
            elif urllib.parse.urlsplit(r.request.url).netloc=="9s5s79bmjc-star.github.io" and urllib.parse.urlsplit(r.request.url).path in patched:
                path=urllib.parse.urlsplit(r.request.url).path
                await r.fulfill(status=200,content_type=("application/javascript" if path.endswith(".js") else "text/html")+"; charset=utf-8",body=patched[path])
            elif r.request.resource_type=="image":
                await r.abort()
            else:await r.continue_()
        await context.route("**/*",route)
        limit=asyncio.Semaphore(5)
        async def one(src):
            async with limit:
                page=await context.new_page()
                try:
                    await page.goto(COLLECTOR,wait_until="domcontentloaded",timeout=12000)
                    snap=await asyncio.wait_for(page.evaluate(SCRIPT,src),timeout=75)
                    data=aggregate(src,snap)
                    count=sum(v[3] for v in data)
                    record={"id":src["id"],"name":src["name"],"parent":PARENT.get(src["name"]),"captured":int(snap["at"]/1000),"rows":data,"status":snap["status"][:180],"limited":len(snap["rows"])>=6500}
                    print(src["name"],count,"source positions",record["status"],flush=True)
                    return record
                except Exception as e:
                    print(src["name"],"unavailable",str(e)[:120],flush=True)
                    return {"id":src["id"],"name":src["name"],"parent":PARENT.get(src["name"]),"captured":int(time.time()),"rows":[],"status":"Zdroj nedostupný"}
                finally:await page.close()
        # Prefer country views; overlapping local variants are used only when
        # their national source did not return usable positions.
        primary=[s for s in chosen if s["name"] not in PARENT]
        secondary=[s for s in chosen if s["name"] in PARENT]
        results.extend(await asyncio.gather(*(one(s) for s in primary)))
        populated={s["name"] for s in results if s["rows"]}
        todo=[]
        for src in secondary:
            if PARENT[src["name"]] in populated:
                audit.append({"id":src["id"],"name":src["name"],"status":"covered-by-parent"})
            else:todo.append(src)
        results.extend(await asyncio.gather(*(one(s) for s in todo)))
        await context.close();await browser.close()
    audit.extend({"id":s["id"],"name":s["name"],"status":"snapshot" if s["rows"] else "no-usable-positions","count":sum(v[3] for v in s["rows"])} for s in results)
    payload={"version":1,"generated":int(time.time()),"catalog":len(catalog),"audit":audit,"regions":[s for s in results if s["rows"]]}
    with gzip.open(out,"wt",encoding="utf-8",compresslevel=5) as f:json.dump(payload,f,ensure_ascii=False,separators=(",",":"))
    print("REGIONAL_SUMMARY",json.dumps({"catalog":len(catalog),"audited":len(audit),"regions":len(payload["regions"]),"positions":sum(sum(v[3] for v in s["rows"]) for s in payload["regions"])}),flush=True)

if __name__=="__main__":asyncio.run(main(sys.argv[1]))
