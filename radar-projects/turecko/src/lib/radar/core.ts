// Pure logic of the Turkey radar: classification, geometry, time zone and position estimates.
// No network and no DOM here, so everything is unit-testable.
import type { ApiLeg } from "./api";
import { COMMUTER_SNAPSHOT } from "./commuter-data";
import { TCDD_TRIPS } from "./tcdd-names";

export type Category = "hs" | "ld" | "reg" | "sub" | "coach" | "metro" | "tram" | "city";
export type Kind = "train" | "sub" | "bus" | "metro" | "tram" | "city";

export const TZ = "Europe/Istanbul";
export const CATEGORIES: Category[] = ["hs", "ld", "reg", "sub", "coach", "metro", "tram", "city"];

export const CATEGORY_LABEL: Record<Category, string> = {
  hs: "Vysokorychlostní vlak YHT",
  ld: "Dálkový / expresní vlak",
  reg: "Regionální vlak",
  sub: "Příměstský vlak",
  coach: "Dálkový autobus",
  metro: "Metro",
  tram: "Tramvaj",
  city: "Městský / místní autobus",
};

export const KIND_OF: Record<Category, Kind> = {
  hs: "train", ld: "train", reg: "train", sub: "sub", coach: "bus", metro: "metro", tram: "tram", city: "city",
};

export const KIND_LABEL: Record<Kind, string> = {
  train: "🚆 Vlak",
  sub: "🚈 Příměstský vlak",
  bus: "🚌 Autobus",
  metro: "🚇 Metro",
  tram: "🚊 Tramvaj",
  city: "🚍 Městský autobus",
};

export const TCDD_FEED = "tr-tcdd";
export const GAZIANTEP_FEED = "tr-gaziantep";

const FEED_LABEL: Record<string, string> = {
  "tr-tcdd": "otevřený GTFS TCDD (komunitní, generovaný z rozhraní TCDD)",
  "tr-gaziantep": "otevřená data města Gaziantep (Gaziulaş)",
  "tcdd-web": `řád z oficiálního webu TCDD Taşımacılık (stav ${Number(COMMUTER_SNAPSHOT.slice(6, 8))}. ${Number(COMMUTER_SNAPSHOT.slice(4, 6))}. ${COMMUTER_SNAPSHOT.slice(0, 4)}), polohy stanic OpenStreetMap`,
  "tr-flixbus": "FlixBus Türkiye / Kamil Koç (GTFS dopravce)",
  "eu-flixbus": "FlixBus (GTFS dopravce)",
  "tr-istanbul-iett": "İETT Istanbul – otevřený řád autobusů (CC BY 4.0)",
  "tr-ankara": "EGO Ankara – otevřený řád metra, Ankaray a autobusů",
  "tr-izmir-metro": "İzmir Metro – otevřený řád dopravce",
  "tr-izmir-tram": "Tram İzmir – otevřený řád dopravce",
  "tr-izmir-eshot": "ESHOT İzmir – otevřený řád autobusů",
  "tr-konya": "Konya – otevřený řád tramvají a autobusů",
  "tr-antalya": "Antalya – otevřený řád tramvají a autobusů",
  "tr-kocaeli": "Kocaeli – otevřený řád autobusů",
};

/** Human name of a source feed; unknown city feeds are named by their id. */
export const feedLabel = (feed: string) =>
  FEED_LABEL[feed] ?? `otevřený řád města (${feed.replace(/^tr-/, "")})`;

/** City transit is loaded only for the visible part of the map from this map zoom up. */
export const CITY_MIN_ZOOM = 12;

/** Snaps a viewport [south, west, north, east] outward to a 0.05° grid so small pans reuse one request. */
export function snapBox(b: [number, number, number, number]): [number, number, number, number] {
  const g = 20;
  return [Math.floor(b[0] * g) / g, Math.floor(b[1] * g) / g, Math.ceil(b[2] * g) / g, Math.ceil(b[3] * g) / g];
}

