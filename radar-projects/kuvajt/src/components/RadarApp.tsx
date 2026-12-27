import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import RadarMap, { type MapFocus, type MapLine, type MapPoint } from "./RadarMap";
import { inKuwait } from "@/lib/geo";
import { fmtTime, kuwaitNow, parseGtfsZip, stopBoard, vehiclesAt, type Feed, type Vehicle } from "@/lib/gtfs";
import { clearFeed, loadFeed, saveFeed } from "@/lib/feed-store";
import {
  MISSING_COVERAGE,
  NETWORK_FETCHED,
  SOURCES,
  citybusWithoutRouteData,
  kptcWithoutRouteData,
  routeToken,
  staticRoutes,
  staticStops,
  stopId,
  type StaticRoute,
} from "@/lib/network";
import { useServerFn } from "@tanstack/react-start";
import { FERRY, FERRY_KM, FERRY_SHAPE, FERRY_VALID, applyLiveSailings, ferryBoard, ferryVessels, sailingKey, sailings } from "@/lib/ferry";
import { getFerryCalendar } from "@/lib/ferry.functions";

const FILTERS = [
  ["citybus", "Potvrzené dopravcem (CityBus, KPTC)", "--route-main"],
  ["unconfirmed", "Nepotvrzený provoz", "--route-unconfirmed"],
  ["main", "Městské linky", "--route-main"],
  ["express", "Expresní (X-Press)", "--route-express"],
  ["airport", "Letištní", "--route-airport"],
  ["gtfs", "Importovaný jízdní řád", "--route-gtfs"],
  ["intl", "Mezinárodní spoje", "--route-intl"],
  ["ferry", "Trajekty", "--route-ferry"],
] as const;
type FilterKey = (typeof FILTERS)[number][0] | "inside";
type Filters = Record<FilterKey, boolean>;

const CATEGORY_CS = { main: "městská linka", express: "expresní linka", airport: "letištní linka" } as const;
const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (sec: number) => `${pad(Math.floor(sec / 3600))}:${pad(Math.floor((sec % 3600) / 60))}`;
const csDay = (d: string) => `${Number(d.slice(8, 10))}. ${Number(d.slice(5, 7))}.`;
const FERRY_PTS = FERRY_SHAPE.pts;
const FERRY_BOOKING = "u dopravce (WhatsApp, tel. 22098910), So–Čt 07:30–15:30";
const FERRY_STATE = csDay(FERRY.updated) + FERRY.updated.slice(10);
const csDate = (d: string) => (d ? d.split("-").reverse().map(Number).join(". ") : "—");

function Time({ sec }: { sec: number }) {
  const t = fmtTime(sec);
  return (
    <span className="font-mono tabular-nums">
      {t.text}
      {t.plus > 0 && <sup className="text-muted-foreground"> +{t.plus}</sup>}
    </span>
  );
}

function LineBadge({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="line-badge" style={{ background: color.startsWith("--") ? `var(${color})` : color }}>
      {children}
    </span>
  );
}

