"""Read only public date-specific Arda-Tur Vienna–Sofia offers. No transactions."""
import datetime as dt, html.parser, json, pathlib, re, urllib.request
from zoneinfo import ZoneInfo
OUT=pathlib.Path(__file__).resolve().parents[1]/"viden-data"/"arda-booking.json"
BASE="https://cdn.ardatur.bg/search/143/1/"
TODAY=dt.datetime.now(ZoneInfo("Europe/Vienna")).date()
class Visible(html.parser.HTMLParser):
    def __init__(self):super().__init__();self.parts=[];self.skip=0
    def handle_starttag(self,tag,attrs):
        if tag in ("script","style"):self.skip+=1
    def handle_endtag(self,tag):
        if tag in ("script","style") and self.skip:self.skip-=1
    def handle_data(self,data):
        if not self.skip and data.strip():self.parts.append(data.strip())
def fetch(day):
    url=BASE+day.isoformat()+"///"
    req=urllib.request.Request(url,headers={"User-Agent":"ViennaTransportRadar/3.0 (+https://github.com/9s5s79bmjc-star/matej/issues)","Accept-Language":"en","Accept":"text/html"})
    with urllib.request.urlopen(req,timeout=25) as r:
        if not r.geturl().startswith(("https://cdn.ardatur.bg/","https://ardatur.bg/")):raise ValueError("unexpected source")
        parser=Visible();parser.feed(r.read(2_000_000).decode("utf-8","replace"))
    txt=" ".join(parser.parts)
    stamp=day.strftime("%d %B %Y").lstrip("0")
    if stamp not in txt or not re.search(r"Vienna\s*[-–]\s*Sofia",txt,re.I):raise ValueError("unverified date/route")
    # Require the explicit departure and arrival labels, not generic timetable marketing.
    rows=[]
    for a,b,n in re.findall(r"(\d{1,2}:\d{2})\s*Vienna\s*(\d{1,2}:\d{2})\s*(?:\+([12]))?\s*Sofia",txt,re.I):
        if all(int(x.split(":")[0])<24 and int(x.split(":")[1])<60 for x in (a,b)):
            rows.append({"date":day.isoformat(),"origin":"Vienna","destination":"Sofia","departure":a,"arrival":b,"arrivalDay":int(n or 0),"source":url})
    return rows
def main():
    old=[]
    if OUT.exists():
        try:old=json.loads(OUT.read_text())
        except (ValueError,OSError):pass
    fresh=[];good=set()
    for i in range(-1,3):
        day=TODAY+dt.timedelta(days=i)
        try:
            rows=fetch(day);fresh.extend(rows);good.add(day.isoformat())
            print(day,len(rows),"dated offers",flush=True)
        except Exception as e:print(day,"not verified",str(e)[:150],flush=True)
    if not good:return
    low=(TODAY-dt.timedelta(days=1)).isoformat();high=(TODAY+dt.timedelta(days=2)).isoformat()
    rows=fresh+[r for r in old if low<=r.get("date","")<=high and r["date"] not in good]
    OUT.parent.mkdir(exist_ok=True)
    tmp=OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(rows,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8");tmp.replace(OUT)
if __name__=="__main__":main()