export interface ApiPlace {
  name: string;
  stopId?: string;
  lat: number;
  lon: number;
  tz?: string;
}

export interface ApiSegment {
  trips: { tripId: string; displayName?: string }[];
  mode: string;
  from: ApiPlace;
  to: ApiPlace;
  departure: string;
  arrival: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  realTime: boolean;
  polyline: string;
}

export interface Seg {
  dep: number;
  arr: number;
  schedDep: number;
  schedArr: number;
  fromName: string;
  toName: string;
  realTime: boolean;
  pts: [number, number][];
  /** cumulative length in km */
  cum: number[];
  /** true when the source gave no route shape, only the two stops */
  straight: boolean;
  fromTR: boolean;
  toTR: boolean;
}

export interface Trip {
  id: string;
  /** number or line as the source shows it */
  number: string;
  /** documented train name (e.g. DOĞU EKSPRESİ), empty when the source has none */
  title: string;
  category: Category;
  kind: Kind;
  feed: string;
  serviceDay: string;
  international: boolean;
  /** the timetable itself runs between 00:00 and 05:00 local time */
  overnight: boolean;
  realTime: boolean;
  segs: Seg[];
  /** stops of a service that comes from the built-in timetable snapshot, not from Transitous */
  staticLeg?: ApiLeg;
}

export interface Position {
  lat: number;
  lon: number;
  moving: boolean;
  seg: Seg;
}

export function parseTripId(id: string): { serviceDay: string; feed: string; rest: string } | null {
  const m = /^(\d{8})_\d{2}:\d{2}_([^_]+)_(.+)$/.exec(id);
  if (!m) return null;
  return { serviceDay: m[1] ?? "", feed: m[2] ?? "", rest: m[3] ?? "" };
}

const TCDD_MODE: Record<string, Category> = {
  HIGHSPEED_RAIL: "hs",
  LONG_DISTANCE: "ld",
  NIGHT_RAIL: "ld",
  REGIONAL_RAIL: "reg",
  REGIONAL_FAST_RAIL: "reg",
};

const CITY_MODE: Record<string, Category> = { SUBWAY: "metro", METRO: "metro", TRAM: "tram", BUS: "city" };
const NOT_CITY = new Set([TCDD_FEED, "tr-flixbus"]);

/**
 * Whitelist. Long-distance rail only from the TCDD feed; commuter rail only as the Gaziray line
 * of the Gaziantep feed (other commuter lines come from commuter.ts, so nothing shows twice);
 * coaches when the source itself marks them as coaches; metro, trams and city buses only from
 * Turkish city feeds (tr-…). Everything else returns null: foreign railways, ferries (no valid
 * open Turkish feed) and a Russian feed that lists flights to Turkish airports as buses.
 */
export function classify(mode: string, feed: string, name: string): Category | null {
  if (mode === "COACH") return "coach";
  if (feed === TCDD_FEED) return TCDD_MODE[mode] ?? null;
  if (!feed.startsWith("tr-") || NOT_CITY.has(feed)) return null;
  if (feed === GAZIANTEP_FEED && mode === "REGIONAL_RAIL") return /^Gr\d/.test(name) ? "sub" : null;
  // The Erzurum feed labels some of its city bus lines as rail.
  if (feed === "tr-erzurum" && mode === "REGIONAL_RAIL") return "city";
  return CITY_MODE[mode] ?? null;
}

export function decodePolyline(str: string, precision: number): [number, number][] {
  const factor = 10 ** precision;
  const out: [number, number][] = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let shift = 0;
      let result = 0;
      let byte: number;
      do {
        byte = str.charCodeAt(i++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && i < str.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += delta;
      else lon += delta;
    }
    out.push([lat / factor, lon / factor]);
  }
  return out;
}

