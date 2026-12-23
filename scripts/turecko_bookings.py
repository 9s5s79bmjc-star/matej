"""Refresh limited, publicly published booking timetables (no login or ticket purchase).
Only explicit dated departure rows are accepted; duration is a published estimate.
An inaccessible or malformed page is skipped, rather than inventing services.
"""
import datetime as dt, json, pathlib, re, time, urllib.request, urllib.parse, urllib.robotparser, urllib.error
from html.parser import HTMLParser
from zoneinfo import ZoneInfo
TZ=ZoneInfo("Europe/Istanbul")
UA="TransportTimetableRadar/1.0"
CONFIG=json.loads("{\"routes\":[[\"esenler\",\"ankara\",\"istanbul-esenler-ankara\"],[\"ankara\",\"esenler\",\"ankara-istanbul-esenler\"],[\"antalya\",\"izmir\",\"antalya-izmir\"],[\"ankara\",\"izmir\",\"ankara-izmir\"],[\"denizli\",\"izmir\",\"denizli-izmir\"],[\"izmir\",\"antalya\",\"izmir-antalya\"],[\"izmir\",\"bodrum\",\"izmir-bodrum\"],[\"bursa\",\"izmir\",\"bursa-izmir\"],[\"izmir\",\"bursa\",\"izmir-bursa\"],[\"esenler\",\"bursa\",\"istanbul-esenler-bursa\"],[\"izmir\",\"dudullu\",\"izmir-istanbul-dudullu\"],[\"izmir\",\"esenler\",\"izmir-istanbul-esenler\"],[\"ankara\",\"antalya\",\"ankara-antalya\"],[\"fethiye\",\"izmir\",\"fethiye-izmir\"],[\"esenler\",\"denizli\",\"istanbul-esenler-denizli\"],[\"esenler\",\"izmir\",\"istanbul-esenler-izmir\"],[\"ankara\",\"bursa\",\"ankara-bursa\"],[\"izmir\",\"denizli\",\"izmir-denizli\"]],\"places\":{\"esenler\":{\"name\":\"Istanbul Esenler Bus Terminal\",\"lat\":41.0402172,\"lon\":28.8944189,\"exact\":true},\"ankara\":{\"name\":\"Ankara — departure city\",\"lat\":39.9334,\"lon\":32.8597,\"exact\":false},\"antalya\":{\"name\":\"Antalya — departure city\",\"lat\":36.8969,\"lon\":30.7133,\"exact\":false},\"izmir\":{\"name\":\"Izmir — departure city\",\"lat\":38.4237,\"lon\":27.1428,\"exact\":false},\"denizli\":{\"name\":\"Denizli — departure city\",\"lat\":37.7765,\"lon\":29.0864,\"exact\":false},\"bodrum\":{\"name\":\"Bodrum (city)\",\"lat\":37.0344,\"lon\":27.4305,\"exact\":false,\"zone\":\"+03:00\"},\"bursa\":{\"name\":\"Bursa (city)\",\"lat\":40.195,\"lon\":29.06,\"exact\":false,\"zone\":\"+03:00\"},\"dudullu\":{\"name\":\"Istanbul Dudullu (district)\",\"lat\":41.01637,\"lon\":29.16355,\"exact\":false,\"zone\":\"+03:00\"},\"fethiye\":{\"name\":\"Fethiye (city)\",\"lat\":36.651,\"lon\":29.125,\"exact\":false,\"zone\":\"+03:00\"}},\"ferry\":{\"tasucu\":{\"name\":\"Taşucu Ferry Port (port area)\",\"lat\":36.30833,\"lon\":33.89167,\"exact\":false,\"zone\":\"+03:00\"},\"kyrenia\":{\"name\":\"Kyrenia Ferry Terminal\",\"lat\":35.34315,\"lon\":33.33214,\"exact\":true,\"zone\":\"+02:00\"},\"bodrumport\":{\"name\":\"Bodrum Castle Ferry Port\",\"lat\":37.03209,\"lon\":27.42675,\"exact\":true,\"zone\":\"+03:00\"},\"kosport\":{\"name\":\"Kos Ferry Terminal\",\"lat\":36.89534,\"lon\":27.28658,\"exact\":true,\"zone\":\"+02:00\"}}}")
BASE=pathlib.Path("turecko-svycarsko-data")
ROBOTS={}
def get(url):
    p=urllib.parse.urlsplit(url)
    if p.scheme!="https" or p.hostname not in ("www.pamukkale.com.tr","www.akgunlerbilet.com","www.ferrybodrum.com"):raise ValueError("unapproved public source")
    origin=p.scheme+"://"+p.netloc
    if origin not in ROBOTS:
        rp=urllib.robotparser.RobotFileParser(origin+"/robots.txt")
        try:
            with urllib.request.urlopen(urllib.request.Request(rp.url,headers={"User-Agent":UA}),timeout=15) as f:
                rp.parse(f.read(500000).decode("utf-8","replace").splitlines())
        except urllib.error.HTTPError as ex:
            if ex.code==404:rp.allow_all=True
            else:rp.disallow_all=True
        except Exception:rp.disallow_all=True
        ROBOTS[origin]=rp
    if not ROBOTS[origin].can_fetch(UA,url):raise ValueError("robots policy or inaccessible robots.txt")
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":UA,"Accept":"text/html"}),timeout=25) as f:
        if urllib.parse.urlsplit(f.geturl()).hostname!=p.hostname:raise ValueError("unexpected redirect")
        raw=f.read(4_000_001)
        if len(raw)>4_000_000:raise ValueError("page too large")
        return raw.decode(f.headers.get_content_charset() or "utf-8","replace")
