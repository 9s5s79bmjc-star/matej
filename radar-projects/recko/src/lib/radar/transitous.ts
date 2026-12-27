// Transitous (https://transitous.org, MOTIS API). Bez klíče; dotazy jdou po jednom za sebou,
// jeden balík = 10 minut provozu, výsledky se drží v paměti.
// Dvě úrovně: „base“ (zoom 8, cca 0,5 MB) vrací vlaky, příměstské vlaky, dálkové autobusy a lodě;
// „full“ (zoom 9, několik MB) navíc metro, tramvaje, městské autobusy a autobusy Hellenic Train.
// Úroveň „full“ se proto stahuje až po přiblížení mapy.
import { athensToUtc, TZ } from "./time";
import { alongLine, lineLengthM, type BoardRow, type Detail, type Kind, type StopRow, type Vehicle } from "./types";

const BASE = "https://api.transitous.org/api/v5";
/** Jeden výřez přes celé Řecko včetně Kréty a Dodekanésu; cizí spoje se zahazují podle pásma zastávek. */
const BOX: [string, string] = ["41.8,19.3", "34.7,28.3"];
export type Tier = "base" | "full";
const TIER_ZOOM: Record<Tier, number> = { base: 8, full: 9 };
const TIER_KEEP: Record<Tier, number> = { base: 12, full: 3 };
export const BUCKET_MS = 10 * 60_000;
const GAP_MS = 500;

const MODES: Record<string, { kind: Kind; sub: string }> = {
  HIGHSPEED_RAIL: { kind: "train", sub: "Vysokorychlostní vlak" },
  LONG_DISTANCE: { kind: "train", sub: "Dálkový vlak" },
  NIGHT_RAIL: { kind: "train", sub: "Noční vlak" },
  REGIONAL_FAST_RAIL: { kind: "train", sub: "Spěšný vlak" },
  REGIONAL_RAIL: { kind: "train", sub: "Regionální vlak" },
  RAIL: { kind: "train", sub: "Vlak" },
  SUBURBAN: { kind: "suburban", sub: "Proastiakos" },
  COACH: { kind: "bus", sub: "Dálkový autobus" },
  BUS: { kind: "bus", sub: "Autobus" },
  SUBWAY: { kind: "metro", sub: "Metro" },
  METRO: { kind: "metro", sub: "Metro" },
  TRAM: { kind: "tram", sub: "Tramvaj" },
  FERRY: { kind: "ferry", sub: "Trajekt / loď" },
};
/** Městské sítě (MHD): jejich autobusy mají vlastní druh „městský autobus“. */
const CITY_FEEDS = ["gr-Athens", "gr-Thessaloniki"];
const isCityFeed = (feed: string) => CITY_FEEDS.some((c) => feed.startsWith(c));

interface Seg {
  tripId: string;
  name: string;
  mode: string;
  feed: string;
  dep: number;
  arr: number;
  sdep: number;
  sarr: number;
  rt: boolean;
  abroad: boolean;
  from: string;
  to: string;
  pts: [number, number][];
  lenM: number;
}

interface ApiPlace {
  name?: string;
  stopId?: string;
  lat?: number;
  lon?: number;
  tz?: string;
  arrival?: string;
  departure?: string;
  scheduledArrival?: string;
  scheduledDeparture?: string;
  track?: string;
  scheduledTrack?: string;
  cancelled?: boolean;
}
interface ApiSeg {
  trips?: { tripId?: string; displayName?: string }[];
  mode?: string;
  from?: ApiPlace;
  to?: ApiPlace;
  departure?: string;
  arrival?: string;
  scheduledDeparture?: string;
  scheduledArrival?: string;
  realTime?: boolean;
  polyline?: string;
}

export function decodePolyline(s: string, precision = 5): [number, number][] {
  const out: [number, number][] = [];
  const f = 10 ** precision;
  let i = 0;
  let lat = 0;
  let lon = 0;
  while (i < s.length) {
    for (let k = 0; k < 2; k++) {
      let shift = 0;
      let res = 0;
      let b = 0;
      do {
        b = s.charCodeAt(i++) - 63;
        res |= (b & 31) << shift;
        shift += 5;
      } while (b >= 32 && i < s.length);
      const d = res & 1 ? ~(res >> 1) : res >> 1;
      if (k === 0) lat += d;
      else lon += d;
    }
    out.push([lat / f, lon / f]);
  }
  return out;
}

export function feedOf(tripId: string): string {
  return tripId.split("_")[2] ?? "";
}