export default function RadarApp() {
  const [filters, setFilters] = useState<Filters>({
    citybus: true, unconfirmed: true, main: true, express: true, airport: true,
    gtfs: true, intl: true, ferry: true, inside: true,
  });
  const [panel, setPanel] = useState<"filters" | "sources" | "search" | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [feed, setFeed] = useState<Feed | null>(null);
  const [importState, setImportState] = useState<{ busy: boolean; error: string }>({ busy: false, error: "" });
  const [now, setNow] = useState(() => Date.now());
  const [mode, setMode] = useState<"dep" | "arr">("dep");
  const [boardDate, setBoardDate] = useState(() => kuwaitNow(Date.now()).date);
  const [boardTime, setBoardTime] = useState(() => hhmm(kuwaitNow(Date.now()).sec));
  const fileRef = useRef<HTMLInputElement>(null);
  const nonce = useRef(0);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Ferry sailings refresh from the operator's public calendar; the bundled snapshot stays when it cannot be read.
  const fetchFerry = useServerFn(getFerryCalendar);
  const [ferryLive, setFerryLive] = useState<{ at: number; n: number } | "error" | null>(null);
  useEffect(() => {
    let off = false;
    const run = () =>
      fetchFerry()
        .then((r) => {
          if (off) return;
          if (!r.ok) return setFerryLive("error");
          applyLiveSailings(r.sailings, kuwaitNow(r.at));
          setFerryLive({ at: r.at, n: r.sailings.length });
        })
        .catch(() => !off && setFerryLive("error"));
    void run();
    const t = setInterval(run, 30 * 60 * 1000);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [fetchFerry]);
  const ferryRefresh =
    ferryLive === null
      ? "načítám kalendář dopravce…"
      : ferryLive === "error"
        ? "kalendář dopravce teď nelze načíst – platí uložený stav"
        : `kalendář dopravce načten ${csDay(kuwaitNow(ferryLive.at).date)} ${hhmm(kuwaitNow(ferryLive.at).sec)} · ${ferryLive.n ? `${ferryLive.n} zveřejněných plaveb do ${csDate(FERRY_VALID.to)}` : "žádná další plavba zveřejněna"}`;

  useEffect(() => {
    loadFeed()
      .then((f) => f && setFeed(parseGtfsZip(f.bytes, f.name, f.importedAt)))
      .catch(() => undefined);
  }, []);

  const clock = kuwaitNow(now);

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    setImportState({ busy: true, error: "" });
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const importedAt = Date.now();
      const parsed = parseGtfsZip(bytes, file.name, importedAt);
      if (!parsed.trips.length) throw new Error("GTFS neobsahuje žádné spoje s časy a polohami zastávek.");
      setFeed(parsed);
      await saveFeed({ name: file.name, importedAt, bytes }).catch(() => undefined);
      setImportState({ busy: false, error: "" });
    } catch (e) {
      setImportState({ busy: false, error: e instanceof Error ? e.message : "Import se nezdařil." });
    }
  };

  // ----- imported GTFS, derived once per feed -----
  const g = useMemo(() => {
    if (!feed) return null;
    const stopInside = feed.stops.map((s) => inKuwait(s.lat, s.lon));
    const pattern: number[][] = feed.routes.map(() => []);
    const shapeOf: number[] = feed.routes.map(() => -1);
    const intl = feed.routes.map(() => false);
    for (const t of feed.trips) {
      if (t.st.length > (pattern[t.route]?.length ?? 0)) {
        pattern[t.route] = t.st.map((x) => x.s);
        shapeOf[t.route] = t.sd ? t.shape : -1;
      }
      if (!intl[t.route] && t.st.some((x) => stopInside[x.s] === false)) intl[t.route] = true;
    }
    const kind = feed.routes.map((r, i): "ferry" | "intl" | "gtfs" =>
      r.type === 4 || r.type === 1000 || r.type === 1200 ? "ferry" : intl[i] ? "intl" : "gtfs",
    );
    const color = feed.routes.map((r, i) => r.color || `--route-${kind[i] ?? "gtfs"}`);
    return { stopInside, pattern, shapeOf, kind, color };
  }, [feed]);

  const expired = !!feed && !!feed.validTo && clock.date > feed.validTo;
  const notYet = !!feed && !!feed.validFrom && clock.date < feed.validFrom;

  // ----- map layers -----
  const visibleRoutes = useMemo(
    () => staticRoutes.filter((r) => (r.operator ? filters.citybus : filters.unconfirmed) && filters[r.category]),
    [filters],
  );

  const { lines, stops } = useMemo(() => {
    const lines: MapLine[] = visibleRoutes.map((r) => ({
      id: `r:${r.id}`,
      color: routeToken(r),
      dashed: !r.operator,
      pts: r.stops.flatMap((s) => (s.lat !== null && s.lon !== null ? [[s.lat, s.lon] as [number, number]] : [])),
    }));
    const shown = new Set(visibleRoutes.map((r) => r.id));
    const stops: MapPoint[] = staticStops
      .filter((s) => s.routes.some((id) => shown.has(id)) && (!filters.inside || inKuwait(s.lat, s.lon)))
      .map((s) => ({ id: s.id, lat: s.lat, lon: s.lon, color: "--stop" }));
    if (filters.ferry) {
      lines.push({ id: "fr:0", color: "--route-ferry", dashed: false, pts: FERRY_PTS });
      FERRY.stops.forEach((x, i) => stops.push({ id: `fs:${i}`, lat: x.lat, lon: x.lon, color: "--route-ferry" }));
    }
    if (feed && g) {
      const used = new Set<number>();
      feed.routes.forEach((_, i) => {
        if (!filters[g.kind[i] ?? "gtfs"]) return;
        const pts = (g.pattern[i] ?? []).flatMap((s) => {
          const st = feed.stops[s];
          if (!st || (filters.inside && !g.stopInside[s])) return [];
          used.add(s);
          return [[st.lat, st.lon] as [number, number]];
        });
        // Draw the feed's own route shape when it has one; otherwise only link the stops.
        const shape = feed.shapes[g.shapeOf[i] ?? -1];
        const line = shape ? shape.pts.filter((p) => !filters.inside || inKuwait(p[0], p[1])) : pts;
        if (line.length > 1) lines.push({ id: `gr:${i}`, color: g.color[i] ?? "--route-gtfs", dashed: !shape, pts: line });
      });
      used.forEach((s) => {
        const st = feed.stops[s];
        if (st) stops.push({ id: `gs:${s}`, lat: st.lat, lon: st.lon, color: "--route-gtfs" });
      });
    }
    return { lines, stops };
  }, [visibleRoutes, filters, feed, g]);

  const live: Vehicle[] = useMemo(() => {
    if (!feed || !g) return [];
    return vehiclesAt(feed, clock.date, clock.sec).filter((v) => {
      const route = feed.trips[v.trip]?.route ?? -1;
      return filters[g.kind[route] ?? "gtfs"] && (!filters.inside || inKuwait(v.lat, v.lon));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed, g, filters, clock.date, clock.sec]);

  const vessels = useMemo(
    () => (filters.ferry ? ferryVessels(clock.date, clock.sec) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filters.ferry, clock.date, clock.sec],
  );

  const vehicles: MapPoint[] = useMemo(
    () => [
      ...live.map((v) => ({
        id: `v:${v.key}`,
        lat: v.lat,
        lon: v.lon,
        color: g?.color[feed?.trips[v.trip]?.route ?? -1] ?? "--route-gtfs",
        est: true,
      })),
      ...vessels.map((v) => ({ id: `fv:${v.key}`, lat: v.lat, lon: v.lon, color: "--route-ferry", est: true })),
    ],
    [live, vessels, g, feed],
  );

  // ----- selection -----
  const pick = useCallback(
    (id: string, zoom = false) => {
      setSelected(id);
      setPanel(null);
      if (id.startsWith("s:") || id.startsWith("gs:") || id.startsWith("fs:")) {
        const k = kuwaitNow(Date.now());
        setBoardDate(k.date);
        setBoardTime(hhmm(k.sec));
      }
      if (!zoom) return;
      let pts: [number, number][] = [];
      if (id.startsWith("r:")) {
        const r = staticRoutes.find((x) => `r:${x.id}` === id);
        pts = (r?.stops ?? []).flatMap((s) => (s.lat !== null && s.lon !== null ? [[s.lat, s.lon] as [number, number]] : []));
      } else if (id.startsWith("fr:")) pts = FERRY_PTS;
      else if (id.startsWith("fs:")) {
        const x = FERRY.stops[Number(id.slice(3))];
        if (x) pts = [[x.lat, x.lon]];
      } else if (id.startsWith("s:")) {
        const s = staticStops.find((x) => x.id === id);
        if (s) pts = [[s.lat, s.lon]];
      } else if (id.startsWith("gs:") && feed) {
        const s = feed.stops[Number(id.slice(3))];
        if (s) pts = [[s.lat, s.lon]];
      } else if (id.startsWith("gr:") && feed && g) {
        pts = (g.pattern[Number(id.slice(3))] ?? []).flatMap((i) => {
          const s = feed.stops[i];
          return s ? [[s.lat, s.lon] as [number, number]] : [];
        });
      }
      if (pts.length) setFocus({ pts, nonce: ++nonce.current });
    },
    [feed, g],
  );

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const out: { id: string; badge: string; color: string; title: string; sub: string }[] = [];
    for (const r of staticRoutes) {
      if (r.ref.toLowerCase().startsWith(q) || `${r.from} ${r.to}`.toLowerCase().includes(q))
        out.push({ id: `r:${r.id}`, badge: r.ref, color: routeToken(r), title: `${r.from} → ${r.to}`, sub: r.operator ?? "provoz nepotvrzen" });
    }
    for (const s of staticStops) {
      if (s.name.toLowerCase().includes(q))
        out.push({ id: s.id, badge: "Z", color: "--stop", title: s.name, sub: `zastávka · ${s.routes.length} linek` });
    }
    if (`trajekt ferry failaka ${FERRY.operator}`.toLowerCase().includes(q))
      out.push({ id: "fr:0", badge: "⛴", color: "--route-ferry", title: "Ras Al Ard ↔ Failaka", sub: `trajekt · ${FERRY.operator}` });
    FERRY.stops.forEach((x, i) => {
      if (x.name.toLowerCase().includes(q)) out.push({ id: `fs:${i}`, badge: "P", color: "--route-ferry", title: x.name, sub: "přístaviště trajektu" });
    });
    if (feed && g) {
      feed.routes.forEach((r, i) => {
        if (`${r.short} ${r.long}`.toLowerCase().includes(q))
          out.push({ id: `gr:${i}`, badge: r.short || "•", color: g.color[i] ?? "--route-gtfs", title: r.long || r.short, sub: `${r.agency} · import GTFS` });
      });
      feed.stops.forEach((s, i) => {
        if (out.length < 80 && s.name.toLowerCase().includes(q))
          out.push({ id: `gs:${i}`, badge: "Z", color: "--route-gtfs", title: s.name, sub: "zastávka · import GTFS" });
      });
    }
    return out.slice(0, 60);
  }, [query, feed, g]);

  const boardControls = (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <div className="seg">
        <button type="button" data-on={mode === "dep"} onClick={() => setMode("dep")}>Odjezdy</button>
        <button type="button" data-on={mode === "arr"} onClick={() => setMode("arr")}>Příjezdy</button>
      </div>
      <input className="field" type="date" aria-label="Datum" value={boardDate} onChange={(e) => e.target.value && setBoardDate(e.target.value)} />
      <input className="field" type="time" aria-label="Čas" value={boardTime} onChange={(e) => e.target.value && setBoardTime(e.target.value)} />
    </div>
  );

  // ----- detail sheet -----
  let detail: ReactNode = null;
  if (selected === "fr:0") {
    const next = sailings.filter((x) => x.date >= clock.date);
    detail = (
      <>
        <h2 className="sheet-title"><LineBadge color="--route-ferry">⛴</LineBadge> Ras Al Ard ↔ Failaka</h2>
        <dl className="facts">
          <div><dt>Dopravce</dt><dd>{FERRY.operator}</dd></div>
          <div><dt>Linka</dt><dd>trajekt na ostrov Failaka</dd></div>
          <div><dt>Číslo spoje</dt><dd>dopravce neuvádí</dd></div>
          <div><dt>Jízdní řád</dt><dd>{csDate(FERRY_VALID.from)} – {csDate(FERRY_VALID.to)} · stav k {FERRY_STATE}</dd></div>
          <div><dt>Obnova</dt><dd>{ferryRefresh}</dd></div>
        </dl>
        <p className="notice mt-2">
          Časy zveřejnil dopravce; mění se podle počasí a přílivu a pozdější změny zde nejsou. Poloha lodi (GPS) ani zpoždění nejsou
          zveřejněny – během plavby se tečka posouvá jen jako odhad mezi zveřejněným odjezdem a příjezdem po trase z OpenStreetMap.
        </p>
        <ol className="stops">
          {FERRY.stops.map((x, i) => (
            <li key={i}><button type="button" onClick={() => pick(`fs:${i}`, true)}>{x.name}</button></li>
          ))}
        </ol>
        <ul className="rows">
          {next.map((x, i) => (
            <li key={i}>
              <button type="button" className="row" onClick={() => pick(`fv:${sailingKey(x)}`)}>
                <span className="meta w-12">{csDay(x.date)}</span>
                <span><Time sec={x.dep} /> – <Time sec={x.arr} /></span>
                <span className="min-w-0 flex-1 truncate">{FERRY.stops[x.from]?.name} → {FERRY.stops[x.to]?.name}</span>
                {x.cancelled && <span className="error">zrušeno</span>}
              </button>
            </li>
          ))}
          {!next.length && <li className="meta py-2">Dopravce zatím nezveřejnil žádné další plavby.</li>}
        </ul>
      </>
    );
  } else if (selected?.startsWith("fs:")) {
    const si = selected === "fs:1" ? 1 : 0;
    const [h = "0", m = "0"] = boardTime.split(":");
    const rows = ferryBoard(si, boardDate, Number(h) * 3600 + Number(m) * 60, mode);
    detail = (
      <>
        <h2 className="sheet-title">{FERRY.stops[si]?.name}</h2>
        <p className="meta">Přístaviště trajektu · dle jízdního řádu dopravce {FERRY.operator} · stav k {FERRY_STATE}</p>
        {boardControls}
        <ul className="rows">
          {rows.map((x, i) => (
            <li key={i}>
              <button type="button" className="row" onClick={() => pick(`fv:${sailingKey(x)}`)}>
                <span className="meta w-12">{csDay(x.date)}</span>
                <Time sec={mode === "dep" ? x.dep : x.arr} />
                <LineBadge color="--route-ferry">⛴</LineBadge>
                <span className="min-w-0 flex-1 truncate">
                  {mode === "dep" ? `směr ${FERRY.stops[x.to]?.name} (příj. ${fmtTime(x.arr).text})` : `z ${FERRY.stops[x.from]?.name} (odj. ${fmtTime(x.dep).text})`}
                </span>
                {x.cancelled && <span className="error">zrušeno</span>}
              </button>
            </li>
          ))}
          {!rows.length && (
            <li className="meta py-2">Po zvoleném čase dopravce do {csDate(FERRY_VALID.to)} žádnou plavbu nezveřejnil.</li>
          )}
        </ul>
        <p className="meta mt-2">Časy se mění podle počasí; zpoždění ani poloha lodi nejsou dostupné.</p>
      </>
    );
  } else if (selected?.startsWith("fv:")) {
    const x = sailings.find((s) => `fv:${sailingKey(s)}` === selected);
    const v = vessels.find((s) => `fv:${s.key}` === selected);
    if (x) {
      const done = clock.date > x.date || (clock.date === x.date && clock.sec > x.arr);
      detail = (
        <>
          <h2 className="sheet-title"><LineBadge color="--route-ferry">⛴</LineBadge> {FERRY.stops[x.from]?.name} → {FERRY.stops[x.to]?.name}</h2>
          <dl className="facts">
            <div><dt>Dopravce</dt><dd>{FERRY.operator}</dd></div>
            <div><dt>Linka</dt><dd>trajekt Ras Al Ard ↔ Failaka</dd></div>
            <div><dt>Číslo spoje</dt><dd>dopravce neuvádí</dd></div>
            <div><dt>Den provozu</dt><dd>{csDate(x.date)}</dd></div>
            <div><dt>Stav dle dopravce</dt><dd>{x.cancelled ? "zrušeno" : "podle jízdního řádu"}</dd></div>
            <div><dt>Zpoždění</dt><dd>nezveřejněno</dd></div>
            {v && <div><dt>Poloha</dt><dd>odhad dle JŘ po trase z OpenStreetMap (ne GPS)</dd></div>}
            {v && <div><dt>Rychlost</dt><dd>≈ {Math.round(v.speedKmh)} km/h (odhad: {FERRY_KM.toFixed(1)} km za dobu plavby)</dd></div>}
            <div><dt>Nástupiště</dt><dd>dopravce neuvádí</dd></div>
            <div><dt>Zdroj</dt><dd>{FERRY.operator} · stav k {FERRY_STATE} · ověřeno {csDate(FERRY.checked)}</dd></div>
            <div><dt>Obnova</dt><dd>{ferryRefresh}</dd></div>
            <div><dt>Rezervace</dt><dd>{FERRY_BOOKING}; volná místa aplikace nezná</dd></div>
          </dl>
          <p className="notice mt-2">
            {x.cancelled
              ? "Dopravce tuto plavbu zrušil."
              : v
                ? "Loď je podle jízdního řádu na cestě. Tečka je odhad mezi zveřejněným odjezdem a příjezdem, ne skutečná poloha lodi."
                : done
                  ? "Plavba podle jízdního řádu skončila."
                  : "Plavba podle jízdního řádu ještě nezačala."}{" "}
            Časy se mění podle počasí a přílivu; změny po datu stavu aplikace nezná.
          </p>
          <ol className="stops">
            <li>
              <button type="button" onClick={() => pick(`fs:${x.from}`, true)}>
                <Time sec={x.dep} /><span className="ml-2">{FERRY.stops[x.from]?.name}</span><span className="meta ml-2">odjezd</span>
              </button>
            </li>
            <li data-next={!!v}>
              <button type="button" onClick={() => pick(`fs:${x.to}`, true)}>
                <Time sec={x.arr} /><span className="ml-2">{FERRY.stops[x.to]?.name}</span><span className="meta ml-2">příjezd</span>
              </button>
            </li>
          </ol>
        </>
      );
    }
  } else if (selected?.startsWith("r:")) {
    const r = staticRoutes.find((x) => `r:${x.id}` === selected);
    if (r) detail = <StaticRouteDetail r={r} onStop={(n) => pick(stopId(n), true)} />;
  } else if (selected?.startsWith("s:")) {
    const s = staticStops.find((x) => x.id === selected);
    if (s) {
      const rows = s.routes
        .map((id) => staticRoutes.find((r) => r.id === id))
        .filter((r): r is StaticRoute => !!r)
        .filter((r) => (mode === "dep" ? r.stops[r.stops.length - 1]?.name !== s.name : r.stops[0]?.name !== s.name));
      detail = (
        <>
          <h2 className="sheet-title">{s.name}</h2>
          <p className="meta">Zastávka · časy v pásmu Asia/Kuwait</p>
          {boardControls}
          <p className="notice mt-2">
            Časy {mode === "dep" ? "odjezdů" : "příjezdů"} nejsou zveřejněny žádným dopravcem. Níže jsou jen linky, které zde podle zdroje staví
            (trasy jsou známy v jednom směru).
          </p>
          <ul className="rows">
            {rows.map((r) => (
              <li key={r.id}>
                <button type="button" className="row" onClick={() => pick(`r:${r.id}`, true)}>
                  <span className="font-mono text-muted-foreground">--:--</span>
                  <LineBadge color={routeToken(r)}>{r.ref}</LineBadge>
                  <span className="min-w-0 flex-1 truncate">{mode === "dep" ? `směr ${r.to}` : `ze směru ${r.from}`}</span>
                  <span className="meta">{r.operator ?? "nepotvrzeno"}</span>
                </button>
              </li>
            ))}
            {!rows.length && <li className="meta py-2">Žádná linka.</li>}
          </ul>
        </>
      );
    }
  } else if (selected?.startsWith("gs:") && feed && g) {
    const si = Number(selected.slice(3));
    const s = feed.stops[si];
    if (s) {
      const [h = "0", m = "0"] = boardTime.split(":");
      const rows = stopBoard(feed, si, boardDate, Number(h) * 3600 + Number(m) * 60, mode);
      detail = (
        <>
          <h2 className="sheet-title">{s.name}</h2>
          <p className="meta">
            Zastávka · import GTFS · dle jízdního řádu{s.platform ? ` · nástupiště ${s.platform}` : ""}
          </p>
          {boardControls}
          <ul className="rows">
            {rows.map((row, i) => {
              const trip = feed.trips[row.trip];
              const route = feed.routes[trip?.route ?? -1];
              return (
                <li key={i}>
                  <button type="button" className="row" onClick={() => pick(`v:${row.trip}|${row.serviceDate}|${row.offset}`)}>
                    <Time sec={row.time} />
                    <LineBadge color={g.color[trip?.route ?? -1] ?? "--route-gtfs"}>{route?.short || "•"}</LineBadge>
                    <span className="min-w-0 flex-1 truncate">{mode === "dep" ? "směr " : "z "}{row.place}</span>
                    <span className="meta">{route?.agency}</span>
                  </button>
                </li>
              );
            })}
            {!rows.length && <li className="meta py-2">V následujících 24 hodinách zde podle jízdního řádu nic {mode === "dep" ? "neodjíždí" : "nepřijíždí"}.</li>}
          </ul>
        </>
      );
    }
  } else if (selected?.startsWith("gr:") && feed && g) {
    const ri = Number(selected.slice(3));
    const r = feed.routes[ri];
    if (r) {
      detail = (
        <>
          <h2 className="sheet-title"><LineBadge color={g.color[ri] ?? "--route-gtfs"}>{r.short || "•"}</LineBadge> {r.long}</h2>
          <p className="meta">Dopravce: {r.agency || "neuveden"} · import GTFS</p>
          <p className="notice mt-2">Pro časy klepněte na jedoucí spoj (tečku) nebo na zastávku.</p>
          <ol className="stops">
            {(g.pattern[ri] ?? []).map((s, i) => (
              <li key={i}><button type="button" onClick={() => pick(`gs:${s}`, true)}>{feed.stops[s]?.name}</button></li>
            ))}
          </ol>
        </>
      );
    }
  } else if (selected?.startsWith("v:") && feed && g) {
    const [ti = "", serviceDate = "", off = "0"] = selected.slice(2).split("|");
    const trip = feed.trips[Number(ti)];
    const route = feed.routes[trip?.route ?? -1];
    const v = live.find((x) => `v:${x.key}` === selected);
    if (trip && route) {
      const offset = Number(off);
      detail = (
        <>
          <h2 className="sheet-title">
            <LineBadge color={g.color[trip.route] ?? "--route-gtfs"}>{route.short || "•"}</LineBadge>{" "}
            {trip.headsign || feed.stops[trip.st[trip.st.length - 1]?.s ?? -1]?.name}
          </h2>
          <dl className="facts">
            <div><dt>Dopravce</dt><dd>{route.agency || "neuveden"}</dd></div>
            <div><dt>Linka</dt><dd>{route.short || route.long}</dd></div>
            <div><dt>Číslo spoje</dt><dd>{trip.number || trip.id}</dd></div>
            <div><dt>Den provozu</dt><dd>{csDate(serviceDate)}</dd></div>
            {v && <div><dt>Poloha</dt><dd>{v.shaped ? "odhad dle JŘ po tvaru trasy (ne GPS)" : v.between ? "poslední zastávka dle JŘ (ne GPS)" : "v zastávce dle JŘ (ne GPS)"}</dd></div>}
            {v && v.speedKmh !== null && <div><dt>Rychlost</dt><dd>≈ {Math.round(v.speedKmh)} km/h (odhad)</dd></div>}
            <div><dt>Zdroj</dt><dd>{feed.publisher || feed.name} · import {new Date(feed.importedAt).toLocaleDateString("cs-CZ", { timeZone: "Asia/Kuwait" })}</dd></div>
          </dl>
          <p className="notice mt-2">
            {!v
              ? "Spoj právě nejede."
              : v.shaped
                ? "Poloha je odhad podle platného jízdního řádu a tvaru trasy, ne skutečná poloha vozidla."
                : "Jízdní řád neobsahuje tvar trasy, proto se poloha mezi zastávkami neodhaduje – tečka čeká na poslední zastávce podle jízdního řádu."}{" "}
            Zpoždění a skutečné polohy nejsou z žádného zdroje dostupné.
          </p>
          <ol className="stops">
            {trip.st.map((x, i) => {
              const s = feed.stops[x.s];
              return (
                <li key={i} data-next={v?.nextStop === i}>
                  <button type="button" onClick={() => pick(`gs:${x.s}`, true)}>
                    <Time sec={x.a + offset} />
                    {x.d !== x.a && <> – <Time sec={x.d + offset} /></>}
                    <span className="ml-2">{s?.name}</span>
                    {s?.platform && <span className="meta ml-2">nást. {s.platform}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      );
    }
  }

  const toggle = (k: FilterKey) => setFilters((f) => ({ ...f, [k]: !f[k] }));
  const counts: Record<string, number> = {
    citybus: staticRoutes.filter((r) => r.operator).length,
    unconfirmed: staticRoutes.filter((r) => !r.operator).length,
    main: staticRoutes.filter((r) => r.category === "main").length,
    express: staticRoutes.filter((r) => r.category === "express").length,
    airport: staticRoutes.filter((r) => r.category === "airport").length,
    gtfs: g?.kind.filter((k) => k === "gtfs").length ?? 0,
    intl: g?.kind.filter((k) => k === "intl").length ?? 0,
    ferry: 1 + (g?.kind.filter((k) => k === "ferry").length ?? 0),
  };

  return (
    <div className="radar-root">
      <RadarMap lines={lines} stops={stops} vehicles={vehicles} selectedId={selected} focus={focus} onSelect={pick} />

      {!panel && !detail && (
        <button type="button" className="menu-link" onClick={() => setPanel("search")}>Radar Kuvajt · nabídka a zdroje</button>
      )}

      {panel && (
        <section className="panel" aria-label="Nabídka">
          <button type="button" className="close" aria-label="Zavřít" onClick={() => setPanel(null)}>×</button>
          <p className="meta">
            Radar Kuvajt · <span className="font-mono tabular-nums">{hhmm(clock.sec)}</span> Asia/Kuwait · {csDate(clock.date)}
          </p>
          <div className="seg my-2">
            <button type="button" data-on={panel === "search"} onClick={() => setPanel("search")}>Hledat</button>
            <button type="button" data-on={panel === "filters"} onClick={() => setPanel("filters")}>Filtry</button>
            <button type="button" data-on={panel === "sources"} onClick={() => setPanel("sources")}>Zdroje</button>
          </div>
          {panel === "search" && (
            <>
              <input className="field w-full" autoFocus type="search" placeholder="Linka nebo zastávka…" value={query} onChange={(e) => setQuery(e.target.value)} />
              <ul className="rows">
                {results.map((r) => (
                  <li key={r.id}>
                    <button type="button" className="row" onClick={() => pick(r.id, true)}>
                      <LineBadge color={r.color}>{r.badge}</LineBadge>
                      <span className="min-w-0 flex-1 truncate">{r.title}</span>
                      <span className="meta">{r.sub}</span>
                    </button>
                  </li>
                ))}
                {query.trim() && !results.length && <li className="meta py-2">Nic nenalezeno.</li>}
              </ul>
            </>
          )}
          {panel === "filters" && (
            <>
              <div className="chips">
                {FILTERS.map(([k, label, color]) => (
                  <button key={k} type="button" className="chip" data-on={filters[k]} aria-pressed={filters[k]} onClick={() => toggle(k)}>
                    <i style={{ background: `var(${color})` }} />
                    {label} <b>{counts[k]}</b>
                  </button>
                ))}
              </div>
              <button type="button" className="chip mt-2" data-on={filters.inside} aria-pressed={filters.inside} onClick={() => toggle("inside")}>
                <i style={{ background: "var(--boundary)" }} />
                Jen území Kuvajtu (hranice dle OpenStreetMap)
              </button>
              <button type="button" className="chip mt-2 ml-2" onClick={() => { setPanel(null); setFocus({ pts: [], nonce: ++nonce.current }); }}>
                Zobrazit celý stát
              </button>
              <p className="meta mt-2">
                <b>Polohy:</b> tečka s přerušovaným okrajem = odhad podle jízdního řádu; tečka s plným okrajem = skutečná poloha (GPS) – tu
                zatím žádný zdroj neposkytuje.{" "}
                Trajekt na Failaku má tečku jen během plavby – odhad mezi odjezdem a příjezdem zveřejněným dopravcem po trase z OpenStreetMap. Mezinárodní spoje (autobusy i vlaky) jsou bez ověřeného jízdního řádu nebo importu GTFS prázdné; celou trasu až do cílové země ukáže vypnutí „Jen území Kuvajtu“.
                Tečkované šedé trasy = provoz v roce 2026 se nepodařilo potvrdit. Čáry spojují zastávky přímo, nejsou to přesné trasy po silnicích.
              </p>
            </>
          )}
          {panel === "sources" && (
            <>
              <h2 className="sheet-title">Stav zdrojů</h2>
              <p className="status" data-live={vehicles.length > 0}>
                {vehicles.length
                  ? `Právě na cestě: ${vehicles.length} · vše odhad dle JŘ, ne GPS`
                  : "Právě nejede žádný spoj s doloženým jízdním řádem"}
                {feed && (expired || notYet) ? ` · import ${expired ? "už neplatí" : "ještě neplatí"}` : ""}
                {` · ${visibleRoutes.length} tras autobusů bez JŘ`}
              </p>
              <p className="meta mt-1">Data tras stažena {csDate(NETWORK_FETCHED)} · aplikace nepoužívá žádné API klíče ani placené služby.</p>
              <p className="meta mt-1">Trajekt: {ferryRefresh}.</p>
              <ul className="sources">
                {SOURCES.map((s) => (
                  <li key={s.name}>
                    <div className="flex items-center gap-2">
                      <span className="dot" data-state={s.state} />
                      <a href={s.url} target="_blank" rel="noreferrer" className="font-semibold underline-offset-2 hover:underline">{s.name}</a>
                      <span className="meta ml-auto">{s.checked}</span>
                    </div>
                    <p>{s.text}</p>
                    <p className="meta">Licence: {s.license}</p>
                  </li>
                ))}
              </ul>

              <h3 className="sub">Jízdní řád (GTFS)</h3>
              {feed ? (
                <div className="notice">
                  <b>{feed.name}</b> · {feed.publisher || "vydavatel neuveden"}{feed.version ? ` · verze ${feed.version}` : ""}
                  <br />Platnost: {csDate(feed.validFrom)} – {csDate(feed.validTo)}{expired ? " · PROŠLÝ" : notYet ? " · ještě neplatí" : " · platný"}
                  <br />{feed.routes.length} linek · {feed.trips.length} spojů · {feed.stops.length} zastávek
                  <br />Importováno {new Date(feed.importedAt).toLocaleString("cs-CZ", { timeZone: "Asia/Kuwait" })} (Asia/Kuwait)
                  {feed.timezone && feed.timezone !== "Asia/Kuwait" && <><br />Pozor: feed uvádí pásmo {feed.timezone}; časy se počítají v Asia/Kuwait.</>}
                </div>
              ) : (
                <p className="notice">Žádný platný jízdní řád není k dispozici, proto mapa ukazuje jen statické trasy bez pohyblivých teček. Máte-li oficiální GTFS (ZIP), můžete jej nahrát – zůstane jen ve vašem zařízení.</p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden" onChange={(e) => { void onImport(e.target.files?.[0]); e.target.value = ""; }} />
                <button type="button" className="btn" disabled={importState.busy} onClick={() => fileRef.current?.click()}>
                  {importState.busy ? "Načítám…" : feed ? "Nahradit GTFS" : "Importovat GTFS"}
                </button>
                {feed && (
                  <button type="button" className="btn-ghost" onClick={() => { setFeed(null); setSelected(null); void clearFeed().catch(() => undefined); }}>
                    Odebrat import
                  </button>
                )}
              </div>
              {importState.error && <p className="error mt-2" role="alert">{importState.error}</p>}

              <h3 className="sub">Chybějící pokrytí</h3>
              <ul className="list-disc pl-5">
                {MISSING_COVERAGE.map((m) => <li key={m}>{m}</li>)}
                {citybusWithoutRouteData.length > 0 && (
                  <li>Linky CityBus bez známé trasy: {citybusWithoutRouteData.join(", ")}.</li>
                )}
                {kptcWithoutRouteData.length > 0 && (
                  <li>Linky z mapy KPTC bez známé trasy: {kptcWithoutRouteData.join(", ")}.</li>
                )}
              </ul>
            </>
          )}
        </section>
      )}

      {detail && !panel && (
        <section className="sheet" aria-label="Detail">
          <button type="button" className="close" aria-label="Zavřít" onClick={() => setSelected(null)}>×</button>
          {detail}
        </section>
      )}
    </div>
  );
}

function StaticRouteDetail({ r, onStop }: { r: StaticRoute; onStop: (name: string) => void }) {
  return (
    <>
      <h2 className="sheet-title">
        <LineBadge color={routeToken(r)}>{r.ref}</LineBadge> {r.from} → {r.to}
      </h2>
      <dl className="facts">
        <div><dt>Dopravce</dt><dd>{r.operator ? `${r.operator} (${r.basis})` : "nepotvrzen"}</dd></div>
        <div><dt>Linka</dt><dd>{r.ref} · {CATEGORY_CS[r.category]}</dd></div>
        <div><dt>Číslo spoje</dt><dd>není – jízdní řád nezveřejněn</dd></div>
        {r.hours && <div><dt>Provozní doba</dt><dd>{r.hours} (dle webu letiště)</dd></div>}
        <div><dt>Ověřeno zdrojem</dt><dd>{r.checked ?? "datum neuvedeno"}</dd></div>
      </dl>
      <p className="notice mt-2">
        {r.operator
          ? r.hours
            ? "Statická trasa. Doložena je jen provozní doba; interval, časy odjezdů ani doba jízdy zveřejněny nejsou, proto se nezobrazují žádné tečky (ani modelové)."
            : "Statická trasa. Dopravce nezveřejňuje jízdní řád ani polohy vozidel, proto se nezobrazují žádné časy ani pohyblivé tečky."
          : "Provoz této linky v roce 2026 se nepodařilo potvrdit – zastávky pocházejí ze starších dat. Časy ani polohy nejsou k dispozici."}
      </p>
      <ol className="stops">
        {r.stops.map((s, i) => (
          <li key={i}>
            {s.lat !== null ? (
              <button type="button" onClick={() => onStop(s.name)}>
                <span className="font-mono text-muted-foreground">--:--</span><span className="ml-2">{s.name}</span>
              </button>
            ) : (
              <span><span className="font-mono text-muted-foreground">--:--</span><span className="ml-2">{s.name}</span> <span className="meta">(bez polohy)</span></span>
            )}
          </li>
        ))}
      </ol>
      <p className="meta mt-2">Zdroj trasy: GulfCommute · zastávky v jednom směru.</p>
    </>
  );
}
