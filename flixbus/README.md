# FlixBus – celosvětový radar autobusů

Samostatná mapa bez filtrů, tlačítek a bočních panelů. Zelené tečky jsou interpolované podle skutečných datovaných GTFS jízdních řádů (včetně nočních, dálkových a mezinárodních spojů). Oranžová tečka má dostupné zpoždění alespoň 5 min. Klepnutí na ni ukáže plánované zastávky, časy, dostupná stanoviště, odhad rychlosti, dostupné zpoždění. Nejsou zobrazeny Greyhound ani FlixTrain; vybavení jako lůžka se bez zdroje netvrdí.

## Použití

Mapa: https://9s5s79bmjc-star.github.io/matej/flixbus/ – stránka bere nejnovější veřejné datové soubory na main, s lokální kopií jako zálohou. GitHub sám obvykle zobrazuje HTML jako zdrojový soubor. Při chybě zdroje zůstává poslední uložený soubor; stav uvádí chybějící či vypršené regiony. Bez načtených dat nevznikají fiktivní autobusy.

## Datové zdroje
- Evropa: https://gtfs.gis.flix.tech/gtfs_generic_eu.zip (https://transport.data.gouv.fr/datasets/flixbus-horaires-theoriques-du-reseau-europeen-1, ODbL 1.0; podmínky vydavatele)
- Británie: https://gtfs.gis.flix.tech/gtfs_generic_gb.zip
- Severní Amerika: https://gtfs.gis.flix.tech/gtfs_generic_us.zip (https://www.transit.land/data/feeds/f-9-flixbus/)
- Turecko: https://gtfs.gis.flix.tech/gtfs_generic_turkey.zip (https://mobilitydatabase.org/feeds/gtfs/mdb-2922)
- Brazílie: https://gtfs.gis.flix.tech/gtfs_generic_brazil.zip
- Chile: https://gtfs.gis.flix.tech/gtfs_generic_chile.zip
- Indie: https://gtfs.gis.flix.tech/gtfs_generic_india.zip
- Zdroj GTFS-RT evropských aktualizací: https://transport.data.gouv.fr/resources/84253. Přímý dotaz z prohlížeče je podmíněn dostupností a CORS. Pouze čerstvé a spárované aktualizace; jinak je zpoždění neznámé.
- Oficiální prodej: https://www.flixbus.com/. Rezervační API vyžaduje partnerské oprávnění: https://www.flixbus.com/company/partners/affiliate-partners. V této verzi není připojeno; mapa nenabízí nákup jízdenek.

## Další země
Importer zkouší také rozšíření pro Mexiko, Austrálii, Peru a Kanadu prostřednictvím regionálních variant URL poskytovatele GTFS. Tyto varianty nejsou potvrzené, dokud úspěšně neprojdou kontrolou souboru, dopravce a datovaných jízd. Kanada a Mexiko mohou mít část spojů již v severoamerickém kanálu; duplicity z překrývajících se kanálů se nezobrazují dvakrát.

## Import
`python3 flixbus/update.py` zpracuje zveřejněné jízdní řády v okně 4 dní zpět až 14 dní dopředu, kalendářní výjimky a časy po půlnoci. Neslibuje úplnost: nepokryté regiony, nezveřejněné spoje a nespárované živé údaje mohou chybět. Poloha je časová interpolace podle jízdního řádu, nikoli skutečná GPS. U ověřeného průběhu GTFS shapes.txt se při přiblížení používá jeho křivka, zjednodušená s tolerancí 12 m. Kde křivka chybí nebo je neplatná, při detailním přiblížení nebo výběru autobusu se lze pokusit o odhad silničního průběhu; jestliže není dostupný, zachová se přímý odhad. Žádný autobus se nevyřazuje. Rychlost je orientační. Podklad: © OpenStreetMap contributors. Data: FlixMobility Tech GmbH, zveřejněné GTFS regionální zdroje; na příslušných podmínkách vydavatele.

