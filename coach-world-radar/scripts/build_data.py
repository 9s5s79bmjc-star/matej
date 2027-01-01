#!/usr/bin/env python3
"""Builds the compact timetable snapshot the radar app serves from public/data.

Sources (download + unzip into FEEDS_DIR first, see scripts/README.md):
  flix_eu/, flix_us/  FlixBus GTFS (gtfs.gis.flix.tech), ODbL-1.0
  nx/                 National Express subset (agency OP5050 / NOC NATX) of the BODS GTFS, OGL v3
  rj/                 CIS JR bus timetables as GTFS (data.jr.ggu.cz, JrUtil), carrier STUDENT AGENCY k.s.
Nothing is invented: trips, days and times come from the feeds; geometry comes from the
feeds' shapes.txt, or (RegioJet only) from OSRM road routing between stops with known coordinates.
"""
import csv, json, os, sys, time, datetime as dt, collections, urllib.request
import numpy as np

csv.field_size_limit(10**9)
FEEDS_DIR = os.environ.get("FEEDS_DIR", "/tmp/feeds")
OUT = os.environ.get("RADAR_OUT", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data"))
TODAY = dt.datetime.now(dt.timezone.utc).date()
START = TODAY - dt.timedelta(days=2)
# Only expand the extraction window; each date is still checked against the actual GTFS calendar.
WINDOW_DAYS = max(int(os.environ.get("WINDOW_DAYS", "94")), (dt.date(2027,3,31)-START).days+1)

FLIX_LICENSE = "ODbL 1.0, © FlixMobility Tech GmbH"

def flix(fid, region, agency, label, **kw):
    return dict(id=fid, dir=f"flix_{region}", carrier="flix", agencies={agency}, tz="UTC", stop_tz=True,
                source=f"FlixBus GTFS – {label}", url=f"https://gtfs.gis.flix.tech/gtfs_generic_{region}.zip", license=FLIX_LICENSE, **kw)

FEEDS = [
    flix("flix-eu", "eu", "FLIXBUS-eu", "Evropa"),
    flix("flix-us", "us", "FLIXBUS-us", "Severní Amerika"),
    # gtfs_generic_gb is a pure subset of the European feed, so it is not loaded.
    flix("flix-tr", "turkey", "FLIXBUS-tr", "Turecko", skip_trips_of="flix_eu"),
    flix("flix-br", "brazil", "FLIXBUS-br", "Brazílie"),
    flix("flix-in", "india", "FLIXBUS-in", "Indie"),
    flix("flix-cl", "chile", "FLIXBUS-cl", "Chile"),
    dict(id="nx", dir="nx", carrier="nx", agencies={"OP5050"}, tz="Europe/London", stop_tz=False, osrm=True,
         source="Bus Open Data Service (BODS) – GTFS, dopravce National Express (NOC NATX)",
         url="https://data.bus-data.dft.gov.uk/timetable/download/", license="Open Government Licence v3.0, © Department for Transport"),
    dict(id="rj", dir="rj", carrier="rj", agencies={"JDFA-25317075-1"}, tz="Europe/Prague", stop_tz=True, osrm=True,
         stop_overrides="rj_stops.json", stop_local_times=True,
         source="CIS JŘ (Ministerstvo dopravy ČR), převod do GTFS JrUtil – dopravce STUDENT AGENCY k.s. (RegioJet)",
         url="https://data.jr.ggu.cz/results/latest/JDF_merged_GTFS.zip",
         license="CIS JŘ bez podmínek; polohy zastávek © OpenStreetMap (ODbL), FlixBus GTFS (ODbL) a další otevřená data"),
]

def rows(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f)

def tmin(s):
    h, m, sec = s.strip().split(":")
    return int(h) * 60 + int(m) + (1 if int(sec) >= 30 else 0)

def pdate(s):
    return dt.date(int(s[:4]), int(s[4:6]), int(s[6:8]))

def encode_polyline(pts):
    out = []; plat = plon = 0
    for lat, lon in pts:
        ilat, ilon = int(round(lat * 1e5)), int(round(lon * 1e5))
        for v in (ilat - plat, ilon - plon):
            v = ~(v << 1) if v < 0 else (v << 1)
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1f)) + 63)); v >>= 5
            out.append(chr(v + 63))
        plat, plon = ilat, ilon
    return "".join(out)

