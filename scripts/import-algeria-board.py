"""Import public SOGRAL departures without inventing GPS or arrivals."""
import json,re,time,datetime as dt
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from bs4 import BeautifulSoup
root=Path("nove-radary/dz")
data=json.loads((root/"timetable.json").read_text())
target=root/"bus-boards.json"
snap=json.loads(target.read_text()) if target.exists() else {"agencies":{}}
boards=snap["agencies"]
count=0
for agency in data["agencies"]:
    ident=str(agency["id"])
    url="https://mahatati.sogral.com/?AgencyId="+ident
    try:
        req=Request(url,headers={"User-Agent":"Matej public transit timetable reader","Accept":"text/html"})
        with urlopen(req,timeout=10) as r:
            raw=r.read(3_000_000)
        soup=BeautifulSoup(raw,"html.parser")
        table=soup.find(id="DeparturesTable")
        if not table:
            raise ValueError("Missing departure table")
        selected=soup.select_one("#AgencyId option[selected]")
        if selected and selected.get("value")!=ident:
            raise ValueError("Wrong departure agency")
        rows=[]
        for tr in table.select("tbody tr"):
            if len(tr.find_all("td",recursive=False))!=7:
                continue
            _,dest,carrier,when,zone,seats,state=[td.get_text(" ",strip=True) for td in tr.find_all("td",recursive=False)]
            match=re.search(r"(\d{2}/\d{2}/\d{4})\s*(?:à\s*)?(\d{2}:\d{2})",when)
            if not match or not dest:
                continue
            day=dt.datetime.strptime(match[1],"%d/%m/%Y").date().isoformat()
            rows.append(dict(date=day,time=match[2],destination=dest,carrier=carrier,zone=zone,seats=seats,status=state))
        if not rows:
            raise ValueError("No verifiable dated rows; keep previous snapshot")
        boards[ident]={"observed":dt.datetime.now(dt.timezone.utc).isoformat(),"rows":rows}
        count+=1
        print(ident,agency["name"],len(rows),flush=True)
    except HTTPError as e:
        print(ident,str(e),flush=True)
        if e.code in (403,429):
            break
    except Exception as e:
        print(ident,str(e),flush=True)
    time.sleep(1)
if not count:
    raise SystemExit("No updated SOGRAL data; previous snapshots preserved")
target.write_text(json.dumps(snap,ensure_ascii=False,indent=2)+"\n")
print("Updated",count,"of",len(data["agencies"]),"agencies")
