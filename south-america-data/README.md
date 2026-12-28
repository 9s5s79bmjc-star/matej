# South America transport maps

Public day- and date-specific timetable records. Geographic endpoints are approximate; vehicle dots interpolate clock times, not GPS. Confirm service with operator; no ticket purchase links on maps.

## Official sources
- Chile DTPM Santiago GTFS: https://www.dtpm.cl/index.php/gtfs-vigente
- Chile EFE: https://www.efe.cl/
- Brazil Vale day and holiday night trains: https://www.vale.com/pt/trem-de-passageiros/efvm (official page offers real-time location; not integrated)
- Brazil ANTT authorized national and international buses, December 2026: https://dados.antt.gov.br/dataset/a8729428-f382-430c-abe5-6e5f85aa9a03 (additional ingestion pending, not included in national coverage)
- Uruguay MTOP metropolitan GTFS plus interdepartmental and international schedules: https://catalogodatos.gub.uy/dataset/1d50ccf7-121d-48a7-951e-28a02858d24e (national CSV ingestion pending; selected corridors in this map are sourced from its published timetable via MiTerminal)
- Uruguay AFE: https://www.afe.com.uy/servicio-de-pasajeros.php
- Paraguay official Asunción bus terminal: https://eba.asuncion.gov.py/itinerarios/ (original snapshot preserved; moving dots only for departures with approximate trip durations)
- Chile–Peru Tacna–Arica train not drawn: government October 2026 report states suspended since December 2024. No unverified service simulated.

## Dated supplement, 28 December 2026
- Chile: 37 extra date-specific coach departures (Santiago–Osorno in both directions, Santiago–Valdivia and Santiago–Mendoza). Enbus and Terminal Directo public timetable listings; FlixBus is already covered by its GTFS layer.
- Brazil: 61 extra date-specific bus records (Curitiba, Florianópolis, São Paulo, Porto Alegre and Montevideo).
- Uruguay: 14 extra dated cross-border bus records (Brazil and Argentina).
- Paraguay: 19 extra dated bus records (Ciudad del Este / Encarnación to Asunción).
- Reservations are dated timetable evidence only; no booking controls, no GPS claims, and no fabricated delays. Some services may overlap independent datasets. The source refresh log reports ANTT refused connection and Metrofor HTTP 403; not claimed as imported.