/** Rozhoduje, zda úsek patří do radaru: známý druh dopravy a aspoň jedna zastávka v Řecku. */
export function keepSegment(mode: string, fromTz: string | undefined, toTz: string | undefined): boolean {
  if (!MODES[mode]) return false;
  return fromTz === TZ || toTz === TZ;
}

export function kindOf(mode: string, feed: string, name: string): Kind | null {
  const m = MODES[mode];
  if (!m) return null;
  // U Hellenic Train značí kód C + číslo autobusovou linku; část jich je v řádu vedena jako vlak.
  if (feed === "gr-Hellenic-Train" && /^C\d/.test(name)) return "bus";
  if (m.kind === "bus" && isCityFeed(feed)) return "citybus";
  return m.kind;
}

let chain: Promise<unknown> = Promise.resolve();
function queued<T>(job: () => Promise<T>): Promise<T> {
  const run = chain.then(job, job);
  chain = run.then(
    () => new Promise((r) => setTimeout(r, GAP_MS)),
    () => new Promise((r) => setTimeout(r, GAP_MS)),
  );
  return run;
}

async function getJson(url: string): Promise<unknown> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Transitous ${r.status}`);
  return r.json();
}

interface Bucket {
  segs: Map<string, Seg[]>;
  fetchedAt: number;
}
const store: Record<Tier, Map<number, Bucket>> = { base: new Map(), full: new Map() };
const inflight = new Map<string, Promise<void>>();

export function bucketOf(ms: number): number {
  return Math.floor(ms / BUCKET_MS);
}
export function bucketAge(bucket: number, tier: Tier = "base"): number | null {
  const b = store[tier].get(bucket);
  return b ? Date.now() - b.fetchedAt : null;
}

export function loadBucket(bucket: number, tier: Tier = "base", force = false): Promise<void> {
  const buckets = store[tier];
  if (!force && buckets.has(bucket)) return Promise.resolve();
  const flightKey = `${tier}:${bucket}`;
  const running = inflight.get(flightKey);
  if (running) return running;
  const start = new Date(bucket * BUCKET_MS).toISOString();
  const end = new Date((bucket + 1) * BUCKET_MS + 60_000).toISOString();
  const job = (async () => {
    const segs = new Map<string, Seg[]>();
    const seen = new Set<string>();
    {
      const url = `${BASE}/map/trips?min=${BOX[0]}&max=${BOX[1]}&startTime=${start}&endTime=${end}&zoom=${TIER_ZOOM[tier]}`;
      const raw = await queued(() => getJson(url));
      if (!Array.isArray(raw)) throw new Error("Transitous: nečekaná odpověď");
      for (const x of raw as ApiSeg[]) {
        const tripId = x.trips?.[0]?.tripId;
        const mode = x.mode ?? "";
        if (!tripId || !x.polyline || !x.departure || !x.arrival) continue;
        const feed = feedOf(tripId);
        if (!keepSegment(mode, x.from?.tz, x.to?.tz)) continue;
        const key = `${tripId}|${x.departure}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const pts = decodePolyline(x.polyline);
        const seg: Seg = {
          tripId,
          name: x.trips?.[0]?.displayName ?? "",
          mode,
          feed,
          dep: Date.parse(x.departure),
          arr: Date.parse(x.arrival),
          sdep: Date.parse(x.scheduledDeparture ?? x.departure),
          sarr: Date.parse(x.scheduledArrival ?? x.arrival),
          rt: x.realTime === true,
          abroad: x.from?.tz !== TZ || x.to?.tz !== TZ,
          from: x.from?.name ?? "",
          to: x.to?.name ?? "",
          pts,
          lenM: lineLengthM(pts),
        };
        const list = segs.get(tripId);
        if (list) list.push(seg);
        else segs.set(tripId, [seg]);
      }
    }
    for (const list of segs.values()) list.sort((a, b) => a.dep - b.dep);
    buckets.set(bucket, { segs, fetchedAt: Date.now() });
    while (buckets.size > TIER_KEEP[tier]) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  })().finally(() => inflight.delete(flightKey));
  inflight.set(flightKey, job);
  return job;
}

function operatorOf(feed: string, kind?: Kind): string {
  if (kind === "ferry") return "Lodní společnost – viz detail spoje";
  if (feed === "gr-Hellenic-Train") return "Hellenic Train";
  if (feed === "gr-Athens-Rail") return "STASY – metro a tramvaj Athény";
  if (feed === "gr-Thessaloniki-Metro") return "Metro Soluň";
  if (feed === "gr-Thessaloniki-OSETH") return "OASTH – městská doprava Soluň";
  if (feed.startsWith("gr-Athens")) return "OASA – městská doprava Athény";
  if (feed.includes("flixbus")) return "FlixBus";
  return feed.replace(/^[a-z]{2}-/, "").replace(/-/g, " ");
}

