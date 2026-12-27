import "leaflet/dist/leaflet.css";

import type { Map as LeafletMap } from "leaflet";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { dropStaticDuplicates } from "@/lib/radar/dedupe";
import { applyTrainGps, oasaDetail, oasaVehicles, parseLines, type OasaBus, type OasaRoute, type TrainPos } from "@/lib/radar/gps";
import { kerkyraBoard, kerkyraDetail, kerkyraVehicles, loadKerkyra, type KerkData } from "@/lib/radar/kerkyra";
import { getKerkyraFeed, getOasaLocations, getOasaRoutes, getOasaStops, getTrainPositions } from "@/lib/radar/live.functions";
import { loadMakedonia, makedoniaBoard, makedoniaDetail, makedoniaVehicles, type MakData } from "@/lib/radar/makedonia";
import { fmtDate, fmtTime, parseInputValue, toInputValue, TZ } from "@/lib/radar/time";
import { bucketAge, bucketOf, loadBucket, transitousBoard, transitousDetail, transitousVehicles } from "@/lib/radar/transitous";
import { KIND_LABEL, type BoardRow, type Detail, type Kind, type StopRow, type Vehicle } from "@/lib/radar/types";

import { CoverageDialog } from "./CoverageDialog";

export interface RadarSearch {
  t?: string;
  q?: string;
  typy?: string;
  /** Linky OASA, pro které se čtou skutečné polohy (čárkami oddělené). */
  oasa?: string;
}

interface Props {
  search: RadarSearch;
  setSearch: (patch: Partial<Record<"t" | "q" | "typy" | "oasa", string | null>>) => void;
}

export interface KindMeta {
  kind: Kind;
  code: string;
  label: string;
  cssVar: string;
  text: string;
  chipOn: string;
  /** Poloměr tečky v pixelech; MHD je menší, aby ve městě nezakryla zbytek. */
  r: number;
}
export const KINDS: KindMeta[] = [
  { kind: "train", code: "v", label: "🚆 Vlaky", cssVar: "--train", text: "text-train", chipOn: "bg-train text-white border-train", r: 6.5 },
  { kind: "suburban", code: "p", label: "🚈 Příměstské vlaky", cssVar: "--suburban", text: "text-suburban", chipOn: "bg-suburban text-white border-suburban", r: 5.5 },
  { kind: "bus", code: "b", label: "🚌 Autobusy", cssVar: "--bus", text: "text-bus", chipOn: "bg-bus text-white border-bus", r: 6 },
  { kind: "ferry", code: "l", label: "⛴️ Trajekty a lodě", cssVar: "--ferry", text: "text-ferry", chipOn: "bg-ferry text-white border-ferry", r: 6.5 },
  { kind: "metro", code: "m", label: "🚇 Metro", cssVar: "--metro", text: "text-metro", chipOn: "bg-metro text-white border-metro", r: 4.5 },
  { kind: "tram", code: "t", label: "🚊 Tramvaje", cssVar: "--tram", text: "text-tram", chipOn: "bg-tram text-white border-tram", r: 4.5 },
  { kind: "citybus", code: "a", label: "🚍 Městské autobusy", cssVar: "--citybus", text: "text-citybus", chipOn: "bg-citybus text-white border-citybus", r: 4 },
];
const ZERO: Record<Kind, number> = { train: 0, suburban: 0, bus: 0, citybus: 0, metro: 0, tram: 0, ferry: 0 };
/** Od tohoto přiblížení se stahuje i metro, tramvaje, MHD a autobusy Hellenic Train (několik MB za 10 minut). */
const FULL_ZOOM = 8;
const HIT_RADIUS = 18;
/** Výřez Attiky: polohy vozů OASA se čtou jen při přiblížení na Athény. */
const ATTICA: [[number, number], [number, number]] = [
  [37.6, 23.3],
  [38.4, 24.2],
];
const ATHENS_ZOOM = 9;
/** Zdroj vlaků zveřejňuje řád jen několik dní dopředu. */
const TRAIN_HORIZON_MS = 4 * 24 * 3600_000;

interface Dot {
  id: string;
  kind: Kind;
  gps: boolean;
  x: number;
  y: number;
}

type LoadState = "loading" | "ok" | "error";

