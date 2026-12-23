"""Fetch public RegioJet coach delay observations; no booking or passenger data."""
import concurrent.futures
import json
import math
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

BASE = "https://brn-ybus-pubapi.sa.cz/restapi"
OUT = Path(__file__).with_name("delays.json")
# Same public coach terminals already used by the timetable importer.
TERMINALS = [17902007,17902006,214017000,10204003,10204002,17902017,17902022,
             17902024,372825005,10204055,17655001,10204001,4218903000,10204076,
             1084372004,17552003,372825007,721181002,1603795000,1742370001,
             10204068,1084372001,5228194003,1303394003,2147908003,4201640000,
             10204051,10204090,4201640002,8302809007,10204086,10204071,
             8949685001,8949685002,8949685003,8949685004,8949685005]
BRANDS = {"FUN_RELAX_PLUS", "FUN_RELAX_SELF_SERVICE"}

def get(path, attempts=1):
    req = urllib.request.Request(BASE + path, headers={"Accept":"application/json",
                                  "User-Agent":"RegioJet personal timetable map/1.0"})
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(req, timeout=16) as response:
                return json.load(response)
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            # Retry a transient transport/server failure, not a rejected request.
            if isinstance(error, urllib.error.HTTPError) and error.code not in (408, 500, 502, 503, 504):
                raise
            if attempt + 1 == attempts:
                raise
            wait = 3 * (attempt + 1)
            print(f"Temporary connection failure for {path}; retrying in {wait}s ({attempt + 1}/{attempts - 1})", flush=True)
            time.sleep(wait)

def epoch(s):
    try:
        dt = datetime.fromisoformat(s)
        return int(dt.timestamp()) if dt.tzinfo else None
    except (ValueError,TypeError):
        return None

def stations():
    result = {}
    for country in get("/consts/locations", attempts=3):
        for city in country.get("cities", []):
            for s in city.get("stations", []):
                try:
                    lat, lon = float(s["latitude"]), float(s["longitude"])
                    if 30 <= lat <= 75 and -20 <= lon <= 50:
                        result[s["id"]] = [s.get("fullname") or s.get("name"),
                                          round(lat,5),round(lon,5)]
                except (KeyError,ValueError,TypeError):
                    continue
    return result

def one(sid, locations):
    time.sleep(.8)
    try:
        raw = get(f"/routes/{sid}/departures?limit=50")
        if not isinstance(raw,list):
            raise ValueError("invalid board")
        observed = int(time.time())
        rows = []
        for r in raw:
            if r.get("type") is not None or r.get("vehicleStandard") not in BRANDS:
                continue
            d = r.get("delay")
            number = r.get("number")
            # Undispatched, unnumbered future rows are not delay observations.
            if isinstance(d,bool) or not isinstance(d,(float,int)) or not math.isfinite(d) or not 0 <= d <= 720 or not number:
                continue
            stops = []
            for s in r.get("connectionStations", []):
                a, b = epoch(s.get("arrival")), epoch(s.get("departure"))
                p = locations.get(s.get("stationId"))
                if not p or (a is None and b is None):
                    break
                stops.append([p[0], a if a is not None else b,
                              b if b is not None else a, p[1],p[2]])
            if len(stops) != len(r.get("connectionStations", [])) or len(stops) < 2:
                continue
            first, last = stops[0][2], stops[-1][1]
            if last <= first or not first <= observed + 900 or last+d*60 < observed-300:
                continue
            rows.append({"stops":stops,"delay":round(d*60),
                         "observed":observed,"number":str(number)})
        return sid, rows
    except Exception as e:
        print("Unavailable board",sid,str(e)[:140],flush=True)
        return sid, None

def main():
    loc = stations()
    if not loc:
        raise RuntimeError("No public station catalogue")
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        boards = list(pool.map(lambda sid:one(sid,loc), TERMINALS))
    ok = [sid for sid,rows in boards if rows is not None]
    if not ok:
        raise RuntimeError("No accessible board; previous snapshot retained")
    merged = {}
    for _, rows in boards:
        for r in rows or []:
            key = (r["number"], tuple(tuple(s) for s in r["stops"]))
            previous = merged.get(key)
            if previous is None:
                merged[key] = r
            elif previous["delay"] == r["delay"]:
                if r["observed"] > previous["observed"]:
                    merged[key] = r
            elif previous["delay"] == 0 and r["delay"] > 0:
                # A nonzero report is evidence that some boards do not yet
                # show the update. Never overwrite it with a default zero.
                merged[key] = r
            elif r["delay"] > 0:
                # For conflicting positive reports, prefer the latest read.
                if r["observed"] >= previous["observed"]:
                    merged[key] = r
    rows = sorted(merged.values(), key=lambda r:(r["stops"][0][2],r["number"]))
    result = {"source":"RegioJet public coach departure boards","generated":int(time.time()),
              "boards_ok":len(ok),"boards_total":len(TERMINALS),"rows":rows}
    OUT.write_text(json.dumps(result,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
    print("Boards",len(ok),"/",len(TERMINALS),"matched observations",len(rows),
          "positive",sum(r["delay"]>0 for r in rows),flush=True)

if __name__ == "__main__":
    main()
