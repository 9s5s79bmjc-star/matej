"""Verify every unique public project URL in a staged site. No map-tile
downloads. Verify that a real large data file is fetched from the repository."""
import asyncio, datetime, json, os, sys, urllib.parse, urllib.request, urllib.error
from html.parser import HTMLParser
from pathlib import Path
from playwright.async_api import async_playwright

ROOT="http://127.0.0.1:8765/matej/"
WORLD_SOURCES=json.loads(Path(__file__).with_name("world-source-map.json").read_text(encoding="utf-8"))
def internal_url(url):
    u=urllib.parse.urlsplit(url)
    p=u.path.removeprefix("/matej/")
    if p.endswith("/"):p+="index.html"
    if p not in WORLD_SOURCES:return url
    return urllib.parse.urlunsplit((u.scheme,u.netloc,"/matej/"+WORLD_SOURCES[p],u.query,u.fragment))

class Portal(HTMLParser):
    def __init__(self):
        super().__init__();self.inbody=False;self.row=None;self.projects=[]
    def handle_starttag(self,tag,attrs):
        if tag=="tbody":self.inbody=True
        if self.inbody and tag=="tr":self.row=[]
        if self.row is not None and tag=="a":
            href=dict(attrs).get("href","")
            if href.startswith("./"):self.row.append(urllib.parse.urljoin(ROOT,href))
    def handle_endtag(self,tag):
        if tag=="tr" and self.row is not None:self.projects.append(self.row);self.row=None
        if tag=="tbody":self.inbody=False

