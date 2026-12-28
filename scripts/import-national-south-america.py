"""Import public national schedules. Coordinates: GeoNames (CC BY 4.0) or curated town anchors.
No live positions are claimed. Brazil departure-only rows have explicitly estimated arrivals.
"""
import csv, collections, datetime as dt, hashlib, io, json, math, os, re, unicodedata, urllib.request, zipfile
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
P=Path("published-radar-data")
U="https://catalogodatos.gub.uy/dataset/1d50ccf7-121d-48a7-951e-28a02858d24e/resource/"
B="https://dados.antt.gov.br/dataset/a8729428-f382-430c-abe5-6e5f85aa9a03/resource/"
UY_TIMES=U+"88839e85-a573-40e1-9bc2-72cd0fb4d8be/download/horarios_largadistancia_dnt.csv"
UY_PLACES=U+"876a5557-262b-4cbd-8e76-73f7887f9fae/download/codigos_lugares.csv"
BR_TIMES=B+"2bcde39d-7249-4e24-899e-817dd8018985/download/12-2026_horarios_sigma.csv"
BR_ROUTES=B+"43faaf84-b3a7-4de9-bd73-e8be49404120/download/12-2026_empresas_linhas_secoes_sigma.csv"
EBA="https://eba.asuncion.gov.py/itinerarios/"
def norm(s):
    return re.sub(r"\s+"," ",''.join(c for c in unicodedata.normalize("NFKD",str(s or "")) if not unicodedata.combining(c)).upper()).strip()
def fetch(url,cap=100_000_000):
    req=urllib.request.Request(url,headers={"User-Agent":"PublicTransitRadar/1.0 (public open data reader)"})
    with urllib.request.urlopen(req,timeout=40) as r:data=r.read(cap+1)
    if len(data)>cap:raise ValueError("file exceeds safety limit")
    return data
def text(data):
    for enc in ("utf-8-sig","cp1252","latin1"):
        try:return data.decode(enc)
        except UnicodeDecodeError:pass
    raise ValueError("unknown encoding")
def rows(data):
    s=text(data)
    delim=csv.Sniffer().sniff(s.splitlines()[0],delimiters=";,|\t").delimiter
    return [{norm(k):v.strip() for k,v in row.items() if k and v is not None} for row in csv.DictReader(io.StringIO(s),delimiter=delim)]
def clock(s):
    m=re.fullmatch(r"(\d{1,2}):(\d\d)(?::\d\d)?",str(s or "").strip())
    if not m or int(m[1])>47 or int(m[2])>59:return None
    return int(m[1])*60+int(m[2])
def day(s):
    try:return dt.date.fromisoformat(s[:10])
    except Exception:return None
def shift(t,departure):return t+1440 if t<departure else t
def validrow(s):
    return all(isinstance(s["stops"][i][3],int) and (i==0 or s["stops"][i][3]>s["stops"][i-1][3]) for i in range(len(s["stops"])))
def ident(prefix,parts):return prefix+hashlib.sha256(repr(parts).encode()).hexdigest()[:19]
def save(country,prefix,items,remove=None):
    if not items:return
    q=P/(country+".json");cfg=json.loads(q.read_text())
    old=[s for s in cfg["services"] if not s["id"].startswith(prefix)]
    if remove:old=[s for s in old if not remove(s)]
    new={s["id"]:s for s in old}
    for s in items:
        if validrow(s):new[s["id"]]=s
    cfg["services"]=list(new.values())
    cfg["updated"]=dt.date.today().isoformat()
    tmp=q.with_suffix(".tmp");tmp.write_text(json.dumps(cfg,ensure_ascii=False,separators=(",",":")));os.replace(tmp,q)
    print(country,prefix,"imported",len(items),"total",len(new),flush=True)
