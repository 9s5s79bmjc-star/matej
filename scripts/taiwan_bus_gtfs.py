"""Download the public TDX mirror once and shard its non-rail timetables.
Keep the rail data unchanged. No account or API key. No inferred services."""
import csv, io, json, zipfile, urllib.request, tempfile, pathlib, hashlib, shutil, datetime as dt, collections, contextlib
import nove_radary as nr
URL="https://gtfs-source-feeds.transit.land/taiwan-tdx.zip"
FALLBACK="https://github.com/jcanizalez/tdx-gtfs-mirror/releases/download/latest/tw-gtfs.zip"
INFO="https://www.transit.land/data/feeds/f-tdx~tw"
LIC="Taiwan Open Government Data License 1.0"
ROOT=pathlib.Path("nove-radary/tw")
N=6
def rail(t): return t in (0,1,2) or 100<=t<200 or 300<=t<500 or 900<=t<1000
def accepted(t): return not rail(t) and not 1100<=t<1200 and not 1500<=t<1600
def group(k): return int(hashlib.sha256(k.encode()).hexdigest()[:8],16)%N
def main():
    ROOT.mkdir(parents=True,exist_ok=True)
    records=[]
    with tempfile.TemporaryDirectory() as temp:
        tmp=pathlib.Path(temp)
        archive=tmp/"source.zip"
        for url in (URL,FALLBACK):
            try:
                req=urllib.request.Request(url,headers={"User-Agent":"Matej public timetable radar"})
                with urllib.request.urlopen(req,timeout=120) as r, archive.open("wb") as w:
                    stamp=r.headers.get("Last-Modified","")
                    size=0
                    while True:
                        b=r.read(1024*1024)
                        if not b:break
                        size+=len(b)
                        if size>550_000_000:raise ValueError("TDX archive exceeds 550 MB")
                        w.write(b)
                if not zipfile.is_zipfile(archive):raise ValueError("not a GTFS ZIP")
                with zipfile.ZipFile(archive) as check:
                    names={p.rsplit("/",1)[-1] for p in check.namelist()}
                    if not {"routes.txt","trips.txt","stops.txt","stop_times.txt"}<=names:raise ValueError("source is not a flat GTFS feed")
                break
            except Exception as e:
                print("Download failed",url,str(e),flush=True)
                if url==FALLBACK:raise
        print("Downloaded",size,stamp,url,flush=True)
        with zipfile.ZipFile(archive) as z, contextlib.ExitStack() as stack:
            names={p.rsplit("/",1)[-1]:p for p in z.namelist() if not p.endswith("/")}
            if any(k not in names for k in ("routes.txt","trips.txt","stop_times.txt","stops.txt")):raise ValueError("Missing GTFS tables")
            def reader(name):
                return csv.DictReader(stack.enter_context(io.TextIOWrapper(z.open(names[name]),encoding="utf-8-sig",errors="replace",newline="")))
            dirs=[tmp/str(i) for i in range(N)]
            for d in dirs:d.mkdir()
            route_map={};trip_map={};service_ids=set();used=[set() for _ in dirs]
            def writers(name,r):
                ws=[]
                for d in dirs:
                    f=stack.enter_context((d/name).open("w",encoding="utf-8",newline=""))
                    w=csv.DictWriter(f,fieldnames=r.fieldnames,extrasaction="ignore");w.writeheader();ws.append(w)
                return ws
            r=reader("routes.txt");ws=writers("routes.txt",r)
            for x in r:
                try:t=int(x["route_type"])
                except (ValueError,TypeError,KeyError):continue
                if not accepted(t):continue
                k=x["route_id"];i=group(k);route_map[k]=i;ws[i].writerow(x)
            r=reader("trips.txt");ws=writers("trips.txt",r)
            for x in r:
                i=route_map.get(x["route_id"])
                if i is None:continue
                trip_map[x["trip_id"]]=i;service_ids.add(x["service_id"]);ws[i].writerow(x)
            print("Non-rail routes",len(route_map),"trips",len(trip_map),flush=True)
            if not trip_map:raise ValueError("No non-rail trips in source")
            # Show validity of BUS services, not the unrelated rail calendar.
            today=dt.date.today().strftime("%Y%m%d")
            active_candidates=set();last=[]
            if "calendar.txt" in names:
                for x in reader("calendar.txt"):
                    if x.get("service_id") not in service_ids:continue
                    end=x.get("end_date","")
                    if end:last.append(end)
                    if end>=today:active_candidates.add(x["service_id"])
            if "calendar_dates.txt" in names:
                for x in reader("calendar_dates.txt"):
                    if x.get("service_id") not in service_ids or x.get("exception_type")!="1":continue
                    day=x.get("date","")
                    if day:last.append(day)
                    if day>=today:active_candidates.add(x["service_id"])
            print("Non-rail services",len(service_ids),"future calendar candidates",len(active_candidates),"last bus service date",max(last,default="unknown"),flush=True)
            r=reader("stop_times.txt");ws=writers("stop_times.txt",r)
            for x in r:
                i=trip_map.get(x["trip_id"])
                if i is None:continue
                used[i].add(x["stop_id"]);ws[i].writerow(x)
            if "frequencies.txt" in names:
                r=reader("frequencies.txt");ws=writers("frequencies.txt",r)
                for x in r:
                    i=trip_map.get(x["trip_id"])
                    if i is not None:ws[i].writerow(x)
            r=reader("stops.txt");ws=writers("stops.txt",r)
            for x in r:
                for i in range(N):
                    if x["stop_id"] in used[i]:ws[i].writerow(x)
            if "translations.txt" in names:
                r=reader("translations.txt");ws=writers("translations.txt",r)
                for x in r:
                    if x.get("table_name")!="stops" or not x.get("language","").lower().startswith("en"):continue
                    for i in range(N):
                        if x.get("record_id") in used[i]:ws[i].writerow(x)
            # Close files before collecting complete CSVs.
            stack.close()
            for i,d in enumerate(dirs):
                path=tmp/f"part-{i}.zip"
                with zipfile.ZipFile(path,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=3) as out:
                    for p in d.iterdir():out.write(p,p.name)
                    for name in ("agency.txt","calendar.txt","calendar_dates.txt","feed_info.txt"):
                        if name in names:
                            with z.open(names[name]) as f,out.open(name,"w") as w:shutil.copyfileobj(f,w)
                print("Partition",i,path.stat().st_size,"stops",len(used[i]),flush=True)
        cfg=dict(nr.CFG["tw"]);cfg["railOnly"]=False
        for i in range(N):
            sid=f"tdx-bus-{i}"
            name=f"TDX Taiwan – autobusy a ostatní neletecká doprava ({i+1}/{N})"
            r=nr.import_one("tw",cfg,[sid,name,(tmp/f"part-{i}.zip").as_uri(),INFO,LIC])
            r.update(url=url,info=INFO if url==URL else "https://github.com/jcanizalez/tdx-gtfs-mirror",name=name)
            if r.get("status")=="ok":r["published"]=stamp or r.get("published","")
            nr.dump(ROOT/(sid+".meta.json"),r)
            records.append(r)
        nr.dump(ROOT/"bus-manifest.json",{"sources":records,"note":"Veřejné jízdní řády TDX; žádná rezervace ani GPS nejsou potvrzeny.","generated":dt.datetime.now(dt.timezone.utc).isoformat()})
        print("Bus partitions usable:",sum(bool(r.get("file")) for r in records),"/",N,flush=True)
if __name__=="__main__":main()
