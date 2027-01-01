#!/usr/bin/env python3
"""Import verified timetable rows; do not extend optional trains or invent coordinates."""
import collections, datetime, json, pathlib, re, subprocess, tempfile, time, unicodedata, urllib.request, urllib.parse
BASE=pathlib.Path("nove-radary/id")
URL="https://168railway.com/storage/gapeka-2026/pdf/jadwal-gapeka-2026-semua-ka.pdf"
T=r"(?:[01]\d|2[0-3]):[0-5]\d"
H=re.compile(r"^\s*KA\s+([A-Z]*\d+[A-Z]*(?:/\d+[A-Z]*)?)\s+(.+?)\s*$",re.I)
SUM=re.compile(r"^\s*(.+?)\s+("+T+r")\s*[→➝]\s*(.+?)\s+("+T+r")\s*[·•]\s*(\d+)\s+berhenti",re.I)
ROW=re.compile(r"^\s*(.+?)\s+([A-Z][A-Z0-9]{0,6})\s+("+T+r"|[–—-])\s+("+T+r"|[–—-])\s*$")
def norm(s):
    s=unicodedata.normalize("NFKD",s).lower()
    s=re.sub(r"\b(stasiun|station)\b","",s)
    return re.sub(r"[^a-z0-9]","",s)
def sec(s):
    h,m=map(int,s.split(":"));return 3600*h+60*m
def get(url,data=None):
    req=urllib.request.Request(url,data=data,headers={"User-Agent":"MatejTransitRadar/1.0 timetable import (public map)"})
    with urllib.request.urlopen(req,timeout=140) as r: return r.read()
def parse(lines):
    out=[];cur=None
    for line in lines:
        h=H.match(line)
        if h:
            if cur:out.append(cur)
            cur={"number":h[1],"name":h[2],"summary":None,"rows":[]};continue
        if not cur:continue
        sm=SUM.match(line)
        if sm:cur["summary"]=sm.groups();continue
        row=ROW.match(line)
        if row and (":" in row[3] or ":" in row[4]):cur["rows"].append(row.groups())
    if cur:out.append(cur)
    return out
def valid(t):
    s=t["summary"]
    if not s or len(t["rows"])<2:return False
    if re.search(r"fakultatif|tambahan|\(F\)|\bPLB\b",t["name"],re.I):return False
    if t["number"].upper().endswith("F"):return False
    a,b=t["rows"][0],t["rows"][-1]
    return norm(a[0])==norm(s[0]) and norm(b[0])==norm(s[2]) and a[3]==s[1] and b[2]==s[3] and len(t["rows"])<=int(s[4])+2
def pdf_lines(pdf):
    variants=[]
    for mode in ("-layout","-raw"):
        txt=subprocess.check_output(["pdftotext",mode,str(pdf),"-"],text=True)
        variants.append(txt.splitlines())
        if mode=="-layout":
            # A second interpretation of two-column pages; validate the endpoints regardless.
            split=[]
            for page in txt.split("\f"):
                ls=page.splitlines()
                widths=sorted(len(l) for l in ls if l.strip())
                if not widths:continue
                width=widths[-1]
                for part in (0,1):
                    for l in ls:
                        line=l[:width//2] if part==0 else l[width//2:]
                        split.append(line)
            variants.append(split)
    return variants
def stationmap():
    q='[out:json][timeout:100];area["ISO3166-1"="ID"][admin_level=2]->.a;(nwr["railway"~"^(station|halt)$"](area.a););out center tags;'
    coords=collections.defaultdict(list)
    for endpoint in ("https://overpass-api.de/api/interpreter","https://overpass.kumi.systems/api/interpreter"):
        try:
            raw=json.loads(get(endpoint,urllib.parse.urlencode({"data":q}).encode()))
            for el in raw["elements"]:
                tag=el.get("tags",{});p=el.get("center",el);lat=p.get("lat");lon=p.get("lon")
                if lat is None or lon is None or not(-12<lat<7 and 94<lon<142):continue
                for name in (tag.get("name"),tag.get("name:id"),tag.get("alt_name"),tag.get("ref"),tag.get("railway:ref"),tag.get("ref:railway")):
                    if name:
                        for n in name.split(";"):coords[norm(n)].append((lat,lon))
            if coords:break
        except Exception as exc:print("Station data:",type(exc).__name__,exc)
    for f in ("seed.json","regular-wib.json","gapeka-2026.json"):
        if not (BASE/f).is_file():continue
        for n,lat,lon,*_ in json.loads((BASE/f).read_text())["stops"]:
            if "(" in n or "přístav" in n or "Whoosh" in n:continue
            coords[norm(n)].append((lat,lon))
    aliases={"gambir":"jakartagambir","surabayapasarturi":"surabayapasarturi","pasarsenen":"jakartapasarsenen","jatinegara":"jakartajatinegara","yogyakarta":"yogyakartatugu","lempuyangan":"yogyakartalempuyangan","kertapati":"palembangkertapati"}
    for k,v in aliases.items():
        if v in coords and k not in coords:coords[k]=coords[v]
    return coords
def locate(coords,name,code):
    # Prefer station name plus code. Reject conflicting candidates unless they cluster.
    a=coords.get(norm(name),[]);b=coords.get(norm(code),[])
    ps=a or b
    if a and b:
        ps=[x for x in a if any(abs(x[0]-y[0])<.025 and abs(x[1]-y[1])<.025 for y in b)] or a
    if not ps:return None
    if max(p[0] for p in ps)-min(p[0] for p in ps)>.04 or max(p[1] for p in ps)-min(p[1] for p in ps)>.04:return None
    return ps[0]
def write(name,obj):
    tmp=BASE/(name+".tmp");tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":"))+"\n");tmp.replace(BASE/name)
