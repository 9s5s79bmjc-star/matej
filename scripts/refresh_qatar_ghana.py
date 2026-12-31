"""Refresh publicly published Qatar schedules and booked Ghana departures.
No inferred arrivals, extrapolated service dates or GPS."""
from html.parser import HTMLParser
import datetime as dt, json, pathlib, re, urllib.request
from zoneinfo import ZoneInfo
from collections import defaultdict
ROOT=pathlib.Path(".")
QA=ROOT/"nove-radary/qa"
GH=ROOT/"published-radar-data/ghana-departures.json"
COVERAGE=ROOT/"nove-radary/legacy-coverage.json"
JIA="https://www.ridejia.com/operators/jia-express"
JIA_SOURCES=[JIA,"https://www.ridejia.com/bus/accra-to-kumasi","https://www.ridejia.com/bus/kumasi-to-accra"]
MOOVIT="https://moovitapp.com/index/en/public_transit-time-"
SPECS={
 "R706":{"template":"karwa-r706-dec30.json","endpoints":[("Lusail Bus Station","Simaisma Beach","r706-Doha-5877-1497526-94695760-6440965-0"),("Simaisma Beach","Lusail Bus Station","r706-Doha-5877-1497526-94695760-6440966-0")]},
 "R701":{"template":"karwa-r701-daily.json","endpoints":[("Industrial Area Bus Station","Al Khor","r701-Doha-5877-1497526-94695761-6440967-0"),("Al Khor","Industrial Area Bus Station","r701-Doha-5877-1497526-94695761-6440968-0")]},
 "R704":{"template":"karwa-r704-daily.json","endpoints":[("Al Ruwais","Al Gharafa Bus Station","r704-Doha-5877-1497526-94695738-6440938-0"),("Al Gharafa Bus Station","Al Ruwais","r704-Doha-5877-1497526-94695738-6440939-0")]},
 "R702":{"template":"karwa-r702-dec29.json","endpoints":[("Lusail Bus Station","Aquatic Research Center","r702-Doha-5877-1497526-94695722-6440914-0"),("Aquatic Research Center","Lusail Bus Station","r702-Doha-5877-1497526-94695722-6440915-0")]},
 "R705":{"template":"karwa-r705-dec29.json","endpoints":[("Al Ruwais","Al Khor","r705-Doha-5877-1497526-94695707-6440891-0"),("Al Khor","Al Ruwais","r705-Doha-5877-1497526-94695707-6440892-0")]}
}
def get(url):
    req=urllib.request.Request(url,headers={"User-Agent":"Matej public timetable radar (https://github.com/9s5s79bmjc-star/matej)"})
    with urllib.request.urlopen(req,timeout=40) as r:
        raw=r.read(8_000_001)
        if len(raw)>8_000_000:raise ValueError("HTML too large")
        return raw.decode("utf-8",errors="replace")
class Page(HTMLParser):
    def __init__(self,body):
        super().__init__(convert_charrefs=True)
        self.text=[];self.tables=[];self.table=None;self.row=None;self.cell=None;self.hidden=0
        self.feed(body)
    def handle_starttag(self,tag,attrs):
        if tag in ("script","style"):self.hidden+=1
        if self.hidden:return
        if tag=="table":self.table=[]
        elif tag=="tr" and self.table is not None:self.row=[]
        elif tag in ("th","td") and self.row is not None:self.cell=[]
    def handle_endtag(self,tag):
        if tag in ("script","style") and self.hidden:self.hidden-=1
        if self.hidden:return
        if tag in ("td","th") and self.cell is not None and self.row is not None:
            self.row.append(" ".join(self.cell));self.cell=None
        elif tag=="tr" and self.row is not None and self.table is not None:
            if self.row:self.table.append(self.row)
            self.row=None
        elif tag=="table" and self.table is not None:
            if self.table:self.tables.append(self.table)
            self.table=None
    def handle_data(self,data):
        if self.hidden:return
        s=" ".join(data.split())
        if not s:return
        self.text.append(s)
        if self.cell is not None:self.cell.append(s)
def sec(s):
    m=re.fullmatch(r"([0-2]?\d):([0-5]\d)",s.strip())
    if not m:return None
    h,mi=map(int,m.groups())
    return h*3600+mi*60 if h<24 else None
def normalized(s):return " ".join(s.casefold().split())
def pairs(page,start,end):
    a,b=normalized(start),normalized(end)
    for table in page.tables:
        header=[normalized(s) for s in table[0]]
        candidates=[]
        if a in header and b in header:
            i,j=header.index(a),header.index(b)
            candidates=[(sec(row[i]),sec(row[j])) for row in table[1:] if len(row)>max(i,j)]
        else:
            sr=next((row for row in table if row and normalized(row[0])==a),None)
            er=next((row for row in table if row and normalized(row[0])==b),None)
            if sr and er and len(sr)==len(er):candidates=list(zip(map(sec,sr[1:]),map(sec,er[1:])))
        result=[]
        for x,y in candidates:
            if x is None or y is None:continue
            if y<x:y+=86400
            if 5*60<=y-x<=6*3600:result.append((x,y))
        if len(result)>=3:return sorted(set(result))
    raise ValueError("Exact terminal time columns missing")
