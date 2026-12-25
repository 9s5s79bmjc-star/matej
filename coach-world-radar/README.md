# Three-carrier coach radar
Ported from Lovable public timetable snapshots (2026-12-25), static GitHub Pages implementation. No Lovable credits or services required. 
- ODbL 1.0: FlixMobility Tech GmbH and OpenStreetMap; OGL v3: UK Department for Transport. See data/meta.json for complete source attribution and validity. CIS JŘ via JrUtil, station coordinates from public FlixBus GTFS / OpenStreetMap.
- The map is schedule-only. No GPS, prices, verified seat availability or true delays; unknown geometry displays only the last planned stop, not straight-line guesses.
- Weekly GitHub Actions refresh uses the public data downloads. It reuses cached road geometries as permitted and retains previous dated snapshots if downloads or validation fail. New unknown road pairs remain stationary. Scheduled runs may be delayed or disabled by GitHub. 
- Manual: python -m pip install numpy; python coach-world-radar/scripts/refresh.py.
- The night query (?night=1) combines verified overnight coach estimates with explicit night trains from Transitous, subject to API availability. The full former night-radar server and all its additional coverage have not been ported.