export function transitousVehicles(nowMs: number): Vehicle[] {
  const pick = (t: Tier) => store[t].get(bucketOf(nowMs)) ?? store[t].get(bucketOf(nowMs) - 1);
  const full = pick("full");
  const base = pick("base");
  if (!full && !base) return [];
  // Úroveň „base“ se obnovuje častěji, proto má pro své spoje přednost.
  const segs = new Map(full?.segs);
  if (base) for (const [k, v] of base.segs) segs.set(k, v);
  const out: Vehicle[] = [];
  for (const [tripId, list] of segs) {
    let seg: Seg | undefined;
    let dwell = false;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s) continue;
      if (s.dep <= nowMs && nowMs <= s.arr) {
        seg = s;
        break;
      }
      const next = list[i + 1];
      if (s.arr < nowMs && next && next.dep > nowMs) {
        seg = s;
        dwell = true;
        break;
      }
    }
    if (!seg) continue;
    const m = MODES[seg.mode];
    if (!m) continue;
    const frac = dwell || seg.arr === seg.dep ? 1 : (nowMs - seg.dep) / (seg.arr - seg.dep);
    const [lat, lon] = alongLine(seg.pts, frac);
    const hours = (seg.arr - seg.dep) / 3600_000;
    const hellenic = seg.feed === "gr-Hellenic-Train";
    const kind: Kind = kindOf(seg.mode, seg.feed, seg.name) ?? m.kind;
    const operator = operatorOf(seg.feed, kind);
    const hellenicBus = hellenic && kind === "bus";
    const intl = !seg.feed.startsWith("gr-") || seg.abroad;
    const st = /^(\d{4})(\d{2})(\d{2})_(\d{2}):(\d{2})_/.exec(tripId);
    out.push({
      id: tripId,
      kind,
      sub: hellenicBus ? "Autobus Hellenic Train (linka s kódem C)" : kind === "citybus" ? "Městský autobus" : m.sub,
      number: seg.name,
      operator,
      headsign: "",
      lat,
      lon,
      segFrom: seg.from,
      segTo: seg.to,
      posNote: seg.rt
        ? "Odhad po trase; časy úseku jsou upravené podle živých dat o zpoždění. Nejde o přímou GPS polohu."
        : "Odhad po trase podle jízdního řádu (živá data pro tento úsek nejsou). Bez GPS.",
      realTime: seg.rt,
      delayMin: seg.rt ? Math.round((seg.dep - seg.sdep) / 60_000) : null,
      speedKmh: !dwell && hours > 0 && seg.lenM > 0 ? Math.round(seg.lenM / 1000 / hours) : null,
      international: intl,
      source: "transitous",
      group: hellenicBus
        ? "Hellenic Train – autobusy (kód C)"
        : kind === "ferry"
          ? "Trajekty a lodě (komunitní řád, jen Blue Star, Hellenic Seaways, Superfast, Anek)"
          : kind === "metro" || kind === "tram" || kind === "citybus"
            ? `MHD – ${operator}`
            : kind === "suburban"
          ? "Hellenic Train – Proastiakos"
          : kind === "train"
            ? "Hellenic Train – vlaky"
            : intl
              ? `Mezinárodní autobusy přes Transitous (${operator})`
              : `Autobusy přes Transitous (${operator})`,
      ...(st
        ? { startMs: athensToUtc(Number(st[1]), Number(st[2]), Number(st[3]), Number(st[4]), Number(st[5])) }
        : {}),
      ref: tripId,
      hay: `${seg.name} ${operator} ${seg.from} ${seg.to} ${m.sub}`.toLowerCase(),
    });
  }
  return out;
}

const details = new Map<string, Detail>();