def decode_polyline(s):
    pts = []; i = lat = lon = 0
    while i < len(s):
        for k in range(2):
            shift = res = 0
            while True:
                b = ord(s[i]) - 63; i += 1
                res |= (b & 0x1f) << shift; shift += 5
                if b < 0x20: break
            d = ~(res >> 1) if res & 1 else res >> 1
            if k == 0: lat += d
            else: lon += d
        pts.append((lat / 1e5, lon / 1e5))
    return pts

def xy(lat, lon, lat0):
    return np.asarray(lon) * 111320.0 * np.cos(np.radians(lat0)), np.asarray(lat) * 110540.0

def rdp(P, tol):
    """Iterative Douglas-Peucker on an (n,2) metric array; returns kept indices."""
    n = len(P)
    if n < 3: return list(range(n))
    keep = np.zeros(n, bool); keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1: continue
        seg = P[b] - P[a]; L = np.hypot(*seg)
        rel = P[a + 1:b] - P[a]
        d = np.hypot(rel[:, 0], rel[:, 1]) if L == 0 else np.abs(rel[:, 0] * seg[1] - rel[:, 1] * seg[0]) / L
        i = int(np.argmax(d))
        if d[i] > tol:
            k = a + 1 + i; keep[k] = True
            stack.append((a, k)); stack.append((k, b))
    return np.nonzero(keep)[0].tolist()

def path_len(P):
    return float(np.hypot(np.diff(P[:, 0]), np.diff(P[:, 1])).sum()) if len(P) > 1 else 0.0

def segments_from_shape(shape, stops_ll):
    """shape: (n,2) lat/lon array, stops_ll: list of (lat,lon). Yields (i, pts) for stop i -> i+1."""
    lat0 = float(shape[:, 0].mean())
    sx, sy = xy(shape[:, 0], shape[:, 1], lat0); S = np.column_stack([sx, sy])
    idx = []; dist = []; prev = 0
    for lat, lon in stops_ll:
        px, py = xy(lat, lon, lat0)
        d = np.hypot(S[prev:, 0] - px, S[prev:, 1] - py)
        m = float(d.min()); thr = max(m * 1.5, m + 200.0)
        ok = d <= thr
        first = int(np.argmax(ok)); j = first
        while j + 1 < len(d) and ok[j + 1]: j += 1
        k = first + int(np.argmin(d[first:j + 1]))
        prev += k; idx.append(prev); dist.append(float(d[k]))
    for i in range(len(stops_ll) - 1):
        if dist[i] > 1500 or dist[i + 1] > 1500: continue
        a, b = idx[i], idx[i + 1]
        ax, ay = xy(*stops_ll[i], lat0); bx, by = xy(*stops_ll[i + 1], lat0)
        mid = S[a:b + 1]
        P = np.vstack([[ax, ay], mid, [bx, by]])
        straight = float(np.hypot(bx - ax, by - ay)); L = path_len(P)
        if straight < 30: continue
        if L > straight * 4 + 3000: continue
        if b == a and straight > 1500: continue
        keep = rdp(P, 40.0)
        ll = [stops_ll[i]] + [tuple(shape[a + j]) for j in range(len(mid))] + [stops_ll[i + 1]]
        yield i, [ll[j] for j in keep]

HERE = os.path.dirname(os.path.abspath(__file__))
OSRM_CACHE = os.path.join(HERE, "cache", "osrm.json")

