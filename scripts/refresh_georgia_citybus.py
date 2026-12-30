"""Refresh only the dated snapshot of the carrier's currently published weekly plan.
If any service time or weekday pattern changes, fail closed: do not extend stale data.
All stop coordinates except explicitly approximate Sarpi are linked by the carrier.
"""
import datetime as dt
import json
import re
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT=Path("nove-radary")
DATA=ROOT/"ge/citybus-coaches.json"
META=ROOT/"legacy-coverage.json"
SOURCES={
    "tbilisi-batumi":{("09:00","15:00"):False,("16:00","21:55"):True,("18:00","23:30"):False,("23:55","05:35"):False},
    "batumi-tbilisi":{("01:00","06:55"):False,("10:00","15:55"):False,("16:00","21:55"):False,("23:30","05:00"):True},
    "tbilisi-sarpi":{("01:00","07:15"):False},
}
EXAMPLES={
    "tbilisi-batumi":["09:00","10:00","11:50","12:40","13:00","14:15","14:35","15:00"],
    "batumi-tbilisi":["01:00","01:30","01:55","02:15","02:55","03:15","03:45","05:55","06:55"],
    "tbilisi-sarpi":["01:00","02:00","03:45","04:30","04:45","05:30","05:50","06:10","06:30","06:55","07:05","07:10","07:15"],
}
class Tables(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows=[];self.row=None
    def handle_starttag(self,tag,attrs):
        if tag=="tr": self.row=[]
    def handle_data(self,data):
        if self.row is not None: self.row.append(data)
    def handle_endtag(self,tag):
        if tag=="tr" and self.row is not None:
            self.rows.append(" ".join(self.row));self.row=None
def verify(slug,expected):
    url="https://www.citybus.ge/en/"+slug+"/"
    req=urllib.request.Request(url,headers={"User-Agent":"Mozilla/5.0 (compatible; Matej public timetable radar)"})
    with urllib.request.urlopen(req,timeout=35) as res:
        raw=res.read(2_000_001)
    if len(raw)>2_000_000: raise ValueError("Unexpected page size")
    p=Tables();p.feed(raw.decode("utf-8",errors="replace"))
    pairs={};single=[]
    for row in p.rows:
        times=re.findall(r"(?<![0-9])(?:[01][0-9]|2[0-3]):[0-5][0-9](?![0-9])",row)
        if len(times)==2:
            key=tuple(times)
            if key in expected:
                limited=bool(re.search(r"Friday.*Sunday|Fri.*Sun|პარასკევი.*კვირა",row,re.I|re.S))
                pairs[key]=limited
        elif len(times)==1:single.append(times[0])
    if pairs!=expected:
        raise ValueError(f"{slug}: published departures changed or not readable: {pairs}")
    want=EXAMPLES[slug]
    if not any(single[i:i+len(want)]==want for i in range(len(single))):
        raise ValueError(f"{slug}: published intermediate stops changed or not readable")
    print(slug,"verified",len(pairs),flush=True)

for slug,expected in SOURCES.items():verify(slug,expected)
today=dt.datetime.now(ZoneInfo("Asia/Tbilisi")).date()
yesterday=today-dt.timedelta(days=1)
d=json.loads(DATA.read_text())
key=lambda a:int(a.strftime("%Y%m%d"))
d["services"]=[[key(yesterday),key(today),127,[],[]],[key(yesterday),key(today),112,[],[]]]
meta=json.loads(META.read_text())
entry=next(s for s in meta["ge"] if s["id"]=="citybus-ge")
entry.update({"published":str(today),"from":str(yesterday),"to":str(today),"today":sum(bool(d["services"][t[1]][2] & (1<<today.weekday())) for t in d["trips"]),"trips":len(d["trips"]),"note":f"Zveřejněný týdenní rozpis zkontrolován {today}; kontrolní dny {yesterday}–{today} (vč. nočních spojů), bez deklarovaného konce platnosti. Zpět: https://citybus.ge/en/batumi-tbilisi/ · Sarpi: https://citybus.ge/en/tbilisi-sarpi/."})
# The international shared-minibus timetable is separately validated. If the
# carrier changes it, preserve its previous (dated) snapshot without extension.
def refresh_longway():
    file=ROOT/"ge/longway-coaches.json"
    if not file.exists():return
    entry=next((v for v in meta["ge"] if v["id"]=="longway-ge"),None)
    if entry is None:return
    plan=json.loads(file.read_text())
    for direction,slug in enumerate(("tbilisi-to-yerevan-bus","yerevan-to-tbilisi-bus")):
        req=urllib.request.Request("https://longway.ge/en/"+slug,headers={"User-Agent":"Mozilla/5.0 (compatible; Matej public timetable radar)"})
        with urllib.request.urlopen(req,timeout=35) as res:
            raw=res.read(2_000_001)
        if len(raw)>2_000_000:raise ValueError("Longway page too large")
        class Text(HTMLParser):
            def __init__(self):super().__init__(convert_charrefs=True);self.parts=[]
            def handle_data(self,t):self.parts.append(t)
        p=Text();p.feed(raw.decode("utf-8",errors="replace"));plain=" ".join(p.parts)
        times=[t[4][0][2] for t in plan["trips"] if t[0]==direction]
        expected=[f"{t//3600:02}:{t//60%60:02}" for t in times]
        if not all(t in plain for t in expected) or not re.search(r"(?:6\s*(?:h|hours)|six hours)",plain,re.I):
            raise ValueError(f"{slug}: carrier timetable or duration not confirmed")
    for v in plan["services"]:
        # Keep a still-valid individually dated forward booking horizon.
        v[0]=key(yesterday)
        v[1]=max(v[1],key(today))
    entry.update({"published":str(today),"from":str(yesterday),"to":str(dt.datetime.strptime(str(max(v[1] for v in plan["services"])),"%Y%m%d").date()),"today":14,"note":f"Veřejný pravidelný rozpis 7 odjezdů v každém směru ověřen {today}, jízdní doba přibližně šest hodin. Délka platnosti nevyhlášena; další dny pouze pokud doložené dřívějším datovaným rozpisem. Zpět: https://longway.ge/en/yerevan-to-tbilisi-bus."})
    file.write_text(json.dumps(plan,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    print("Longway verified",today,flush=True)
try:
    refresh_longway()
except Exception as exc:
    print("::warning::Longway unchanged; dated snapshot not extended: "+str(exc)[:180],flush=True)

DATA.write_text(json.dumps(d,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
META.write_text(json.dumps(meta,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
print("CityBus",entry["today"],"dated trips",today)
