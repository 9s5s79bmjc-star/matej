import csv, io, json, zipfile, urllib.request, datetime as dt, pathlib, gzip, collections, concurrent.futures, tempfile, shutil, math, os
from zoneinfo import ZoneInfo
from gtfs_calendar_audit import calendar_audit
TZ=dt.timezone.utc
today=dt.datetime.now(TZ).date()
days=[today+dt.timedelta(days=i) for i in range(-2,3)]
start=int(dt.datetime.combine(today,dt.time(),TZ).timestamp())
end=start+172800
BASE=pathlib.Path('polsko-ukrajina-data')
CAT='https://github.com/public-transport/transitous/tree/main/feeds'
def get(url,limit=150_000_000):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'PolandUkraineTransitRadar/1.0'}),timeout=45) as r:
        raw=r.read(limit+1)
        if len(raw)>limit:raise ValueError('file too large')
        return raw
sources=json.loads("[{\"id\":\"polish-trains\",\"name\":\"Polish-Trains\",\"url\":\"https://gtfs.kasznia.net/static/polish-trains.zip\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-1\",\"name\":\"Kolejki-Wąskotorowe\",\"url\":\"https://gtfs.kasznia.net/static/narrow-gauge.zip\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-2\",\"name\":\"Rzeszów\",\"url\":\"https://www.mpkrzeszow.pl/gtfs/latest.zip\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-3\",\"name\":\"PKS-Rzeszów\",\"url\":\"https://www.mpkrzeszow.pl/gtfs-pks/latest.zip\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-4\",\"name\":\"Jarosław\",\"url\":\"https://github.com/rozkladnik/gtfs-pwik-jaroslaw/releases/latest/download/gtfs.zip\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-5\",\"name\":\"PKS-Jarosław\",\"url\":\"https://czyprzyjedzie.eu/api/open-data/getGTFSStatic/jaroslaw/pksjaroslaw\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-6\",\"name\":\"Świnoujście\",\"url\":\"https://api.zbiorkom.live/api6-open/swinoujscie/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-7\",\"name\":\"Bydgoszcz\",\"url\":\"https://mkuran.pl/gtfs/bydgoszcz.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-8\",\"name\":\"Kielce\",\"url\":\"https://api.zbiorkom.live/api6-open/kielce/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-9\",\"name\":\"Radom\",\"url\":\"https://api.zbiorkom.live/api6-open/radom/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-10\",\"name\":\"Warszawa\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-11\",\"name\":\"Łomża\",\"url\":\"https://mpklomza.pl/dane-otwarte/GTFS-static.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-12\",\"name\":\"Gdynia\",\"url\":\"https://api.zbiorkom.live/api6-open/tricity/gtfs/GDYNIA\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-13\",\"name\":\"Lublin\",\"url\":\"https://api.zbiorkom.live/api6-open/lublin/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-14\",\"name\":\"Elbląg\",\"url\":\"https://api.zbiorkom.live/api6-open/elblag/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-15\",\"name\":\"TransportGZM\",\"url\":\"https://api.zbiorkom.live/api6-open/gzm/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-16\",\"name\":\"Koleje-Małopolskie-ald\",\"url\":\"https://api.zbiorkom.live/api6-open/mld/gtfs/MLD\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-17\",\"name\":\"Łódzka-Kolej-Aglomeracyjna-bus\",\"url\":\"https://api.zbiorkom.live/api6-open/lka/gtfs/LKA\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-18\",\"name\":\"PKS-Kalisz\",\"url\":\"https://gtfs.kasznia.net/static/kalisz-pks.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-19\",\"name\":\"KLA-Kalisz\",\"url\":\"https://api.zbiorkom.live/api6-open/kalisz/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-20\",\"name\":\"Kalisz-LocalBuses\",\"url\":\"https://gtfs.kasznia.net/static/kalisz-others.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-21\",\"name\":\"MPK-Wrocław\",\"url\":\"https://api.zbiorkom.live/api6-open/wroclaw/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-22\",\"name\":\"Łódź\",\"url\":\"https://api.zbiorkom.live/api6-open/lodz/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-23\",\"name\":\"Białystok\",\"url\":\"https://api.zbiorkom.live/api6-open/bialystok/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-24\",\"name\":\"Wschód-Express\",\"url\":\"https://api.zbiorkom.live/api6-open/bialystok/gtfs/WSCHODEXPRESS\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-25\",\"name\":\"PKS-Nova-Supraśl\",\"url\":\"https://files.girlc.at/gtfs/pks_nova_suprasl.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-26\",\"name\":\"Turośń-Kościelna\",\"url\":\"https://api.zbiorkom.live/api6-open/bialystok/gtfs/TUROSN\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-27\",\"name\":\"Sochaczew\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/SOCHACZEW\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-28\",\"name\":\"Otwock\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/OTWOCK\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-29\",\"name\":\"Opole\",\"url\":\"https://api.zbiorkom.live/api6-open/opole/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-30\",\"name\":\"Jastrzębie-Zdrój\",\"url\":\"https://api.zbiorkom.live/api6-open/rybnik/gtfs/JASTRZEBIE\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-31\",\"name\":\"Rybnik\",\"url\":\"https://api.zbiorkom.live/api6-open/rybnik/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-32\",\"name\":\"Kutno\",\"url\":\"https://api.zbiorkom.live/api6-open/kutno/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-33\",\"name\":\"Dąbrówka\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/DABROWKA\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-34\",\"name\":\"Skarżysko-Kamienna\",\"url\":\"https://api.zbiorkom.live/api6-open/skarzyskoKamienna/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-35\",\"name\":\"Gmina-Oleśnica\",\"url\":\"https://api.zbiorkom.live/api6-open/wroclaw/gtfs/OLESNICA\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-36\",\"name\":\"Olsztyn\",\"url\":\"https://api.zbiorkom.live/api6-open/olsztyn/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-37\",\"name\":\"Ząbki\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/ZABKI\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-38\",\"name\":\"Mińsk-Mazowiecki\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/MINSK\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-39\",\"name\":\"Gorzów-Wielkopolski\",\"url\":\"https://api.zbiorkom.live/api6-open/gorzow/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-40\",\"name\":\"PKS-Poznań\",\"url\":\"http://pksonline.pl/download/pkspoznan.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-41\",\"name\":\"Oświęcim\",\"url\":\"https://api.zbiorkom.live/api6-open/oswiecim/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-42\",\"name\":\"Bielsko-Biała\",\"url\":\"https://api.zbiorkom.live/api6-open/bielskoBiala/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-43\",\"name\":\"Kombus-Kórnik\",\"url\":\"https://api.zbiorkom.live/api6-open/poznan/gtfs/KOMBUS\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-44\",\"name\":\"Kombus-Środa-Wielkopolska\",\"url\":\"https://kasmar00.github.io/gtfs-sroda-wlkp/latest.zip\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-45\",\"name\":\"Słupsk\",\"url\":\"https://api.zbiorkom.live/api6-open/slupsk/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-46\",\"name\":\"Ełk\",\"url\":\"https://api.zbiorkom.live/api6-open/elk/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-47\",\"name\":\"Legnica\",\"url\":\"https://api.zbiorkom.live/api6-open/legnica/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-48\",\"name\":\"Grodziskie-Przewozy-Autobusowe\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/GPA\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-49\",\"name\":\"Nowy-Dwór-Mazowiecki\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/NDM\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-50\",\"name\":\"Ciechanów\",\"url\":\"https://files.girlc.at/gtfs/ciechanow.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-51\",\"name\":\"Przemyśl\",\"url\":\"https://api.zbiorkom.live/api6-open/przemysl/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-52\",\"name\":\"Suwałki\",\"url\":\"https://api.zbiorkom.live/api6-open/suwalki/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-53\",\"name\":\"PKS-Nova\",\"url\":\"https://czyprzyjedzie.eu/api/open-data/getGTFSStatic/pksnova/pksnova\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-54\",\"name\":\"Piła\",\"url\":\"https://api.zbiorkom.live/api6-open/pila/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-55\",\"name\":\"Powiat-Olecki\",\"url\":\"https://files.girlc.at/gtfs/powiat_olecki.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-56\",\"name\":\"Tribus\",\"url\":\"https://api.zbiorkom.live/api6-open/olsztyn/gtfs/TRIBUS\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-57\",\"name\":\"PKS-Opoczno\",\"url\":\"https://files.girlc.at/gtfs/pks_opoczno.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-58\",\"name\":\"Opoczno\",\"url\":\"https://files.girlc.at/gtfs/opoczno.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-59\",\"name\":\"Świecie\",\"url\":\"https://files.girlc.at/gtfs/swiecie.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-60\",\"name\":\"Powiat-Świecki\",\"url\":\"https://files.girlc.at/gtfs/powiat_swiecki.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-61\",\"name\":\"Komunikacja-Beskidzka\",\"url\":\"https://files.girlc.at/gtfs/komunikacja_beskidzka.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-62\",\"name\":\"Bielsk-Podlaski\",\"url\":\"https://files.girlc.at/gtfs/bielsk_podlaski.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-63\",\"name\":\"Augustów\",\"url\":\"https://files.girlc.at/gtfs/augustow.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-64\",\"name\":\"Polbus\",\"url\":\"https://api.zbiorkom.live/api6-open/wroclaw/gtfs/POLBUS\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-65\",\"name\":\"Tczew\",\"url\":\"https://api.zbiorkom.live/api6-open/tczew/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-66\",\"name\":\"Plusbus\",\"url\":\"https://files.girlc.at/gtfs/plusbus.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-67\",\"name\":\"Jeziorany\",\"url\":\"https://files.girlc.at/gtfs/jeziorany.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-68\",\"name\":\"Konin\",\"url\":\"https://api.zbiorkom.live/api6-open/konin/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-69\",\"name\":\"Tomaszów-Mazowiecki\",\"url\":\"https://api.zbiorkom.live/api6-open/tomaszowMazowiecki/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-70\",\"name\":\"Radzymin\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/RADZYMIN\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-71\",\"name\":\"Łomianki\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/LOMIANKI\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-72\",\"name\":\"Żywiec\",\"url\":\"https://api.zbiorkom.live/api6-open/zywiec/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-73\",\"name\":\"Zielona-Góra\",\"url\":\"https://api.zbiorkom.live/api6-open/zielonaGora/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-74\",\"name\":\"Zakroczym\",\"url\":\"https://feed.gtfs.cc/zakroczym/gtfs.zip\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-75\",\"name\":\"Czosnów\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/CZOSNOW\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-76\",\"name\":\"Oborniki-Śląskie\",\"url\":\"https://api.zbiorkom.live/api6-open/wroclaw/gtfs/OBORNIKI\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-77\",\"name\":\"Ornontowice\",\"url\":\"https://feed.gtfs.cc/ornontowice/gtfs.zip\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-78\",\"name\":\"Pruszków\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/PRUSZKOW\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-79\",\"name\":\"Goleniów\",\"url\":\"https://api.zbiorkom.live/api6-open/szczecin/gtfs/GOLENIOW\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-80\",\"name\":\"Aleksandrów-Łódzki\",\"url\":\"https://api.zbiorkom.live/api6-open/lodz/gtfs/ALEKSANDROW\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-81\",\"name\":\"Częstochowa\",\"url\":\"https://api.zbiorkom.live/api6-open/czestochowa/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-82\",\"name\":\"Szczytno\",\"url\":\"https://files.girlc.at/gtfs/szczytno.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-83\",\"name\":\"Sulejówek\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/SULEJOWEK\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-84\",\"name\":\"Powiat-Miński\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/MINSKI\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-85\",\"name\":\"Pleszew\",\"url\":\"https://files.girlc.at/gtfs/pleszew.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-86\",\"name\":\"Kolej-Pleszewska\",\"url\":\"https://github.com/pawlinski07/pawlinski-gtfs/raw/refs/heads/main/KolejPleszewska.zip\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-87\",\"name\":\"Koszalin\",\"url\":\"https://api.zbiorkom.live/api6-open/koszalin/gtfs/default\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-88\",\"name\":\"Halinów\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/HALINOW\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-89\",\"name\":\"Powiat-Wodzisławski\",\"url\":\"https://files.girlc.at/gtfs/powiat_wodzislawski.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-90\",\"name\":\"Wieliszew\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/WIELISZEW\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-91\",\"name\":\"Zamość\",\"url\":\"https://files.girlc.at/gtfs/zamosc.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-92\",\"name\":\"RPK-Bochnia\",\"url\":\"https://api.odt.org.pl/feed/21/GTFS_RPKBochnia.zip\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-93\",\"name\":\"Wałbrzych-SKA\",\"url\":\"https://api.odt.org.pl/feed/20/SKA.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-94\",\"name\":\"Wałbrzych-MUZK\",\"url\":\"https://api.odt.org.pl/feed/19/MUZK.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-95\",\"name\":\"Bardo\",\"url\":\"https://files.girlc.at/gtfs/bardo.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-96\",\"name\":\"Rozprza\",\"url\":\"https://files.girlc.at/gtfs/rozprza.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-97\",\"name\":\"Żuławska-Kolej-Dojazdowa\",\"url\":\"https://github.com/Lach-anonym/gtfs-collection/raw/refs/heads/main/zkd.zip\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-98\",\"name\":\"Krosno\",\"url\":\"https://api.zbiorkom.live/api6-open/krosno/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-99\",\"name\":\"Kołobrzeg\",\"url\":\"https://api.zbiorkom.live/api6-open/kolobrzeg/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-100\",\"name\":\"Starachowice\",\"url\":\"https://api.zbiorkom.live/api6-open/starachowice/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-101\",\"name\":\"Piotrków-Trybunalski\",\"url\":\"https://api.zbiorkom.live/api6-open/piotrkowTrybunalski/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-102\",\"name\":\"Bytów\",\"url\":\"https://files.girlc.at/gtfs/bytow.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-103\",\"name\":\"Miastkowo\",\"url\":\"https://files.girlc.at/gtfs/miastkowo.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-104\",\"name\":\"Mława\",\"url\":\"https://files.girlc.at/gtfs/mlawa.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-105\",\"name\":\"Powiat-Nowodworski\",\"url\":\"https://api.zbiorkom.live/api6-open/warsaw/gtfs/NOWODWORSKI\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-106\",\"name\":\"Skawina\",\"url\":\"https://api.zbiorkom.live/api6-open/krakow/gtfs/SKAWINA\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-107\",\"name\":\"Stryków\",\"url\":\"https://api.zbiorkom.live/api6-open/lodz/gtfs/STRYKOW\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-108\",\"name\":\"Województwo-świętokrzyskie\",\"url\":\"https://files.girlc.at/gtfs/swietokrzyskie.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-109\",\"name\":\"Wolsztyn\",\"url\":\"https://files.girlc.at/gtfs/wolsztyn.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-110\",\"name\":\"MKS-Jasło\",\"url\":\"https://data.odt.org.pl/gtfs/jaslo-gtfs.zip\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-111\",\"name\":\"Pabianice\",\"url\":\"https://api.zbiorkom.live/api6-open/lodz/gtfs/PABIANICE\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-112\",\"name\":\"Siedlce\",\"url\":\"https://ftp.mpk.siedlce.pl/GTFS-ST/GTFS.zip\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-113\",\"name\":\"Chrzanów\",\"url\":\"https://data.odt.org.pl/gtfs/zkkm-gtfs.zip\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-114\",\"name\":\"Olkusz\",\"url\":\"https://data.odt.org.pl/gtfs/olkusz-gtfs.zip\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-115\",\"name\":\"Niepołomice\",\"url\":\"https://api.zbiorkom.live/api6-open/krakow/gtfs/NIEPOLOMICE\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-116\",\"name\":\"Chełm\",\"url\":\"https://api.zbiorkom.live/api6-open/chelm/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-117\",\"name\":\"Cieszyn\",\"url\":\"https://api.zbiorkom.live/api6-open/cieszyn/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-118\",\"name\":\"Kraśnik\",\"url\":\"https://api.zbiorkom.live/api6-open/krasnik/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-119\",\"name\":\"Mielec\",\"url\":\"https://api.zbiorkom.live/api6-open/mielec/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-120\",\"name\":\"Ostrołęka\",\"url\":\"https://api.zbiorkom.live/api6-open/ostroleka/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-121\",\"name\":\"Płock\",\"url\":\"https://api.zbiorkom.live/api6-open/plock/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-122\",\"name\":\"Tarnów\",\"url\":\"https://api.zbiorkom.live/api6-open/tarnow/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-123\",\"name\":\"Bolesławiec\",\"url\":\"https://api.zbiorkom.live/api6-open/boleslawiec/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-124\",\"name\":\"Gmina-Tczew\",\"url\":\"https://api.zbiorkom.live/api6-open/tczew/gtfs/GMINATCZEW\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-125\",\"name\":\"Gryfino\",\"url\":\"https://api.zbiorkom.live/api6-open/szczecin/gtfs/GRYFINO\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-126\",\"name\":\"Ostrowiec-Świętokrzyski\",\"url\":\"https://api.zbiorkom.live/api6-open/ostrowiecSwietokrzyski/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-127\",\"name\":\"Stalowa-Wola\",\"url\":\"https://api.zbiorkom.live/api6-open/stalowaWola/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-128\",\"name\":\"Zgierz\",\"url\":\"https://api.zbiorkom.live/api6-open/lodz/gtfs/ZGIERZ\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-129\",\"name\":\"Włocławek\",\"url\":\"http://mzdiz.pl/gtfs/ITSWloclawek.zip\",\"license\":\"CC0-1.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-130\",\"name\":\"Zakopane\",\"url\":\"https://api.zbiorkom.live/api6-open/zakopane/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"pl-131\",\"name\":\"Radomsko\",\"url\":\"https://api.zbiorkom.live/api6-open/radomsko/gtfs/default\",\"license\":\"MIT\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"krakow-bus\",\"name\":\"ZTP Kraków – autobusy\",\"url\":\"https://gtfs.ztp.krakow.pl/GTFS_KRK_A.zip\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"krakow-tram\",\"name\":\"ZTP Kraków – tramvaje\",\"url\":\"https://gtfs.ztp.krakow.pl/GTFS_KRK_T.zip\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"poz\",\"name\":\"ZTM Poznań\",\"url\":\"https://www.ztm.poznan.pl/pl/dla-deweloperow/getGTFSFile\",\"license\":\"Veřejné JŘ ZTM Poznań\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"szczecin\",\"name\":\"ZDiTM Szczecin\",\"url\":\"https://www.zditm.szczecin.pl/storage/gtfs/gtfs.zip\",\"license\":\"Veřejné JŘ ZDiTM\",\"zone\":\"Europe/Warsaw\"},{\"id\":\"ua-rail\",\"name\":\"Ukrzaliznytsia – veřejné osobní jízdní řády / Jonah Brüchert\",\"url\":\"https://jbb.ghsq.de/gtfs/ua-ukrzaliznytsya.gtfs.zip\",\"license\":\"Veřejná kompilace JŘ, licence neuvedena\",\"zone\":\"Europe/Kyiv\"},{\"id\":\"ua-bus\",\"name\":\"Ukrajina – meziměstské a příměstské autobusy\",\"url\":\"https://jbb.ghsq.de/gtfs/ua-si.gtfs.zip\",\"license\":\"CC-BY-4.0\",\"zone\":\"Europe/Kyiv\"},{\"id\":\"ua-kyiv\",\"name\":\"Kyivpastrans – Kyjev\",\"url\":\"https://jbb.ghsq.de/gtfs/ua-kyiv.gtfs.zip\",\"license\":\"CC-BY-4.0 dle katalogu Transitous\",\"zone\":\"Europe/Kyiv\"},{\"id\":\"ua-lviv\",\"name\":\"Lvivavtodor – Lvov\",\"url\":\"https://track.ua-gis.com/gtfs/lviv/static.zip\",\"license\":\"Otevřená data města Lvov (data.gov.ua)\",\"zone\":\"Europe/Kyiv\"},{\"id\":\"ua-lviv-rail\",\"name\":\"Lvov – příměstská železnice\",\"url\":\"https://api.lad.lviv.ua/rail/gtfs.zip\",\"license\":\"Veřejná kompilace JŘ\",\"zone\":\"Europe/Kyiv\"},{\"id\":\"ua-iv\",\"name\":\"Ivano-Frankivsk – Dozor\",\"url\":\"https://city.dozor.tech/iv-frankivsk/gtfs/static.zip\",\"license\":\"Veřejná data Dozor\",\"zone\":\"Europe/Kyiv\"},{\"id\":\"ua-bila\",\"name\":\"Bila Tserkva – Dozor\",\"url\":\"https://city.dozor.tech/bila-cerkva/gtfs/static.zip\",\"license\":\"Veřejná data Dozor\",\"zone\":\"Europe/Kyiv\"},{\"id\":\"flix\",\"name\":\"FlixBus / FlixTrain – evropské osobní spoje\",\"url\":\"https://gtfs.gis.flix.tech/gtfs_generic_eu.zip\",\"license\":\"ODbL-1.0\",\"zone\":\"Europe/Berlin\"}]")
sources.append({'id':'cz-rail','name':'České železniční jízdní řády – přeshraniční spoje (JrUtil / CIS JŘ)','url':'https://data.jr.ggu.cz/results/latest/CZPTT_GTFS.zip','license':'CC0-1.0','zone':'Europe/Prague'})
# Gdańsk-specific open schedules previously audited in Lovable; retain the existing Gdynia feed.
sources.extend([
    {'id':'pl-gdansk','name':'ZTM Gdańsk','url':'https://ckan.multimediagdansk.pl/dataset/c24aa637-3619-4dc2-a171-a23eec8f2172/resource/30e783e4-2bec-4a7d-bb22-ee3e3b26ca96/download/gtfsgoogle.zip','license':'CC BY (ZTM Gdańsk)','zone':'Europe/Warsaw'},
    {'id':'pl-wejherowo','name':'MZK Wejherowo','url':'https://mkuran.pl/gtfs/wejherowo.zip','license':'CC0-1.0','zone':'Europe/Warsaw'},
    {'id':'pl-gdansk-ferry','name':'POLSCA Baltic Ferries – Gdańsk, Gdynia a okolí','url':'https://mkuran.pl/gtfs/polsca_ferries.zip','license':'CC-BY-4.0','zone':'Europe/Warsaw'},
])
from shapely.geometry import shape, Point, LineString
from shapely.ops import unary_union
from shapely.prepared import prep
from functools import lru_cache
geo=json.loads(get('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson'))
borders={code:prep(unary_union([shape(f['geometry']) for f in geo['features'] if f['properties'].get('ADM0_A3')==code]).buffer(0.001)) for code in ('POL','UKR')}
@lru_cache(maxsize=300000)
def country(lat,lon):
    pt=Point(lon,lat)
    return next((c for c,b in borders.items() if b.covers(pt)),'other')
