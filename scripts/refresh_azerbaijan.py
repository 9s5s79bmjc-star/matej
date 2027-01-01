#!/usr/bin/env python3
"""Refresh the documented day-only public ADY suburban timetable; preserve last verified data on failure."""
import json
import re
from datetime import datetime, timedelta
from html.parser import HTMLParser
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo
from collections import Counter

URLS = ["https://rail.day.az/en/route/baku-sumqayit", "https://rail.day.az/en/route/baku-xirdalan"]
COORDS = {"Baku":[40.3805137,49.8498448],"Sumgayit":[40.5611457,49.6813023],"Khirdalan":[40.4458169,49.7480334],"Zabrat 2":[40.4882698,49.9592119],"Pirshaghi":[40.5533259,49.8871491],"Darnagul":[40.42572,49.86388]}
# OSM station/stop positions, verified individually; mapcarta.com OSM node pages.
# Keshla 5162809065; Koroglu 11626573112; Bakikhanov 6742509928;
# Sabunchu 13946970 (station page); Zabrat 1 8595761423; Mammadli 6518304819;
# Goradil 3082734892; Novkhani 8595761450; Bilajari 10295778076.
COORDS.update({
    "Keshla": [40.39793, 49.89259],
    "Koroglu": [40.41942, 49.91963],
    "Bakikhanov": [40.43194, 49.95384],
    "Sabunchu": [40.44623, 49.94641],
    "Zabrat 1": [40.47153, 49.95444],
    "Mammadli": [40.51332, 49.94520],
    "Goradil": [40.55266, 49.82808],
    "Novkhani": [40.55623, 49.77803],
    "Bilajari": [40.43596, 49.80602],
})
META = {"id":"ady-suburban","name":"ADY – příměstské vlaky Baku / Sumgayit / Khirdalan","info":"https://rail.day.az/en/route/baku-sumqayit","license":"Jednotlivé zveřejněné časy ADY (Day.Az); souřadnice © OpenStreetMap contributors, ODbL 1.0; upravené.","status":"ok","published":"2026-12-29","from":"2026-12-29","to":"2026-12-29","trips":116,"today":116,"march31":0,"file":"ady-suburban.json","format":"json","snapshot":True,"note":"Druhý zdroj: https://rail.day.az/en/route/baku-xirdalan. Jen potvrzený den. Obnovení Xırdalan–Sumqayıt od 28.12.2026 ověřeno v oznámení ADY a zveřejněných tabulkách; historická výluková hláška v Day.Az je u přesně shodných řádků překonaná.","detailNote":"Jen zveřejněné koncové časy. Mezilehlé časy nejsou doložené; poloha je přímkový odhad, nikoli GPS."}
# Timetable effective 28 Dec 2026: operator announcement and the operator tables republished by Sumqayit24.
# https://apa.az/infrastruktur/xirdalan-sumqayit-xetti-uzre-qatarlarin-hereketi-berpa-olunur-reyslerin-sayi-47-faiz-artirilir-foto-1025973
# https://sumqayit24.az/butun-xeberler/baki-xirdalan-sumqayit-baki-qatarinin-hereket-cedveli-aciqlanib
# The Day.Az page still contains a stale closure banner. Only accept matching reopened table rows.
REOPENED_ROWS = {
    ('Baku', 'Sumgayit', 22200, 24900, '6001'),
    ('Baku', 'Sumgayit', 25200, 27900, '6005'),
    ('Baku', 'Sumgayit', 25800, 28500, '6003'),
    ('Baku', 'Sumgayit', 26400, 29100, '6007'),
    ('Baku', 'Sumgayit', 30300, 33000, '6007'),
    ('Baku', 'Sumgayit', 32100, 34800, '6009'),
    ('Baku', 'Sumgayit', 33600, 36300, '6015'),
    ('Baku', 'Sumgayit', 35100, 37800, '6017'),
    ('Baku', 'Sumgayit', 57600, 60960, '6089'),
    ('Baku', 'Sumgayit', 60000, 62700, '6011'),
    ('Baku', 'Sumgayit', 61200, 63900, '6029'),
    ('Baku', 'Sumgayit', 66300, 69660, '6091'),
    ('Baku', 'Sumgayit', 66600, 69300, '6015'),
    ('Baku', 'Sumgayit', 66900, 70260, '6093'),
    ('Baku', 'Sumgayit', 70200, 72900, '6037'),
    ('Baku', 'Sumgayit', 72600, 75300, '6019'),
    ('Baku', 'Sumgayit', 73200, 75900, '6039'),
    ('Baku', 'Sumgayit', 74100, 76800, '6021'),
    ('Baku', 'Sumgayit', 75300, 78000, '6041'),
    ('Khirdalan', 'Sumgayit', 24600, 25680, '6001'),
    ('Khirdalan', 'Sumgayit', 25200, 26280, '6003'),
    ('Sumgayit', 'Baku', 24600, 27300, '6004'),
    ('Sumgayit', 'Baku', 24900, 27600, '6004'),
    ('Sumgayit', 'Baku', 27000, 29700, '6006'),
    ('Sumgayit', 'Baku', 27000, 30360, '6092'),
    ('Sumgayit', 'Baku', 30900, 34260, '6094'),
    ('Sumgayit', 'Baku', 33300, 36000, '6010'),
    ('Sumgayit', 'Baku', 36120, 38820, '6012'),
    ('Sumgayit', 'Baku', 59220, 61920, '6022'),
    ('Sumgayit', 'Baku', 61380, 64080, '6026'),
    ('Sumgayit', 'Baku', 63180, 65880, '6012'),
    ('Sumgayit', 'Baku', 64680, 67380, '6030'),
    ('Sumgayit', 'Baku', 67920, 70620, '6034'),
    ('Sumgayit', 'Baku', 70020, 72720, '6038'),
    ('Sumgayit', 'Baku', 70320, 73020, '6018'),
    ('Sumgayit', 'Baku', 73020, 75720, '6040'),
    ('Sumgayit', 'Khirdalan', 22800, 23880, '6002'),
    ('Sumgayit', 'Khirdalan', 23400, 24480, '6002'),
}
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "nove-radary" / "az" / "ady-suburban.json"
LEGACY = ROOT / "nove-radary" / "legacy-coverage.json"

