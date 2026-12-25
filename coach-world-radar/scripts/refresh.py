#!/usr/bin/env python3
"""Refresh authorized public snapshots, keeping the previous snapshot on failure."""
import csv, datetime, json, os, pathlib, shutil, subprocess, sys, tempfile, zipfile
BASE=pathlib.Path(__file__).resolve().parent.parent
SCRIPT=BASE/"scripts"/"build_data.py"
DATA=BASE/"data"
REGIONS={"flix-eu":"eu","flix-us":"us","flix-tr":"turkey","flix-br":"brazil","flix-in":"india","flix-cl":"chile"}
SOURCES={k:("flix_"+v,"https://gtfs.gis.flix.tech/gtfs_generic_"+v+".zip") for k,v in REGIONS.items()}
SOURCES["rj"]=("rj","https://data.jr.ggu.cz/results/latest/JDF_merged_GTFS.zip")
SOURCES["nx"]=("nx","https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/all/")
FILES={"agency.txt","routes.txt","trips.txt","stop_times.txt","stops.txt","calendar.txt","calendar_dates.txt","feed_info.txt","shapes.txt","frequencies.txt"}
def download(fid,root):
    name,url=SOURCES[fid]; target=root/name; target.mkdir(exist_ok=True)
    file=root/(name+".zip")
    subprocess.run(["curl","--fail","--location","--retry","1","--max-time","900","--max-filesize","4294967296","-o",str(file),url],check=True)
    with zipfile.ZipFile(file) as z:
        names={pathlib.PurePosixPath(n).name:n for n in z.namelist() if pathlib.PurePosixPath(n).name in FILES}
        for key in ("agency.txt","routes.txt","trips.txt","stop_times.txt","stops.txt"):
            if key not in names: raise ValueError("Missing "+key)
        if fid!="nx":
            for k,n in names.items():
                with z.open(n) as i,(target/k).open("wb") as o: shutil.copyfileobj(i,o)
        else:
            import io
            def filter_file(k,predicate):
                with z.open(names[k]) as b,(target/k).open("w",encoding="utf-8",newline="") as out:
                    reader=csv.DictReader(io.TextIOWrapper(b,encoding="utf-8-sig",newline=""));wr=csv.DictWriter(out,fieldnames=reader.fieldnames);wr.writeheader()
                    result=set()
                    for row in reader:
                        accept,value=predicate(row)
                        if accept: wr.writerow(row);result.add(value)
                    return result
            routes=filter_file("routes.txt",lambda r:(r["agency_id"]=="OP5050",r["route_id"]))
            trips=filter_file("trips.txt",lambda r:(r["route_id"] in routes,r["trip_id"]))
            stops=filter_file("stop_times.txt",lambda r:(r["trip_id"] in trips,r["stop_id"]))
            filter_file("stops.txt",lambda r:(r["stop_id"] in stops,r["stop_id"]))
            for k in ("agency.txt","calendar.txt","calendar_dates.txt","feed_info.txt","frequencies.txt"):
                if k in names:
                    with z.open(names[k]) as i,(target/k).open("wb") as o: shutil.copyfileobj(i,o)
    file.unlink()
def main():
    failed=[];ready=set(); ids=list(SOURCES)
    with tempfile.TemporaryDirectory() as tmp:
        root=pathlib.Path(tmp)
        for fid in ids:
            try: download(fid,root);ready.add(fid)
            except Exception as e: print("Download failed",fid,e,flush=True);failed.append(fid)
        for fid in ids:
            if fid not in ready or (fid in ("rj","flix-tr") and "flix-eu" not in ready): continue
            stage=root/("stage-"+fid);stage.mkdir()
            shutil.copy(DATA/"meta.json",stage/"meta.json")
            env={**os.environ,"FEEDS_DIR":str(root),"RADAR_OUT":str(stage),"RADAR_CACHE_ONLY":"1"}
            try:
                subprocess.run([sys.executable,str(SCRIPT),fid],env=env,check=True,timeout=900)
                d=json.loads((stage/(fid+".json")).read_text());m=json.loads((stage/"meta.json").read_text())
                info=next(x for x in m["feeds"] if x["id"]==fid)
                if d["id"]!=fid or not d["trips"] or info["trips"]!=len(d["trips"]) or info["validTo"]<datetime.date.today().isoformat(): raise ValueError("Empty or expired snapshot")
                old=json.loads((DATA/(fid+".json")).read_text())
                if len(d["trips"])<len(old["trips"])*.5: raise ValueError("Unexpected coverage loss (>50%)")
                for f in (fid+".json",fid+"-geo.json","meta.json"): shutil.copy(stage/f,DATA/f)
                print("Updated",fid,info["trips"],flush=True)
            except Exception as e: print("Previous snapshot kept",fid,e,flush=True);failed.append(fid)
    if failed: print("Sources not updated:",", ".join(failed),flush=True)
if __name__=="__main__": main()