manual=json.loads(Path("south-america-data/city-anchors.json").read_text())
man={c:{norm(k.replace(" PY","")):tuple(p) for k,p in a.items()} for c,a in manual.items()}
aliases={"ASUNCION DEL PARAGUAY":"ASUNCION","COLONIA DEL SACRAMENTO":"COLONIA","SAN JOSE DE MAYO":"SAN JOSE","PUNTA DEL ESTE TERMINAL":"PUNTA DEL ESTE","CAMBORIU":"BALNEARIO CAMBORIU","SALTOS DEL GUAIRA":"SALTO DEL GUAIRA","FOZ DO IGUACU (FOZ DE IGUAZU)":"FOZ DO IGUACU","SAO PAULO (SAN PABLO)":"SAO PAULO","SANTA CRUZ":"SANTA CRUZ DE LA SIERRA"}
# GeoNames place locations with state/department context. Ambiguous names are skipped rather than guessed.
geos=collections.defaultdict(dict);admins={}
try:
    for l in text(fetch("https://download.geonames.org/export/dump/admin1CodesASCII.txt",5_000_000)).splitlines():
        p=l.split("\t")
        if len(p)>=3:admins[p[0]]=norm(p[2])
except Exception as e:print("GeoNames admin labels unavailable",e,flush=True)
def places(c):
    try:
        dat=fetch("https://download.geonames.org/export/dump/"+c+".zip",120_000_000)
        with zipfile.ZipFile(io.BytesIO(dat)) as z:
            fn=c+".txt"
            if z.getinfo(fn).file_size>300_000_000:raise ValueError("geographic file too large")
            raw=z.read(fn).decode("utf-8")
        idx=collections.defaultdict(list)
        for l in raw.splitlines():
            p=l.split("\t")
            if len(p)<19 or p[6]!="P" or p[7] in ("PPLX","PPLH","PPLQ","PPLW"):continue
            try:a=(float(p[4]),float(p[5]),int(p[14] or 0),p[10],p[17],p[7])
            except ValueError:continue
            for key in set(norm(x) for x in [p[1],p[2]] if x):idx[key].append(a)
        return c,idx
    except Exception as e: print("GeoNames",c,e,flush=True);return c,{}
with ThreadPoolExecutor(max_workers=4) as pool:
    for c,idx in pool.map(places,["UY","BR","PY","AR","BO"]):geos[c]=idx;print("GeoNames",c,len(idx),"place names",flush=True)
COUNTRY={"URUGUAY":"UY","BRASIL":"BR","BRAZIL":"BR","ARGENTINA":"AR","PARAGUAY":"PY","BOLIVIA":"BO"}
BR_UF={"AC":"ACRE","AL":"ALAGOAS","AP":"AMAPA","AM":"AMAZONAS","BA":"BAHIA","CE":"CEARA","DF":"DISTRITO FEDERAL","ES":"ESPIRITO SANTO","GO":"GOIAS","MA":"MARANHAO","MT":"MATO GROSSO","MS":"MATO GROSSO DO SUL","MG":"MINAS GERAIS","PA":"PARA","PB":"PARAIBA","PR":"PARANA","PE":"PERNAMBUCO","PI":"PIAUI","RJ":"RIO DE JANEIRO","RN":"RIO GRANDE DO NORTE","RS":"RIO GRANDE DO SUL","RO":"RONDONIA","RR":"RORAIMA","SC":"SANTA CATARINA","SP":"SAO PAULO","SE":"SERGIPE","TO":"TOCANTINS"}
def coordinate(name,c,region=""):
    key=norm(name);alias=aliases.get(key,key);req=BR_UF.get(norm(region),norm(region))
    cand=geos.get(c,{}).get(key,[]) or geos.get(c,{}).get(alias,[])
    if req:
        fit=[x for x in cand if admins.get(c+"."+x[3])==req]
        if fit:cand=fit
    if cand:
        cand.sort(key=lambda x:(x[2],x[5] in ("PPLC","PPLA","PPLA2")),reverse=True)
        a=cand[0]
        if len(cand)==1 or a[2]>max(0,cand[1][2])*4 or a[5] in ("PPLC","PPLA","PPLA2") or math.hypot(a[0]-cand[1][0],a[1]-cand[1][1])<.08:
            return [round(a[0],5),round(a[1],5)],a[4]
    if alias in man.get(c,{}):return list(man[c][alias]),None
    return None,None
