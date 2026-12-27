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

## Radar rules

- Live data comes from the Transitous MOTIS API (`src/lib/radar/api.ts`), called from the browser; no server proxy, no key, no paid backend. Trains without open data come from `src/lib/radar/commuter-data.ts`, a snapshot of the public timetable on the official TCDD website (commuter lines, metro M11, YHT and regional trains), built into trips by `commuter.ts`. Why: the user wants open or official public sources only and no backend.
- Regenerate the snapshot only with `scripts/gen-tcdd-web.py`, which opens the public TCDD page in a browser; never call the TCDD API at runtime or copy its site credential into code. Why: the API answers only the site's own pages.
- A line must come from exactly one source: Gaziray stays on Transitous and is excluded from the snapshot; snapshot YHT and regional trains show only while Transitous returns no `tr-tcdd` trip (`mainline` in `index.tsx`); `classify()` accepts no other commuter feed. Why: no duplicate dots.
- Never extend a feed's calendar or the snapshot window to cover a gap; show the gap in the Pokrytí dialog instead.
- The commuter snapshot has no end of validity, so it is used only within `COMMUTER_WINDOW_DAYS` of its date; regenerate it (and its date) rather than widening the window.
- One whole-country `map/trips` request per poll interval, one viewport `map/trips` request for city transit only from `CITY_MIN_ZOOM` up (snapped by `snapBox`, after the view settles), and one `trip` or `stoptimes` request per opened detail or board; all go through the sequential queue in `api.ts`; never poll faster, in parallel or per vehicle. Why: the source is volunteer-run and answers parallel requests with 429.
- Vehicles pass the whitelist in `classify()` (`src/lib/radar/core.ts`); never add a feed or mode without checking what it really contains (some city feeds label buses as rail). Metro, trams and city buses come only from Turkish `tr-` city feeds; ferries and non-`tr-` feeds stay out (a Russian feed lists flights as buses).
- Never render demo or fabricated services or times. Positions are timetable estimates and must be labelled as such, never as GPS; speed is shown only as a computed, labelled average.
- `src/lib/radar/tcdd-names.ts` is generated from the open TCDD GTFS (names, overnight and international flags); regenerate it from the feed instead of editing by hand, and update its feed date and validity.
- All dots and the selected route are drawn on one canvas in `RadarMap.tsx`; a tap picks the nearest dot within 18 px. Why: reliable taps on phones.
- All pure logic lives in `src/lib/radar/core.ts` with tests in `src/test/radar.test.ts`; times are computed and shown in Europe/Istanbul.
- Known gaps (TCDD timetable after its end date, Sunday commuter variations, Turistik Doğu Ekspresi stop times, most coach companies, sleeper cars) are listed in the Pokrytí dialog in `src/routes/index.tsx`; keep it in step with the data and never claim completeness.
- The main map carries no buttons, filters, search or counters: only the dots, a one-line estimate note with the Pokrytí link and short status notes; legend and counts live in the Pokrytí dialog. `?cas=` and `?pohled=lat,lon,zoom` stay as link-only parameters. Why: the user asked for a bare full-screen map.
