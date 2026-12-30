"""Import published Taiwan Railway daily timetables — no date extrapolation."""
import concurrent.futures
import datetime as dt
import gzip
import json
import re
import time
from collections import defaultdict
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

ROOT = "https://ods.trc.com.tw/tra-ods-web/ods/download/"
LIST = ROOT + "dataResource/railway_schedule/JSON/list"
STATIONS = ROOT + "dataResource/0518b833e8964d53bfea3f7691aea0ee"
OUT = Path("nove-radary/tw")
ZONE = ZoneInfo("Asia/Taipei")
CLASSES = {"1100":"Tze-Chiang", "1110":"Chu-Kuang", "1120":"Fu-Hsing", "1131":"Local", "1132":"Fast Local"}

def download(url):
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers={"User-Agent":"Taiwan public timetable radar/1.0", "Accept":"*/*"}), timeout=45) as r:
                body=r.read(30_000_001)
                if len(body)>30_000_000: raise ValueError("Oversized source")
                return body.decode("utf-8-sig")
        except Exception:
            if attempt==2: raise
            time.sleep(2**attempt)

class Links(HTMLParser):
    def __init__(self):
        super().__init__(); self.href=None; self.label=""; self.days={}
    def handle_starttag(self, tag, attrs):
        if tag=="a":
            self.href=dict(attrs).get("href",""); self.label=""
    def handle_data(self, data):
        if self.href: self.label+=data
    def handle_endtag(self, tag):
        if tag=="a":
            if self.href and re.fullmatch(r"\s*\d{8}\.json\s*", self.label, re.I) and re.search(r"exceptionDataResource/[a-f0-9]+", self.href, re.I):
                url=urljoin(LIST,self.href)
                if url.startswith("https://ods.trc.com.tw/"):
                    self.days[int(self.label.strip()[:8])]=url
            self.href=None

def clock(value):
    v=str(value or "").strip()
    if not v or v in ("-","--","00:00:00") and v!="00:00:00": return None
    if re.fullmatch(r"\d{4}(\d{2})?",v):
        v=v[:2]+":"+v[2:4]+(":"+v[4:] if len(v)==6 else "")
    m=re.fullmatch(r"(\d{1,2}):(\d{2})(?::(\d{2}))?",v)
    if not m: return None
    h,mi,s=map(int,(m[1],m[2],m[3] or 0))
    if h>47 or mi>59 or s>59:return None
    return h*3600+mi*60+s

def stations(raw):
    if isinstance(raw,dict):
        raw=next((v for v in raw.values() if isinstance(v,list)),[])
    out=[]; ids={}
    for s in raw:
        try:
            lat,lon=map(float,re.split(r"[\s,]+",str(s["gps"]).strip()))
            if not (21.5<lat<26.5 and 119<lon<123):continue
            code=str(s["stationCode"]).strip(); name=str(s.get("stationEName") or s.get("stationName") or "").strip()
            if not code or not name or code in ids:continue
            ids[code]=len(out); out.append([name,lat,lon,""])
        except (KeyError,ValueError,TypeError):continue
    if len(out)<150: raise ValueError(f"Only {len(out)} stations; schema/coordinates need review")
    return out,ids

def sequence(train,ids):
    rows=sorted(train["TimeInfos"],key=lambda x:int(x["Order"]))
    if len(rows)<2:return None
    out=[]; previous=-1
    for i,x in enumerate(rows):
        code=str(x["Station"]).strip()
        if code not in ids:return None
        a=clock(x.get("ARRTime")); d=clock(x.get("DEPTime"))
        if i==0:a=d if d is not None else a
        if i==len(rows)-1:d=a if a is not None else d
        if a is None or d is None:return None
        def align(v,lower):
            if v>=lower:return v
            if lower%86400>=18*3600 and v%86400<8*3600 and v<86400:return v+86400
            if lower>=86400 and v<86400 and v+86400>=lower:return v+86400
            raise ValueError("Nonmonotonic timetable")
        a=align(a,previous); d=align(d,a); previous=d
        out.append((ids[code],a,d))
    if not 0<out[-1][1]-out[0][2]<=24*3600:return None
    return tuple(out)

