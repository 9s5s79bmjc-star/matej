#!/usr/bin/env python3
"""Regenerates src/lib/radar/commuter-data.ts from the public timetable pages of the official
TCDD Taşımacılık website (Marmaray / Başkentray "Sefer Saatleri"), exactly as a visitor's browser
loads them. No credentials are stored here: the page is opened in a browser and its own two
timetable responses are read.

  python3 scripts/gen-tcdd-web.py <workdir> <gtfs stops.txt> <overpass json>

<workdir> gets the two raw responses (reused when already there). The Overpass file is the result of
  node[railway~"^(station|halt|stop)$"][name](35.8,25.6,42.2,44.9); node[public_transport=station][name](40.8,28.5,41.4,29.2);
Coordinates already in commuter-data.ts are kept. Check the printed diagnostics before committing.
"""
import asyncio, collections, csv, datetime, json, math, os, re, sys, unicodedata

work, gtfs_stops, osm_file = sys.argv[1], sys.argv[2], sys.argv[3]
OUT = os.path.join(os.path.dirname(__file__), "..", "src", "lib", "radar", "commuter-data.ts")
PAGES = {"marmaray": "true", "baskentray": "false"}

async def fetch():
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        b = await pw.chromium.launch(headless=True)
        ctx = await b.new_context(locale="tr-TR")
        for name in PAGES:
            page = await ctx.new_page()
            async with page.expect_response(lambda r: "GetTransportationTrainsGroupwithHours" in r.url, timeout=90000) as info:
                await page.goto(f"https://www.tcddtasimacilik.gov.tr/{name}/tr/sefersaatleri", wait_until="domcontentloaded", timeout=60000)
            open(os.path.join(work, f"{name}.json"), "w").write(await (await info.value).text())
        await b.close()

if not all(os.path.exists(os.path.join(work, f"{n}.json")) for n in PAGES):
    asyncio.run(fetch())
raw = []
for n in PAGES:
    raw += json.load(open(os.path.join(work, f"{n}.json")))
seen = {}
for t in raw:
    seen.setdefault(t["trainCode"], t)
trains = list(seen.values())