def sec(s):
    try:
        h,m,z=map(int,s.split(':'))
        if h<0 or h>96 or not 0<=m<60 or not 0<=z<60:return None
        return h*3600+m*60+z
    except:return None
def mode(t):
    return 'tram' if t==0 or 900<=t<1000 else 'monorail' if t==12 or t==405 else 'metro' if t==1 or 400<=t<500 else 'rail' if t==2 or 100<=t<200 else 'trolleybus' if t==11 or 800<=t<900 else 'bus' if t==3 or 200<=t<300 or 700<=t<900 else None
# ZTM's official CC-BY catalogue publishes one disjoint GTFS packet per
# service period. The older mirror normally gives only three days.
# Discover the primary packets each run; on incomplete/failed discovery
# preserve the old mirror rather than creating duplicate or invented trips.
GZM_CATALOG='https://otwartedane.metropoliagzm.pl/api/3/action/package_show?id=rozklady-jazdy-i-lokalizacja-przystankow-gtfs-wersja-rozszerzona'
GZM_ARCHIVES={}
def select_gzm_sources(catalog):
    official=[]
    claimed=set()
    covered=set()
    try:
        package=json.loads(get(GZM_CATALOG,2_000_000))
        if not package.get('success') or package['result'].get('license_id')!='cc-by':
            raise ValueError('official CC-BY catalogue unavailable')
        resources=[r for r in package['result']['resources'] if
            str(r.get('url','')).startswith('https://otwartedane.metropoliagzm.pl/dataset/') and
            str(r.get('url','')).lower().endswith('.zip')]
        if len(resources)>20:
            raise ValueError('unexpected number of official packets')
        def read_resource(r):
            raw=get(r['url'],30_000_000)
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                if sum(f.file_size for f in z.infolist())>650_000_000:
                    raise ValueError('expanded feed too large')
                names={n.rsplit('/',1)[-1]:n for n in z.namelist()}
                if not {'feed_info.txt','routes.txt','trips.txt','stop_times.txt','stops.txt'}.issubset(names):
                    raise ValueError('incomplete GTFS packet')
                def rows(f):
                    if f in names:
                        with z.open(names[f]) as stream:
                            yield from csv.DictReader(io.TextIOWrapper(stream,encoding='utf-8-sig',errors='replace',newline=''))
                info=next(rows('feed_info.txt'))
                first=dt.datetime.strptime(info['feed_start_date'],'%Y%m%d').date()
                last=dt.datetime.strptime(info['feed_end_date'],'%Y%m%d').date()
                if not 0<=(last-first).days<=31 or not first<=today+dt.timedelta(days=93):
                    raise ValueError('unexpected packet period')
                dates={(first+dt.timedelta(days=i)).isoformat() for i in range((last-first).days+1)}
                route_ids=set()
                for route in rows('routes.txt'):
                    try:
                        if mode(int(route['route_type'])):route_ids.add(route['route_id'])
                    except (ValueError,TypeError,KeyError):pass
                report=calendar_audit(rows,route_ids,today)
                positive={d for d,n in report['daily_trip_templates'].items() if n>0}
                if not positive.issubset(dates):
                    raise ValueError('service calendar outside packet period')
                return r,raw,first,last,dates,positive
        # The publisher updates one complete packet at a time. If versions
        # ever overlap, use the most recently published complete packet.
        resources.sort(key=lambda r:r.get('last_modified') or r.get('metadata_modified') or '',reverse=True)
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            jobs=[pool.submit(read_resource,r) for r in resources]
            for f in jobs:
                try:
                    r,raw,first,last,dates,positive=f.result()
                except Exception as e:
                    print('ZTM official packet skipped:',str(e)[:160],flush=True)
                    continue
                if dates&claimed or not positive:continue
                sid='pl-gzm-'+first.strftime('%Y%m%d')
                rec={'id':sid,'name':'Transport GZM – oficiální jízdní řády ZTM',
                     'url':r['url'],'license':'CC BY – GZM ZTM (otwartedane.metropoliagzm.pl)',
                     'zone':'Europe/Warsaw','source_period_from':first.isoformat(),'source_period_to':last.isoformat()}
                official.append((rec,raw))
                claimed.update(dates)
                covered.update(positive)
        required={(today+dt.timedelta(days=i)).isoformat() for i in range(3)}
        if not required.issubset(covered):
            raise ValueError('official packets do not cover the current 48-hour map window')
        GZM_ARCHIVES.update((rec['id'],raw) for rec,raw in official)
        print('ZTM official:',len(official),'disjoint packets; date coverage through',max(covered),flush=True)
        return [s for s in catalog if s['id']!='pl-15']+[rec for rec,raw in official]
    except Exception as e:
        print('ZTM official catalogue fallback to existing mirror:',str(e)[:160],flush=True)
        GZM_ARCHIVES.clear()
        return catalog