/** Distance in km (equirectangular, fine for stop-to-stop pieces). */
export function distKm(a: [number, number], b: [number, number]): number {
  const k = Math.cos(((a[0] + b[0]) / 2) * (Math.PI / 180));
  const dy = a[0] - b[0];
  const dx = (a[1] - b[1]) * k;
  return Math.sqrt(dx * dx + dy * dy) * 111.195;
}

export function makeSeg(s: ApiSegment, precision: number): Seg {
  let pts = s.polyline ? decodePolyline(s.polyline, precision) : [];
  const straight = pts.length < 3;
  if (pts.length < 2) pts = [[s.from.lat, s.from.lon], [s.to.lat, s.to.lon]];
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    cum.push((cum[i - 1] ?? 0) + (a && b ? distKm(a, b) : 0));
  }
  return {
    dep: Date.parse(s.departure),
    arr: Date.parse(s.arrival),
    schedDep: Date.parse(s.scheduledDeparture),
    schedArr: Date.parse(s.scheduledArrival),
    fromName: s.from.name,
    toName: s.to.name,
    realTime: s.realTime,
    pts,
    cum,
    straight,
    // The source gives every stop its own time zone; no neighbour of Turkey uses Europe/Istanbul.
    fromTR: s.from.tz === TZ,
    toTR: s.to.tz === TZ,
  };
}

export type TripMemory = Map<string, { tr: boolean; intl: boolean }>;

/**
 * Turns raw map segments into trips. `memory` keeps, for the session, what was already
 * proven about a trip (stopped in Turkey, stopped abroad).
 */
export function buildTrips(segments: ApiSegment[], memory: TripMemory, precision = 5): Trip[] {
  const byId = new Map<string, Trip>();
  for (const s of segments) {
    for (const t of s.trips) {
      const parsed = parseTripId(t.tripId);
      if (!parsed) continue;
      const shown = t.displayName?.trim() || "";
      const category = classify(s.mode, parsed.feed, shown);
      if (!category) continue;
      const seg = makeSeg(s, precision);
      if (!Number.isFinite(seg.dep) || !Number.isFinite(seg.arr)) continue;
      let trip = byId.get(t.tripId);
      if (!trip) {
        const known = parsed.feed === TCDD_FEED ? TCDD_TRIPS[parsed.rest] : undefined;
        const flags = known?.[1] ?? 0;
        trip = {
          id: t.tripId,
          number: shown || "bez označení",
          title: known?.[0] ?? "",
          category,
          kind: KIND_OF[category],
          feed: parsed.feed,
          serviceDay: parsed.serviceDay,
          international: (flags & 2) !== 0,
          overnight: (flags & 1) !== 0,
          realTime: false,
          segs: [],
        };
        byId.set(t.tripId, trip);
      }
      if (!trip.segs.some((x) => x.dep === seg.dep && x.fromName === seg.fromName)) trip.segs.push(seg);
      if (seg.realTime) trip.realTime = true;
    }
  }
  const out: Trip[] = [];
  for (const trip of byId.values()) {
    trip.segs.sort((a, b) => a.dep - b.dep);
    const mem = memory.get(trip.id) ?? { tr: false, intl: false };
    if (trip.segs.some((s) => s.fromTR || s.toTR)) mem.tr = true;
    if (trip.kind === "bus" && trip.segs.some((s) => !s.fromTR || !s.toTR)) mem.intl = true;
    memory.set(trip.id, mem);
    // Coaches also come from Europe-wide feeds: keep only those proven to stop in Turkey.
    if (trip.kind === "bus" && !mem.tr) continue;
    if (mem.intl) trip.international = true;
    out.push(trip);
  }
  return out;
}

const WAIT_BEFORE_MS = 180_000;
const HOLD_AFTER_MS = 120_000;

function at(seg: Seg, end: "from" | "to"): Position | null {
  const p = end === "from" ? seg.pts[0] : seg.pts[seg.pts.length - 1];
  return p ? { lat: p[0], lon: p[1], moving: false, seg } : null;
}