def norm(s):
    return " ".join(s.split())

class Timetable(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.alltext = []
        self.events = []
        self.heading = None
        self.row = None
        self.cell = None
    def handle_starttag(self, tag, attrs):
        if tag == "h2":
            self.heading = []
        if tag == "tr":
            self.row = []
        if tag in ("td", "th") and self.row is not None:
            self.cell = []
    def handle_data(self, d):
        self.alltext.append(d)
        if self.heading is not None:
            self.heading.append(d)
        if self.cell is not None:
            self.cell.append(d)
    def handle_endtag(self, tag):
        if tag == "h2" and self.heading is not None:
            self.events.append(("heading", norm(" ".join(self.heading))))
            self.heading = None
        if tag in ("td", "th") and self.cell is not None:
            self.row.append(norm(" ".join(self.cell)))
            self.cell = None
        if tag == "tr" and self.row is not None:
            self.events.append(("row", self.row))
            self.row = None

def endpoint(s, fallback):
    m = re.fullmatch(r"(\d{2}):(\d{2})(?:\s+(.+))?", s)
    if not m or int(m[1]) > 23 or int(m[2]) > 59:
        raise ValueError(f"Unrecognized endpoint {s!r}")
    name = m[3] or fallback
    if name not in COORDS:
        raise ValueError(f"Unknown station: {name}")
    return name, int(m[1])*3600 + int(m[2])*60

def parse_page(html, day):
    parser = Timetable()
    parser.feed(html)
    text = norm(" ".join(parser.alltext))
    if not re.search(r"(?:Working days|Non-working days)\s+today", text, re.I):
        raise ValueError("The page does not identify its schedule as today's")
    if not re.search(r"official ADY system|Source:\s*Azerbaijan Railways", text, re.I):
        raise ValueError("ADY attribution missing")
    updated = re.search(r"Updated:\s*(\d{2}\.\d{2}\.\d{4})", text, re.I)
    if not updated or not day-timedelta(days=2) <= datetime.strptime(updated[1], "%d.%m.%Y").date() <= day:
        raise ValueError("Publication date missing or stale")
    rows, skipped = [], []
    suspended = bool(re.search(r'Service to Sumgayit is temporarily suspended', text, re.I))
    group = None
    groups = []
    for typ, value in parser.events:
        if typ == "heading":
            m = re.search(r"^(.+?)\s*→\s*(.+?)\s+(\d+)\s+trains?\b", value, re.I)
            if m:
                group = [m[1], m[2], int(m[3]), 0]
                groups.append(group)
            continue
        if not group or len(value) < 4 or not re.match(r"\d{2}:\d{2}", value[0]):
            continue
        group[3] += 1
        try:
            f, d = endpoint(value[0], group[0])
            t, a = endpoint(value[1], group[1])
        except ValueError as exc:
            if str(exc).startswith('Unknown station:'):
                skipped.append(str(exc));continue
            raise
        dur = re.fullmatch(r"(\d+)\s+min", value[2], re.I)
        number = re.search(r"№\s*(\d+)", value[3])
        if a < d:
            a += 86400
        if not dur or not number or a-d != int(dur[1])*60 or a <= d:
            raise ValueError(f"Inconsistent published train: {value!r}")
        if suspended and 'Sumgayit' in (f,t) and (f,t,d,a,number[1]) not in REOPENED_ROWS:
            skipped.append(number[1]+': contradictory service-suspension notice');continue
        if f != t and a-d < 120:
            skipped.append(number[1]+': implausible interstation travel time');continue
        rows.append((f,t,d,a,number[1]))
    if len(groups) != 2 or any(g[2] != g[3] for g in groups) or not rows:
        raise ValueError(f"Incomplete scheduled rows: {groups}")
    return rows, skipped

def write_json(path, data):
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",",":"))+"\n", encoding="utf-8")
    tmp.replace(path)

