#!/usr/bin/env python3
"""Refresh the public Terravision Malpensa departure list without passenger data."""
import json
import re
import time
from datetime import datetime, timedelta
from html.parser import HTMLParser
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "milan-data" / "terravision-daily.json"
URL = "https://www.terravision.eu/airport_transfer/busmalpensa-airport-milan/"
IT_URL = "https://www.terravision.eu/italiano/airport_transfer/bus-aeroporto-di-malpensa-milano/"
T1 = ["Malpensa Airport T1", 45.6301, 8.7128, ""]
T2 = ["Malpensa Airport T2", 45.6493, 8.7211, ""]
CENTRAL = ["Milano Centrale – Via Sammartini", 45.4876, 9.2046, ""]
TIME = re.compile(r"\b(?:[01]\d|2[0-3]):[0-5]\d\b")

class Visible(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.hidden = 0
        self.parts = []
    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript"):
            self.hidden += 1
    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript") and self.hidden:
            self.hidden -= 1
    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)

def parse(html):
    parser = Visible()
    parser.feed(html)
    txt = " ".join(" ".join(parser.parts).split())
    # The official page presents two Night/Morning/Afternoon/Evening lists.
    end = re.search(r"Times are updated daily from our booking system|Gli orari vengono aggiornati ogni giorno", txt, re.I)
    # The footer is sometimes omitted in the official page's alternate layout.
    # Require the dedicated departure section and its following section heading
    # rather than extracting arbitrary clock times from the rest of the page.
    if not end:
        end = re.search(r"Practical Info|Informazioni pratiche|Other Connections to/from (?:Malpensa|Bergamo)|Altri collegamenti da/per (?:Malpensa|Bergamo)", txt, re.I)
    start = re.search(r"\b(?:Departure times|Orari di partenza)\b", txt, re.I)
    if not start or not end or start.end() >= end.start():
        raise ValueError("No bounded current public departure section")
    previous = txt[start.end():end.start()]
    # Each direction has Morning/Afternoon/Evening; Night may be absent.
    marker = re.search(r"Show all departures|Mostra tutte le partenze|Mostra tutti gli orari", previous, re.I)
    if marker:
        previous = previous[marker.end():]
    mornings = list(re.finditer(r"\b(?:Morning|Mattina)\b", previous, re.I))
    if len(mornings) != 2:
        raise ValueError("Two direction lists not found")
    nights = list(re.finditer(r"\b(?:Night|Notte)\b", previous, re.I))
    first_nights = [n for n in nights if n.start() < mornings[0].start()]
    second_nights = [n for n in nights if mornings[0].end() < n.start() < mornings[1].start()]
    first = first_nights[-1].start() if first_nights else mornings[0].start()
    second = second_nights[-1].start() if second_nights else mornings[1].start()
    blocks = [previous[first:second], previous[second:]]
    result = []
    for block in blocks:
        if not all(re.search(r"\b" + day + r"\b", block, re.I) for day in ("(?:Morning|Mattina)","(?:Afternoon|Pomeriggio)","(?:Evening|Sera)")):
            raise ValueError("Incomplete departure-list sections")
        times = TIME.findall(block)
        if not 15 <= len(times) <= 80 or len(set(times)) != len(times) or times != sorted(times):
            raise ValueError("Departure-list validation failed")
        result.append(times)
    return result

def download_pair(url, it_url):
    failures = []
    for attempt in range(3):
        try:
            request = Request((url + "?noredirect=en_US%2F") if attempt == 2 else (it_url if attempt == 1 else url), headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-GB,en;q=0.9", "Cache-Control": "no-cache"})
            with urlopen(request, timeout=40) as response:
                body = response.read(3_000_001)
                if len(body) > 3_000_000:
                    raise ValueError("Unexpected response size")
                html = body.decode(response.headers.get_content_charset() or "utf-8", errors="replace")
            inbound, outbound = parse(html)
            break
        except Exception as e:
            failures.append(str(e))
            print(f"Terravision attempt {attempt+1}: {e}", flush=True)
            if attempt < 2:
                time.sleep(8 * (attempt+1))
    else:
        raise RuntimeError("No verified public departures; previous dated snapshot unchanged: " + "; ".join(failures))
    return inbound, outbound

def refresh():
    today = datetime.now(ZoneInfo("Europe/Rome")).date()
    date = today.isoformat()
    calendar = {"from": date, "to": date, "weekdays": list(range(7)), "exclude": []}
    def group(stops, offsets, line, times, source):
        return {"op":"Terravision","source":source,"calendar":calendar,"mode":"AIRPORT","stops":stops,"offsets":offsets,
                "runs":[[line,t] for t in times],"estimatedArrival":True,"estimatedStops":[1]}
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    cutoff = (today - timedelta(days=2)).isoformat()
    groups = [g for g in old.get("groups",[]) if cutoff <= g.get("calendar",{}).get("from","") < date]
    bergamo = ["Bergamo Airport Orio al Serio",45.6689,9.6995,""]
    bgy_url = "https://www.terravision.eu/airport_transfer/bus-bergamo-airport-milan/"
    bgy_it = "https://www.terravision.eu/italiano/airport_transfer/bus-aeroporto-di-bergamo-milano/"
    failures = []
    refreshed = 0
    for url, it_url, routes in [
        (URL, IT_URL, [([T1,T2,CENTRAL],[0,10,50],"MXP–Centrale"),([CENTRAL,T2,T1],[0,40,50],"Centrale–MXP")]),
        (bgy_url,bgy_it,[([bergamo,CENTRAL],[0,50],"BGY–Centrale"),([CENTRAL,bergamo],[0,50],"Centrale–BGY")])
    ]:
        try:
            pair = download_pair(url,it_url)
            refreshed += 1
            groups.extend(group(stops,offsets,line,times,url) for (stops,offsets,line),times in zip(routes,pair))
        except Exception as e:
            failures.append(str(e))
            groups.extend(g for g in old.get("groups",[]) if g.get("source")==url and g.get("calendar",{}).get("from")==date)
    if not refreshed:
        raise RuntimeError("No newly verified public departures; previous snapshot unchanged: " + "; ".join(failures))
    data = {"asOf":date,"note":"Daily public timetable snapshot; estimated journey times, no GPS or seat availability. Prior dated snapshots retained briefly for overnight trips.", "groups":groups}
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    tmp.replace(OUT)
    print(f"{date}: {len(groups)} dated route groups")
    if failures: raise RuntimeError("; ".join(failures))
if __name__ == "__main__":
    refresh()
