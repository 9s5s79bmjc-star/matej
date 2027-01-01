"""Fetch only official open GTFS with validation, retain last known valid cache on failure."""
import io, re, pathlib, urllib.request, urllib.parse, zipfile, shutil, csv, datetime
from zoneinfo import ZoneInfo
P=pathlib.Path("public-extra-gtfs")
P.mkdir(exist_ok=True)
feeds={
  "chile-santiago.zip": [
    "https://www.dtpm.cl/descargas/gtfs/GTFS_20261226.zip"
  ],
  "chile-flixbus.zip": [
    "https://gtfs.gis.flix.tech/gtfs_generic_chile.zip"
  ],
  "brazil-flixbus.zip": [
    "https://gtfs.gis.flix.tech/gtfs_generic_brazil.zip"
  ],
  "brazil-ceara.zip": [
    "https://www.arce.ce.gov.br/wp-content/uploads/sites/53/2018/11/gtfs_ARCE_20260925_0.zip"
  ],
  "brazil-metrofor.zip": [
    "https://info.metrofor.ce.gov.br/gtfs_file"
  ],
  "brazil-artesp.zip": [
    "https://dadosabertos.artesp.sp.gov.br/dataset/92e8bb31-df66-4700-ad9a-42a48f04fb7f/resource/4c0f3a81-b587-4ead-ab10-4584c02614e0/download/artesp_gtfs.zip"
  ],
  "brazil-curitiba.zip": [
    "https://github.com/benaytms/urbs-gtfs/releases/download/latest/gtfs_curitiba.zip"
  ],
  "brazil-porto-alegre.zip": [
    "https://dadosabertos.poa.br/dataset/1fe9c2c1-9fbe-48ea-841b-61e30597ecd6/resource/b3bce61f-78ee-49eb-be57-6236d82bd5e0/download/arquivo-gtfs.zip"
  ],
  "brazil-rio.zip": [
    "https://dados.mobilidade.rio/gtfs/schedule"
  ],
  "uruguay-metropolitan.zip": [
    "https://catalogodatos.gub.uy/dataset/1d50ccf7-121d-48a7-951e-28a02858d24e/resource/9f44b654-751a-42a4-a481-af91b7c9a2e4/download/gtfs_20260921.zip"
  ]
}
def has_current_service(z,names):
    today=datetime.datetime.now(ZoneInfo("America/Sao_Paulo")).date()
    def rows(name):
        if name in names:
            with z.open(names[name]) as f:
                yield from csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig"))
    active=set()
    for row in rows("calendar.txt"):
        if row.get("start_date","")<=today.strftime("%Y%m%d")<=row.get("end_date","") and row.get(today.strftime("%A").lower())=="1":
            active.add(row.get("service_id"))
    for row in rows("calendar_dates.txt"):
        if row.get("date")==today.strftime("%Y%m%d"):
            if row.get("exception_type")=="1":active.add(row.get("service_id"))
            elif row.get("exception_type")=="2":active.discard(row.get("service_id"))
    return any(row.get("service_id") in active for row in rows("trips.txt"))
def fetch(url,cap):
    req=urllib.request.Request(url,headers={"User-Agent":"PublicTransitRadar/1.0 (public dataset reader)"})
    with urllib.request.urlopen(req,timeout=60) as r:
        data=r.read(cap+1)
    if len(data)>cap:raise ValueError("feed exceeds cache size")
    return data
try:
    h=fetch("https://www.dtpm.cl/index.php/gtfs-vigente",3_000_000).decode("utf-8","replace")
    found=set(re.findall(r"(?i)(?:https://www\.dtpm\.cl)?/?descargas/gtfs/GTFS_\d{8}\.zip",h))
    for url in sorted(found,reverse=True):
        url=urllib.parse.urljoin("https://www.dtpm.cl/",url)
        if url not in feeds["chile-santiago.zip"]:feeds["chile-santiago.zip"].insert(0,url)
except Exception as e:print("DTPM index:",e)
for filename,urls in feeds.items():
    for url in urls[:3]:
        try:
            data=fetch(url,85_000_000)
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                if sum(i.file_size for i in z.infolist())>650_000_000:raise ValueError("uncompressed feed too large")
                names={n.rsplit("/",1)[-1]:n for n in z.namelist() if not n.endswith("/")}
                if len(names)==1 and next(iter(names)).endswith(".zip"):
                    data=z.read(next(iter(names.values())))
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                names={n.rsplit("/",1)[-1]:n for n in z.namelist() if not n.endswith("/")}
                if not {"stops.txt","routes.txt","trips.txt","stop_times.txt"}<=names.keys():raise ValueError("incomplete GTFS")
                if not {"calendar.txt","calendar_dates.txt"} & names.keys():raise ValueError("missing dates")
                if sum(i.file_size for i in z.infolist())>650_000_000:raise ValueError("uncompressed feed too large")
                if any(z.getinfo(names[n]).file_size<10 for n in ("stops.txt","routes.txt","trips.txt","stop_times.txt")):raise ValueError("empty feed")
                if filename in {"brazil-curitiba.zip","brazil-rio.zip","brazil-porto-alegre.zip"} and not has_current_service(z,names):raise ValueError("no valid service on current local date")
            if len(data)>85_000_000:raise ValueError("cache exceeds limit")
            path=P/filename
            if not path.exists() or path.read_bytes()!=data:path.write_bytes(data)
            print(filename,len(data),"bytes validated")
            break
        except Exception as e:print(filename,url,e)
