#!/usr/bin/env python3
"""Refresh the operator's public dated ferry timetable; never invent future trips."""
import datetime as dt
import json
import re
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from zoneinfo import ZoneInfo
SOURCE = "https://www.joanalkuwait.com/en/ferry-schedule"
DEST = Path("radary-2027/kuvajt/joan-ferries.json")
class TableParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows = []
        self.row = None
    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.row = []
    def handle_endtag(self, tag):
        if tag == "tr" and self.row is not None:
            self.rows.append(" ".join(self.row))
            self.row = None
    def handle_data(self, data):
        if self.row is not None and data.strip():
            self.row.append(data.strip())

def parse(html, month):
    parser = TableParser()
    parser.feed(html)
    trips = []
    seen = set()
    dated_rows = 0
    for row in parser.rows:
        date_match = re.search(r"\b(\d{2})/(\d{2})/(\d{4})\b", row)
        if not date_match:
            continue
        day, mon, year = date_match.groups()
        date = f"{year}-{mon}-{day}"
        if date[:7] != month:
            continue
        dt.date.fromisoformat(date)
        if date in seen:
            continue
        seen.add(date)
        dated_rows += 1
        if re.search(r"\bcancelled\b", row, re.I):
            continue
        if not re.search(r"\b(scheduled|time changed|fully booked)\b", row, re.I):
            raise ValueError(f"Unknown public timetable status on {date}")
        times = re.findall(r"\b(?:[01]\d|2[0-3]):[0-5]\d\b", row)
        # Some days display the cancelled leg's old times, some omit them.
        no_out = bool(re.search(r"\bno outbound trip\b", row, re.I))
        no_in = bool(re.search(r"\bno return trip\b", row, re.I))
        if no_out and no_in:
            continue
        if len(times) == 4:
            pairs = [(times[0], times[1], "outbound"), (times[2], times[3], "inbound")]
        elif len(times) == 2 and (no_out or no_in):
            pairs = [(times[0], times[1], "inbound" if no_out else "outbound")]
        else:
            raise ValueError(f"Expected departure and arrival pairs on {date}, found {len(times)}")
        for dep, arr, direction in pairs:
            if (direction == "outbound" and no_out) or (direction == "inbound" and no_in):
                continue
            if arr <= dep:
                raise ValueError(f"Invalid ferry duration {date} {direction}")
            trips.append(dict(date=date, departure=dep, arrival=arr, direction=direction))
    if dated_rows:
        return sorted(trips, key=lambda x: (x["date"], x["departure"], x["direction"]))
    if re.search(r"timetable for [A-Za-z]+\s+\d{4} has not been published yet", re.sub(r"<[^>]*>", " ", html), re.I):
        return None
    raise ValueError("No matching official schedule table, and no explicit unpublished notice")

def fetch(month):
    req = urllib.request.Request(f"{SOURCE}?month={month}", headers={"User-Agent": "Mozilla/5.0 (public timetable refresh)", "Accept": "text/html"})
    with urllib.request.urlopen(req, timeout=40) as response:
        return parse(response.read(5_000_000).decode("utf-8"), month)

def main():
    today = dt.datetime.now(ZoneInfo("Asia/Kuwait")).date()
    current = today.replace(day=1)
    following = (current + dt.timedelta(days=32)).replace(day=1)
    previous = (current - dt.timedelta(days=1)).replace(day=1)
    old = json.loads(DEST.read_text())
    retained = previous.strftime("%Y-%m")
    published = set(old["months"])
    unpublished = set(old.get("unpublished", []))
    all_trips = list(old["trips"])
    for month in (current.strftime("%Y-%m"), following.strftime("%Y-%m")):
        data = fetch(month)
        if data is None:
            unpublished.add(month)
            published.discard(month)
            all_trips = [t for t in all_trips if t["date"][:7] != month]
            print(f"{month}: explicitly not published")
            continue
        unpublished.discard(month)
        published.add(month)
        all_trips = [t for t in all_trips if t["date"][:7] != month] + data
        print(f"{month}: {len(data)} dated, non-cancelled legs")
    fresh = dict(source=SOURCE, checked=today.isoformat(), months=sorted(m for m in published if m >= retained),
                 unpublished=sorted(m for m in unpublished if m >= retained),
                 trips=sorted((t for t in all_trips if t["date"][:7] >= retained), key=lambda x: (x["date"], x["departure"], x["direction"])))
    if all(fresh[k] == old.get(k) for k in ("months", "unpublished", "trips", "source")):
        print("No changes to public schedule")
        return
    DEST.write_text(json.dumps(fresh, indent=2, ensure_ascii=False) + "\n")
if __name__ == "__main__":
    main()