def main():
    with tempfile.TemporaryDirectory() as td:
        f=pathlib.Path(td)/"gapeka.pdf";f.write_bytes(get(URL))
        if not f.read_bytes().startswith(b"%PDF"):raise RuntimeError("Not a PDF")
        variants=pdf_lines(f)
    alltrips={}
    for variant in variants:
        for t in parse(variant):
            if valid(t):
                key=(t["number"],t["summary"][0],t["summary"][1])
                if key not in alltrips or len(t["rows"])>len(alltrips[key]["rows"]):alltrips[key]=t
    print("Validated train tables:",len(alltrips))
    coords=stationmap()
    data={"zone":"Asia/Jakarta","stops":[],"routes":[],"services":[[20261201,20270331,127,[],[]]],"trips":[]}
    stopidx={};routeidx={};unmatched=collections.Counter();omitted=0
    for t in alltrips.values():
        n=t["name"]
        # These are separately sourced in the regional dataset.
        if re.search(r"pandawa|batara kresna|srilelawangsa|bandara yia|yia (?:xpress|reguler)",n,re.I):continue
        rows=[];last=-1;good=True
        for i,(name,code,arr,dep) in enumerate(t["rows"]):
            if arr=="–" or arr=="—" or arr=="-":arr=dep
            if dep=="–" or dep=="—" or dep=="-":dep=arr
            a,d=sec(arr),sec(dep)
            while a<last:a+=86400
            while d<a:d+=86400
            if last>=0 and a-last>12*3600:good=False;break
            last=d
            p=locate(coords,name,code)
            if p is None:
                unmatched[name]+=1;omitted+=1
                if i in (0,len(t["rows"])-1):good=False;break
                continue
            key=(code,name,p)
            if key not in stopidx:
                stopidx[key]=len(data["stops"]);data["stops"].append([name,round(p[0],6),round(p[1],6),""])
            rows.append([stopidx[key],a,d])
        if not good or len(rows)<2 or rows[-1][1]-rows[0][2]>36*3600:continue
        if n not in routeidx:
            routeidx[n]=len(data["routes"]);data["routes"].append([n,n,2,"KAI",URL])
        data["trips"].append([routeidx[n],0,t["summary"][0]+" → "+t["summary"][2],t["number"],rows,[]])
    print("Mapped trips",len(data["trips"]),"unmatched rows",omitted,unmatched.most_common(15))
    if len(data["trips"])<100:raise RuntimeError("Insufficient validated coverage; retain previous files")
    seed=json.loads((BASE/"seed.json").read_text())
    def near(p,q):return abs(p[1]-q[1])<.13 and abs(p[2]-q[2])<.13
    # Retain dated rail where the new dataset has no corresponding departure.
    def duplicate(t):
        rt=seed["routes"][t[0]]
        if rt[2]!=2 or rt[3]!="KAI":return False
        a,b=t[4][0],t[4][-1];p,q=seed["stops"][a[0]],seed["stops"][b[0]]
        for x in data["trips"]:
            ys=x[4]
            for i,y in enumerate(ys[:-1]):
                if not near(p,data["stops"][y[0]]) or abs((a[2]-y[2]+43200)%86400-43200)>5400:continue
                if any(near(q,data["stops"][z[0]]) for z in ys[i+1:]):return True
        return False
    seed["trips"]=[t for t in seed["trips"] if not duplicate(t)]
    meta={"source":URL,"source_date":"2026-12-01","technical_to":"2027-03-31","source_total":550,"parsed":len(alltrips),"mapped":len(data["trips"]),"retained_seed":len(seed["trips"]),"unmapped_rows":omitted,"updated":datetime.datetime.now(datetime.timezone.utc).isoformat(),"note":"Nonofficial GAPEKA compilation; facultative trains skipped; intermediate stops with unknown coordinates omitted; recurring calendar horizon is technical, verify actual day."}
    write("gapeka-2026.json",data);write("gapeka-seed.json",seed);write("gapeka-meta.json",meta)
if __name__=="__main__":main()
