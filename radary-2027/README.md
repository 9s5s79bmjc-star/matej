# Nový samostatný radar 2027

Původní aplikace zůstávají beze změny. Nová čistě statická mapa načítá dostupné jízdní řády přes veřejné Transitous API z prohlížeče. Polohy jsou odhady po trase, ne GPS. Parametr oblast: gdansk, riga, recko, turecko, kuvajt. Parametr cas: datum a čas ISO 8601 s časovým pásmem, např. 2027-01-05T12:00:00+01:00 (plus v URL zakódovat jako %2B).

Žádné chybějící lednové kalendáře se neprodlužují. První kontrola lednových dotazů ze serverového testovacího prostředí vrátila HTTP 403. Plné ověření dat v prohlížeči a mobilního ovládání zbývá. Mapa nevytváří spoje, které zdroj nevrátí. Neobsahuje GPS zdroje, lokální importy TCDD ani trajekt Kuvajtu z původních aplikací. Nejde o funkčně úplnou náhradu těchto aplikací.

Zdroj: https://transitous.org/ ; mapa © OpenStreetMap contributors. Zdrojový kód nové stránky je poskytován pod licencí MIT; toto se nevztahuje na data externích poskytovatelů a jejich vlastní licence.
