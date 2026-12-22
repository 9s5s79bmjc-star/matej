# Milan and Lombardy radar

Standalone page: `milan-radar.html`. The radar opens directly onto a light map with no filters and no zoom buttons. Moving dots are explicitly estimated from valid service dates; they are not GPS. Stops are clickable (zoom in to see more) and show the next departures, times and reported platform codes when supplied. Delay is unknown unless a current FlixBus trip update matches the source trip and stop sequence. No invented services, prices, platform numbers or delays. No passenger information is collected.

## Sources
* ATM, AMAT, Comune di Milano: https://dati.comune.milano.it/dataset/ds929-orari-del-trasporto-pubblico-locale-nel-comune-di-milano-in-formato-gtfs — CC BY 4.0
* Trenord / Malpensa Express: https://www.dati.lombardia.it/Mobilit-e-trasporti/Orario-Ferroviario-Regionale-Gtfs/3z4k-mxz9/about_data — CC BY 4.0
* Agenzia TPL Milan, Monza, Brianza, Lodi, Pavia: https://www.agenziatpl.it/open-data/gtfs — CC BY 4.0; AirPullman, Movibus, STAR, STAV, NET. Autoguidovie, STIE, Forti and others not available according to catalog.
* Varesine / Castano Turismo: public CTPI feed, https://www.transit.land/data/feeds/f-u0nh-autolineevaresine~trasportourbano~autolineevaresine~trasp
* Trenitalia regional public GTFS from Toscana / Sardegna — date-validated, not national coverage guaranteed.
* Italo AV / ItaloBus: official NeTEx converted by Clément Desouche https://github.com/deryclem/italo-gtfs — CC BY 4.0, shape data from © OpenStreetMap contributors.
* FlixBus public EU schedule https://gtfs.gis.flix.tech/gtfs_generic_eu.zip and existing repo cache; FlixBus EU trip updates where available.
* Public dated search results for selected direct long-distance trains, international trains, Itabus, BlaBlaCar Bus and airport coaches; official Caronte published timetable, non-holiday dates only; exact source URL and service date per record in booking-snapshot.json. These are limited snapshots of the offers, not actual reservations or real-time availability. Intermediate stops unknown unless present in the source.
* Missing or unverified: comprehensive live vehicle positions, all operators' delays, full booking-system feed, comprehensive Autoguidovie/STIE/Forti, MarinoBus, all private shuttles, ferry timetables, and all high-speed/nocturnal services. No protected booking systems accessed.

The daily workflow attempts separate official feeds and retains previous caches when a source fails; the browser never repeats expired service dates. Data manifest reports which downloads succeeded. Where a shape can't be matched, interpolation is between stops; the detail labels it accordingly. No flights. Geographic scope: 44.75–46.2 N, 8.35–10.7 E, including Milan, Bergamo, Como, Varese, Pavia, Lodi and Brescia surroundings.