def valid_time(s):
    try:return dt.datetime.strptime(s,"%Y-%m-%d %H:%M:%S").replace(tzinfo=TZ)
    except (ValueError,TypeError):return None
class Pam(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True);self.rows=[];self.current=None;self.links=[];self.active=[];self.active_depth=None;self.depth=0
    def handle_starttag(self,tag,attrs):
        a=dict(attrs);classes=set((a.get("class") or "").split())
        if tag=="a" and "datedegistir" in classes and a.get("href"):self.links.append(a["href"])
        if tag=="div":self.depth+=1
        if tag=="div" and {"date-box","active"}<=classes:self.active_depth=self.depth
        if tag=="div" and "sefer-list-kutu-tarih" in classes:
            self.current={"departure":a.get("data-tarih"),"id":a.get("data-id"),"duration":None,"depth":self.depth}
            if self.current["departure"] and self.current["id"]:self.rows.append(self.current)
        if self.current:
            for k in ("title","data-original-title"):
                s=a.get(k) or ""
                m=re.search(r"Tahmini Yolculuk Süresi\s*(\d+)\s*saat\s*(\d+)\s*dakika",s,re.I)
                if m:
                    minutes=int(m[1])*60+int(m[2])
                    if 5<=minutes<=1800:self.current["duration"]=minutes
    def handle_endtag(self,tag):
        if tag=="div":
            if self.current and self.current["depth"]==self.depth:self.current=None
            if self.active_depth==self.depth:self.active_depth=None
            self.depth-=1
    def handle_data(self,data):
        if self.active_depth is not None:self.active.append(data)
def pam_page(html,origin,dest,source,selected,today):
    p=Pam();p.feed(html)
    active=re.search(r"\b(\d{2}/\d{2}/\d{4})\b"," ".join(p.active))
    if not active or dt.datetime.strptime(active[1],"%d/%m/%Y").date()!=selected:raise ValueError("unverified selected date")
    out=[];seen=set()
    for x in p.rows:
        dep=valid_time(x["departure"])
        if not dep or not selected<=dep.date()<=selected+dt.timedelta(days=1) or dep.date()<today:continue
        if dep.date()>today+dt.timedelta(days=2):continue
        if (x["id"],dep) in seen:continue
        seen.add((x["id"],dep))
        arr=(dep+dt.timedelta(minutes=x["duration"])).isoformat() if x["duration"] else None
        out.append({"from":origin,"to":CONFIG["places"][dest]["name"],"toKey":dest,"departure":dep.isoformat(),"arrival":arr,
            "agency":"Pamukkale / Anadolu booking portal","provider":"Pamukkale","source":source,"international":False,"cat":"coach",
            "note":"Příjezd vypočtený ze zveřejněné předpokládané doby jízdy; dostupnost místa není ověřena." if arr else "Délka jízdy není zveřejněna.",
            "arrivalEstimated":bool(arr),"verified":today.isoformat()})
    if not out:raise ValueError("no individually dated departure rows")
    return out,p.links
class Tables(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True);self.rows=[];self.row=None;self.cell=None
    def handle_starttag(self,tag,attrs):
        if tag=="tr":self.row=[]
        if tag in ("td","th") and self.row is not None:self.cell=[]
        if tag=="br" and self.cell is not None:self.cell.append(" ")
    def handle_data(self,data):
        if self.cell is not None:self.cell.append(data.strip())
    def handle_endtag(self,tag):
        if tag in ("td","th") and self.cell is not None and self.row is not None:self.row.append(" ".join(self.cell).strip());self.cell=None
        if tag=="tr" and self.row is not None:self.rows.append(self.row);self.row=None;self.cell=None
