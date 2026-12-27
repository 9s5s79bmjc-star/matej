# Přenos radarů z Lovable

Zdrojový snapshot pěti projektů z 27. 12. 2026: Gdaňsk, Riga, Řecko, Turecko, Kuvajt. Obsahuje poslední opravy z Lovable, nejde o nasazené stránky.

## Stav

- Přeneseny textové zdroje, testy a zámky závislostí.
- Vynechány .lovable metadata, soubory prostředí a binární ikony (8 souborů). Ikony bude nutné doplnit nebo odstranit odkazy.
- Každá složka je samostatný TanStack Start projekt. Serverové funkce vyžadují běžící backend; GitHub Pages je samotné nespustí.
- Build konfigurace stále používá @lovable.dev/vite-tanstack-config; přenositelnost mimo Lovable zatím neověřena.
- Nový build ani testy po přenosu dosud neběžely. Historické testy z Lovable nejsou ověřením tohoto nasazení.

## Zbývající práce

Připravit samostatné sestavení a hosting serveru nebo odpovídající adaptér pro současnou infrastrukturu. Ověřit mobilní mapu a zdroje z nového hostingu. Zkontrolovat licence a požadavky provozovatelů API. Dokončit mobilní testy Turecka a Řecka. Doplnit pouze skutečně vydané jízdní řády pro 2027; nepřepisovat platnost odhadem. Kuvajtské autobusové tečky stále nemají doložené časy ani veřejnou GPS.
