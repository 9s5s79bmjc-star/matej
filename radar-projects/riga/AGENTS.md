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

- Transit data is fetched only on the server (`src/lib/radar.server.ts`, called through `src/lib/radar.functions.ts`) and trimmed there: the upstream answers are several MB and the timetable source asks for an identifying User-Agent and light use, so keep the short server cache.
- The server cache in `radar.server.ts` holds finished values only (timetable 30 s, GPS 10 s), never a pending request. Why: a promise shared between requests hangs on the published runtime.
- A service reported by several feeds is drawn once (`dropCrossFeedDuplicates`), and trip ids use the service-day time (`24:06`, `27:00`) as the timetable source writes them.
- Sources: GTFS-Realtime vehicle positions from `rt.pieturas.lv`, timetable and predictions from the Transitous MOTIS API. Why: both are open and need no key; the official Rīgas satiksme hosts did not answer from the build environment.
- A vehicle is drawn only from a real GPS fix or from stop times the source gives (`src/lib/position.ts`); never add simulated vehicles, delays or times.
- The map is Leaflet with OpenStreetMap raster tiles, loaded client-only. Why: keyless, and it renders without WebGL so it can be checked in the sandbox browser.