def uruguay():
    t=rows(fetch(UY_TIMES));places_rows=rows(fetch(UY_PLACES))
    codes={r["ID_LUGAR"]:r for r in places_rows if "ID_LUGAR" in r}
    if not t or not {"EMPRESA","H.SALIDA","H.LLEGADA","ID.TURNO","DIAS","F.INICIO","F.FIN"}<=t[0].keys():raise ValueError("MTOP format changed")
    groups=collections.defaultdict(list)
    for r in t:
        k=tuple(r.get(x,"") for x in ("EMPRESA","ID.TURNO","COD_LINEA","COD_ORIGEN","COD_DESTINO","H.SALIDA","H.LLEGADA","F.INICIO","F.FIN","DIAS"))
        groups[k].append(r)
    count=0;bad=0;result=[];today=dt.date.today()
    wd={"DO":0,"LU":1,"MA":2,"MI":3,"JU":4,"VI":5,"SA":6}
    holidays={"2026-12-25","2027-01-01","2027-01-06","2027-02-08","2027-02-09","2027-04-19","2027-05-01","2027-05-18","2027-06-19","2027-07-18","2027-08-25","2027-10-12","2027-11-02","2027-12-25"}
    def loc(r,key,namekey,deptkey):
        v=codes.get(r.get(key),{})
        c=COUNTRY.get(norm(v.get("PAIS_LUGAR","")),"UY")
        name=v.get("NOMBRE_LUGAR") or r.get(namekey,"")
        region=v.get("DEPTO_LUGAR") or r.get(deptkey,"")
        xy,zone=coordinate(name,c,region)
        return name,c,xy,zone
    for k,rs in groups.items():
        r=rs[0];dep,arr=clock(r.get("H.SALIDA")),clock(r.get("H.LLEGADA"))
        start,end=day(r.get("F.INICIO","")),day(r.get("F.FIN",""))
        if dep is None or arr is None or not start or not end or end<today-dt.timedelta(days=3) or end<start:continue
        arr=shift(arr,dep)
        if arr<=dep or arr-dep>4320:continue
        a,ac,ap,az=loc(r,"COD_ORIGEN","ORIGEN","DEPTO.ORIGEN");b,bc,bp,bz=loc(r,"COD_DESTINO","DESTINO","DEPTO.DESTINO")
        if not ap or not bp or not a or not b:bad+=1;continue
        # Land bus timetable also lists connections by boat; do not model those as buses.
        if re.search(r"FLUVIAL|BUQUE|FERRY",norm(r.get("RECORRIDO"))):continue
        flags=set(re.split(r"[\s,;/]+",norm(r.get("DIAS",""))));ds=sorted(wd[f] for f in flags if f in wd)
        dates=[];cur=max(start,today-dt.timedelta(days=3));until=min(end,today+dt.timedelta(days=180))
        while cur<=until:
            v=cur.isoformat();holiday=v in holidays
            if (holiday and "FE" in flags) or (not holiday and (cur.weekday()+1)%7 in ds):dates.append(v)
            cur+=dt.timedelta(days=1)
        if not dates:continue
        st=[[a,*ap,dep]];middle={}
        for rr in rs:
            tt=clock(rr.get("HORA"))
            if tt is None:continue
            tt=shift(tt,dep)
            if tt<=dep or tt>=arr:continue
            name,c,xy,_=loc(rr,"COD_LUGAR","LUGAR","DEPTO.LUGAR")
            if not name:continue
            middle[(tt,name)]=[name,*(xy or [None,None]),tt]
        prev=dep
        for (tt,_),v in sorted(middle.items()):
            if tt>prev:st.append(v);prev=tt
        st.append([b,*bp,arr])
        intl=ac!=bc;op=r["EMPRESA"]
        result.append({"id":ident("mtop-",k),"operator":op,"mode":"bus","name":a+" → "+b,"stops":st,"source":UY_TIMES,"from":dates[0],"to":dates[-1],"days":[],"dates":dates,"note":"Autorizovaný jízdní řád MTOP/DNT, ID "+r.get("ID.TURNO","")+". Časy včetně mezizastávek; ne GPS. Souřadnice měst GeoNames / orientační body. Trasa: "+r.get("RECORRIDO","")+".","international":intl,"originCountry":ac,"destinationCountry":bc,"tz":az or "America/Montevideo"})
    print("MTOP",len(t),"rows,",len(groups),"trips,",bad,"unlocated active endpoints,",len(result),"valid mapped trips",flush=True)
    # When a manually sourced corridor is a segment of an official trip, remove duplicate moving dot.
    def duplicate(s):
        if s.get("mode")!="bus" or "miterminal.uy" not in s.get("source",""):return False
        a,b=s["stops"][0],s["stops"][-1]
        for x in lookup.get(norm(s["operator"]),[]):
            matcha=[t for t in x["stops"] if norm(t[0])==norm(a[0]) and (t[3]-a[3])%1440==0]
            matchb=[t for t in x["stops"] if norm(t[0])==norm(b[0]) and abs((t[3]-b[3]+720)%1440-720)<=3]
            if matcha and matchb and matcha[0][3]<matchb[-1][3]:return True
        return False
    lookup=collections.defaultdict(list)
    for s in result:lookup[norm(s["operator"])].append(s)
    save("uruguay","mtop-",result,duplicate)
    for c,cc in [("brazilie","BR"),("paraguay","PY")]:
        selected=[x for x in result if x.get("international") and cc in (x.get("originCountry"),x.get("destinationCountry"))]
        save(c,"mtop-",selected)
