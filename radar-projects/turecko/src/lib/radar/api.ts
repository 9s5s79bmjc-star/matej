// Browser-side client of the Transitous (MOTIS 2) API. Called straight from the browser:
// the API allows it (CORS *) and identifies the app by its Referer. No key, no backend.
import type { ApiSegment } from "./core";

const API = "https://api.transitous.org/api/v6";
// Zoom 8 is the highest level the whole-country query accepts; it returns rail and coaches, no city buses.
const ZOOM = 8;
export const PRECISION = 5;
const BBOX_MIN = "35.8,25.6";
const BBOX_MAX = "42.2,44.9";
/** One whole-country request per this interval; the source is volunteer-run. */
export const POLL_MS = 300_000;

export class SourceError extends Error {}

// Every request goes through one queue with a pause in between: the source is volunteer-run
// and answers parallel requests with 429.
let chain: Promise<unknown> = Promise.resolve();
const pause = () => new Promise((r) => setTimeout(r, 400));
function queued<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.then(pause, pause);
  return run;
}

const getJson = (url: string) => queued(() => getJsonNow(url));

async function getJsonNow(url: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: "application/json" } });
  } catch {
    throw new SourceError("síťová chyba");
  }
  if (!res.ok) throw new SourceError(`HTTP ${res.status}`);
  return res.json();
}

/** Segments on the road around `at` (the radar clock, real or chosen). */
export async function fetchSegments(at: number): Promise<{ segments: ApiSegment[]; fetchedAt: number; at: number }> {
  const p = new URLSearchParams({
    zoom: String(ZOOM),
    precision: String(PRECISION),
    min: BBOX_MIN,
    max: BBOX_MAX,
    startTime: new Date(at - 60_000).toISOString(),
    endTime: new Date(at + POLL_MS + 60_000).toISOString(),
  });
  const data = await getJson(`${API}/map/trips?${p}`);
  if (!Array.isArray(data)) throw new SourceError("neočekávaný formát odpovědi");
  return { segments: data as ApiSegment[], fetchedAt: Date.now(), at };
}

/** Thrown when the visible area holds more services than the source returns at once. */
export const TOO_MANY = "HTTP 422";

/** City transit (metro, trams, buses) around `at` inside one box [south, west, north, east]. */
export async function fetchCitySegments(
  at: number, box: [number, number, number, number],
): Promise<{ segments: ApiSegment[]; fetchedAt: number }> {
  const p = new URLSearchParams({
    zoom: "12",
    precision: String(PRECISION),
    min: `${box[0]},${box[1]}`,
    max: `${box[2]},${box[3]}`,
    startTime: new Date(at - 60_000).toISOString(),
    endTime: new Date(at + POLL_MS + 60_000).toISOString(),
  });
  const data = await getJson(`${API}/map/trips?${p}`);
  if (!Array.isArray(data)) throw new SourceError("neočekávaný formát odpovědi");
  return { segments: data as ApiSegment[], fetchedAt: Date.now() };
}

export interface ApiStop {
  name: string;
  stopId?: string;
  arrival?: string;
  departure?: string;
  scheduledArrival?: string;
  scheduledDeparture?: string;
  track?: string;
  scheduledTrack?: string;
  cancelled?: boolean;
  lat?: number;
  lon?: number;
  /** timing point of the official timetable with no dwell (the train passes or stops only briefly) */
  pass?: boolean;
}

export interface ApiLeg {
  from: ApiStop;
  to: ApiStop;
  intermediateStops?: ApiStop[];
  headsign?: string;
  agencyName?: string;
  agencyUrl?: string;
  routeShortName?: string;
  routeLongName?: string;
  tripShortName?: string;
  displayName?: string;
  realTime?: boolean;
  cancelled?: boolean;
}

export async function fetchTrip(tripId: string): Promise<{ leg: ApiLeg; fetchedAt: number }> {
  const data = (await getJson(`${API}/trip?tripId=${encodeURIComponent(tripId)}`)) as {
    legs?: ApiLeg[];
  };
  const leg = data.legs?.[0];
  if (!leg?.from || !leg.to) throw new SourceError("spoj ve zdroji nenalezen");
  return { leg, fetchedAt: Date.now() };
}

export interface BoardRow {
  time: number;
  sched: number;
  line: string;
  to: string;
  mode: string;
  realTime: boolean;
  track?: string;
  cancelled?: boolean;
  /** name of the stop the row leaves from, when the board covers several stops */
  stop?: string;
}

interface ApiStopTime {
  place?: ApiStop;
  mode?: string;
  realTime?: boolean;
  headsign?: string;
  displayName?: string;
  routeShortName?: string;
  tripTo?: { name?: string };
  cancelled?: boolean;
  tripCancelled?: boolean;
}

/** Next departures from one stop of the source, from `at` on; with `radius` (m) also from the stops around it. */
export async function fetchStopTimes(
  stopId: string, at: number, radius?: number,
): Promise<{ rows: BoardRow[]; fetchedAt: number }> {
  const p = new URLSearchParams({ stopId, time: new Date(at).toISOString(), n: radius ? "40" : "20" });
  if (radius) p.set("radius", String(radius));
  const data = (await getJson(`${API}/stoptimes?${p}`)) as { stopTimes?: ApiStopTime[] };
  if (!Array.isArray(data.stopTimes)) throw new SourceError("neočekávaný formát odpovědi");
  const rows: BoardRow[] = [];
  for (const s of data.stopTimes) {
    const dep = s.place?.departure ?? s.place?.scheduledDeparture;
    if (!dep) continue;
    const row: BoardRow = {
      time: Date.parse(dep),
      sched: Date.parse(s.place?.scheduledDeparture ?? dep),
      line: s.displayName || s.routeShortName || "",
      to: s.headsign || s.tripTo?.name || "",
      mode: s.mode ?? "",
      realTime: s.realTime === true,
    };
    const track = s.place?.track ?? s.place?.scheduledTrack;
    if (track) row.track = track;
    if (radius && s.place?.name) row.stop = s.place.name;
    if (s.cancelled || s.tripCancelled || s.place?.cancelled) row.cancelled = true;
    rows.push(row);
  }
  return { rows, fetchedAt: Date.now() };
}

/** Radius (m) of the board of a station that the source knows only by its position. */
export const NEARBY_M = 300;

/**
 * Departures of the source around a point: one request for the stops next to it, one for the
 * departures of the nearest stop and the stops within NEARBY_M of it. Empty when no stop is near.
 */
export async function fetchNearbyStopTimes(
  lat: number, lon: number, at: number,
): Promise<{ rows: BoardRow[]; fetchedAt: number }> {
  const d = 0.003;
  const p = new URLSearchParams({ min: `${lat - d},${lon - d * 1.3}`, max: `${lat + d},${lon + d * 1.3}` });
  const stops = await getJson(`${API.replace(/v\d+$/, "v1")}/map/stops?${p}`);
  if (!Array.isArray(stops)) throw new SourceError("neočekávaný formát odpovědi");
  let best: { id: string; d: number } | null = null;
  for (const s of stops as { stopId?: string; lat?: number; lon?: number }[]) {
    // Only Turkish feeds pass the whitelist; other feeds here list flights as buses.
    if (!s.stopId?.startsWith("tr-") || s.lat === undefined || s.lon === undefined) continue;
    const dist = (s.lat - lat) ** 2 + ((s.lon - lon) * 0.76) ** 2;
    if (!best || dist < best.d) best = { id: s.stopId, d: dist };
  }
  if (!best) return { rows: [], fetchedAt: Date.now() };
  return fetchStopTimes(best.id, at, NEARBY_M);
}