export function RadarApp({ search, setSearch }: Props) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const dotsRef = useRef<Dot[]>([]);
  const visibleRef = useRef<Vehicle[]>([]);
  const selectedRef = useRef<string | null>(null);
  const colorsRef = useRef<Record<Kind, string>>({
    train: "#1d4ed8",
    suburban: "#c026d3",
    bus: "#ea580c",
    citybus: "#8a6a3a",
    metro: "#dc2626",
    tram: "#15803d",
    ferry: "#0891b2",
  });
  const fullRef = useRef(false);
  const kerkRef = useRef<KerkData | null>(null);
  const makRef = useRef<MakData | null>(null);
  const allRef = useRef<Vehicle[]>([]);
  const attemptRef = useRef(new Map<number, number>());
  const nowRef = useRef(0);
  const gpsRef = useRef(new Map<string, TrainPos>());
  const oasaRef = useRef<{ routes: OasaRoute[]; buses: OasaBus[] }>({ routes: [], buses: [] });
  const fetchTrains = useServerFn(getTrainPositions);
  const fetchOasaRoutes = useServerFn(getOasaRoutes);
  const fetchOasaLocations = useServerFn(getOasaLocations);
  const fetchOasaStops = useServerFn(getOasaStops);
  const fetchKerkyra = useServerFn(getKerkyraFeed);
  const radiusRef = useRef<Record<Kind, number>>(
    Object.fromEntries(KINDS.map((k) => [k.kind, k.r])) as Record<Kind, number>,
  );

  const [now, setNow] = useState<number | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [transitous, setTransitous] = useState<LoadState>("loading");
  const [kerkyra, setKerkyra] = useState<LoadState>("loading");
  const [makedonia, setMakedonia] = useState<LoadState>("ok");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lastSeen, setLastSeen] = useState<Vehicle | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailState, setDetailState] = useState<LoadState>("ok");
  const [wantFull, setWantFull] = useState(false);
  const [fullState, setFullState] = useState<LoadState>("ok");
  const [board, setBoard] = useState<{ stop: string; state: LoadState; rows: BoardRow[] } | null>(null);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [wantAthens, setWantAthens] = useState(false);
  const [trainGps, setTrainGps] = useState<LoadState>("ok");
  const [oasaState, setOasaState] = useState<LoadState>("ok");
  const [kerkMeta, setKerkMeta] = useState<{ feedEnd: string; live: boolean } | null>(null);
  const oasaLines = useMemo(() => parseLines(search.oasa), [search.oasa]);
  const oasaKey = oasaLines.join(",");

  const enabled = useMemo(() => {
    const codes = search.typy === undefined ? KINDS.map((k) => k.code) : search.typy.split(",");
    return new Set(KINDS.filter((k) => codes.includes(k.code)).map((k) => k.kind));
  }, [search.typy]);
  const query = (search.q ?? "").trim().toLowerCase();

  // Hodiny radaru: živě, nebo od zvoleného řeckého data a času dál plynule.
  useEffect(() => {
    const anchor = Date.now();
    const base = search.t ? parseInputValue(search.t) : null;
    const tick = () => {
      const t = base !== null ? base + (Date.now() - anchor) : Date.now();
      const bucket = bucketOf(t);
      const age = bucketAge(bucket);
      const stale = base === null && age !== null && age > 120_000 && document.visibilityState === "visible";
      const lastTry = attemptRef.current.get(bucket) ?? 0;
      if ((age === null || stale) && Date.now() - lastTry > 30_000) {
        attemptRef.current.set(bucket, Date.now());
        if (age === null) setTransitous((s) => (s === "error" ? s : "loading"));
        loadBucket(bucket, "base", stale).then(
          () => setTransitous("ok"),
          () => setTransitous("error"),
        );
      }
      // Velký balík s MHD se stahuje jen po přiblížení a jednou na 10 minut provozu.
      const fullKey = -bucket - 1;
      if (fullRef.current && bucketAge(bucket, "full") === null && Date.now() - (attemptRef.current.get(fullKey) ?? 0) > 60_000) {
        attemptRef.current.set(fullKey, Date.now());
        setFullState("loading");
        loadBucket(bucket, "full").then(
          () => setFullState("ok"),
          () => setFullState("error"),
        );
      }
      // Skutečné polohy mají smysl jen pro přítomnost, ne pro zvolené datum a čas.
      const live = base === null ? applyTrainGps(transitousVehicles(t), gpsRef.current, t) : transitousVehicles(t);
      if (base === null) live.push(...oasaVehicles(oasaRef.current.routes, oasaRef.current.buses, t));
      const fixed: Vehicle[] = [];
      if (kerkRef.current) fixed.push(...kerkyraVehicles(kerkRef.current, t));
      if (makRef.current) fixed.push(...makedoniaVehicles(makRef.current, t));
      const list = [...live, ...dropStaticDuplicates(fixed, live)];
      allRef.current = list;
      nowRef.current = t;
      setNow(t);
      setVehicles(list);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [search.t]);

  useEffect(() => {
    loadKerkyra().then(
      (d) => {
        kerkRef.current ??= d;
        setKerkMeta((m) => m ?? { feedEnd: d.meta.feedEnd, live: false });
        setKerkyra("ok");
      },
      () => setKerkyra((s) => (kerkRef.current ? s : "error")),
    );
    // Aktuální feed dopravce nahradí uloženou kopii, jakmile se načte; platnost se bere z feedu.
    fetchKerkyra().then(
      (r) => {
        if (!r.ok || !r.data) return;
        kerkRef.current = r.data;
        setKerkMeta({ feedEnd: r.data.meta.feedEnd, live: true });
        setKerkyra("ok");
      },
      () => undefined,
    );
    loadMakedonia().then(
      (d) => {
        makRef.current = d;
      },
      () => setMakedonia("error"),
    );
  }, []);

  const visible = useMemo(
    () => vehicles.filter((v) => enabled.has(v.kind) && (query === "" || v.hay.includes(query) || v.id === selectedId)),
    [vehicles, enabled, query, selectedId],
  );
  const counts = useMemo(() => {
    const c: Record<Kind, number> = { ...ZERO };
    for (const v of vehicles) c[v.kind]++;
    return c;
  }, [vehicles]);

  const draw = useCallback(() => {
    const map = mapRef.current;
    const cv = canvasRef.current;
    if (!map || !cv) return;
    const size = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(size.x * dpr) || cv.height !== Math.round(size.y * dpr)) {
      cv.width = Math.round(size.x * dpr);
      cv.height = Math.round(size.y * dpr);
      cv.style.width = `${size.x}px`;
      cv.style.height = `${size.y}px`;
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    const dots: Dot[] = [];
    let sel: Dot | null = null;
    for (const v of visibleRef.current) {
      const p = map.latLngToContainerPoint([v.lat, v.lon]);
      if (p.x < -20 || p.y < -20 || p.x > size.x + 20 || p.y > size.y + 20) continue;
      const dot = { id: v.id, kind: v.kind, gps: v.gps === true, x: p.x, y: p.y };
      dots.push(dot);
      if (v.id === selectedRef.current) {
        sel = dot;
        continue;
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, radiusRef.current[v.kind], 0, Math.PI * 2);
      ctx.fillStyle = colorsRef.current[v.kind];
      ctx.fill();
      // Skutečná poloha (GPS) má tmavý obrys, odhad z řádu bílý.
      ctx.lineWidth = v.gps ? 2 : radiusRef.current[v.kind] < 5 ? 1 : 1.5;
      ctx.strokeStyle = v.gps ? "#111827" : "#ffffff";
      ctx.stroke();
    }
    if (sel) {
      ctx.beginPath();
      ctx.arc(sel.x, sel.y, 15, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = colorsRef.current[sel.kind];
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sel.x, sel.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = colorsRef.current[sel.kind];
      ctx.fill();
    }
    dotsRef.current = dots;
  }, []);

  useEffect(() => {
    visibleRef.current = visible;
    selectedRef.current = selectedId;
    draw();
  }, [visible, selectedId, draw]);

  // Mapa: Leaflet se načítá až v prohlížeči.
  useEffect(() => {
    let dead = false;
    let observer: ResizeObserver | null = null;
    const css = getComputedStyle(document.documentElement);
    for (const k of KINDS) {
      const v = css.getPropertyValue(k.cssVar).trim();
      if (v) colorsRef.current[k.kind] = v;
    }
    void import("leaflet").then((mod) => {
      const box = boxRef.current;
      if (dead || !box) return;
      const L = mod.default;
      const map = L.map(box, {
        minZoom: 5,
        zoomControl: false,
        zoomSnap: 0.25,
        maxZoom: 15,
        maxBounds: [
          [32.5, 15],
          [44, 32],
        ],
        maxBoundsViscosity: 0.8,
      });
      map.fitBounds(
        [
          [34.8, 19.4],
          [41.8, 28.3],
        ],
        { animate: false },
      );
      map.attributionControl.setPrefix(false);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '<a href="#pokryti" data-info style="font-weight:700">Pokrytí, mezery a nastavení</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> · <a href="https://transitous.org" target="_blank" rel="noreferrer">Transitous</a>',
      }).addTo(map);
      map.on("move zoom viewreset resize", draw);
      map.on("zoomanim", () => {
        if (canvasRef.current) canvasRef.current.style.opacity = "0";
      });
      const syncZoom = () => {
        fullRef.current = map.getZoom() >= FULL_ZOOM;
        setWantFull(fullRef.current);
        setWantAthens(map.getZoom() >= ATHENS_ZOOM && map.getBounds().intersects(ATTICA));
      };
      map.on("moveend", syncZoom);
      map.on("zoomend", () => {
        if (canvasRef.current) canvasRef.current.style.opacity = "1";
        syncZoom();
        draw();
      });
      syncZoom();
      box.addEventListener("click", (ev) => {
        if (ev.target instanceof Element && ev.target.closest("[data-info]")) {
          ev.preventDefault();
          setCoverageOpen(true);
        }
      });
      map.on("click", (e) => {
        let best: Dot | null = null;
        let bestD = HIT_RADIUS * HIT_RADIUS;
        for (const d of dotsRef.current) {
          const dist = (d.x - e.containerPoint.x) ** 2 + (d.y - e.containerPoint.y) ** 2;
          if (dist <= bestD) {
            best = d;
            bestD = dist;
          }
        }
        if (!best) return;
        setSelectedId(best.id);
        // Na mobilu detail zakryje spodek mapy: posuň vybranou tečku do viditelné části.
        const h = map.getSize().y;
        const limit = h - window.innerHeight * 0.45 - 30;
        if (window.innerWidth < 768 && best.y > limit) map.panBy([0, best.y - limit / 2]);
      });
      observer = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
        draw();
      });
      observer.observe(box);
      mapRef.current = map;
      const hooks = window as unknown as {
        __radarDots?: () => Dot[];
        __radarVehicles?: () => Vehicle[];
        __radarMap?: LeafletMap;
      };
      hooks.__radarMap = map;
      hooks.__radarDots = () => dotsRef.current;
      hooks.__radarVehicles = () => allRef.current;
      draw();
    });
    return () => {
      dead = true;
      observer?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [draw]);

  const selected = useMemo(() => vehicles.find((v) => v.id === selectedId) ?? null, [vehicles, selectedId]);
  useEffect(() => {
    if (selected) setLastSeen(selected);
  }, [selected]);
  const shown = selectedId ? (selected ?? (lastSeen?.id === selectedId ? lastSeen : null)) : null;
  const shownRef = shown?.ref;
  const shownSource = shown?.source;

  useEffect(() => {
    if (!shownRef || !shownSource) {
      setDetail(null);
      return;
    }
    let dead = false;
    setDetail(null);
    if (shownSource === "kerkyra") {
      setDetail(kerkRef.current ? kerkyraDetail(kerkRef.current, shownRef) : null);
      setDetailState("ok");
    } else if (shownSource === "makedonia") {
      setDetail(makRef.current ? makedoniaDetail(makRef.current, shownRef) : null);
      setDetailState("ok");
    } else if (shownSource === "oasa") {
      const route = oasaRef.current.routes.find((r) => String(r.route) === shownRef);
      setDetailState("loading");
      fetchOasaStops({ data: { route: Number(shownRef) } }).then(
        (r) => {
          if (dead) return;
          setDetail(oasaDetail(route, r.stops));
          setDetailState("ok");
        },
        () => {
          if (!dead) setDetailState("error");
        },
      );
    } else {
      setDetailState("loading");
      transitousDetail(shownRef).then(
        (d) => {
          if (dead) return;
          setDetail(d);
          setDetailState("ok");
        },
        () => {
          if (!dead) setDetailState("error");
        },
      );
    }
    return () => {
      dead = true;
    };
    // Detail se načítá jen při změně vybraného spoje.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownRef, shownSource]);

  // Skutečné polohy vlaků: jeden malý dotaz za 30 s, jen v živém režimu a při viditelné stránce.
  useEffect(() => {
    if (search.t) {
      gpsRef.current = new Map();
      return;
    }
    let dead = false;
    const poll = () => {
      if (document.visibilityState !== "visible") return;
      fetchTrains().then(
        (r) => {
          if (dead) return;
          if (r.ok) gpsRef.current = new Map(r.items.map((p) => [p.trip, p]));
          setTrainGps(r.ok ? "ok" : "error");
        },
        () => {
          if (!dead) setTrainGps("error");
        },
      );
    };
    poll();
    const id = window.setInterval(poll, 30_000);
    return () => {
      dead = true;
      window.clearInterval(id);
    };
  }, [search.t, fetchTrains]);

  // Skutečné polohy vozů OASA: jen zvolené linky, jen při přiblížení na Athény, jednou za minutu.
  useEffect(() => {
    if (search.t || !wantAthens || oasaKey === "") {
      oasaRef.current = { routes: oasaRef.current.routes, buses: [] };
      return;
    }
    let dead = false;
    let timer = 0;
    const poll = () => {
      const routes = oasaRef.current.routes.map((r) => r.route);
      if (document.visibilityState !== "visible" || routes.length === 0) return;
      fetchOasaLocations({ data: { routes } }).then(
        (r) => {
          if (dead) return;
          if (r.ok) oasaRef.current = { routes: oasaRef.current.routes, buses: r.buses };
          setOasaState(r.ok ? "ok" : "error");
        },
        () => {
          if (!dead) setOasaState("error");
        },
      );
    };
    setOasaState("loading");
    fetchOasaRoutes({ data: { lines: oasaKey.split(",") } }).then(
      (r) => {
        if (dead) return;
        if (!r.ok) {
          setOasaState("error");
          return;
        }
        oasaRef.current = { routes: r.routes, buses: [] };
        poll();
        timer = window.setInterval(poll, 60_000);
      },
      () => {
        if (!dead) setOasaState("error");
      },
    );
    return () => {
      dead = true;
      window.clearInterval(timer);
    };
  }, [search.t, wantAthens, oasaKey, fetchOasaRoutes, fetchOasaLocations]);

  useEffect(() => setBoard(null), [selectedId]);
  const openBoard = (stop: StopRow) => {
    if (!shown) return;
    const done = (rows: BoardRow[]) => setBoard({ stop: stop.name, state: "ok", rows });
    if (shown.source === "kerkyra") done(kerkRef.current ? kerkyraBoard(kerkRef.current, stop.name, nowRef.current) : []);
    else if (shown.source === "makedonia") done(makRef.current ? makedoniaBoard(makRef.current, stop.name, nowRef.current) : []);
    else if (stop.stopId) {
      setBoard({ stop: stop.name, state: "loading", rows: [] });
      transitousBoard(stop.stopId, nowRef.current).then(done, () => setBoard({ stop: stop.name, state: "error", rows: [] }));
    }
  };

  const toggleKind = (code: string) => {
    const current = search.typy === undefined ? KINDS.map((k) => k.code) : search.typy.split(",");
    const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
    const ordered = KINDS.map((k) => k.code).filter((c) => next.includes(c));
    setSearch({ typy: ordered.length === KINDS.length ? null : ordered.join(",") || "-" });
  };
  const inputValue = search.t ?? (now !== null ? toInputValue(now) : "");
  const kindMeta = (k: Kind) => KINDS.find((x) => x.kind === k) ?? KINDS[0];
  const pill = "rounded-full bg-card/95 px-2 py-1 shadow-sm";
  const bad = "rounded-full bg-destructive px-2 py-1 text-destructive-foreground shadow-sm";

  return (
    <div className="relative isolate h-dvh overflow-hidden bg-background text-foreground">
      <h1 className="sr-only">Radar Řecko – mapa veřejné dopravy</h1>
      <main className="absolute inset-0">
        <div ref={boxRef} className="absolute inset-0" data-testid="map" />
        <canvas ref={canvasRef} className="pointer-events-none absolute top-0 left-0 z-[500]" />

        {/* Jen stavová hlášení, žádné ovládání: mapa zůstává čistá. */}
        <div className="pointer-events-none absolute top-2 right-2 z-[900] flex max-w-[75%] flex-col items-end gap-1 text-right text-[11px] font-semibold">
          {search.t && now !== null && (
            <span className={pill} data-testid="clock">
              Zvolený čas: {fmtDate(now)} {fmtTime(now)} (Athény)
            </span>
          )}
          {(transitous === "loading" || fullState === "loading") && <span className={pill}>Načítám data…</span>}
          {transitous === "error" && <span className={bad}>Transitous neodpovídá – vlaky, lodě a MHD chybí</span>}
          {fullState === "error" && <span className={bad}>Metro, tramvaje a MHD se nenačetly</span>}
          {!wantFull && transitous !== "error" && (
            <span className={pill} data-testid="zoom-hint">
              Metro, tramvaje a MHD se načtou po přiblížení mapy
            </span>
          )}
          {search.t && now !== null && transitous === "ok" && now > Date.now() + TRAIN_HORIZON_MS && counts.train + counts.suburban === 0 && (
            <span className={pill} data-testid="train-horizon">
              Pro zvolené datum zdroj zatím neuvádí žádný vlak (řád vychází jen několik dní dopředu)
            </span>
          )}
          {!search.t && trainGps === "error" && <span className={bad}>Skutečné polohy vlaků se nenačetly – tečky jsou odhad</span>}
          {!search.t && wantAthens && oasaState === "error" && <span className={bad}>Polohy athénských autobusů se nenačetly</span>}
          {kerkyra === "error" && <span className={bad}>Řád KTEL Kerkyras se nenačetl</span>}
          {makedonia === "error" && <span className={bad}>Řád stanice Makedonia se nenačetl</span>}
          {query !== "" && (
            <span className={pill} data-testid="found">
              Hledání „{query}“: {visible.length}
            </span>
          )}
        </div>

        {shown && (
          <DetailSheet
            v={shown}
            running={selected !== null}
            detail={detail}
            state={detailState}
            now={now ?? 0}
            kindText={kindMeta(shown.kind)?.text ?? ""}
            board={board}
            onStop={openBoard}
            onBack={() => setBoard(null)}
            onInfo={() => setCoverageOpen(true)}
            onClose={() => setSelectedId(null)}
          />
        )}
      </main>

      {coverageOpen && (
        <CoverageDialog
          onClose={() => setCoverageOpen(false)}
          counts={counts}
          vehicles={vehicles}
          kinds={KINDS}
          enabled={enabled}
          onToggle={toggleKind}
          timeValue={inputValue}
          timeSet={!!search.t}
          onTime={(v) => {
            if (v === null) setSearch({ t: null });
            else if (parseInputValue(v) !== null) setSearch({ t: v });
          }}
          query={search.q ?? ""}
          onQuery={(q) => setSearch({ q })}
          fullLoaded={wantFull && fullState === "ok"}
          kerkMeta={kerkMeta}
          oasaLines={oasaKey}
          onOasa={(v) => setSearch({ oasa: v })}
          live={!search.t}
          athens={wantAthens}
        />
      )}
    </div>
  );
}

function DetailSheet(props: {
  v: Vehicle;
  running: boolean;
  detail: Detail | null;
  state: LoadState;
  now: number;
  kindText: string;
  board: { stop: string; state: LoadState; rows: BoardRow[] } | null;
  onStop: (s: StopRow) => void;
  onBack: () => void;
  onInfo: () => void;
  onClose: () => void;
}) {
  const { v, detail, state, now, board } = props;
  const delay =
    v.delayMin === null
      ? null
      : v.delayMin > 0
        ? `+${v.delayMin} min (živá data)`
        : v.delayMin < 0
          ? `${-v.delayMin} min napřed (živá data)`
          : "včas (živá data)";
  const cell = (real: number | null, sched: number | null, tz: string) => {
    if (real === null) return <span className="text-muted-foreground">–</span>;
    const changed = sched !== null && Math.abs(real - sched) >= 60_000;
    return (
      <>
        {changed && sched !== null && <s className="mr-1 text-muted-foreground">{fmtTime(sched, tz)}</s>}
        <span className={changed ? "font-bold text-destructive" : ""}>{fmtTime(real, tz)}</span>
      </>
    );
  };
  const hasTrack = detail?.stops.some((s) => s.track) ?? false;
  return (
    <section
      role="dialog"
      aria-label="Detail spoje"
      data-testid="detail"
      className="absolute inset-x-0 bottom-0 z-[1000] max-h-[45dvh] overflow-y-auto rounded-t-2xl border border-border bg-card px-4 pt-3 pb-5 shadow-2xl md:inset-x-auto md:top-3 md:right-3 md:bottom-auto md:max-h-[calc(100%-1.5rem)] md:w-96 md:rounded-2xl"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0">
          <p className={`text-xl leading-tight font-extrabold ${props.kindText}`} data-testid="detail-kind">
            {KIND_LABEL[v.kind]}
          </p>
          <p className="truncate text-sm font-bold">
            {v.sub}
            {v.international ? " · mezinárodní" : ""} · {detail?.number || v.number || "bez čísla"}
          </p>
        </div>
        <button
          type="button"
          onClick={props.onClose}
          aria-label="Zavřít detail"
          className="shrink-0 rounded-full border border-border bg-secondary px-3 py-1 text-sm font-bold"
        >
          ✕
        </button>
      </div>

      {board && (
        <div data-testid="board">
          <button type="button" onClick={props.onBack} className="mt-2 text-xs font-bold text-primary underline">
            ← zpět na spoj
          </button>
          <h2 className="mt-1 text-sm font-extrabold">Odjezdy: {board.stop}</h2>
          {board.state === "loading" && <p className="py-2 text-xs text-muted-foreground">Načítám odjezdy…</p>}
          {board.state === "error" && <p className="py-2 text-xs text-destructive">Odjezdy se nepodařilo načíst.</p>}
          {board.state === "ok" && board.rows.length === 0 && (
            <p className="py-2 text-xs text-muted-foreground">Zdroj pro tuto zastávku neuvádí v příštích 24 hodinách žádný odjezd.</p>
          )}
          {board.rows.length > 0 && (
            <table className="mt-1 w-full text-xs">
              <tbody>
                {board.rows.map((r, i) => {
                  const late = r.sched !== null && Math.abs(r.time - r.sched) >= 60_000;
                  return (
                    <tr key={i} className="border-t border-border align-top">
                      <td className="py-1 pr-2 tabular-nums whitespace-nowrap">
                        {late && r.sched !== null && <s className="mr-1 text-muted-foreground">{fmtTime(r.sched, r.tz)}</s>}
                        <span className={late ? "font-bold text-destructive" : "font-bold"}>{fmtTime(r.time, r.tz)}</span>
                        {fmtDate(r.time, r.tz) !== fmtDate(now, r.tz) && (
                          <span className="block text-[11px] text-muted-foreground">{fmtDate(r.time, r.tz).replace(/ \d{4}$/, "")}</span>
                        )}
                      </td>
                      <td className="py-1 pr-2 font-bold whitespace-nowrap">{r.line}</td>
                      <td className="py-1">
                        {r.headsign || "směr neuveden"}
                        {r.cancelled ? " (zrušeno)" : ""}
                        <span className="block text-[11px] text-muted-foreground">
                          {r.label}
                          {r.track ? ` · nást. ${r.track}` : ""}
                          {r.realTime ? " · živá data" : ""}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">
            {v.source === "transitous"
              ? "Odjezdy z Transitous pro tuto zastávku a zastávky do 150 m; jen spoje, které zdroj zná."
              : "Odjezdy jen z jízdního řádu tohoto dopravce uloženého v aplikaci; ostatní dopravci na zastávce chybí."}
          </p>
        </div>
      )}
      <div className={board ? "hidden" : ""}>
      <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Dopravce</dt>
        <dd className="font-semibold">{detail?.operator ?? v.operator}</dd>
        <dt className="text-muted-foreground">Směr</dt>
        <dd className="font-semibold">{detail?.headsign || v.headsign || "neuvedeno"}</dd>
        {(v.segFrom !== "" || !props.running) && (
          <>
            <dt className="text-muted-foreground">Úsek</dt>
            <dd>{props.running ? `${v.segFrom} → ${v.segTo}` : "ve zvoleném čase už/ještě nejede"}</dd>
          </>
        )}
        {delay && (
          <>
            <dt className="text-muted-foreground">Zpoždění</dt>
            <dd className="font-semibold">{delay}</dd>
          </>
        )}
        {v.speedKmh !== null && props.running && (
          <>
            <dt className="text-muted-foreground">Rychlost</dt>
            <dd>≈ {v.speedKmh} km/h – vypočtený průměr úseku, ne měření</dd>
          </>
        )}
        <dt className="text-muted-foreground">Poloha</dt>
        <dd data-testid="pos-note" className={v.gps ? "font-semibold" : ""}>
          {v.posNote}
        </dd>
        {hasTrack ? null : (
          <>
            <dt className="text-muted-foreground">Nástupiště</dt>
            <dd>zdroj neuvádí</dd>
          </>
        )}
      </dl>

      <h2 className="mt-3 text-xs font-extrabold tracking-wide text-muted-foreground uppercase">Zastávky</h2>
      {state === "loading" && <p className="py-2 text-xs text-muted-foreground">Načítám zastávky…</p>}
      {state === "error" && <p className="py-2 text-xs text-destructive">Zastávky se nepodařilo načíst.</p>}
      {state === "ok" && !detail && <p className="py-2 text-xs text-muted-foreground">Zastávky nejsou k dispozici.</p>}
      {detail && (
        <>
          <table className="mt-1 w-full text-xs" data-testid="stops">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="py-1 pr-2 font-semibold">Příj.</th>
                <th className="py-1 pr-2 font-semibold">Odj.</th>
                <th className="py-1 font-semibold">Zastávka</th>
                {hasTrack && <th className="py-1 pl-2 font-semibold">Nást.</th>}
              </tr>
            </thead>
            <tbody>
              {detail.stops.map((s, i) => {
                const passed = (s.dep ?? s.arr ?? now) < now;
                return (
                  <tr key={i} className={`border-t border-border ${passed ? "text-muted-foreground" : ""}`}>
                    <td className="py-1 pr-2 tabular-nums whitespace-nowrap">
                      {i === 0 ? "" : cell(s.arr, s.schedArr, s.tz)}
                    </td>
                    <td className="py-1 pr-2 tabular-nums whitespace-nowrap">
                      {i === detail.stops.length - 1 ? "" : cell(s.dep, s.schedDep, s.tz)}
                    </td>
                    <td className="py-1">
                      {v.source === "oasa" ? (
                        s.name
                      ) : v.source !== "transitous" || s.stopId ? (
                        <button
                          type="button"
                          onClick={() => props.onStop(s)}
                          className="text-left font-semibold text-primary underline decoration-dotted underline-offset-2"
                        >
                          {s.name}
                        </button>
                      ) : (
                        s.name
                      )}
                      {s.cancelled ? " (zrušeno)" : ""}
                      {s.tz !== TZ ? <span className="text-muted-foreground"> · {s.tz}</span> : null}
                    </td>
                    {hasTrack && <td className="py-1 pl-2">{s.track ?? ""}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {detail.notes.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] leading-snug text-muted-foreground">
              {detail.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">
            Stav dat:{" "}
            {v.source === "oasa"
              ? "skutečná poloha vozu (GPS), bez jízdního řádu"
              : v.gps
                ? "skutečná poloha vlaku (GPS) a jízdní řád"
                : detail.realTime
                  ? "řád upravený podle živých zpoždění"
                  : "pouze jízdní řád, bez živých dat"}
            . Obsazenost a
            rezervace zdroje neuvádějí. Zdroj:{" "}
            <a href={detail.sourceUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary underline">
              {detail.sourceLabel}
            </a>{" "}
            ·{" "}
            <button type="button" onClick={props.onInfo} className="font-semibold text-primary underline">
              Pokrytí a mezery
            </button>
          </p>
        </>
      )}
      </div>
    </section>
  );
}
