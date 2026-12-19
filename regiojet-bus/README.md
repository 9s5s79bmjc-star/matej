# Radar autobusů RegioJet

Samostatná mapa pouze autobusů RegioJet / Student Agency. Žádné vlaky ani partnerské autobusy. Žluté body se pohybují podle datovaného jízdního řádu, přepočítávaného každé 2 sekundy. Klepnutí na bod otevře zastávky, plánované časy, dostupná stanoviště a odhad rychlosti. Noční spoje jsou označeny podle skutečných plánovaných časů; zvláštní lůžkové vybavení není bez potvrzení tvrzeno.

## Spuštění
Otevřete `index.html` a `data.js` ve stejné složce v moderním prohlížeči nebo na statickém hostingu. GitHub zobrazuje soubor jako zdrojový kód, dokud není zapnutý GitHub Pages nebo jiný hosting.

## Zdroje a aktualizace
- [JrUtil / CIS JŘ](https://data.jr.ggu.cz/) – české celostátní autobusové jízdní řády včetně mezinárodních linek.
- [Transiq – RegioJet](https://transiq.xhyrom.dev/view/) – doplňkový slovenský autobusový jízdní řád.
- [RegioJet Affiliate API](https://regiojet.com/about-us/affiliate/api) – oficiální přímé autobusové rezervace a seznam zastávek; dotazy pouze pro čtení, žádné nákupy ani rezervace. Pokrývá vybrané domácí a mezinárodní směry včetně letišť. Data jsou kontrolována podle skutečného dopravce, data jízdy, času a polohy zastávky. Nejednoznačné překryvy se nepřidávají a shodné spoje se slučují.
- `python3 regiojet/update.py` automaticky stáhne zdroje, vybere pouze autobusy a sestaví datovaný jízdní řád od dvou dnů před aktuálním dnem do 365 dnů po aktuálním dni, pouze v rozsahu publikovaných dat služby. Pokud hlavní zdroj selže, ponechá původní data. Validace `python3 regiojet/validate_data.py` odmítá vlaky, neplatné souřadnice a duplicitní záznamy.

## Omezení
Mapa neobsahuje skutečnou GPS polohu ani potvrzené živé zpoždění. Pohyb a rychlost jsou odhady podle času a vzdálenosti; mimo publikovanou geometrii se interpoluje mezi zastávkami. Některá zahraniční nebo sezónní spojení mohou chybět, jestliže nejsou dostupná v jízdních řádech či prodeji. Úplné pokrytí všech provozovaných autobusů není doloženo.

Kontrola 19. 12. 2026: 154 prověřených rezervačních směrů, žádná chyba dotazu, 325 datovaných skupin úseků (324 přiřazeno, jeden nejednoznačný vynechán), 9 jízd prodlouženo, 1 mezilehlá zastávka doplněna, 359 stanovišť doplněno, 1 413 duplicit mezi zdroji odstraněno. Pro dnešek 251 plánovaných autobusových jízd; v celém okně 93 162 datovaných záznamů a 0 vlaků.

## Pohyb po silnicích
Cache odhadnutých tras ze silničního modelu OSRM (mapová data OpenStreetMap, ODbL) se používá pouze při přesné shodě pořadí zastávek a souřadnic. Není to skutečná trasa ani živá GPS autobusu. U zbývajících spojů zůstává interpolace mezi zastávkami. Denní aktualizace načítá uloženou cache a nevolá směrovací službu; na požádání lze cache rozšířit pomocí `road_shapes.py` s omezením nejvýše jednoho požadavku za sekundu.

## Kontrola všech dostupných autobusových zastávek (19. 12. 2026)
Všech 142 autobusových zastávek z oficiálního katalogu (včetně kombinovaných vlak/bus zastávek) zkontrolováno veřejnými odjezdovými tabulemi. Všech 142 odpovědělo. Všech 179 jedinečných záznamů označených vlastní autobusovou třídou RegioJet FUN_RELAX se podařilo přiřadit; 3 časy opraveny a 185 stanovišť aktualizováno. Denní aktualizace znovu prověřuje celý katalog autobusových zastávek.
Nová zimní linka č. 000206 Praha–Brno–Bratislava–Vídeň–Katschberg–Obervellach–Flattach–Winklern–Heiligenblut je v aktuálním CIS JŘ od 2. 1. 2027, opačný směr od 3. 1. 2027 (40 jízd v každém směru). Chorvatské letní linky jsou zahrnuty, až budou mít potvrzená data pro novou sezónu. Nejsou přidáváni partnersky prodávaní dopravci ani neprovozované sezónní spoje.

## Kontrola oficiálních linkových jízdních řádů (19. 12. 2026)
Katalog všech 142 autobusových zastávek odpověděl. Prověřeno 22 autobusových linek, 24 kalendářů a 322 vzorů jízd z veřejného jízdního řádu přímo od RegioJetu. Porovnáno 21 506 datovaných shod, dvě jízdy doplněny o chybějící koncové zastávky. Doplněno 90 svátečních jízd Bratislava–Vídeň potvrzených přímou rezervací (24.–26. 12. 2026, 1. a 6. 1. 2027); tři nepotvrzené odchylky se nepřidaly a 77 nejednoznačných překryvů se neduplikovalo. Zůstává 251 dnešních jízd, od dneška 92 705 datovaných záznamů, včetně budoucích svátečních spojů. Denní aktualizace znovu načítá oficiální linkové kalendáře ze seznamu hlavních uzlů a porovnává je s veřejným CIS JŘ a rezervacemi. U přeshraniční linky 209 se zachovávají existující úseky místo nepodloženého slučování nebo prodlužování.

## Další kontrola mezinárodních spojů (19. 12. 2026)
Prověřeno dalších 50 přímých mezinárodních rezervačních směrů, především z Plzně a zpět. Bez chyb dotazů; všech 79 jedinečných autobusových úseků bylo v datované mapě nalezeno a osm chybějících stanovišť se doplnilo. Denní aktualizace znovu ověřuje tyto mezilehlé směry bez vytváření duplicitních teček.

Opraveno zobrazení linky 209 Krakov–Katovice–Ostrava–Olomouc–Brno–Vídeň včetně letišť: 364 národních úseků se podle úplného oficiálního linkového kalendáře spojilo do 186 datovaných jízd, včetně svátečních zkrácených variant. Všechny koncové zastávky každé nahrazené jízdy a časy existujících cestujících zastávek byly ověřeny; neověřené úseky se zachovávají. Silniční odhad OSRM nyní obsahuje všech šest variant této linky. Dnes 249 datovaných jízd namísto 251 úseků, dalších 92 529 datovaných jízd včetně dneška v publikovaném budoucím okně. Počet je nižší proto, že přestáváme počítat tutéž fyzickou jízdu dvakrát, nikoli kvůli zrušení spojů.

## Úplná kontrola katalogu přímých přeshraničních směrů (19. 12. 2026)
Oficiální vlastní autobusové jízdní řády uvádějí 264 přímých přeshraničních dvojic měst. Všechny byly ověřeny v dostupném rezervačním katalogu: 80 základních směrů, 50 doplňkových v předchozí kontrole a dalších 134 nyní. V posledních 134 dotazech nebyla žádná chyba; všech 236 jedinečných přímo rezervovatelných úseků bylo přiřazeno ke stávajícím jízdám a doplnilo se 31 stanovišť. Další nepotvrzené spoje se nepřidávaly. Denní kontrola nyní dynamicky vybírá přeshraniční mezilehlé směry z aktuálního oficiálního katalogu; 184 ověřených doplňkových směrů slouží jako záloha při výpadku metadat. Kroměříž byla přidána do denního seznamu uzlů: test z uloženého katalogu potvrzuje 24 z 24 kalendářů; každý týden se opakuje kontrola všech dostupných autobusových zastávek.

Silniční geometrie byla doplněna u všech 249 dnešních jízd, které nyní mají silniční nebo jinou publikovanou mapovou trasu. Jde o časový odhad pohybu, nikoliv skutečnou GPS polohu vozidla. U některých budoucích jízd může nadále zůstat odhad mezi zastávkami.
Závěrečná kontrola geometrie: 93 073 z 93 074 datovaných autobusových jízd má přiřazenou silniční či původní publikovanou geometrii; jediná budoucí varianta Londýn–Praha nadále používá odhad mezi zastávkami, protože směrovací služba ji nepotvrdila. Všech 249 dnešních jízd bylo ověřeno s geometrií. Test pohybu teček na samostatné a společné mapě prošel.

## Oprava chybné polohy v oceánu (19. 12. 2026)
Ve třech původních GTFS geometriích byly neplatné souřadnice (-1, -1), které se používaly u 5 903 datovaných autobusových jízd (Bratislava–Vídeň, Praha–Budapešť). Všechny čtyři směrové varianty byly nahrazeny silničním odhadem OSRM, bez ztráty spojů. Generátor i validátor kontrolují souřadnice, vzestupné vzdálenosti a shodu geometrie se zastávkami. Samostatná i společná mapa odmítají neplatnou geometrii a v takovém případě použijí odhad mezi platnými zastávkami; žádná tečka se nesmí zobrazit na neplatné pozici. Při testu 19. 12. v 14:57 SEČ bylo všech 42 právě jedoucích autobusů v Evropě; všech 249 denních jízd bylo prověřeno v dvouminutových krocích.

## Závěrečná kontrola vnitrostátních rezervací (19. 12. 2026)
Prověřeno zbývajících 206 vnitrostátních dvojic měst, bez chyby dotazu: 189 jedinečných přímo rezervovatelných úseků bylo přiřazeno ke stávajícím jízdám, dalších 19 stanovišť doplněno. Celkem bylo prověřeno všech 518 přímých dvojic měst z oficiálního katalogu (264 přeshraničních a 254 vnitrostátních). Ověření katalogu není tvrzením, že se na všech dvojicích samostatně prodávají vlastní autobusy; některé jsou pouze mezilehlými částmi mezinárodní trasy. Denní kontrola čte celé vydané jízdní řády a všechny přeshraniční směry; vnitrostátní doplňkové rezervační směry se kontrolují v sedmidenním cyklu, aby se zbytečně nezatěžovala veřejná služba, a datovaná doložená stanoviště se zachovávají.
Časy britských zastávek linky 000010 jsou v CIS a veřejném linkovém jízdním řádu publikované v britském místním čase. Přímé rezervace potvrzují časový rozdíl vůči Praze; 213 datovaných jízd bylo normalizováno na časovou osu Europe/Prague a odstraněny tři duplicitní zastávky Londýn. Díky tomu byl nalezen i silniční průběh poslední varianty bez geometrie. Všech 93 074 datovaných jízd (249 dnešních) má nyní mapový podklad. Poloha zůstává časovým odhadem, nikoli skutečnou GPS.

## Závěrečná kontrola národních jízdních řádů a aktuálních odjezdů
Všech 94 575 původních datovaných autobusových záznamů z ČR a SR bylo zkontrolováno: 92 798 má vlastní identifikátor zachovaný v mapě, 1 777 je pokryto časově a geograficky shodnými sloučenými jízdami, žádný není bez pokrytí. Nový audit se opakuje při každém generování; při ztrátě národního zdroje nebo nepokrytém záznamu se aktualizace zastaví a zůstávají předchozí ověřená data. Dalších 37 odjezdových tabulí odpovědělo, 108 vlastních odjezdů bylo přiřazeno a 11 stanovišť opraveno. Dnešní počet 249 autobusů a celkových 93 074 datovaných jízd zůstává stejný. Pro sezonu Chorvatsko 2027 nebyly v ověřovaných termínech potvrzené vlastní přímé autobusy.
