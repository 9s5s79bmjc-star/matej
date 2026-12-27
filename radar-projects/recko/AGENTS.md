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

## Radar architecture
- The radar runs in the browser; the only server code is `src/lib/radar/live.functions.ts` + `live.server.ts`, thin read-only proxies for public no-key sources the browser cannot read (no CORS) and for the live KTEL Kerkyras GTFS. No secrets, storage or paid services. Why: the owner allowed a server part only for legitimate public APIs.
- Real positions are opt-in per source in `gps.ts` and set `Vehicle.gps`; they apply only in live mode and only to reports younger than 5 minutes. Why: an estimate must never be shown as GPS.
- Never extend a feed's calendar or validity; show the gap instead. Why: owner rule.
- Each data source is one module in `src/lib/radar/` that returns `Vehicle[]` for a given instant plus a `Detail`; the UI never talks to a source directly. Why: sources differ in quality and must be swappable.
- All calendar and clock maths go through `src/lib/radar/time.ts` (Europe/Athens), never the browser's local time. Why: service days and multi-day trips break otherwise.
- Transitous requests are sequential and cached per 10-minute bucket in `transitous.ts`, in two tiers: a small country tier always, and the large tier with city transit only once the map is zoomed in; do not add parallel or per-vehicle polling. Why: it is a free community service and the large tier costs several MB.
- Static timetables are converted once into `public/data/` or a `src/lib/radar/*.ts` table with source URL, fetch date and validity in a comment. Why: no invented times, and expiry must be visible.
- Vehicles are drawn on one canvas over the Leaflet map with a nearest-dot hit test; no per-vehicle DOM markers. Why: performance on phones.