def distance(a,b):
    rad=math.pi/180;x=(b[0]-a[0])*rad;y=(b[1]-a[1])*rad
    return 12742*math.asin(math.sqrt(math.sin(x/2)**2+math.cos(a[0]*rad)*math.cos(b[0]*rad)*math.sin(y/2)**2))
def br():
    rr,tt=rows(fetch(BR_ROUTES)),rows(fetch(BR_TIMES))
    routes=collections.defaultdict(list)
    def val(r,k):return r.get(k,"")
    def key(r):return (re.sub(r"\D","",val(r,"CNPJ")),val(r,"PREFIXO"))
    def length(r):
        try:return float(val(r,"EXTENSAO_SECAO").replace(",","."))
        except ValueError:return 0
    if not tt or not {"CNPJ","PREFIXO","HORARIO","SENTIDO"}<=tt[0].keys():raise ValueError("ANTT schema changed")
    for r in rr:
        if length(r)>0:routes[key(r)].append(r)
    def affirmative(x):return norm(x) in ("S","SIM","1","TRUE","X","YES")
    out=[];today=dt.date.today()
    wd=["DOMINGO","SEGUNDA_FEIRA","TERCA_FEIRA","QUARTA_FEIRA","QUINTA_FEIRA","SEXTA_FEIRA","SABADO"]
    if today>dt.date(2026,12,31):print("Brazil December data expired; wait for next monthly release.",flush=True);return
    for r in tt:
        dep=clock(val(r,"HORARIO"));ds=[i for i,f in enumerate(wd) if affirmative(val(r,f))]
        if dep is None or not ds or not affirmative(val(r,"DEZEMBRO")):continue
        sections=routes.get(key(r))
        if not sections:continue
        # The longest authorized section must be identifiable as line endpoints in description.
        section=max(sections,key=length);a=val(section,"MUNICIPIO_ORIGEM");b=val(section,"MUNICIPIO_DESTINO")
        ua=val(section,"UF_ORIGEM");ub=val(section,"UF_DESTINO");desc=norm(val(r,"DESCRICAO_LINHA"))
        if not a or not b or norm(a)==norm(b):continue
        ia,ib=desc.find(norm(a)),desc.find(norm(b))
        if min(ia,ib)<0:continue
        if ia>ib:a,b,ua,ub=b,a,ub,ua
        direction=norm(val(r,"SENTIDO"))
        if direction in ("VOLTA","V","RETORNO"):a,b,ua,ub=b,a,ub,ua
        elif direction not in ("IDA","I"):continue
        ac="BR" if ua.upper() in BR_UF else COUNTRY.get(norm(ua))
        bc="BR" if ub.upper() in BR_UF else COUNTRY.get(norm(ub))
        if not ac or not bc:continue
        ap,az=coordinate(a,ac,ua);bp,bz=coordinate(b,bc,ub)
        if not ap or not bp:continue
        km=length(section)
        if not 5<=km<=5500 or km<distance(ap,bp)*.8:continue
        dur=max(15,round(km/55*60/5)*5)
        if dur>7200:continue
        op=val(r,"RAZAO_SOCIAL")
        if not op:continue
        out.append({"id":ident("antt-",[key(r),direction,dep,ds,val(r,"TIPO_VEICULO")]),"operator":op,"mode":"bus","name":a+" → "+b,"stops":[[a,*ap,dep],[b,*bp,dep+dur]],"source":BR_TIMES,"from":"2026-12-01","to":"2026-12-31","days":ds,"dates":[],"estimatedArrival":True,"note":"ANTT: autorizovaný odjezd, "+val(r,"TIPO_VEICULO")+". Příjezd pouze odhad z oficiální délky úseku "+str(km)+" km a orientační rychlosti 55 km/h. Nejde o GPS.","international":ac!=bc,"tz":az or "America/Sao_Paulo"})
    print("ANTT",len(tt),"departure rows",len(out),"validated geographic trips",flush=True)
    save("brazilie","antt-",out)
