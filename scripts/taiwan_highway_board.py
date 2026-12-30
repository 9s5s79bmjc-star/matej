"""Import Taiwan Highway Bureau's published departure-only CSV.
Never invent arrival times, trip positions, calendars, or seat availability.
The map uses fixed stops, not moving vehicles, for these records."""
import csv, io, json, pathlib, re, datetime as dt, urllib.request, collections
from zoneinfo import ZoneInfo
URL="https://www.taiwanbus.tw/TimeTableExport/timetable.csv"
INFO="https://data.gov.tw/dataset/6052"
OUT=pathlib.Path("nove-radary/tw/highway-departures.json")
WEEK=["星期一","星期二","星期三","星期四","星期五","星期六","星期日"]
def date(s):
    s=s.strip()
    m=re.fullmatch(r"(\d{2,4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?: .*)?",s)
    if not m:
        m=re.fullmatch(r"(\d{3,4})(\d{2})(\d{2})",s)
    if not m:return None
    y,a,b=map(int,m.groups())
    if y<1911:y+=1911
    try:return dt.date(y,a,b)
    except ValueError:return None
def time(s):
    s=s.strip()
    m=re.fullmatch(r"(\d{1,2}):(\d{2})(?::00)?",s) or re.fullmatch(r"(\d{1,2})(\d{2})",s)
    if not m:return None
    h,n=map(int,m.groups())
    return h*60+n if h<48 and n<60 else None
def decode(raw):
    for encoding in ("utf-8-sig","cp950","big5"):
        try:return raw.decode(encoding)
        except UnicodeDecodeError:pass
    raise ValueError("CSV encoding unrecognized")
def parse(raw,today):
    content=decode(raw)
    reader=csv.DictReader(io.StringIO(content))
    headers={str(k).strip():k for k in (reader.fieldnames or [])}
    def header(*options):
        for k in options:
            if k in headers:return headers[k]
        raise ValueError("Missing header "+"/".join(options)+"; found "+str(list(headers))[:400])
    keys={k:header(*v) for k,v in {
        "op":("客運業者","Bus Company"),"route":("路線編號",),"branch":("支線",),
        "dir":("往返","GoBack"),"name":("Route Name","路線名稱"),
        "stop":("Stop Name","站名"),"lat":("Latitude",),"lon":("Longitude",),
        "time":("發車時間",),"start":("開班日期_起","開班日期起"),
        "end":("開班日期_迄","開班日期迄")}.items()}
    days=[header(d) for d in WEEK]
    groups={};invalid=0;valid=0;scanned=0;routes=set();operators=set();seen=set()
    cutoff=today-dt.timedelta(days=1)
    for row in reader:
        scanned+=1
        if scanned<=3: print('SOURCE EXAMPLE',json.dumps(row,ensure_ascii=False),flush=True)
        try:
            v={k:str(row.get(h) or "").strip() for k,h in keys.items()}
            a,b=date(v["start"]),date(v["end"]);minute=time(v["time"])
            lat,lon=float(v["lat"]),float(v["lon"])
            mask=sum(1<<i for i,k in enumerate(days) if str(row.get(k) or "").strip().lower() in {"1","true","y","yes","是","有","○","v","✓"})
            if not (a and b and a<=b and mask and minute is not None and 21.7<=lat<=26.5 and 118<=lon<=122.5 and v["stop"] and v["route"] and v["op"]):
                invalid+=1;continue
            if b<cutoff or a>today+dt.timedelta(days=100):continue
            route=v["route"]+v["branch"].strip() if v["branch"] not in ("","0") else v["route"]
            key=(v["stop"],round(lat,5),round(lon,5))
            dep=(v["op"],route,v["dir"],v["name"],minute,mask,a.isoformat(),b.isoformat())
            if (key,dep) in seen:continue
            seen.add((key,dep));groups.setdefault(key,[]).append(dep);valid+=1;routes.add(route);operators.add(v["op"])
        except (ValueError,TypeError):invalid+=1
    if not valid:raise ValueError(f"No valid published departure rows ({scanned} scanned; {invalid} invalid)")
    stops=[[name,lat,lon,sorted(rows,key=lambda r:r[4])] for (name,lat,lon),rows in sorted(groups.items())]
    return {"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"source":INFO,"download":URL,"license":"Taiwan Open Government Data License 1.0","status":"ok","rows":valid,"routes":len(routes),"operators":len(operators),"invalid":invalid,"scanned":scanned,"stops":stops}
def main():
    req=urllib.request.Request(URL,headers={"User-Agent":"Matej public timetable radar","Accept":"text/csv,*/*"})
    with urllib.request.urlopen(req,timeout=90) as r:
        raw=r.read(100_000_001)
    if len(raw)>100_000_000:raise ValueError("CSV over 100 MB")
    data=parse(raw,dt.datetime.now(ZoneInfo("Asia/Taipei")).date())
    payload=json.dumps(data,ensure_ascii=False,separators=(",",":")).encode()
    if len(payload)>40_000_000:raise ValueError("Board data over 40 MB")
    temp=OUT.with_suffix(".tmp");temp.write_bytes(payload);temp.replace(OUT)
    print("VERIFIED",data["rows"],"departure rows",data["routes"],"routes",data["operators"],"operators",len(data["stops"]),"stops",flush=True)
if __name__=="__main__":main()
