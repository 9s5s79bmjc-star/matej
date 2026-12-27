<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- The radar is client-only (lazy `RadarApp` behind `ClientOnly`); the only server code is `getFerryCalendar` (`src/lib/ferry.functions.ts`), which reads the ferry operator's public calendar feed; no keys or paid services. Why: Leaflet cannot load during SSR, and the browser cannot fetch the operator's feed cross-origin.
- Ferry sailings come only from the bundled snapshot merged with that feed (`mergeSailings` in `src/lib/ferry-ics.ts`); a month the operator has not published stays empty. Why: gaps must never be filled by extending a calendar.
- Bundled data in `src/data/` is static routes plus the operator-published Failaka ferry sailings; moving dots come only from `vehiclesAt()` (imported, date-valid GTFS) and `ferryVessels()` in `src/lib/ferry.ts` (published departure/arrival along the OSM ferry way), always flagged as estimates. Why: nothing invented may be shown as a timetable or position.
- The main map carries no controls, counters or panels; search, filters, sources and import open from the small text link in the bottom-left corner. Why: the user wants a bare full-screen map.
- `vehiclesAt()` moves a trip between stops only along its GTFS shape (`projectStops`/`pointAt`); a trip without a usable shape stays at the last stop served. Why: straight-line interpolation shows positions no source supports.
- All GTFS time logic lives in `src/lib/gtfs.ts` (pure, tested in `gtfs.test.ts`) and uses fixed Asia/Kuwait UTC+3. Why: one tested place for midnight, calendar and frequency rules.
- All Leaflet layers share one canvas renderer. Why: stacked canvases swallow taps on iPhone.
