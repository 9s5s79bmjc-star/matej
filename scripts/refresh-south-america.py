"""Refresh public dated bus timetable tables without assuming recurrence or defeating site restrictions."""
import datetime as dt, json, os, re, time, urllib.parse, urllib.request, urllib.robotparser, urllib.error
from pathlib import Path
from zoneinfo import ZoneInfo
from bs4 import BeautifulSoup
ROOT=Path("published-radar-data")
NAMES={"cl":"chile","br":"brazilie","uy":"uruguay","py":"paraguay"}
AGENT="PublicTransitRadar/1.0 (public timetable reader)"
today=dt.datetime.now(ZoneInfo("America/Sao_Paulo")).date()
routes=json.loads(Path("south-america-data/route-sources.json").read_text())
months={x:i for names in [("january enero janeiro",1),("february febrero fevereiro",2),("march marzo março",3),("april abril",4),("may mayo maio",5),("june junio junho",6),("july julio julho",7),("august agosto",8),("september septiembre setembro",9),("october octubre outubro",10),("november noviembre novembro",11),("december diciembre dezembro",12)] for x,i in [(n,names[1]) for n in names[0].split()]}
def date_of(s):
    s=s.lower()
    mm="|".join(months)
    m=re.search(r"(\d{1,2})\s+(?:de\s+)?("+mm+r")\b",s)
    if m: d,month=int(m[1]),months[m[2]]
    else:
        m=re.search(r"("+mm+r")\s+(\d{1,2})\b",s)
        if not m:return None
        month,d=months[m[1]],int(m[2])
    for y in (today.year,today.year+1,today.year-1):
        try: v=dt.date(y,month,d)
        except ValueError:continue
        if today-dt.timedelta(days=2)<=v<=today+dt.timedelta(days=10):return v.isoformat()
def clock(s):
    m=re.fullmatch(r"\s*(\d{1,2}):(\d\d)\s*(am|pm)?\s*",s,re.I)
    if not m:return None
    h,mi=int(m[1]),int(m[2])
    if m[3] and 1<=h<=12:h=h%12+(12 if m[3].lower()=="pm" else 0)
    if h>23 or mi>59:return None
    return h*60+mi
def minutes(s):
    parts=re.findall(r"(\d+)\s*(d(?:ay|ia)?s?|h(?:r|ore|ora)?s?|m(?:in)?s?)\b",s,re.I)
    return sum(int(num)*({"d":1440,"h":60,"m":1}[unit.lower()[0]]) for num,unit in parts)
rp=urllib.robotparser.RobotFileParser("https://www.busbud.com/robots.txt")
try:rp.read()
except Exception as e: print("robots unavailable:",e);raise SystemExit(0)
new={c:[] for c in NAMES}
for route in routes:
    url=route["url"]
    if urllib.parse.urlsplit(url).hostname!="www.busbud.com" or not rp.can_fetch(AGENT,url):continue
    try:
        req=urllib.request.Request(url,headers={"User-Agent":AGENT,"Accept-Language":"en,es,pt;q=0.8"})
        with urllib.request.urlopen(req,timeout=22) as r:
            soup=BeautifulSoup(r.read(6_000_000),"html.parser")
    except urllib.error.HTTPError as e:
        print(url,e)
        if e.code in (401,403,429):break
        continue
    except Exception as e:print(url,e);continue
    for table in soup.select("table"):
        heading=table.find_previous(["h2","h3","h4","h5","caption"])
        day=date_of(heading.get_text(" ",strip=True)) if heading else None
        if not day:
            cap=table.find("caption");day=date_of(cap.get_text(" ",strip=True)) if cap else None
        if not day:continue
        for tr in table.select("tr"):
            cells=tr.find_all("td",recursive=False)
            if len(cells)<7:continue
            val=[c.get_text(" ",strip=True) for c in cells]
            op=val[0] or " ".join(x.get("alt","") for x in cells[0].select("img[alt]"))
            if not op or "+" in op or not re.search(r"bus|ônibus|autocarro",val[1],re.I):continue
            dep,arr=clock(val[2]),clock(val[5]);length=minutes(val[4])
            if dep is None or arr is None or not 0<length<=4320:continue
            end=dep+length
            if abs((end-arr+720)%1440-720)>180:continue
            for c in route["countries"]:
                rec={"id":"","operator":op[:160],"mode":"bus","name":route["a"]+" → "+route["b"],"stops":[[route["a"],*route["from"],dep],[route["b"],*route["to"],end]],"source":url,"from":day,"to":day,"days":[],"dates":[day],"note":"Veřejná nabídka jízd pro uvedené datum; nejde o potvrzenou obsazenost nebo GPS. Poloha a souřadnice jsou přibližné.","international":route["international"],"tz":route["tz"]}
                new[c].append(rec)
    time.sleep(1)
def key(s):return (s["operator"].casefold(),s["name"],s["stops"][0][3],s["stops"][-1][3],tuple(s.get("dates",[])))
import hashlib
for c, items in new.items():
    if not items:continue
    path=ROOT/(NAMES[c]+".json")
    cfg=json.loads(path.read_text())
    old=cfg["services"]
    # Preserve manually verified seed and regular rail/bus schedules; replace only expired automated records.
    old=[s for s in old if not s["id"].startswith("auto-sa-") or s["to"]>=(today-dt.timedelta(days=3)).isoformat()]
    merged={key(s):s for s in old}
    for s in items:
        k=key(s)
        if k not in merged:
            s["id"]="auto-sa-"+hashlib.sha256(repr(k).encode()).hexdigest()[:20]
            merged[k]=s
    cfg["services"]=list(merged.values())
    if cfg["services"]!=old or len(old)!=len(json.loads(path.read_text())["services"]):
        cfg["updated"]=today.isoformat()
        temp=path.with_suffix(".tmp");temp.write_text(json.dumps(cfg,ensure_ascii=False,separators=(",",":")));os.replace(temp,path)
    print(c,len(items),"dated timetable rows returned, records total:",len(cfg["services"]))
