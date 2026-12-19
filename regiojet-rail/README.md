# Vlaková data radaru RegioJet
Společná mapa `regiojet-radar.html` načítá samostatné vlakové a autobusové datové soubory. Vlakové body: modrá / fialová (ověřená nabídka lehátkových míst pro konkrétní den). Autobusové body: žlutá. Samostatný autobusový radar zůstává beze změny. Poloha podle jízdního řádu, nikoli GPS. Zpoždění pouze při ověřeném kladném údaji z tabule mladším 15 minut; jinak neznámé.

## Zdroje
- CZPTT převedené JrUtil: české dálkové a regionální vlaky RegioJet / RegioJet ÚK. https://data.jr.ggu.cz/
- ŽSR / iTranSys: slovenské a přeshraniční vlaky (včetně samostatných vlaků 1222/1223 Košice–Čop). https://www.zsr.sk/files/pre-cestujucich/cestovny-poriadok/gtfs/gtfs.zip
- Polish Trains GTFS: jízdní řády PKP Polskie Linie Kolejowe S.A. a Koleje Mazowieckie, konverze Mikołaj Kuranowski; https://mkuran.pl/gtfs/
- PID / ROPID: oficiální geometrie a spoje dopravce RegioJet – https://data.pid.cz/PID_GTFS.zip
- Oficiální veřejné rezervace a odjezdové/příjezdové tabule RegioJet: doplnění přeshraničních úseků, včetně Rakouska a Maďarska, i samostatné linky Vídeň–Budapešť. Pouze čtení, žádné nákupy ani rezervace.

## Kontrola 19. 12. 2026
122/122 oficiálních vlakových zastávek odpovědělo (plus 10 příjezdových tabulí). 111 jedinečných vlakových odjezdových záznamů vlastní značky; 110 přiřazeno, 1 chybějící přidán; 12 rozšířených tras, 233 aktualizací stanovišť. 212 dostupných dřívějších směrových rezervačních odpovědí prohledáno, 145 jedinečných datovaných vlakových skupin: 139 přiřazeno, 6 přidáno. Odstraněny překryvy národních jízdních řádů a jedna redundantní rezervační část již ověřeného vlaku. Dnešní stav: 363 vlakových jízd, 251 autobusových jízd. Všechny dnešní vlaky mají souřadnice koncových zastávek. 171 026 naplánovaných vlakových jízd ode dneška dál; zahraniční rezervační části jsou datované na skutečně ověřené dny, ne na předpokládanou celoroční opakovatelnost. Úplná pokrytí všech zemí a neveřejných změn není doloženo. Automatická denní aktualizace znovu načítá národní zdroje, rezervace a celý dostupný katalog vlakových zastávek.

## Dodatečná kontrola mezinárodních jízdních řádů
Oficiální veřejné WEB jízdní řády linek 260, 2600, 2701 a 11755 zpracovány s přesnými publikovanými daty služby a svátečními výjimkami. Celkem 37 zveřejněných vzorů jízd, 7 415 přiřazení, 2 977 prodloužených datovaných jízd a 820 dodatečných plánovaných jízd (z toho nové skutečně datované odjezdy Wien–Budapest a Praha–Warszawa). 363 vlaků dnes, 171 842 vlakových jízd ode dneška dál. Vídeň–Budapešť 358 datovaných jízd v každém směru po zahrnutí minulých dvou dnů, bez nepublikované extrapolace. Polské zveřejněné jízdní řády končí v březnu 2027; další dny se doplní až po publikaci.
