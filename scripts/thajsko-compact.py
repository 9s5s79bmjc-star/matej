import csv, io, zipfile, urllib.request, tempfile, pathlib, shutil
from datetime import datetime, timedelta, timezone
from collections import defaultdict
urls=["https://files.mobilitydatabase.org/mdb-1831/mdb-1831-202612150131/mdb-1831-202612150131.zip","https://namtang-api.otp.go.th/download/namtang-gtfs.zip"]
with tempfile.TemporaryDirectory() as td:
    raw=pathlib.Path(td)/"source.zip"
    for url in urls:
        try:
            with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Public GTFS radar cache/1.0"}),timeout=120) as r, raw.open("wb") as w:
                shutil.copyfileobj(r,w)
            with zipfile.ZipFile(raw) as z:
                assert any(n.endswith("stop_times.txt") for n in z.namelist())
            break
        except Exception as e:
            print(url,e)
    else:
        raise RuntimeError("GTFS download failed")
    out=pathlib.Path(td)/"compact.zip"
    with zipfile.ZipFile(raw) as z, zipfile.ZipFile(out,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=6) as dst:
        names={n.rsplit("/",1)[-1]:n for n in z.namelist()}
        today=datetime.now(timezone(timedelta(hours=7))).date()
        start=(today-timedelta(days=1)).strftime("%Y%m%d")
        end=(today+timedelta(days=14)).strftime("%Y%m%d")
        def read(name):
            if name in names:
                with z.open(names[name]) as f:
                    yield from csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig",newline=""))
        def write(name,cols,rows):
            count=0
            with dst.open(name,"w") as f, io.TextIOWrapper(f,encoding="utf-8",newline="") as t:
                w=csv.DictWriter(t,fieldnames=cols.split(),extrasaction="ignore",lineterminator="\n")
                w.writeheader()
                for r in rows:
                    w.writerow(r);count+=1
            print(name,count)
            return count
        cal=[r for r in read("calendar.txt") if r["end_date"]>=start and r["start_date"]<=end]
        exc=[r for r in read("calendar_dates.txt") if start<=r["date"]<=end]
        service={r["service_id"] for r in cal}|{r["service_id"] for r in exc if r["exception_type"]=="1"}
        trips=[r for r in read("trips.txt") if r["service_id"] in service]
        assert trips, "No trips for current period"
        ids={r["trip_id"] for r in trips}
        shape_ids={r.get("shape_id") for r in trips if r.get("shape_id")}
        route_ids={r["route_id"] for r in trips}
        write("calendar.txt","service_id monday tuesday wednesday thursday friday saturday sunday start_date end_date",cal)
        write("calendar_dates.txt","service_id date exception_type",exc)
        write("agency.txt","agency_id agency_name",read("agency.txt"))
        write("routes.txt","route_id agency_id route_short_name route_long_name route_type",(r for r in read("routes.txt") if r["route_id"] in route_ids))
        write("trips.txt","route_id service_id trip_id shape_id trip_headsign",trips)
        used_stops=set()
        shapes_with_dist=set()
        trip_shapes={r["trip_id"]:r.get("shape_id") for r in trips}
        def stop_rows():
            for r in read("stop_times.txt"):
                if r["trip_id"] in ids:
                    used_stops.add(r["stop_id"])
                    if r.get("shape_dist_traveled") not in ("",None):
                        shapes_with_dist.add(trip_shapes.get(r["trip_id"]))
                    yield r
        assert write("stop_times.txt","trip_id arrival_time departure_time stop_id stop_sequence shape_dist_traveled",stop_rows())>0
        write("stops.txt","stop_id stop_name stop_lat stop_lon",(r for r in read("stops.txt") if r["stop_id"] in used_stops))
        write("frequencies.txt","trip_id start_time end_time headway_secs exact_times",(r for r in read("frequencies.txt") if r["trip_id"] in ids))
        write("shapes.txt","shape_id shape_pt_lat shape_pt_lon shape_pt_sequence shape_dist_traveled",(r for r in read("shapes.txt") if r["shape_id"] in shape_ids and r["shape_id"] in shapes_with_dist))
    print("Compressed bytes:",out.stat().st_size)
    assert out.stat().st_size<95_000_000
    pathlib.Path("thajsko-data").mkdir(exist_ok=True)
    shutil.copyfile(out,"thajsko-data/namtang-compact.zip")