def paraguay():
    obj=json.loads(Path("paraguay-radar/eba-snapshot.json").read_text());source=EBA
    from_=day(obj.get("fetchedAt",""))
    if not from_:return
    end=from_+dt.timedelta(days=20);existing=[s for s in json.loads((P/"paraguay.json").read_text())["services"] if not s["id"].startswith("eba-geo-")];origin,_=coordinate("Asunción","PY")
    if not origin:return
    wd={"DOMINGO":0,"LUNES":1,"MARTES":2,"MIERCOLES":3,"JUEVES":4,"VIERNES":5,"SABADO":6}
    def days(s):
        s=norm(s)
        if any(x in s for x in ("TEMPORADA","INTERCALAD","PROXIMAMENTE")):return []
        if "LUNES A DOMINGO" in s:return list(range(7))
        if "LUNES A SABADO" in s:return list(range(1,7))
        if "LUNES A VIERNES" in s:return list(range(1,6))
        if "LUNES A JUEVES" in s:return [1,2,3,4]+([6] if "SABADO" in s else [])
        if "VIERNES A DOMINGO" in s:return [0,5,6]
        if "DOMINGO A VIERNES" in s:return list(range(6))
        return sorted(i for k,i in wd.items() if k in s)
    grouped={}
    for r in obj["rows"]:
        dep=clock(r["t"]);ds=days(r["days"])
        if dep is None or not ds or "TRANSBORDO" in norm(r.get("service")):continue
        name=norm(r["dest"]);c="PY"
        for term,cc in COUNTRY.items():
            if name.endswith("– "+term) or name.endswith("- "+term):
                name=name.rsplit("–" if "–" in name else "-",1)[0].strip();c=cc;break
        xy,_=coordinate(name,c)
        if not xy:continue
        dist=distance(origin,xy)
        if dist<3:continue
        if any(s["mode"]=="bus" and s["stops"][0][3]==dep and (norm(s["operator"])==norm(r["company"]) or norm(s["operator"]) in norm(r["company"]) or norm(r["company"]) in norm(s["operator"])) and distance(s["stops"][-1][1:3],xy)<8 for s in existing if all(isinstance(x,(int,float)) for x in s["stops"][-1][1:3])):continue
        route=norm(r.get("route",""));k=(r["company"],dep,tuple(ds),c if c!="PY" else (route or name),r["service"])
        if k not in grouped or grouped[k][-1]<dist:grouped[k]=(r,xy,name,c,dist)
    out=[]
    for k,(r,xy,name,c,dist) in grouped.items():
        op,dep,ds,*_=k
        dur=max(20,round((dist*1.35/(33 if dist<110 else 55)*60+(60 if c!="PY" else 8))/5)*5)
        out.append({"id":ident("eba-geo-",k),"operator":op,"mode":"bus","name":"Asunción → "+name,"stops":[["Asunción",*origin,dep],[name,*xy,dep+dur]],"source":source,"from":from_.isoformat(),"to":end.isoformat(),"days":list(ds),"dates":[],"note":"Oficiální čas odjezdu EBA. Příjezd je pouze hrubý odhad z geografické vzdálenosti a orientační rychlosti, nikoli zveřejněný čas. "+r.get("service","")+". "+r.get("route",""),"estimatedArrival":True,"international":c!="PY","tz":"America/Asuncion"})
    save("paraguay","eba-geo-",out)
for f in (uruguay,br,paraguay):
    try:f()
    except Exception as e:print(f.__name__,"import not updated:",repr(e),flush=True)
