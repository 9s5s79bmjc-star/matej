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

- Transit data is fetched only server-side in `src/lib/radar.server.ts` (ZTM Gdańsk open data + Transitous MOTIS API, both keyless) and exposed through `src/lib/radar.functions.ts`; the browser never calls upstream feeds directly. Why: one cached, de-duplicated request stream and a polite User-Agent towards free public APIs.
- Vehicle positions are either real GPS or interpolated along the documented shape between real stop times (`src/lib/geo.ts`); never add synthetic vehicles, dead-reckoning or guessed values, and label every computed value in the UI. Why: the app's core promise is truthful data.
- What may appear on the map is decided by the pure rules in `src/lib/radar-rules.ts` (GPS freshness thresholds, which feeds/segments are kept, no position without a route shape), covered by `src/test/radar-rules.test.ts`. Why: truthfulness rules stay in one tested place shared by server and map.
- The map is Leaflet with OpenStreetMap raster tiles and DOM markers. Why: keyless, and tappable in headless mobile browser checks.