export async function transitousDetail(tripId: string): Promise<Detail> {
  const hit = details.get(tripId);
  if (hit) return hit;
  const raw = (await queued(() => getJson(`${BASE}/trip?tripId=${encodeURIComponent(tripId)}`))) as {
    legs?: {
      from?: ApiPlace;
      to?: ApiPlace;
      intermediateStops?: ApiPlace[];
      headsign?: string;
      agencyName?: string;
      displayName?: string;
      realTime?: boolean;
      source?: string;
      mode?: string;
    }[];
  };
  const leg = raw.legs?.[0];
  if (!leg) throw new Error("Spoj nebyl nalezen");
  const t = (v: string | undefined) => (v ? Date.parse(v) : null);
  const stops: StopRow[] = [leg.from, ...(leg.intermediateStops ?? []), leg.to]
    .filter((p): p is ApiPlace => !!p)
    .map((p) => ({
      name: p.name ?? "?",
      tz: p.tz ?? TZ,
      arr: t(p.arrival),
      dep: t(p.departure),
      schedArr: t(p.scheduledArrival),
      schedDep: t(p.scheduledDeparture),
      track: p.track ?? p.scheduledTrack ?? null,
      cancelled: p.cancelled === true,
      ...(p.stopId ? { stopId: p.stopId } : {}),
    }));
  const feed = feedOf(tripId);
  const notes: string[] = [];
  if (feed === "gr-Hellenic-Train") {
    notes.push(
      "Jízdní řád vlaků: GTFS sestavený z dat státního portálu railway.gov.gr (jbb.ghsq.de), zveřejňovaný jen na několik dní dopředu; zpoždění odvozená z hlášených poloh vlaků.",
    );
    if (/^C\d/.test(leg.displayName ?? "")) {
      notes.push(
        "Kód C + číslo označuje u Hellenic Train autobusovou linku. Zda jde o náhradní dopravu za vlak, nebo o stálou autobusovou linku, zdroj neuvádí.",
      );
    }
  }
  if (leg.mode === "FERRY") {
    notes.push(
      "Lodní řád pochází z komunitně sestaveného balíku GTFS (jbb.ghsq.de). Proti dopravci byly 27. 12. 2026 ověřeny jen dvě linky Blue Star Ferries (Pireus–Syros–Tinos–Mykonos včetně víkendových časů a odjezd 06:45 Pireus–Paros–Naxos–Thira); ostatní plavby ověřeny nebyly. Zrušení kvůli počasí ani obsazenost zdroj neuvádí; trasa přes moře je jen odhad.",
    );
  }
  if (feed === "gr-Athens-Rail" || feed === "gr-Thessaloniki-Metro") {
    notes.push("Řád metra a tramvají: komunitně sestavený GTFS (gtfs.sorunome.de), bez živých dat.");
  }
  if (feed === "gr-Thessaloniki-OSETH") {
    notes.push("Řád městských autobusů Soluně: otevřená data OSETH na data.gov.gr, bez živých dat.");
  }
  if (new Set(stops.map((s) => s.tz)).size > 1) {
    notes.push("Mezinárodní spoj: časy zastávek jsou v místním čase dané zastávky.");
  }
  const d: Detail = {
    operator: leg.agencyName ?? operatorOf(feed),
    number: leg.displayName ?? "",
    headsign: leg.headsign ?? "",
    stops,
    realTime: leg.realTime === true,
    sourceLabel: `Transitous / MOTIS, zdrojový feed „${feed}“`,
    sourceUrl: "https://transitous.org/sources/",
    notes,
  };
  if (details.size > 60) details.clear();
  details.set(tripId, d);
  return d;
}

/** Odjezdová tabule zastávky (a zastávek do 150 m) – jeden dotaz na kliknutí. */
export async function transitousBoard(stopId: string, nowMs: number): Promise<BoardRow[]> {
  const time = new Date(Math.floor(nowMs / 60_000) * 60_000).toISOString();
  const url = `${BASE}/stoptimes?stopId=${encodeURIComponent(stopId)}&time=${time}&n=24&radius=150`;
  const raw = (await queued(() => getJson(url))) as {
    stopTimes?: {
      place?: ApiPlace;
      mode?: string;
      realTime?: boolean;
      headsign?: string;
      displayName?: string;
      routeShortName?: string;
      agencyName?: string;
    }[];
  };
  const rows: BoardRow[] = [];
  for (const x of raw.stopTimes ?? []) {
    const p = x.place;
    const dep = p?.departure ?? p?.scheduledDeparture;
    if (!p || !dep) continue;
    rows.push({
      time: Date.parse(dep),
      sched: p.scheduledDeparture ? Date.parse(p.scheduledDeparture) : null,
      tz: p.tz ?? TZ,
      line: x.displayName ?? x.routeShortName ?? "",
      headsign: x.headsign ?? "",
      label: [MODES[x.mode ?? ""]?.sub ?? x.mode ?? "", x.agencyName ?? ""].filter(Boolean).join(" · "),
      track: p.track ?? p.scheduledTrack ?? null,
      realTime: x.realTime === true,
      cancelled: p.cancelled === true,
    });
  }
  // Zastávka a její nadřazená stanice vracejí tentýž odjezd dvakrát.
  const seen = new Set<string>();
  return rows
    .filter((r) => {
      const key = `${r.time}|${r.line}|${r.headsign}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((x, y) => x.time - y.time);
}
