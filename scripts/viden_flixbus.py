"""Build a compact Vienna subset of the existing official FlixBus EU schedule cache."""
import json
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
BASE = Path(__file__).resolve().parents[1]
OUT = BASE / "viden-data" / "flix-eu.json"
PREFIX = "window.FLIX_DATA.push("
def point(stops, stop):
    x = stops.get(stop[1])
    return x[1:3] if x else None
def crosses(a, b):
    return (a is not None and b is not None and
            min(a[0], b[0]) <= 48.9 and max(a[0], b[0]) >= 47.65 and
            min(a[1], b[1]) <= 17.9 and max(a[1], b[1]) >= 15.4)
def subset(data):
    stops, trips = data["stops"], []
    stop_ids, day_ids = set(), set()
    for trip in data["trips"]:
        ss = trip[4]
        if len(ss) < 2:
            continue
        coords = [point(stops, s) for s in ss]
        if not any(crosses(a,b) for a,b in zip(coords, coords[1:])):
            continue
        trips.append(trip)
        stop_ids.update(s[1] for s in ss if s[1] in stops)
        day_ids.add(trip[3])
    if not trips:
        raise ValueError("No matching FlixBus trips; do not overwrite last cache")
    return {**{k:v for k,v in data.items() if k not in ("stops","days","trips")},
            "stops":{k:stops[k] for k in sorted(stop_ids)},
            "days":{k:data["days"][k] for k in sorted(day_ids)},
            "trips":trips}
def main():
    text = (BASE / "flixbus" / "data-eu.js").read_text(encoding="utf-8").strip()
    if not text.startswith(PREFIX) or not text.endswith(");"):
        raise ValueError("Invalid input envelope")
    data = json.loads(text[len(PREFIX):-2])
    day = datetime.now(ZoneInfo("Europe/Vienna")).date().isoformat()
    if data["region"] != "eu" or not data["from"] <= day <= data["through"]:
        raise ValueError("EU schedule does not cover today")
    compact = subset(data)
    OUT.parent.mkdir(exist_ok=True)
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(compact, ensure_ascii=True,separators=(",",":"))+"\n",encoding="utf-8")
    tmp.replace(OUT)
    print(len(compact["trips"]), "trip templates;", len(compact["stops"]), "stops;", OUT.stat().st_size,"bytes")
if __name__ == "__main__":
    main()