def qatar():
    today=dt.datetime.now(ZoneInfo("Asia/Qatar")).date()
    cover=json.loads(COVERAGE.read_text());new=[]
    for line,spec in SPECS.items():
        template=json.loads((QA/spec["template"]).read_text());trips=[]
        try:
            for i,(start,end,slug) in enumerate(spec["endpoints"]):
                url=MOOVIT+slug;page=Page(get(url));joined=" ".join(page.text)
                if not re.search(r"regular operating times are Daily",joined,re.I):raise ValueError("Daily schedule could not be verified")
                m=re.search(r"Last updated on ([A-Z][a-z]+ \d{1,2}, \d{4})",joined)
                if not m:raise ValueError("Unknown source publication date")
                stamp=dt.datetime.strptime(m.group(1),"%B %d, %Y").date()
                if not 0<=(today-stamp).days<=45:raise ValueError("Source publication date is not recent")
                times=pairs(page,start,end)
                for a,b in times:trips.append([i,0,template["stops"][1-i][0],line,[[i,a,a],[1-i,b,b]],[]])
            if not trips:raise ValueError("No current trips")
            template["services"]=[[0,0,0,[int(today.strftime("%Y%m%d"))],[]]];template["trips"]=trips
            sid="karwa-"+line.lower()+"-daily"
            filename=sid+".json"
            (QA/filename).write_text(json.dumps(template,ensure_ascii=False,separators=(",",":")))
            # Keep historic entries for past dates, but never render duplicate daily records.
            cover["qa"]=[x for x in cover.get("qa",[]) if x.get("id")!=sid and not (line.lower() in x.get("id","") and x.get("to")==today.isoformat())]
            new.append({"id":sid,"name":"Karwa "+line+" – denní rozpis, oba směry","info":MOOVIT+spec["endpoints"][0][2],"license":"Doložené jednotlivé jízdní časy, zdroj uveden.","status":"ok","published":today.isoformat(),"from":today.isoformat(),"to":today.isoformat(),"trips":len(trips),"today":len(trips),"march31":0,"file":filename,"format":"json","snapshot":True,"note":"Denní rozpis načten a ověřen pro kontrolní den; konec platnosti neznámý. Obrácený směr: "+MOOVIT+spec["endpoints"][1][2],"detailNote":"Přesné časy koncových zastávek; souřadnice přibližné lokality. Poloha dle JŘ, nikoli GPS."})
            print(line,"verified",len(trips),"dated departures",today,flush=True)
        except Exception as e:print(line,"source unavailable:",str(e)[:180],flush=True)
    if new:
        cover["qa"].extend(new);COVERAGE.write_text(json.dumps(cover,ensure_ascii=False,indent=2)+"\n")
    return len(new)
def parse_ghana_page(body,today):
    page=Page(body);joined="\n".join(page.text)
    # Match the actual weekday, day and month to the next eight calendar dates.
    headers=list(re.finditer(r"(?m)^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+(\d{1,2})\s+([A-Z][a-z]{2})$",joined))
    dates={d.strftime("%a %d %b").replace(" 0"," "):d.isoformat() for d in (today+dt.timedelta(days=i) for i in range(8))}
    trips={}
    for i,header in enumerate(headers):
        key=" ".join([header.group(1),str(int(header.group(2))),header.group(3)])
        date=dates.get(key)
        if not date:continue
        part=joined[header.end():headers[i+1].start() if i+1<len(headers) else len(joined)]
        for block in re.split(r"(?m)^JIA Express$",part)[1:]:
            m=re.search(r"(?m)^([0-2]\d:[0-5]\d)$",block)
            if not m or sec(m.group(1)) is None:continue
            if "Achimota New Station, Accra" in block and "Adum, Kumasi" in block:
                a,boarding,b,destination="Accra","Achimota New Station","Kumasi","Adum"
            elif "Asafo, Kumasi" in block and "Circle, Accra" in block:
                a,boarding,b,destination="Kumasi","Asafo","Accra","Circle"
            else:continue
            t={"date":date,"time":m.group(1),"from":a,"boarding":boarding,"to":b,"destination":destination,"arrival":None}
            trips[(date,t["time"],a,boarding,destination)]=t
    return trips
def ghana():
    today=dt.datetime.now(ZoneInfo("Africa/Accra")).date()
    trips={};used=[];failed=[]
    for url in JIA_SOURCES:
        try:
            rows=parse_ghana_page(get(url),today)
            if not rows:raise ValueError("No explicitly dated departures")
            trips.update(rows);used.append(url)
            print("Ghana source",url,len(rows),flush=True)
        except Exception as e:
            failed.append({"source":url,"error":str(e)[:160]})
            print("Ghana source unavailable",url,str(e)[:160],flush=True)
    if not trips:raise ValueError("Booking pages did not expose actual dated departures")
    GH.write_text(json.dumps({"checked":today.isoformat(),"zone":"Africa/Accra","operator":"JIA Express","source":used[0],"sources":used,"failedSources":failed,"trips":[trips[k] for k in sorted(trips)]},indent=2,ensure_ascii=False)+"\n")
    print("Ghana verified",len(trips),"unique dated departures, no arrival or GPS",flush=True)
    return 1
def main():
    ok=0
    try:ok+=qatar()
    except Exception as e:print("Qatar:",str(e)[:180],flush=True)
    try:ok+=ghana()
    except Exception as e:print("Ghana:",str(e)[:180],flush=True)
    if not ok:raise SystemExit("No newly verified schedule; previous dated data retained")
if __name__=="__main__":main()