def osrm_route(a, b, cache):
    """Road route between two points: [encoded simplified polyline, metres] or None. Cached in the repo."""
    key = f"{a[0]:.5f},{a[1]:.5f};{b[0]:.5f},{b[1]:.5f}"
    if key in cache: return cache[key]
    if os.environ.get("RADAR_CACHE_ONLY", "1") == "1": return None
    url = f"https://router.project-osrm.org/route/v1/driving/{a[1]:.5f},{a[0]:.5f};{b[1]:.5f},{b[0]:.5f}?overview=full&geometries=polyline"
    res = None
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "radar-autobusy-snapshot/1.0 (weekly timetable build)"})
        d = json.load(urllib.request.urlopen(req, timeout=30))
        if d.get("code") == "Ok":
            r = d["routes"][0]
            ll = decode_polyline(r["geometry"]); L = np.array(ll)
            px, py = xy(L[:, 0], L[:, 1], float(L[:, 0].mean()))
            keep = rdp(np.column_stack([px, py]), 40.0)
            res = [encode_polyline([ll[j] for j in keep]), round(r["distance"])]
    except Exception as e:
        print("  osrm fail", key, e)
        time.sleep(1.1)
        return None  # not cached: retried on the next build
    time.sleep(1.1)
    cache[key] = res
    return res