# ZTM Poznań's generic "latest" link may already point to a future
# period. Keep each official dated ZIP covering the map window, rather
# than accidentally dropping today's service when tomorrow is published.
POZ_CATALOG='https://www.ztm.poznan.pl/otwarte-dane/gtfsfiles/'
POZ_ARCHIVES={}
def select_poznan_sources(catalog):
    import re, html
    official=[]
    claimed=set()
    covered=set()
    try:
        page=get(POZ_CATALOG,6_000_000).decode('utf-8-sig',errors='replace')
        links=re.findall(r"""href=["']([^"']+)["']""",page,re.I)
        candidates={}
        for link in links:
            url=html.unescape(link)
            m=re.fullmatch(r'https://www\.ztm\.poznan\.pl/pl/dla-deweloperow/getGTFSFile/\?file=(\d{8})_(\d{8})\.zip',url)
            if not m:continue
            first,last=(dt.datetime.strptime(d,'%Y%m%d').date() for d in m.groups())
            if last<today-dt.timedelta(days=2) or first>today+dt.timedelta(days=93) or not 0<=(last-first).days<=93:continue
            candidates.setdefault(url,(first,last))
        if not candidates or len(candidates)>20:raise ValueError('official dated files unavailable')
        expected=set()
        window={d.isoformat() for d in days}
        for url,(first,last) in candidates.items():
            dates={(first+dt.timedelta(days=i)).isoformat() for i in range((last-first).days+1)}
            expected.update(dates&window&{d.isoformat() for d in days if d>=today})
            if dates&claimed:continue # catalogue newest first
            try:
                raw=get(url,30_000_000)
                with zipfile.ZipFile(io.BytesIO(raw)) as z:
                    if sum(f.file_size for f in z.infolist())>650_000_000:raise ValueError('expanded feed too large')
                    names={n.rsplit('/',1)[-1]:n for n in z.namelist()}
                    if not {'feed_info.txt','routes.txt','trips.txt','stop_times.txt','stops.txt'}.issubset(names):raise ValueError('incomplete GTFS')
                    def rows(f):
                        if f in names:
                            with z.open(names[f]) as stream:
                                yield from csv.DictReader(io.TextIOWrapper(stream,encoding='utf-8-sig',errors='replace',newline=''))
                    info=next(rows('feed_info.txt'))
                    if info.get('feed_start_date')!=first.strftime('%Y%m%d') or info.get('feed_end_date')!=last.strftime('%Y%m%d'):
                        raise ValueError('file calendar does not match official catalogue dates')
                    route_ids=set()
                    for route in rows('routes.txt'):
                        try:
                            if mode(int(route['route_type'])):route_ids.add(route['route_id'])
                        except (ValueError,TypeError,KeyError):pass
                    audit=calendar_audit(rows,route_ids,today)
                    positive={d for d,n in audit['daily_trip_templates'].items() if n>0}
                    if not positive.issubset(dates):raise ValueError('service calendar outside packet period')
                sid='pl-poz-'+first.strftime('%Y%m%d')
                rec={'id':sid,'name':'ZTM Poznań – oficiální jízdní řády','url':url,
                     'license':'Veřejné JŘ ZTM Poznań (oficiální katalog)',
                     'zone':'Europe/Warsaw','source_period_from':first.isoformat(),'source_period_to':last.isoformat()}
                official.append((rec,raw))
                claimed.update(dates);covered.update(positive)
            except Exception as e:print('ZTM Poznań official packet skipped:',str(e)[:160],flush=True)
        if today.isoformat() not in covered or not expected.issubset(covered):
            raise ValueError('official dossiers do not cover the published current dates')
        POZ_ARCHIVES.update((rec['id'],raw) for rec,raw in official)
        print('ZTM Poznań official:',len(official),'disjoint packets; date coverage through',max(covered),flush=True)
        return [s for s in catalog if s['id']!='poz']+[rec for rec,raw in official]
    except Exception as e:
        print('ZTM Poznań fallback to existing latest file:',str(e)[:160],flush=True)
        POZ_ARCHIVES.clear()
        return catalog