def ferry_rows(html,provider,source,today):
    p=Tables();p.feed(html);out=[]
    for r in p.rows:
        found=[]
        if provider=="Akgünler" and len(r)>=3:
            d=re.search(r"\b(\d{2}/\d{2}/\d{4})\b",r[0])
            if not d:continue
            date=dt.datetime.strptime(d[1],"%d/%m/%Y").date()
            for cell,origin,dest in [(r[1],"kyrenia","tasucu"),(r[2],"tasucu","kyrenia")]:
                tm=re.search(r"\b([0-2]\d:[0-5]\d)\b",cell)
                if not tm:continue
                boat="Grand Master" if "MASTER" in cell.upper() else "Via Mare" if "MARE" in cell.upper() else ""
                if boat:found.append((date,origin,dest,tm[1],"Akgünler Denizcilik — "+boat))
        elif provider=="Ferrybodrum" and len(r)>=3:
            pair={"Bodrum Castle Port > Kos Port":("bodrumport","kosport"),"Kos Port > Bodrum Castle Port":("kosport","bodrumport")}.get(" ".join(r[0].split()))
            d=re.search(r"(\d{2}\.\d{2}\.\d{4})\s+\S+\s+([0-2]\d:[0-5]\d)-",r[1])
            if pair and d and r[2]:found.append((dt.datetime.strptime(d[1],"%d.%m.%Y").date(),*pair,d[2],r[2]))
        for date,origin,dest,tm,agency in found:
            if not today<=date<=today+dt.timedelta(days=14):continue
            try:
                zone=TZ if origin in ("tasucu","bodrumport") else ZoneInfo("Europe/Athens" if origin=="kosport" else "Asia/Famagusta")
                dep=dt.datetime.combine(date,dt.time.fromisoformat(tm),zone)
            except ValueError:continue
            out.append({"from":origin,"to":CONFIG["ferry"][dest]["name"],"toKey":dest,"departure":dep.isoformat(),"arrival":None,
                "agency":agency,"provider":provider,"source":source,"international":True,"cat":"ferry","verified":today.isoformat(),"note":"Zveřejněná plavba; jízdní doba nebyla jednoznačně ověřena."})
    if not out:raise ValueError("no validated ferry rows")
    return out
def run():
    today=dt.datetime.now(TZ).date();tomorrow=today+dt.timedelta(days=1)
    rows=[];covered=[];errors=[];success_ferry=[]
    for origin,dest,slug in CONFIG["routes"]:
        url="https://www.pamukkale.com.tr/bilet/"+slug+"-otobus-bileti/"
        try:
            data,links=pam_page(get(url),origin,dest,url,today,today)
            rows.extend(data);covered.append([origin,dest,today.isoformat()])
            time.sleep(1)
            want=tomorrow.strftime("%d-%m-%Y")
            nex=next((urllib.parse.urljoin(url,u) for u in links if u.rstrip("/").endswith("/"+want)),None)
            if nex and nex.startswith(url):
                data,_=pam_page(get(nex),origin,dest,nex,tomorrow,today)
                rows.extend(data);covered.append([origin,dest,tomorrow.isoformat()])
        except Exception as e:errors.append(slug+": "+str(e)[:100])
        time.sleep(1)
    for provider,url in [("Akgünler","https://www.akgunlerbilet.com/sefer-takvimi.php?mod=1"),("Ferrybodrum","https://www.ferrybodrum.com/en/kos-bodrum-schedule")]:
        try:rows.extend(ferry_rows(get(url),provider,url,today));success_ferry.append(provider)
        except Exception as e:errors.append(provider+": "+str(e)[:100])
        time.sleep(1)
    # Multiple days sometimes overlap after midnight. Keep unique public itinerary facts.
    seen=set();unique=[]
    for x in rows:
        k=(x["from"],x["toKey"],x["departure"],x["agency"],x["arrival"])
        if k not in seen:seen.add(k);unique.append(x)
    if not unique:print("No booking rows refreshed; retaining prior dated data if any.",errors);return
    BASE.mkdir(exist_ok=True)
    data={"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"places":CONFIG["places"]|CONFIG["ferry"],"rows":unique,"covered":covered,"successFerry":success_ferry,"errors":errors}
    (BASE/"booking-refresh.json").write_text(json.dumps(data,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    print("Booking refresh:",len(unique),"dated offers,",len(covered),"route/day results,",len(errors),"errors")
if __name__=="__main__":run()