def utc_offset_min(tz, day):
    from zoneinfo import ZoneInfo
    return int(dt.datetime(day.year, day.month, day.day, 12, tzinfo=ZoneInfo(tz)).utcoffset().total_seconds() // 60)

def build(feed):
    d = os.path.join(FEEDS_DIR, feed["dir"])
    info = next(rows(os.path.join(d, "feed_info.txt")), None) if os.path.exists(os.path.join(d, "feed_info.txt")) else None
    agencies = {a["agency_id"]: a for a in rows(os.path.join(d, "agency.txt")) if a["agency_id"] in feed["agencies"]}
    routes = {r["route_id"]: r for r in rows(os.path.join(d, "routes.txt")) if r["agency_id"] in agencies and (feed["carrier"] != "flix" or r["route_short_name"].lower().startswith("flixbus"))}
    trips = {t["trip_id"]: t for t in rows(os.path.join(d, "trips.txt")) if t["route_id"] in routes}
    duplicates = 0
    if feed.get("skip_trips_of"):  # the same trip published in two regional feeds is shown once
        other = {t["trip_id"] for t in rows(os.path.join(FEEDS_DIR, feed["skip_trips_of"], "trips.txt"))}
        duplicates = sum(1 for k in trips if k in other)
        trips = {k: t for k, t in trips.items() if k not in other}
    # --- service days inside the window
    svc_ids = {t["service_id"] for t in trips.values()}
    days = collections.defaultdict(set)
    last_cal = None
    cal_path = os.path.join(d, "calendar.txt")
    if os.path.exists(cal_path):
        wd = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
        for c in rows(cal_path):
            if c["service_id"] not in svc_ids: continue
            s, e = pdate(c["start_date"]), pdate(c["end_date"])
            last_cal = max(last_cal, e) if last_cal else e
            for off in range(WINDOW_DAYS):
                day = START + dt.timedelta(days=off)
                if s <= day <= e and c[wd[day.weekday()]] == "1": days[c["service_id"]].add(off)
    exc = 0
    cd_path = os.path.join(d, "calendar_dates.txt")
    if os.path.exists(cd_path):
        for c in rows(cd_path):
            if c["service_id"] not in svc_ids: continue
            day = pdate(c["date"])
            if c["exception_type"] == "1": last_cal = max(last_cal, day) if last_cal else day
            off = (day - START).days
            if 0 <= off < WINDOW_DAYS:
                exc += 1
                if c["exception_type"] == "1": days[c["service_id"]].add(off)
                else: days[c["service_id"]].discard(off)
    trips = {k: t for k, t in trips.items() if days.get(t["service_id"])}
    # --- frequency-based trips: one departure per headway
    freq = collections.defaultdict(list)
    fpath = os.path.join(d, "frequencies.txt")
    if os.path.exists(fpath):
        for f in rows(fpath):
            if f["trip_id"] in trips: freq[f["trip_id"]].append((tmin(f["start_time"]), tmin(f["end_time"]), max(1, int(f["headway_secs"]) // 60)))
    # --- stop times
    st = collections.defaultdict(list)
    for r in rows(os.path.join(d, "stop_times.txt")):
        if r["trip_id"] in trips:
            st[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"], tmin(r["arrival_time"] or r["departure_time"]), tmin(r["departure_time"] or r["arrival_time"])))
    no_times = sum(1 for k in trips if len(st.get(k, [])) < 2)
    used = {x[1] for v in st.values() for x in v}
    stops_raw = {s["stop_id"]: s for s in rows(os.path.join(d, "stops.txt")) if s["stop_id"] in used}
    # --- stop positions / time zones the feed lacks, from a reviewed list
    overrides = {}; matched = 0
    if feed.get("stop_overrides"):
        ov = json.load(open(os.path.join(HERE, feed["stop_overrides"])))
        flix_stops = {s["stop_name"]: s for s in rows(os.path.join(FEEDS_DIR, "flix_eu", "stops.txt"))}
        for name, o in ov.items():
            if name.startswith("_"): continue
            if "flix" in o:
                fs = flix_stops.get(o["flix"])
                if not fs: print("  override not found in FlixBus feed:", name, "->", o["flix"]); continue
                overrides[name] = dict(lat=float(fs["stop_lat"]), lon=float(fs["stop_lon"]), tz=fs["stop_timezone"])
            else:
                overrides[name] = {k: o[k] for k in ("lat", "lon", "tz") if k in o}
    tzs = []; stops = []; sidx = {}; shift = {}
    for sid, s in stops_raw.items():
        name = s["stop_name"].strip()
        lat, lon = float(s["stop_lat"] or 0), float(s["stop_lon"] or 0)
        has = not (abs(lat) < 0.01 and abs(lon) < 0.01)
        tz = (s.get("stop_timezone") or "").strip() if feed["stop_tz"] else ""
        o = overrides.get(name)
        if o:
            if not has and "lat" in o: lat, lon, has = o["lat"], o["lon"], True; matched += 1
            if o.get("tz"): tz = o["tz"]
        if tz and tz not in tzs: tzs.append(tz)
        sidx[sid] = len(stops)
        if feed.get("stop_local_times") and tz and tz != feed["tz"]:
            # the timetable prints each stop's own local time; convert to the feed's clock
            diff = utc_offset_min(feed["tz"], START) - utc_offset_min(tz, START)
            if diff: shift[len(stops)] = diff
        row = [name, round(lat, 5) if has else None, round(lon, 5) if has else None, tzs.index(tz) if tz else -1, (s.get("platform_code") or "").strip()]
        stops.append(row)
    rlist = []; ridx = {}
    for rid, r in routes.items():
        ridx[rid] = len(rlist)
        rlist.append([r["route_short_name"].strip(), r["route_long_name"].strip()])
    patterns = []; pidx = {}; merged = {}; shape_jobs = collections.defaultdict(set)
    for tid, t in trips.items():
        v = sorted(st.get(tid, []))
        if len(v) < 2: continue
        if shift:
            w = [(q, sid, a + shift.get(sidx[sid], 0), b + shift.get(sidx[sid], 0)) for q, sid, a, b in v]
            if all(w[i][3] <= w[i + 1][2] for i in range(len(w) - 1)): v = w
            else: print("  local-time shift skipped (non-monotonic):", tid)
        t0 = v[0][3]
        key = tuple((sidx[x[1]], x[2] - t0, x[3] - t0) for x in v)
        if key not in pidx:
            pidx[key] = len(patterns)
            patterns.append([[k[0] for k in key], [k[1] for k in key], [k[2] for k in key]])
        p = pidx[key]
        name = (t.get("trip_short_name") or "").strip()
        starts = [t0]
        if tid in freq:
            starts = sorted({m for a, b, h in freq[tid] for m in range(a, b, h)})
        for start in starts:
            merged.setdefault((ridx[t["route_id"]], p, start, name), set()).update(days[t["service_id"]])
        if t.get("shape_id"): shape_jobs[t["shape_id"]].add(tuple(k[0] for k in key))
    tlist = []
    for (r, p, t0, name), ds in sorted(merged.items()):
        lo, hi = min(ds), max(ds); bits = 0
        for o in ds: bits |= 1 << (o - lo)
        tlist.append([r, p, t0, lo, format(bits, "x"), name])
    # --- geometry between consecutive stops that have a position (stops without one are skipped over)
    def anchor_pairs(p):
        idx = [i for i, s in enumerate(p[0]) if stops[s][1] is not None]
        return [(idx[i], idx[i + 1]) for i in range(len(idx) - 1)]
    sched = {}  # (stopA, stopB) -> shortest scheduled minutes
    for p in patterns:
        for i, j in anchor_pairs(p):
            k = (p[0][i], p[0][j]); m = p[1][j] - p[2][i]
            sched[k] = min(sched.get(k, m), m)
    geo = {}; geo_src = "none"
    shp = os.path.join(d, "shapes.txt")
    if os.path.exists(shp) and shape_jobs:
        geo_src = "shapes"
        pts = collections.defaultdict(list)
        with open(shp, encoding="utf-8-sig", newline="") as f:
            rd = csv.reader(f); h = next(rd)
            i_id, i_lat, i_lon, i_seq = (h.index(c) for c in ("shape_id", "shape_pt_lat", "shape_pt_lon", "shape_pt_sequence"))
            for r in rd:
                if r[i_id] in shape_jobs: pts[r[i_id]].append((int(r[i_seq]), float(r[i_lat]), float(r[i_lon])))
        for sh, seqs in shape_jobs.items():
            if len(pts.get(sh, [])) < 2: continue
            arr = np.array([(a, b) for _, a, b in sorted(pts[sh])])
            for seq in seqs:
                if all(f"{seq[i]}-{seq[i+1]}" in geo for i in range(len(seq) - 1)): continue
                if any(stops[s][1] is None for s in seq): continue
                for i, line in segments_from_shape(arr, [(stops[s][1], stops[s][2]) for s in seq]):
                    geo.setdefault(f"{seq[i]}-{seq[i+1]}", encode_polyline(line))
    rejected = 0
    if feed.get("osrm"):
        geo_src = "osrm"
        os.makedirs(os.path.dirname(OSRM_CACHE), exist_ok=True)
        cache = json.load(open(OSRM_CACHE)) if os.path.exists(OSRM_CACHE) else {}
        for (a, b), minutes in sorted(sched.items()):
            A, B = stops[a], stops[b]
            r = osrm_route((A[1], A[2]), (B[1], B[2]), cache)
            if not r: continue
            line, metres = r
            lat0 = (A[1] + B[1]) / 2
            ax, ay = xy(A[1], A[2], lat0); bx, by = xy(B[1], B[2], lat0)
            straight = float(np.hypot(bx - ax, by - ay))
            # reject routes the timetable cannot be driving: detours, or faster than a coach can go
            too_fast = metres > 8000 and (minutes <= 0 or metres / 1000 / (minutes / 60) > 125)
            if straight < 30 or metres > straight * 3 + 3000 or too_fast:
                rejected += 1; continue
            geo[f"{a}-{b}"] = line
        json.dump(cache, open(OSRM_CACHE, "w"), separators=(",", ":"))
    valid_to = min(x for x in [pdate(info["feed_end_date"]) if info and info.get("feed_end_date") else None, last_cal, START + dt.timedelta(days=WINDOW_DAYS - 1)] if x)
    # Count materialized, date-specific trips rather than assuming service on the feed end date.
    from zoneinfo import ZoneInfo
    counts=collections.Counter();night_counts=collections.Counter()
    feed_zone=ZoneInfo(feed['tz']);bases={}
    for t in tlist:
        bits=int(t[4],16)
        pattern=patterns[t[1]];zone_idx=stops[pattern[0][0]][3]
        try:trip_zone=ZoneInfo(tzs[zone_idx]) if 0<=zone_idx<len(tzs) else feed_zone
        except Exception:trip_zone=feed_zone
        while bits:
            bit=bits&-bits; day=START+dt.timedelta(days=t[3]+bit.bit_length()-1)
            if day<=valid_to:
                stamp=day.isoformat();counts[stamp]+=1
                if day not in bases:bases[day]=dt.datetime.combine(day,dt.time(12),feed_zone).timestamp()-43200
                start=dt.datetime.fromtimestamp(bases[day]+t[2]*60,trip_zone).replace(tzinfo=None)
                end=dt.datetime.fromtimestamp(bases[day]+(t[2]+pattern[1][-1])*60,trip_zone).replace(tzinfo=None)
                night=dt.datetime.combine(start.date()-dt.timedelta(days=1),dt.time(23))
                while night<end:
                    if (min(end,night+dt.timedelta(hours=6))-max(start,night)).total_seconds()>=7200:
                        night_counts[stamp]+=1;break
                    night+=dt.timedelta(days=1)
            bits^=bit
    if not counts:raise ValueError("No trips within the published calendar")
    actual_end=max(counts)
    valid_to=dt.date.fromisoformat(actual_end)
    source_calendar={"scope":"actual dated compact trip records, not seat availability",
        "active_through":actual_end,"horizon":(START+dt.timedelta(days=WINDOW_DAYS-1)).isoformat(),
        "daily_trip_templates":dict(sorted(counts.items()))}
    night_calendar={"scope":"actual dated coach trips with at least two hours during 23:00–05:00 in departure time zone","active_through":max(night_counts,default=None),"horizon":source_calendar["horizon"],"daily_trip_templates":dict(sorted(night_counts.items()))}
    main = dict(id=feed["id"], carrier=feed["carrier"], tz=feed["tz"], start=START.isoformat(), days=WINDOW_DAYS,
                agency=[a["agency_name"] for a in agencies.values()][0] if agencies else "", tzs=tzs,
                stops=stops, routes=rlist, patterns=patterns, trips=tlist)
    sep = (",", ":")
    json.dump(main, open(os.path.join(OUT, feed["id"] + ".json"), "w"), ensure_ascii=False, separators=sep)
    json.dump(geo, open(os.path.join(OUT, feed["id"] + "-geo.json"), "w"), separators=sep)
    tot = cov = 0
    for t in tlist:
        p = patterns[t[1]]; n = bin(int(t[4], 16)).count("1")
        for i, j in anchor_pairs(p):
            m = (p[1][j] - p[2][i]) * n
            if f"{p[0][i]}-{p[0][j]}" in geo: cov += m
        tot += (p[1][-1] - p[2][0]) * n
    stat = dict(id=feed["id"], carrier=feed["carrier"], source=feed["source"], url=feed["url"], license=feed["license"],
                agency=main["agency"], feedStart=info.get("feed_start_date") if info else None, feedEnd=info.get("feed_end_date") if info else None,
                builtAt=TODAY.isoformat(), validFrom=START.isoformat(), validTo=valid_to.isoformat(), routes=len({t[0] for t in tlist}), trips=len(tlist),
                patterns=len(patterns), stops=len(stops), stopsNoCoords=sum(1 for s in stops if s[1] is None), stopsMatched=matched,
                source_calendar=source_calendar, night_calendar=night_calendar, calendarExceptions=exc, stopPairs=len(sched), stopPairsWithGeometry=len(geo), geometry=geo_src,
                movingShare=round(100 * cov / tot) if tot else 0, tripsWithoutTimes=no_times, duplicatesSkipped=duplicates, routesRejected=rejected)
    print(json.dumps(stat, ensure_ascii=False))
    return stat

if __name__ == "__main__":
    only = set(sys.argv[1:])
    os.makedirs(OUT, exist_ok=True)
    mpath = os.path.join(OUT, "meta.json")
    meta = json.load(open(mpath)) if os.path.exists(mpath) else {"feeds": []}
    by = {f["id"]: f for f in meta["feeds"]}
    failed = []
    for feed in FEEDS:
        if only and feed["id"] not in only: continue
        try:
            by[feed["id"]] = build(feed)
        except Exception as e:  # one broken source must not stop the others; its old snapshot stays until it expires
            failed.append(feed["id"]); print("FAILED", feed["id"], repr(e))
    meta = dict(generatedAt=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), feeds=[by[f["id"]] for f in FEEDS if f["id"] in by])
    json.dump(meta, open(mpath, "w"), ensure_ascii=False, indent=1)
    if failed: sys.exit(1)