def day_data(item,ids):
    day,url=item
    raw=json.loads(download(url))
    trains=raw["TrainInfos"]
    good={}
    for train in trains:
        try:
            number=str(train["Train"]).strip(); seq=sequence(train,ids)
            if not number or seq is None:continue
            label=CLASSES.get(str(train.get("CarClass")),"TRA")
            good[(number,label,seq)]=True
        except (KeyError,TypeError,ValueError):continue
    # A partial/corrupt download cannot replace an existing validated timetable.
    if len(good)<500 or len(good)<len(trains)*0.95:
        raise ValueError(f"{day}: only {len(good)}/{len(trains)} usable trains")
    return day,list(good)

def main():
    today=dt.datetime.now(ZONE).date()
    p=Links(); p.feed(download(LIST))
    start=int((today-dt.timedelta(days=2)).strftime("%Y%m%d"))
    end=int((today+dt.timedelta(days=60)).strftime("%Y%m%d"))
    items=sorted((d,u) for d,u in p.days.items() if start<=d<=end)
    if not items:raise ValueError("No current official date links")
    stops,ids=stations(json.loads(download(STATIONS)))
    groups=defaultdict(list); accepted=[]; rejected=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futures={pool.submit(day_data,item,ids):item[0] for item in items}
        for f in concurrent.futures.as_completed(futures):
            try:
                day,trains=f.result(); accepted.append(day)
                for key in trains: groups[key].append(day)
                print(day,len(trains),flush=True)
            except Exception as e:
                rejected.append(futures[f]);print("Skipped",futures[f],str(e),flush=True)
    if not accepted:raise ValueError("No complete daily timetable; earlier snapshot preserved")
    # Keep previously published data if a transient failure removes a substantial part.
    old=OUT/"tra-manifest.json"
    if old.exists():
        previous=set(json.loads(old.read_text())["dates"])
        if (previous & {d for d,_ in items})-set(accepted):
            raise ValueError("A previously imported current day failed; preserving existing snapshot")
    services=[]; service_ids={}; routes=[]; route_ids={}; trips=[]; patterns=[]; pattern_ids={}
    for (number,label,seq),days in sorted(groups.items()):
        dates=tuple(sorted(days))
        if dates not in service_ids:
            service_ids[dates]=len(services);services.append([dates[0],dates[-1],0,list(dates),[]])
        origin,head=stops[seq[0][0]][0],stops[seq[-1][0]][0]
        route=(number+" "+label,origin+" – "+head,2,"Taiwan Railway (TRA)")
        if route not in route_ids:route_ids[route]=len(routes);routes.append(route)
        if seq not in pattern_ids:pattern_ids[seq]=len(patterns);patterns.append(seq)
        trips.append([route_ids[route],service_ids[dates],head,number,pattern_ids[seq],[],0])
    data=dict(zone="Asia/Taipei",stops=stops,routes=routes,services=services,trips=trips,patterns=patterns)
    payload=gzip.compress(json.dumps(data,ensure_ascii=False,separators=(",",":")).encode(),mtime=0)
    import hashlib
    filename="tra-daily-"+hashlib.sha256(payload).hexdigest()[:16]+".json.gz"
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/filename).write_bytes(payload)
    date_list=sorted(accepted)
    source=dict(id="tra-ods",name="Taiwan Railway (TRA) – oficiální denní jízdní řády",info=LIST,license="Veřejná data TRA",zone="Asia/Taipei",status="ok",file=filename,interpolate=True,source_to=dt.datetime.strptime(str(date_list[-1]),"%Y%m%d").date().isoformat(),trips=sum(len(x) for x in groups.values()),march31=sum(20270331 in x for x in groups.values()),detailNote="Oficiální denní jízdní řád TRA. Odhad polohy, nikoli GPS. Rezervace a volná místa neověřeny.",note="Pouze potvrzené dny; při výpadku zůstává dříve stažený kalendář.")
    (OUT/"tra-manifest.json").write_text(json.dumps({"dates":date_list,"source":source,"skipped":sorted(rejected)},ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    print(f"Imported {len(date_list)} days, {source['trips']} dated train runs, {len(stops)} stations.",flush=True)
if __name__=="__main__":main()