/** Estimated position at `now`: interpolation along the segment between two documented stop times. */
export function positionAt(trip: Trip, now: number): Position | null {
  for (let i = 0; i < trip.segs.length; i++) {
    const seg = trip.segs[i];
    if (!seg) continue;
    if (now < seg.dep) {
      return i > 0 || seg.dep - now <= WAIT_BEFORE_MS ? at(seg, "from") : null;
    }
    if (now <= seg.arr) {
      const span = seg.arr - seg.dep;
      const total = seg.cum[seg.cum.length - 1] ?? 0;
      if (span <= 0 || total <= 0) return at(seg, "from");
      const target = ((now - seg.dep) / span) * total;
      let k = 1;
      while (k < seg.cum.length - 1 && (seg.cum[k] ?? 0) < target) k++;
      const a = seg.pts[k - 1];
      const b = seg.pts[k];
      const ca = seg.cum[k - 1] ?? 0;
      const cb = seg.cum[k] ?? 0;
      if (!a || !b) return at(seg, "from");
      const f = cb > ca ? (target - ca) / (cb - ca) : 0;
      return { lat: a[0] + (b[0] - a[0]) * f, lon: a[1] + (b[1] - a[1]) * f, moving: true, seg };
    }
  }
  const last = trip.segs[trip.segs.length - 1];
  return last && now - last.arr <= HOLD_AFTER_MS ? at(last, "to") : null;
}

/** Average speed between the two stops of a segment, computed from its length and times. Null when unknown. */
export function avgSpeedKmh(seg: Seg): number | null {
  const hours = (seg.arr - seg.dep) / 3_600_000;
  const km = seg.cum[seg.cum.length - 1] ?? 0;
  if (hours <= 0 || km <= 0) return null;
  return Math.round(km / hours);
}

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const timeFmt = new Intl.DateTimeFormat("cs-CZ", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const timeSecFmt = new Intl.DateTimeFormat("cs-CZ", {
  timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit",
});
const dateFmt = new Intl.DateTimeFormat("cs-CZ", {
  timeZone: TZ, weekday: "short", day: "numeric", month: "numeric", year: "numeric",
});

function parts(ms: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of partsFmt.formatToParts(ms)) out[p.type] = p.value;
  return out;
}

/** Wall-clock time in Turkey as "YYYY-MM-DDTHH:mm" (the form of a datetime-local input). */
export function toWall(ms: number): string {
  const p = parts(ms);
  return `${p["year"]}-${p["month"]}-${p["day"]}T${p["hour"]}:${p["minute"]}`;
}

/** Turkish wall-clock "YYYY-MM-DDTHH:mm" to a UTC timestamp; null when malformed. */
export function fromWall(wall: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(wall);
  if (!m) return null;
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  if (!Number.isFinite(guess)) return null;
  const p = parts(guess);
  const asUtc = Date.UTC(
    Number(p["year"]), Number(p["month"]) - 1, Number(p["day"]),
    Number(p["hour"]), Number(p["minute"]), Number(p["second"]),
  );
  return guess - (asUtc - guess);
}

export const fmtTime = (ms: number) => timeFmt.format(ms);
export const fmtTimeSec = (ms: number) => timeSecFmt.format(ms);
export const fmtDate = (ms: number) => dateFmt.format(ms);
/** Local Turkish calendar day as YYYYMMDD, the same form as the service day. */
export const localDay = (ms: number) => toWall(ms).slice(0, 10).replaceAll("-", "");
/** Night hours 00:00–04:59 Turkish time. */
export const isNightHour = (ms: number) => Number(toWall(ms).slice(11, 13)) < 5;

/** Calendar days between the service day and the local day of a stop time (0, 1, 2 …). */
export function dayOffset(serviceDay: string, ms: number): number {
  const toUtc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)));
  return Math.round((toUtc(localDay(ms)) - toUtc(serviceDay)) / 86_400_000);
}

export function delayMinutes(real: number, sched: number): number {
  return Math.round((real - sched) / 60_000);
}
