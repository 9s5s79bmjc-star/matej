# Radar autobusů RegioJet

Samostatná mapa pouze autobusů RegioJet / Student Agency. Žádné vlaky ani partnerské autobusy. Žluté body se pohybují podle datovaného jízdního řádu, přepočítávaného každé 2 sekundy. Klepnutí na bod otevře zastávky, plánované časy, dostupná stanoviště a odhad rychlosti. Noční spoje jsou označeny podle skutečných plánovaných časů; zvláštní lůžkové vybavení není bez potvrzení tvrzeno.

## Spuštění
Otevřete `index.html` a `data.js` ve stejné složce v moderním prohlížeči nebo na statickém hostingu. GitHub zobrazuje soubor jako zdrojový kód, dokud není zapnutý GitHub Pages nebo jiný hosting.

## Zdroje a aktualizace
- [JrUtil / CIS JŘ](https://data.jr.ggu.cz/) – české celostátní autobusové jízdní řády včetně mezinárodních linek.
- [Transiq – RegioJet](https://transiq.xhyrom.dev/view/) – doplňkový slovenský autobusový jízdní řád.
- [RegioJet Affiliate API](https://regiojet.com/about-us/affiliate/api) – oficiální přímé autobusové rezervace a seznam zastávek; dotazy pouze pro čtení, žádné nákupy ani rezervace. Pokrývá vybrané domácí a mezinárodní směry včetně letišť. Data jsou kontrolována podle skutečného dopravce, data jízdy, času a polohy zastávky. Nejednoznačné překryvy se nepřidávají a shodné spoje se slučují.
- `python3 regiojet/update.py` automaticky stáhne zdroje, vybere pouze autobusy a sestaví datovaný jízdní řád od dvou dnů před aktuálním dnem do šesti dnů po aktuálním dni. Pokud hlavní zdroj selže, ponechá původní data. Validace `python3 regiojet/validate_data.py` odmítá vlaky, neplatné souřadnice a duplicitní záznamy.

## Omezení
Mapa neobsahuje skutečnou GPS polohu ani potvrzené živé zpoždění. Pohyb a rychlost jsou odhady podle času a vzdálenosti; mimo publikovanou geometrii se interpoluje mezi zastávkami. Některá zahraniční nebo sezónní spojení mohou chybět, jestliže nejsou dostupná v jízdních řádech či prodeji. Úplné pokrytí všech provozovaných autobusů není doloženo.

Kontrola 19. 12. 2026: 128 prověřených směrů, žádná chyba dotazu, 325 potvrzených datovaných rezervačních autobusů (324 přiřazeno, jeden nejednoznačný vynechán), 9 jízd prodlouženo, 1 mezilehlá zastávka doplněna, 359 stanovišť doplněno, 28 duplicit odstraněno. Pro dnešek 251 plánovaných autobusových jízd; v devítidenním okně 2 170 datovaných záznamů a 0 vlaků.

## Pohyb po silnicích
Cache odhadnutých tras ze silničního modelu OSRM (mapová data OpenStreetMap, ODbL) se používá pouze při přesné shodě pořadí zastávek a souřadnic. Není to skutečná trasa ani živá GPS autobusu. U zbývajících spojů zůstává interpolace mezi zastávkami. Denní aktualizace načítá uloženou cache a nevolá směrovací službu; na požádání lze cache rozšířit pomocí `road_shapes.py` s omezením nejvýše jednoho požadavku za sekundu.

## Kontrola všech dostupných terminálů (19. 12. 2026)
Doplňková kontrola 154 přímých rezervačních směrů, včetně dosud nepokrytých směrů, neodhalila další potvrzený autobus mimo GTFS. Všech 32 kontrolovaných oficiálních odjezdových tabulí odpovědělo. Všech 176 jedinečných záznamů označených vlastní autobusovou třídou RegioJet FUN_RELAX se podařilo přiřadit k existujícímu spoji; 3 časy byly opraveny a 184 stanovišť aktualizováno. Zahrnuty jsou i reklamované přímé sezónní linky, pokud mají v aktuálním okně skutečně potvrzený spoj. Nejsou přidáváni partnersky prodávaní dopravci ani neprovozované sezónní spoje.