async def run():
    # The public site has one map. Canonical source documents must not leak
    # at their old public addresses; their renamed aliases remain testable.
    for path in WORLD_SOURCES:
        try:
            with urllib.request.urlopen(ROOT+urllib.parse.quote(path,safe="/"),timeout=10) as r:
                raise RuntimeError("Retired map still public: "+path+" HTTP "+str(r.status))
        except urllib.error.HTTPError as e:
            if e.code!=404:raise
    with urllib.request.urlopen(ROOT,timeout=10) as r:
        assert b"world-transport.js" in r.read(),"Unified home map missing"
    p=Portal()
    with urllib.request.urlopen(ROOT+"presun-lovable.html",timeout=10) as r:p.feed(r.read().decode())
    # Historical project IDs are retained, but explicitly retired projects must have no active URL.
    retired_ids={96,99}
    assert len(p.projects)==99,f"Expected 99 historical projects, found {len(p.projects)}"
    actual_retired={i for i,row in enumerate(p.projects,1) if not row}
    assert actual_retired==retired_ids,f"Retired project mismatch: expected {retired_ids}, found {actual_retired}"
    urls=list(dict.fromkeys(u for row in p.projects for u in row))
    restored_urls={ROOT+p for p in ["brazilie-radar.html","kena-radar.html","kolumbie-radar.html","japonsko-radar.html","radary-2027/kuvajt/index.html"]}
    assert restored_urls.issubset(urls),f"Restored radar links missing: {restored_urls-set(urls)}"
    meta=json.loads(urllib.request.urlopen(ROOT+"_pages-build.json",timeout=10).read())
    print("CHECKING",len(urls),"unique URLs; build",meta["commit"],flush=True)
    results=[]
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(headless=True)
        async def new_context():
            ctx=await browser.new_context(viewport={"width":1000,"height":750},timezone_id="Europe/Prague",locale="cs-CZ")
            async def route(r):
                if r.request.resource_type=="image": await r.abort()
                else: await r.continue_()
            await ctx.route("**/*",route)
            return ctx
        ctx=await new_context()
        probe=await ctx.new_page()
        await probe.goto(ROOT+"presun-lovable.html",wait_until="domcontentloaded")
        if meta["remote_probe"]:
            address=urllib.parse.urljoin(ROOT,urllib.parse.quote(meta["remote_probe"],safe="/"))
            r=await probe.evaluate("""async url=>{let c=new AbortController(),t=setTimeout(()=>c.abort(),20000);try{const r=await fetch(url,{headers:{Range:'bytes=0-63'},signal:c.signal});const result={ok:r.ok,status:r.status,url:r.url};await r.body?.cancel();return result}finally{clearTimeout(t)}}""",address)
            print("REMOTE_DATA_PROBE",json.dumps(r),flush=True)
            assert r["ok"] and r["url"].startswith("https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/"),r
        # Regression: all 16 previously reported missing resources must be fetched
        # from their real source. The four hourly filenames rotate automatically.
        required_paths=["chorvatsko-data/feed1.json","chorvatsko-data/feed2.json","chorvatsko-data/feed3.json","chorvatsko-data/feed4.json","chorvatsko-data/feed9.json","chorvatsko-data/feed12.json","thajsko-data/namtang-compact.zip","viden-data/vor.json.gz","viden-data/wienerlinien.json.gz","viden-data/idsbk-city.json.gz","viden-data/hu-bus.json.gz","flex-world/fr.json.gz"]
        for directory in ["polsko-ukrajina-data","slovensko-data","nemecko-recko-data","turecko-svycarsko-data"]:
            manifest=await probe.evaluate("""async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(25000),cache:'no-cache'});if(!r.ok)throw Error('Manifest HTTP '+r.status);return await r.json()}""",ROOT+directory+"/manifest.json")
            hours=manifest["hours"]
            now=datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d-%H")
            keys=sorted(hours)
            assert keys, f"No timetable snapshots in {directory}"
            key=now if now in hours else max((k for k in keys if k<=now),default=keys[0])
            required_paths.append(directory+"/"+hours[key])
        async def check_data(path):
            address=urllib.parse.urljoin(ROOT,urllib.parse.quote(path,safe="/"))
            r=await probe.evaluate("""async url=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),35000);try{const r=await fetch(url,{headers:{Range:'bytes=0-63'},signal:c.signal});let sample=0;if(r.body){const reader=r.body.getReader();const part=await reader.read();sample=part.value?.length||0;await reader.cancel()}return {ok:r.ok,status:r.status,url:r.url,sample}}finally{clearTimeout(t)}}""",address)
            print("REPAIRED_DATA_PROBE",path,json.dumps(r),flush=True)
            assert r["ok"] and r["sample"]>0 and r["url"].startswith("https://raw.githubusercontent.com/9s5s79bmjc-star/matej/main/"),r
        for i in range(0,len(required_paths),4):
            await asyncio.gather(*(check_data(path) for path in required_paths[i:i+4]))
        print("REPAIRED_DATA_PROBES_OK",len(required_paths),flush=True)
        # Verify the original data associated with the five restored radar pages.
        jp=await probe.evaluate("""async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(25000),cache:"no-cache"});if(!r.ok)throw Error("Japan manifest HTTP "+r.status);return await r.json()}""",ROOT+"japonsko-data/manifest.json")
        jp_keys=sorted(jp["hours"])
        jp_now=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=9)).strftime("%Y%m%d-%H")
        jp_key=jp_now if jp_now in jp["hours"] else max((k for k in jp_keys if k<=jp_now),default=jp_keys[0])
        restored_data=["published-radar-data/brazilie.json","published-radar-data/kena.json","published-radar-data/kolumbie.json","kolumbie-data/timetable.json.gz","radary-2027/kuvajt/joan-ferries.json","japonsko-data/"+jp["hours"][jp_key]]
        for i in range(0,len(restored_data),3):
            await asyncio.gather(*(check_data(path) for path in restored_data[i:i+3]))
        print("RESTORED_RADAR_DATA_PROBES_OK",len(restored_data),flush=True)
        await ctx.close()
        async def one(url):
            ctx=await new_context();page=await ctx.new_page()
            errors=[];data_errors=[];script_errors=[]
            page.on("pageerror",lambda e:errors.append(str(e)[:250]))
            def response(r):
                if r.status<400:return
                if r.request.resource_type=="script" and r.url.startswith(ROOT):script_errors.append([r.url,r.status])
                if r.request.resource_type in ("xhr","fetch") and (r.url.startswith(ROOT) or r.url.startswith("https://raw.githubusercontent.com/9s5s79bmjc-star/matej/")):
                    data_errors.append([r.url[:300],r.status])
            page.on("response",response)
            result={"url":url,"errors":errors,"scripts":script_errors,"data_errors":data_errors}
            try:
                resp=await page.goto(internal_url(url),wait_until="domcontentloaded",timeout=25000)
                result["http"]=resp.status if resp else None
                await page.wait_for_timeout(6500 if any(x in url for x in ("japonsko","pobalti","cesko","slovinsko","ghana","nove-radary/tw")) else 4000)
                result.update(await page.evaluate("""() => ({
                  title:document.title,bridge:!!window.__matejDataBridge,
                  map:!!document.querySelector('.leaflet-container,.maplibregl-map,.mapboxgl-map'),
                  status:[...document.querySelectorAll('#status,#count,#liveStatus,#municipalStatus,#busStatus,#sourceStatus,#summary,.status,.stats,[role=status]')].map(e=>e.innerText?.trim()).filter(Boolean).join(' | ').slice(0,800),
                  markers:document.querySelectorAll('.leaflet-marker-icon,.leaflet-interactive').length
                })"""))
            except Exception as e:result["navigation_error"]=str(e)[:350]
            finally:
                print("STAGE_RUNTIME",json.dumps(result,ensure_ascii=False),flush=True)
                await ctx.close()
            return result
        for i in range(0,len(urls),4):
            results.extend(await asyncio.gather(*(one(u) for u in urls[i:i+4])))
        await browser.close()
    broken=[r for r in results if r.get("http")!=200 or r.get("navigation_error") or not r.get("bridge") or r["errors"] or r["scripts"]]
    for r in results:
        if r["url"] in restored_urls and not r.get("map") and r not in broken:
            broken.append(r)
    missing={x[0] for r in results for x in r["data_errors"]}
    summary={"projects":len(p.projects),"urls":len(results),"usable":len(results)-len(broken),
             "maps":sum(bool(r.get("map")) for r in results),"data_errors":len(missing),"broken":broken}
    print("STAGE_SUMMARY",json.dumps(summary,ensure_ascii=False),flush=True)
    if broken: raise RuntimeError(f"Staged release has {len(broken)} UI/JavaScript failures. Deployment blocked.")
    # Missing optional or external data feeds do not become fabricated points;
    # data completeness is separately visible in test output and the audit.
if __name__=="__main__":asyncio.run(run())
