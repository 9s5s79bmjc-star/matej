# Milan and Lombardy radar

Standalone page: `milan-radar.html`. The radar opens directly onto a light map with no filters and no zoom buttons. Moving dots use fresh reported locations when a trip/date can be matched; otherwise explicitly estimated from valid service dates. Stops are clickable (zoom in to see more) and show the next departures, times and reported platform codes when supplied. Delay is unknown unless current GTFS-Realtime reports can be matched to the same static feed and trip. Simulated rail locations are never presented as GPS. No invented services, prices, platform numbers or delays. No passenger information is collected.

## Sources
* ATM, AMAT, Comune di Milano: https://dati.comune.milano.it/dataset/ds929-orari-del-trasporto-pubblico-locale-nel-comune-di-milano-in-formato-gtfs — CC BY 4.0
* Trenord / Malpensa Express: https://www.dati.lombardia.it/Mobilit-e-trasporti/Orario-Ferroviario-Regionale-Gtfs/3z4k-mxz9/about_data — CC BY 4.0
* Agenzia TPL Milan, Monza, Brianza, Lodi, Pavia: https://www.agenziatpl.it/open-data/gtfs — CC BY 4.0; AirPullman, Movibus, STAR, STAV, NET. The separate BusOne integration adds Autoguidovie and STAR Mobility where date-valid feeds are available.
* Varesine / Castano Turismo: public CTPI feed, https://www.transit.land/data/feeds/f-u0nh-autolineevaresine~trasportourbano~autolineevaresine~trasp
* Trenitalia national via BusOne, plus regional public GTFS from Toscana / Sardegna as fallback.
* Italo AV / ItaloBus: official NeTEx converted by Clément Desouche https://github.com/deryclem/italo-gtfs — CC BY 4.0, shape data from © OpenStreetMap contributors.
* FlixBus Italian/international feed via BusOne; official EU schedule https://gtfs.gis.flix.tech/gtfs_generic_eu.zip and existing repo cache as fallback. Realtime matched only against the corresponding source.
* Public dated search results for selected direct long-distance trains, international trains, Itabus, BlaBlaCar Bus, Marino Autolinee, Busitalia and airport coaches including Flibco; official Caronte published timetable, non-holiday dates only; exact source URL and service date per record in booking-snapshot.json. These are limited snapshots of the offers, not actual reservations or real-time availability. Intermediate stops unknown unless present in the source.
* Missing or unverified: complete live vehicle positions, all operators' delays, full booking-system feed, STIE/Forti, comprehensive MarinoBus, all private shuttles, ferry timetables and all nocturnal services. No protected booking systems accessed.

The daily workflow attempts separate official feeds and retains previous caches when a source fails; the browser never repeats expired service dates. Data manifest reports which downloads succeeded. Where a shape can't be matched, interpolation is between stops; the detail labels it accordingly. No flights. Geographic scope: 44.75–46.2 N, 8.35–10.7 E, including Milan, Bergamo, Como, Varese, Pavia, Lodi and Brescia surroundings.

## Expanded feeds, attribution and matching

* [BusOne](https://busone.app) and original providers: [catalog and terms](https://proxy.busone.app/). Declared personal, non-commercial project; all original licenses remain applicable. Static and trip updates for Trenitalia, Italo, Arriva Italia, ASF Autolinee, STAR Mobility, Autoguidovie, Brescia Trasporti, Piemonte TPL BIP, SETA Piacenza and FlixBus where available. Fresh measured GPS from Arriva, ASF, FlixBus and STAR Mobility; other observed positions explicitly labeled observed. Trenitalia/Italo vehicle-position feeds are simulated and are not used as GPS. Matching browser requests may fail or be blocked; missing/delayed updates never imply on-time running.
* Public French national datasets: [SNCF](https://transport.data.gouv.fr/datasets/horaires-des-trains-sncf), [Trenitalia France](https://transport.data.gouv.fr/datasets/reseau-national-trenitalia-france) (Licence Ouverte). SNCF schedule: official SNCF Voyageurs export. 
* BlaBlaCar Bus Europe GTFS derived database (`blabla.json.gz`) remains licensed [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), attribution BlaBlaCar Bus; source: French national access point, https://transport.data.gouv.fr/datasets/reseau-europeen-blablacar-bus. No passenger records.
* Swiss timetable: SKI/SBB CFF FFS, [2027 GTFS](https://data.opentransportdata.swiss/en/dataset/timetable-2027-gtfs2020); Swiss and cross-border services intersecting the radar area.
* Transitous processed public mirrors are optional for the named existing open-data operators. All sources are checked for real service dates before publishing. See manifest for actual successful/failed downloads; listing a configured feed does not assert availability.