def main():
    day = datetime.now(ZoneInfo("Asia/Baku")).date()
    rows, skipped = [], []
    for url in URLS:
        req = Request(url, headers={"User-Agent": "Matej transit timetable checker/1.0", "Accept-Language": "en"})
        with urlopen(req, timeout=30) as resp:
            body = resp.read(3_000_001)
        if len(body) > 3_000_000:
            raise ValueError("Unexpected response size")
        verified, omitted = parse_page(body.decode("utf-8"),day)
        rows.extend(verified);skipped.extend(omitted)
    counts = Counter(r[4] for r in rows)
    if any(n != 1 for n in counts.values()):
        raise ValueError("Duplicate train numbers")
    names = list(COORDS)
    routes, trips = [], []
    for f,t,d,a,n in rows:
        route = ["ADY", f"{f} – {t}", 2, "Azerbaijan Railways"]
        if route not in routes:
            routes.append(route)
        trips.append([routes.index(route),0,t,n,[[names.index(f),d,d],[names.index(t),a,a]],[]])
    date = day.isoformat()
    data = {"zone":"Asia/Baku","stops":[[n,*COORDS[n],""] for n in names],"routes":routes,
            "services":[[0,0,0,[int(day.strftime("%Y%m%d"))],[]]],"trips":trips}
    meta = dict(META, published=date, from_=date, to=date, trips=len(rows), today=len(rows))
    meta["from"] = meta.pop("from_")
    meta["omitted"] = len(skipped)
    if skipped:
        meta["note"] += f" Vynecháno {len(skipped)} nejednoznačných řádků (rozpor s výlukou, neznámá zastávka nebo nepřiměřený čas)."
        print("OMITTED:", skipped, flush=True)
    legacy = json.loads(LEGACY.read_text(encoding="utf-8"))
    legacy["az"] = [s for s in legacy.get("az",[]) if s["id"] != meta["id"]] + [meta]
    write_json(OUT,data)
    write_json(LEGACY,legacy)
    print(f"Verified Azerbaijan: {len(rows)} distinct suburban trains; {date}; no GPS")

if __name__ == "__main__":
    main()