def norm(s):
    s = s.replace("İ", "i").replace("I", "i").replace("ı", "i").lower()
    s = unicodedata.normalize("NFKD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"\(.*?\)", " ", s)
    s = re.sub(r"\b(marmaray|mr|yht|ht|gar|gari|istasyonu|duragi|durak|banliyo|univ\.?|universitesi)\b", " ", s)
    return "".join(ch for ch in s if ch.isalnum())

ALIAS = {"yenimahalle": "yenimahale", "zeytinburnu": "zeytinburnufisekhane", "surayyaplaji": "sureyyaplaji",
         "fatih": "gtufatih", "egekent1": "egekent", "demirkopru3": "demirkopru", "nergis": "nergiz",
         "adnanmendereshavalimani": "havalimani", "menderes": "cumaovasi", "develikoy": "develi",
         "hava": "hava", "motor": "motor", "odemissehir": "odemis", "ibnihaldun": "ibnhaldun"}
TECH = re.compile(r"\bKm\b|\bKM\b|Makas|Sayding|Müs\.|Bağl|Knv|^\d+\+\d+")
M11 = {"Gayrettepe", "Kağıthane", "Göktürk", "Taşoluk", "Kayaşehir", "Kargo Terminali", "İstanbul Havalimanı"}
U3 = {"Cankurtaran", "Kumkapı", "Samatya", "Yedikule", "Kocamustafapaşa"}
GAZIRAY = {"Başpınar Durağı", "Taşlıca (Banliyö)"}
LINES = [["Marmaray", "sub"], ["Başkentray", "sub"], ["İZBAN", "sub"], ["Adapazarı–Arifiye", "sub"],
         ["Metro M11 Gayrettepe–İstanbul Havalimanı–Halkalı", "metro"], ["Sirkeci–Kazlıçeşme (U3)", "sub"],
         ["Halkalı–Bahçeşehir", "sub"], ["YHT", "hs"], ["Bölgesel tren", "reg"]]
CITY = {"İSTANBUL": 0, "KOCAELİ": 0, "ANKARA": 1, "İZMİR": 2, "SAKARYA": 3}

def line_of(t):
    names = {s["station"] for s in t["hours"]}
    if t["alttt"] == "9YHTR": return 7
    if t["alttt"] == "9BLEK": return 8
    if names & GAZIRAY: return None  # Gaziray comes from the Gaziantep open data via Transitous
    if names & M11: return 4
    if names & U3: return 5
    if "Bahçeşehir" in names: return 6
    city = collections.Counter(s["stationCity"] for s in t["hours"]).most_common(1)[0][0]
    return CITY.get(city)

def display(name, li):
    n = re.sub(r"\s*Durak \(Hat3\)|\(D Hat3\)|\s*\(Banliyö\)", "", name).strip()
    if li < 7: n = re.sub(r"^Marmaray | MR$", "", n)
    if li == 5 and n == "İstanbul": n = "Sirkeci (İstanbul Garı)"
    return n

def mins(s):
    h, m, sec = map(int, s.split(":"))
    return h * 60 + m + (1 if sec >= 30 else 0)

# --- coordinate candidates
cand = collections.defaultdict(list)
for m in re.finditer(r'\["([^"]+)",(-?[\d.]+),(-?[\d.]+)\]', open(OUT).read().split("COMMUTER_STATIONS")[1].split("];")[0]):
    cand["main:" + norm(m.group(1))].append((float(m.group(2)), float(m.group(3)), "kept"))
osm = collections.defaultdict(list)
for e in json.load(open(osm_file))["elements"]:
    if e["type"] == "node" and "name" in e.get("tags", {}):
        osm[norm(e["tags"]["name"])].append((e["lat"], e["lon"], "osm"))
gt = collections.defaultdict(list)
for r in csv.DictReader(open(gtfs_stops, encoding="utf-8-sig")):
    gt[norm(r["stop_name"])].append((float(r["stop_lat"]), float(r["stop_lon"]), "gtfs"))

def km(a, b):
    k = math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot(a[0] - b[0], (a[1] - b[1]) * k) * 111.195

# --- trains -> stop lists
built = []
skipped = collections.Counter()
for t in trains:
    li = line_of(t)
    if li is None:
        skipped["line"] += 1; continue
    mask = sum(1 << i for i in range(6) if t.get(f"gun0{i+1}"))
    if not mask:
        skipped["no days"] += 1; continue
    hours = sorted(t["hours"], key=lambda s: s["stationOrderNumber"])
    stops = []
    prev = -1
    for i, s in enumerate(hours):
        a, d = mins(s["originTime"]), mins(s["destinationTime"])
        if i == 0: a = d
        if i == len(hours) - 1: d = a
        while a < prev: a += 1440
        while d < a: d += 1440
        prev = d
        if TECH.search(s["station"]): continue
        name = display(s["station"], li)
        if stops and stops[-1][0] == name:
            stops[-1][2] = d
        else:
            stops.append([name, a, d, s["stationCity"]])
    if len(stops) < 2:
        skipped["short"] += 1; continue
    built.append((li, mask, str(int(t["trainCode"])), stops))

# --- resolve coordinates: unique candidate first, then the candidate nearest to a resolved neighbour
def key(li, s): return ("u3:" if li == 5 else "m11:" if li == 4 else "main:") + s[3] + ":" + s[0]
def cands(li, name):
    n = norm(name); n = ALIAS.get(n, n)
    out = [] if li == 5 else list(cand.get("main:" + norm(name), []))
    if out: return out
    return osm.get(n, []) + osm.get(norm(name), []) + gt.get(n, [])
coords = {}
neigh = collections.defaultdict(set)
for li, _, _, stops in built:
    for i, s in enumerate(stops):
        k = key(li, s)
        if i: neigh[k].add(key(li, stops[i - 1]))
        if i < len(stops) - 1: neigh[k].add(key(li, stops[i + 1]))
allst = {key(li, s): (li, s[0]) for li, _, _, stops in built for s in stops}
for k, (li, name) in allst.items():
    c = cands(li, name)
    if c and all(km(c[0], x) < 1.5 for x in c): coords[k] = c[0][:2]
for _ in range(60):
    changed = False
    for k, (li, name) in allst.items():
        if k in coords: continue
        c = cands(li, name)
        ref = [coords[n] for n in neigh[k] if n in coords]
        if not c or not ref: continue
        best = min(c, key=lambda x: min(km(x, r) for r in ref))
        if min(km(best, r) for r in ref) < 120:
            coords[k] = best[:2]; changed = True
    if not changed: break

# --- drop coordinates that would need an impossible speed (a same-named place elsewhere)
dropped = []
while True:
    bad = collections.Counter()
    for li, _, code, stops in built:
        vmax = 330 if li == 7 else 190
        pts = [(s, coords.get(key(li, s))) for s in stops]
        pts = [(s, c) for s, c in pts if c]
        for (s1, c1), (s2, c2) in zip(pts, pts[1:]):
            d = km(c1, c2)
            if d > (s2[1] - s1[2] + 1.5) * vmax / 60 and d > 3:
                bad[key(li, s1)] += 1; bad[key(li, s2)] += 1
    if not bad: break
    worst = bad.most_common(1)[0][0]
    dropped.append(worst); del coords[worst]
print("coordinates dropped by the speed check:", dropped)
missing = sorted({(LINES[li][0], name) for k, (li, name) in allst.items() if k not in coords})
print("stations:", len(allst), "without coordinate:", len(missing), missing)

stations, sidx, patterns, pidx, trips = [], {}, [], {}, []
for li, mask, code, stops in built:
    idx = []
    for s in stops:
        k = key(li, s)
        if k not in sidx:
            sidx[k] = len(stations)
            c = coords.get(k)
            stations.append([s[0], round(c[0], 5) if c else None, round(c[1], 5) if c else None])
        idx.append(sidx[k])
    t0 = stops[0][2]
    offs = [v - t0 for s in stops for v in (s[1], s[2])]
    pk = (li, tuple(idx), tuple(offs))
    if pk not in pidx:
        pidx[pk] = len(patterns); patterns.append([li, idx, offs])
    trips.append([pidx[pk], t0, mask, code])
trips.sort(key=lambda t: (patterns[t[0]][0], t[1]))
today = datetime.date.today().strftime("%Y%m%d")
J = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"))
open(OUT, "w").write(f"""// Generated by scripts/gen-tcdd-web.py from the public timetable of the official TCDD Taşımacılık website
// (tcddtasimacilik.gov.tr, Marmaray and Başkentray "Sefer Saatleri" pages), snapshot {today[:4]}-{today[4:6]}-{today[6:]}.
// Station coordinates: OpenStreetMap contributors (ODbL) and the open TCDD GTFS. Do not edit by hand.
export const COMMUTER_SNAPSHOT = "{today}";
/** [label, category] */
export const COMMUTER_LINES: [string, "sub" | "metro" | "hs" | "reg"][] = {J(LINES)};
/** [name, lat, lon]; lat/lon null when no open coordinate was found */
export const COMMUTER_STATIONS: [string, number | null, number | null][] = {J(stations)};
/** [line index, station indexes, minutes from the first departure: arrival and departure per station] */
export const COMMUTER_PATTERNS: [number, number[], number[]][] = {J(patterns)};
/** [pattern index, first departure in minutes after local midnight, day bits (1 = first day column … 32 = sixth), train number] */
export const COMMUTER_TRIPS: [number, number, number, string][] = {J(trips)};
""")
print("skipped", dict(skipped), "trips per line", collections.Counter(LINES[patterns[t[0]][0]][0] for t in trips), "patterns", len(patterns), "bytes", os.path.getsize(OUT))
