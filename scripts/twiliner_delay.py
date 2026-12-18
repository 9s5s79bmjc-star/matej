#!/usr/bin/env python3
"""Compute conservative, time-limited Twiliner station observations from public fleet GPS.
No vehicle IDs or raw coordinates are saved or published."""
import datetime as dt
import json
import math
import pathlib
import re
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "twiliner-delay.json"
UTC = dt.timezone.utc
CET = dt.timezone(dt.timedelta(hours=1))
URL = "https://buslocation.twiliner.com/api/fleet.php"

def schedules():
    text = (ROOT / "turecko-svycarsko-worker.js").read_text()
    def read(name):
        return json.loads(re.search(r"const " + name + r"=(.*?);", text).group(1))
    stops, patterns, trips = (read(x) for x in ("twStops", "twPatterns", "twTrips"))
    result = []
    for date, pattern, bookable in trips:
        if not bookable:   # no reliable evidence of actual operation
            continue
        base = dt.datetime.fromisoformat(date).replace(tzinfo=CET).timestamp()
        calls = [(stops[s], base + a * 60, base + d * 60)
                 for s, a, d in patterns[pattern]]
        result.append(("twiliner-confirmed|" + date + "|" + pattern, calls))
    return result

def distance(lat, lon, p):
    la, lo = map(math.radians, (lat, lon))
    lb, lob = map(math.radians, (p[1], p[2]))
    h = math.sin((la-lb)/2)**2 + math.cos(la)*math.cos(lb)*math.sin((lo-lob)/2)**2
    return 6371000 * 2 * math.asin(math.sqrt(min(1, max(0, h))))

def identify(fleet, trips, now):
    matches = {}
    if not isinstance(fleet, dict) or fleet.get("success") is not True:
        return []
    buses = fleet.get("data", {}).get("buses", [])
    if not isinstance(buses, list):
        return []
    for bus in buses:
        try:
            lat, lon = float(bus["latitude"]), float(bus["longitude"])
            stamp = dt.datetime.fromisoformat(bus["timestamp"].replace("Z","+00:00")).timestamp()
        except (ValueError, KeyError, TypeError, AttributeError):
            continue
        if not (-90 <= lat <= 90 and -180 <= lon <= 180 and now-300 <= stamp <= now+30):
            continue
        candidates = []
        for trip, calls in trips:
            if not calls[0][2] <= stamp <= calls[-1][1] + 5400:
                continue
            # Terminals excluded; a parked fleet vehicle may be at its depot.
            for station, arr, dep in calls[1:-1]:
                if arr-1800 <= stamp <= dep+5400 and distance(lat, lon, station) <= 250:
                    candidates.append((trip, station[0], arr, dep))
        if len(candidates) != 1:
            continue
        trip, station, arr, dep = candidates[0]
        # GPS fixes are not stop arrival/departure events; only a conservative
        # lower-bound deviation when a vehicle is still observed after departure.
        overdue = math.floor((stamp-dep)/60)
        if overdue >= 2:
            matches.setdefault(trip, []).append({
                "id": trip, "station": station, "observed": int(stamp),
                "scheduledDeparture": int(dep), "minimumMinutes": overdue,
            })
    # If multiple vehicles match the same trip, discard the ambiguous observation.
    return [items[0] for items in matches.values() if len(items) == 1]

def test():
    station = ("B", 47.5, 7.6)
    now = 1760000000
    calls = [(("A",47,7), now-7200, now-7200),
             (station, now-1200, now-600),
             (("C",48,8), now+7200, now+7200)]
    gps = {"success":True,"data":{"buses":[{"latitude":47.5,"longitude":7.6,
               "timestamp":dt.datetime.fromtimestamp(now,UTC).isoformat()}]}}
    assert identify(gps,[("x",calls)],now)[0]["minimumMinutes"] == 10
    assert identify(gps,[("x",calls),("y",calls)],now) == []
    assert identify(gps,[("x",calls)],now+301) == []
    assert identify(gps,[("x",calls)],now-31) == []
    assert identify({"success":True,"data":{"buses":[]}},[("x",calls)],now) == []
    assert identify(gps,[("x",[calls[0],calls[2]])],now) == []
    assert identify(gps,[("x",calls[:1]+[(station,now-120,now+600)]+calls[2:])],now) == []
    assert identify({"success":True,"data":{"buses":gps["data"]["buses"]*2}},[("x",calls)],now) == []
    print("8 Twiliner delay checks passed")

def main():
    if "--test" in sys.argv:
        return test()
    now = dt.datetime.now(UTC).timestamp()
    trips = schedules()
    # Do not call the operator when no checked service is plausibly active.
    if not any(c[0][2] <= now <= c[-1][1]+5400 for _,c in trips):
        print("No confirmed active trip; no GPS query")
        return
    try:
        req = urllib.request.Request(URL, headers={"Accept":"application/json","User-Agent":"MatEj-transit-radar/1.0"})
        with urllib.request.urlopen(req,timeout=15) as response:
            payload = json.loads(response.read(256000))
        if payload.get("success") is not True:
            raise ValueError("invalid fleet response")
    except Exception as e:
        print("GPS unavailable; existing observations will expire:", type(e).__name__)
        return
    estimates = identify(payload,trips,dt.datetime.now(UTC).timestamp())
    if not estimates:
        print("No unique overdue intermediate-stop observation; no estimate published")
        return
    OUT.write_text(json.dumps({"estimates":estimates}, ensure_ascii=False,separators=(",",":"))+"\n")
    print("Published conservative GPS estimates:",len(estimates))

if __name__ == "__main__":
    main()