def process(src):
    # Large nationwide train feeds must be downloaded to a temporary disk file.
    # CSV members are streamed, not extracted or loaded into RAM.
    if src['id'] in ('polish-trains','cz-rail'):
        archive=tempfile.TemporaryFile()
        with urllib.request.urlopen(urllib.request.Request(src['url'],headers={'User-Agent':'PolandUkraineTransitRadar/1.0'}),timeout=120) as response:
            size=0
            while True:
                block=response.read(1024*1024)
                if not block:break
                size+=len(block)
                if size>2_000_000_000:raise ValueError('rail archive exceeds disk safety limit')
                archive.write(block)
        archive.seek(0)
        z=zipfile.ZipFile(archive)
        if sum(f.file_size for f in z.infolist())>20_000_000_000:raise ValueError('rail expanded safety limit')
    else:
        if src['id']=='szczecin':
            # Official CC0 source from ZDiTM developer documentation; catalog mdb-981
            # has the same feed with published service dates through 2027-03-31.
            urls=(src['url'],'https://files.mobilitydatabase.org/mdb-981/latest.zip')
            errors=[]
            for candidate in urls:
                try:
                    z=zipfile.ZipFile(io.BytesIO(get(candidate)))
                    required={'routes.txt','trips.txt','stop_times.txt','stops.txt'}
                    if not required.issubset({name.rsplit('/',1)[-1] for name in z.namelist()}):
                        z.close();raise ValueError('incomplete GTFS archive')
                    src['download_url']=candidate
                    break
                except Exception as e:errors.append(str(e))
            else:raise ValueError('; '.join(errors))
        else:
            raw=GZM_ARCHIVES.pop(src['id'],None)
            if raw is None:raw=POZ_ARCHIVES.pop(src['id'],None)
            z=zipfile.ZipFile(io.BytesIO(raw if raw is not None else get(src['url'])))
        if sum(f.file_size for f in z.infolist())>650_000_000:raise ValueError('expanded feed too large')
    def rows(name):
        p=next((x for x in z.namelist() if x.rsplit('/',1)[-1]==name+'.txt'),None)
        if p:
            with z.open(p) as f:yield from csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig',errors='replace',newline=''))
    stops={}
    for s in rows('stops'):
        try:
            lat,lon=float(s['stop_lat']),float(s['stop_lon'])
            if -90<=lat<=90 and -180<=lon<=180:stops[s['stop_id']]=[s.get('stop_name',''),round(lat,6),round(lon,6),s.get('platform_code','')]
        except (ValueError,TypeError):pass
    # Prefer official English GTFS stop-name translations when supplied.
    by_name=collections.defaultdict(list)
    for sid,s in stops.items():by_name[s[0]].append(sid)
    for r in rows('translations'):
        if r.get('table_name')!='stops' or r.get('field_name')!='stop_name' or r.get('language','').lower().split('-')[0]!='en':continue
        name=r.get('translation','').strip()
        if not name:continue
        ids=[r['record_id']] if r.get('record_id') else by_name.get(r.get('field_value',''),[])
        for sid in ids:
            if sid in stops and len(stops[sid])==4:stops[sid].append(name)
    agency_rows=list(rows('agency'))
    agencies={a.get('agency_id',''):a.get('agency_name','') for a in agency_rows}
    try: tz=ZoneInfo(next((a.get('agency_timezone') for a in agency_rows if a.get('agency_timezone')),src['zone']))
    except: tz=ZoneInfo(src['zone'])
    attribution=[{k:v for k,v in a.items() if k in ('organization_name','attribution_url','attribution_email')} for a in rows('attributions')]
    src['attribution']=attribution
    routes={}
    for r in rows('routes'):
        try:
            typ=int(r['route_type'])
            m='ferry' if src['id']=='pl-gdansk-ferry' and (typ==4 or 1000<=typ<1100 or 1200<=typ<1300) else mode(typ)
            if src['id']=='pl-gdansk-ferry' and m!='ferry':continue
        except:continue
        if m:routes[r['route_id']]=[r.get('route_short_name') or r.get('route_long_name') or r['route_id'],r.get('route_long_name',''),agencies.get(r.get('agency_id',''),next(iter(agencies.values()),src['name'])),m]
    # Audit the licensed source calendar independently of the 48-hour map cache.
    # An audit failure cannot invalidate otherwise usable current trips.
    try:audit=calendar_audit(lambda n: rows(n.removesuffix('.txt')), set(routes), today)
    except Exception as e:
        audit=None
        print(src['id'],'calendar audit unavailable:',str(e)[:160],flush=True)
    dates=[d.strftime('%Y%m%d') for d in days]
    services={}
    for r in rows('calendar'):
        services[r['service_id']]=[r['start_date']<=d<=r['end_date'] and r[day.strftime('%A').lower()]=='1' for d,day in zip(dates,days)]
    for r in rows('calendar_dates'):
        if r['date'] in dates:services.setdefault(r['service_id'],[False]*len(days))[dates.index(r['date'])]=r['exception_type']=='1'
    trips={r['trip_id']:(r['route_id'],r.get('trip_headsign',''),r.get('trip_short_name',''),services[r['service_id']],r.get('shape_id','')) for r in rows('trips') if r['route_id'] in routes and any(services.get(r['service_id'],[]))}
    calls=collections.defaultdict(list)
    for r in rows('stop_times'):
        k,s=r['trip_id'],r['stop_id']
        if k not in trips or s not in stops:continue
        a,d=sec(r.get('arrival_time','')),sec(r.get('departure_time',''))
        if a is None:a=d
        if d is None:d=a
        if a is not None:
            try:calls[k].append([int(r['stop_sequence']),s,a,d])
            except:pass
    freq=collections.defaultdict(list)
    for r in rows('frequencies'):
        if r['trip_id'] in trips:
            a,b=sec(r['start_time']),sec(r['end_time'])
            try:step=int(r['headway_secs'])
            except:continue
            if a is not None and b is not None and step>0:freq[r['trip_id']].append((a,b,step,r.get('exact_times')=='1'))
    # Retain actual published shape geometry only; never synthesize straight stop connections.
    used={t[4] for t in trips.values() if t[4]}
    points=collections.defaultdict(list)
    for r in rows('shapes'):
        if r.get('shape_id') not in used:continue
        try:
            lat,lon=float(r['shape_pt_lat']),float(r['shape_pt_lon'])
            if -90<=lat<=90 and -180<=lon<=180:points[r['shape_id']].append((int(r['shape_pt_sequence']),round(lon,6),round(lat,6)))
        except (ValueError,TypeError,KeyError):pass
    shapes={}
    for sid,pp in points.items():
        try:
            if len(pp)<3:continue
            ln=LineString([(x,y) for _,x,y in sorted(pp)]).simplify(0.000035,preserve_topology=False)
            if len(ln.coords)>=3 and ln.length>0:shapes[sid]=ln
        except Exception:continue
    del points
    @lru_cache(maxsize=50000)
    def projections(sid,ids):
        ln=shapes.get(sid)
        if ln is None:return None
        distances=[]
        for sid2 in ids:
            s=stops[sid2];pt=Point(s[2],s[1])
            if ln.distance(pt)>0.0015:return None
            d=ln.project(pt)
            if distances and d+0.00001<distances[-1]:return None
            distances.append(round(d,7))
        return distances
    buckets=[[] for _ in range(48)]
    for k,(ri,head,short,mask,shapeid) in trips.items():
        seq=sorted(calls.get(k,[]))
        if len(seq)<2 or seq[-1][2]<seq[0][3]:continue
        if src['id']=='pl-gdansk-ferry' and not any(54.04<=stops[s][1]<=54.87 and 17.95<=stops[s][2]<=19.1 for _,s,_,_ in seq):continue
        countries={country(stops[s][1],stops[s][2]) for _,s,a,d in seq}
        if src['id']!='pl-gdansk-ferry' and not countries.intersection(('POL','UKR')):continue
        cross='cross' if {'POL','UKR'}.issubset(countries) else 'intl' if 'other' in countries else ''
        if src['id']=='cz-rail' and (not cross or routes[ri][3]!='rail'):continue
        if src['id'].startswith('pl-') and routes[ri][3] in ('bus','tram','metro','trolleybus') and cross!='cross':cross=''
        dist=projections(shapeid,tuple(s for _,s,a,d in seq)) if shapeid else None
        if dist is None:shapeid=''
        first,last=seq[0][3],seq[-1][2]
        shifts=[(0,False)] if k not in freq else [(x-first,not exact) for a,b,step,exact in freq[k] for x in range(a,b,step) if b-a<=172800 and step>=30]
        for i,yes in enumerate(mask):
            if not yes:continue
            midnight=int(dt.datetime.combine(days[i],dt.time(),tz).timestamp())
            for shift,interval in shifts:
                begin,finish=midnight+first+shift,midnight+last+shift
                # Allow up to 30 minutes for live delays at the hour boundaries.
                lo=max(0,(begin-1800-start)//3600);hi=min(47,(finish+1800-start)//3600)
                if lo>hi:continue
                entry=[ri,head,short,k,dates[i],midnight+shift,interval,seq,cross,str(tz),shapeid,dist]
                for h in range(lo,hi+1):buckets[h].append(entry)
    result=[]
    for h,tt in enumerate(buckets):
        if not tt:continue
        ss=[];rr=[];sk={};rk={};out=[];gg=[];gk={}
        for ri,head,short,k,date,base,interval,seq,cross,zone,shapeid,dist in tt:
            if ri not in rk:rk[ri]=len(rr);rr.append(routes[ri])
            cc=[]
            for order,s,a,d in seq:
                if s not in sk:sk[s]=len(ss);ss.append(stops[s])
                cc.append([sk[s],a,d,order,s])
            gi=-1
            if shapeid:
                if shapeid not in gk:
                    gk[shapeid]=len(gg);gg.append([[round(y,6),round(x,6)] for x,y in shapes[shapeid].coords])
                gi=gk[shapeid]
            out.append([rk[ri],head,short,k,date,base,interval,cc,cross,zone,gi,dist])
        result.append((h,{'source':src['id'],'stops':ss,'routes':rr,'trips':out,'shapes':gg}))
    z.close()
    if src['id'] in ('polish-trains','cz-rail'):archive.close()
    return result,audit
def run():
    global sources
    sources=select_poznan_sources(select_gzm_sources(sources))
    work=pathlib.Path(tempfile.mkdtemp(dir='.'))
    handles=[gzip.open(work/('%02d.jsonl.gz'%h),'wt',encoding='utf-8',compresslevel=5) for h in range(48)]
    ok=[];bad=[];no_current=[]
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            jobs={pool.submit(process,s):s for s in sources}
            for f in concurrent.futures.as_completed(jobs):
                s=jobs.pop(f)
                try:
                    data,audit=f.result()
                    audited=dict(s,source_calendar=audit) if audit is not None else s
                    if not data:
                        if audit is None:raise ValueError('no active land trips in date window')
                        no_current.append(dict(audited,status='no-materialized-trips',reason='No usable trips in current map window'));continue
                    for h,row in data:handles[h].write(json.dumps(row,ensure_ascii=False,separators=(',',':'))+'\n')
                    ok.append(audited);print(s['id'],'OK',flush=True)
                except Exception as e:bad.append({'id':s['id'],'name':s['name'],'error':str(e)[:160]});print(s['id'],str(e)[:120],flush=True)
    finally:
        for h in handles:h.close()
    if not ok:raise RuntimeError('No valid feeds')
    # Stable date-based names; do not remove the last usable files until new data exist.
    BASE.mkdir(exist_ok=True)
    hours={}
    for h in range(48):
        key=dt.datetime.fromtimestamp(start+h*3600,TZ).strftime('%Y%m%d-%H')
        p=work/('%02d.jsonl.gz'%h)
        if p.stat().st_size>45_000_000:raise ValueError('Hour file exceeds limit')
        name=key+'.jsonl.gz';shutil.move(p,BASE/name);hours[key]=name
    manifest={'generated':dt.datetime.now(TZ).isoformat(),'hours':hours,'sources':ok,'failed':bad,'no_current':no_current,'total':len(sources),'catalog':CAT}
    (BASE/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    for p in BASE.glob('*.jsonl.gz'):
        if p.name not in hours.values():p.unlink()
    shutil.rmtree(work)
    print('Processed',len(ok),'of',len(sources),flush=True)
if __name__=='__main__':run()