Automatická aktualizace v GitHub Actions je nastavena na jednou týdně a při změně importéru; využívá kvótu GitHub Actions vlastníka repozitáře. Ruční aktualizace je dostupná přes workflow_dispatch.

## Datované doplnění z prodeje, 20. 12. 2026
- Samostatný pokus o GTFS Mexika, Kanady, Austrálie a Peru vrátil HTTP 403. Severamerický GTFS ale prokazatelně obsahuje zastávky Mexico City, Monterrey, Puebla, Saltillo a také Toronto, Montreal, Ottawa, Vancouver, Calgary a další. Není nutné duplikovat spoje z těchto zemí.
- `data-au.js`: osm datovaných záznamů pro 19.–20. 12. 2026 z Omio (Sydney, Canberra, Melbourne); `data-pe.js`: pět datovaných záznamů pro 19.–20. 12. 2026 z Busbud (Lima, Trujillo, Chimbote). Souřadnice pocházejí z odkazů na mapu na oficiálních stránkách FlixBus. Překrývající se úseky se stejnou dobou odjezdu/příjezdu nejsou přidány jako další samostatný autobus. U snapshotů může chybět část mezilehlých zastávek; nejsou opakovány po ověřeném dni. V detailu spoje je pouze název datového zdroje, bez nákupních odkazů. Nejde o potvrzené GPS, aktuální počet volných míst ani úplný rezervační import.

## Rozšíření 20. 12. 2026
Austrálie: 16 šablon spojů, 44 datovaných odjezdů, včetně pravidelné dvojice Adelaide–Melbourne do 3. 1. 2027 dle oznámeného jízdního řádu; sváteční dostupnost konkrétních odjezdů ověřte v prodeji. Peru: 10 datovaných odjezdů 19.–24. 12. 2026. Zdroj každého spoje je v detailu mapy. 

## Další rozšíření 20. 12. 2026
Austrálie: 379 plánovaných odjezdů v období 19. 12.–3. 1. (datované výpisy a publikovaná pravidelná frekvence); Peru: 82. Doplněny denní a noční spoje Sydney–Melbourne, Sydney–Canberra, Brisbane–Sydney a Cairns–Brisbane, zastávky Gold Coast a pravidelný odjezd Chimbote–Lima. Zdroje: AusBus, Omio, CheckMyBus, Busbud a oznámení dopravců. Úseky se shodnými časy sloučeny podle návaznosti, nikoli ID vozidla; neověřený sváteční provoz a mezizastávky mohou být nepřesné. Žádné nákupní ani rezervační odkazy v mapě.

## Geometrie tras
Importer načítá veřejné GTFS `shapes.txt` a přiřazuje průběh stejné linky a pořadí zastávek; odmítá geometrii mimo zastávky nebo v nesprávném pořadí. Křivky jsou načítány po malých blocích při přiblížení mapy. Při chybě geometrie se používá omezený silniční odhad nebo přímá interpolace. Nejde o navigaci ani živou GPS.

## Silniční odhad při přiblížení
Při výběru autobusu nebo přiblížení na úroveň 12 a vyšší má přednost publikovaná GTFS geometrie; pokud není dostupná, mapa může využít OSRM (FOSSGIS / OpenStreetMap), který vypočítá silniční průběh mezi veřejnými zastávkami. Tento odhad nemusí odpovídat skutečné trase autobusu. Dotazy jsou omezené na dva za detailní pohled a nejvýše 12 denně na zařízení, s rozestupem nejméně čtyř sekund; uložené trasy se používají opakovaně po dobu až 30 dnů. Neprobíhá hromadný celosvětový výpočet. Při výpadku, překročení limitu, neplatné křivce nebo nedostupné silniční trase se zachová přímý odhad. Detail autobusu rozlišuje zdroj odhadu. Provozovatel veřejného routeru dostává pouze souřadnice zastávek, nikoli uživatelovu aktuální polohu. Podmínky a informace: https://routing.openstreetmap.de/about.html.
