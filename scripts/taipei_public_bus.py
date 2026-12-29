"""Municipal public data, Taipei / New Taipei. Only published departure times and timestamped GPS.
Sources: https://www.pto.gov.taipei/News.aspx?n=A1DF07A86105B6BB&sms=2479B630A6BD8079
No modeled arrivals or extrapolated GPS."""
import datetime as dt, gzip, json, pathlib, re, urllib.request
from zoneinfo import ZoneInfo
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
ROOT=pathlib.Path("nove-radary/tw")
ZONE=ZoneInfo("Asia/Taipei")
BASE="https://tcgbusfs.blob.core.windows.net"
def get(city,name):
    url=f"{BASE}/{city}/Get{name}.gz"
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Matej public transit map","Origin":"https://9s5s79bmjc-star.github.io"}),timeout=45) as r:
        raw=r.read(30_000_001)
        if len(raw)>30_000_000:raise ValueError("archive limit")
        print(city,name,"bytes",len(raw),"CORS",r.headers.get("Access-Control-Allow-Origin","none"),"modified",r.headers.get("Last-Modified",""),flush=True)
    if raw[:2]==b"\x1f\x8b":raw=gzip.decompress(raw)
    if len(raw)>150_000_000:raise ValueError("decoded limit")
    return json.loads(raw.decode("utf-8-sig"))
def rows(value,keys):
    keys=set(keys)
    if isinstance(value,list):
        found=[{str(k).lower():v for k,v in x.items()} for x in value if isinstance(x,dict)]
        matched=[x for x in found if keys<=x.keys()]
        if matched:return matched
        out=[]
        for x in value:out.extend(rows(x,keys))
        return out
    if isinstance(value,dict):
        out=[]
        for x in value.values():
            if isinstance(x,(list,dict)):out.extend(rows(x,keys))
        return out
    return []
def st(x,k):return str(x.get(k,"") or "")
def coords(x):
    try:
        lat,lon=float(x["latitude"]),float(x["longitude"])
        if 24.5<=lat<=25.5 and 120.5<=lon<=122.5:return [round(lat,6),round(lon,6)]
    except (ValueError,TypeError,KeyError):pass
def minute(x):
    a=str(x).strip().replace(":","")
    if not re.fullmatch(r"\d{3,4}",a):return None
    h,m=divmod(int(a),100)
    return h*60+m if 0<=h<=29 and 0<=m<60 else None
def timestamp(x):
    s=str(x or "").strip().replace("/","-")
    if re.fullmatch(r"\d{14}",s):s=f"{s[:4]}-{s[4:6]}-{s[6:8]}T{s[8:10]}:{s[10:12]}:{s[12:]}"
    try:
        d=dt.datetime.fromisoformat(s.replace("Z","+00:00"))
        if d.tzinfo is None:d=d.replace(tzinfo=ZONE)
        return d.timestamp()
    except (ValueError,TypeError):return None
def load_city(city):
    files={}
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures={k:pool.submit(get,city,k) for k in ("Route","Stop","PathDetail","TimeTable","BusData")}
        for k,f in futures.items():
            try:files[k]=f.result()
            except Exception as e:print(city,k,"UNAVAILABLE",str(e)[:150],flush=True)
    route={}
    for x in rows(files.get("Route"),["id","pathattributeid"]):
        rid=st(x,"id");pid=st(x,"pathattributeid")
        if not rid or not pid:continue
        route[pid]={"route":rid,"name":st(x,"nameen") or st(x,"namezh") or rid,"operator":st(x,"providername"),"from":st(x,"departureen") or st(x,"departurezh"),"to":st(x,"destinationen") or st(x,"destinationzh")}
    stops={}
    for x in rows(files.get("Stop"),["id","latitude","longitude"]):
        p=coords(x)
        if p:stops[st(x,"id")]=[st(x,"nameen") or st(x,"namezh"),*p]
    paths=defaultdict(list)
    for x in rows(files.get("PathDetail"),["pathattributeid","stopid","sequenceno"]):
        stop=stops.get(st(x,"stopid"))
        if not stop:continue
        try:paths[st(x,"pathattributeid")].append((int(x["sequenceno"]),stop))
        except (ValueError,TypeError):continue
    for pid,p in paths.items():
        p.sort(key=lambda t:t[0])
        if pid in route:route[pid]["stops"]=[s for _,s in p]
    now=dt.datetime.now(ZONE); today=now.date()
    days=[today+dt.timedelta(days=i) for i in range(3)]
    planned=defaultdict(lambda:defaultdict(set)); special=defaultdict(set)
    for x in rows(files.get("TimeTable"),["pathattributeid","datetype","datevalue","departuretime"]):
        pid=st(x,"pathattributeid")
        typ=str(x.get("datetype",""));value=str(x.get("datevalue",""));m=minute(x["departuretime"])
        if not pid or m is None:continue
        if typ=="0":
            for day in days:
                if value==str((day.weekday()+1)%7+1):planned[pid][day.isoformat()].add(m)
        elif typ=="1":
            for day in days:
                if value==day.strftime("%Y%m%d"):special[(pid,day.isoformat())].add(m)
    for (pid,date),times in special.items():planned[pid][date]=times
    departures={pid:{d:sorted(v) for d,v in dates.items()} for pid,dates in planned.items() if dates}
    gps=[]
    for x in rows(files.get("BusData"),["routeid","latitude","longitude","datatime"]):
        p=coords(x); ts=timestamp(x["datatime"])
        if not p or ts is None or not -60<=now.timestamp()-ts<=300 or str(x.get("busstatus",""))=="99" or str(x.get("dutystatus",""))=="2":continue
        pid=st(x,"routeid")
        if not pid:continue
        key=st(x,"carid") or st(x,"busid")
        if not key:continue
        try:speed=float(x["speed"])
        except (KeyError,ValueError,TypeError):speed=None
        if speed is not None and not 0<=speed<=130:speed=None
        gps.append({"id":key,"route":pid,"lat":p[0],"lon":p[1],"time":int(ts),"speed":speed})
    print(city,"routes",len(route),"stops",len(stops),"departure records",sum(len(v) for dates in departures.values() for v in dates.values()),"fresh GPS",len(gps),flush=True)
    return {"city":city,"checked":now.isoformat(),"routes":route,"departures":departures,"gps":gps}
def main():
    ROOT.mkdir(parents=True,exist_ok=True)
    results=[]
    for city in ("blobbus","ntpcbus"):
        try:results.append(load_city(city))
        except Exception as e:print(city,str(e)[:160],flush=True)
    if not any(x["departures"] or x["gps"] for x in results):raise SystemExit("No usable municipal data; previous data retained")
    p=ROOT/"municipal-bus.json"
    old={}
    if p.exists():
        try:old={x["city"]:x for x in json.loads(p.read_text())["cities"]}
        except Exception:pass
    for x in results:
        if x["departures"]:old[x["city"]]=x
        elif x["gps"]:
            old[x["city"]]={**x,"departures":old.get(x["city"],{}).get("departures",{}),"routes":x["routes"] or old.get(x["city"],{}).get("routes",{})}
    data={"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"source":"Taipei City Public Transportation Office, Open Government Data License 1.0","cities":list(old.values())}
    tmp=p.with_suffix(".tmp");tmp.write_text(json.dumps(data,ensure_ascii=False,separators=(",",":")));tmp.replace(p)
if __name__=="__main__":main()
