import { decodeGtfsRt, type RtFeed, type RtVehicle } from "./gtfsrt";
import { distMeters } from "./position";
import type {
  Board,
  BoardRow,
  Cat,
  Place,
  Seg,
  Snapshot,
  SourceStatus,
  StopLite,
  StopsResult,
  TripDetail,
  TripStop,
  Veh,
} from "./radar-types";

// Riga and its immediate region (Jūrmala, Olaine, Salaspils, Ogre, Saulkrasti, Sigulda side).
export const REGION = { minLat: 56.7, maxLat: 57.3, minLon: 23.45, maxLon: 24.85 };

const TRANSITOUS = "https://api.transitous.org/api";
const GTFS_RT_URL = "https://rt.pieturas.lv/gtfs-rt.pb";
const USER_AGENT = "MHD-Riga-Radar/1.0 (non-commercial transit map; https://lovable.dev)";
const LV_FEED = "lv-pieturas";

// The timetable answer is large (it includes far-away services that only cross the area),
// so it is asked for less often than the small GPS feed. Each answer covers the next
// SCHEDULE_WINDOW_MS, and is used no longer than SCHEDULE_KEEP_MS.
const SCHEDULE_TTL_MS = 30_000;
const SCHEDULE_WINDOW_MS = 180_000;
const SCHEDULE_KEEP_MS = 100_000;
const GPS_TTL_MS = 10_000;
const GPS_KEEP_MS = 60_000;
const RETRY_MS = 5_000;
const STOPS_TTL_MS = 12 * 3600_000;
const GPS_KEEP_SECONDS = 300;

const RAIL_MODES = new Set([
  "RAIL",
  "REGIONAL_RAIL",
  "REGIONAL_FAST_RAIL",
  "SUBURBAN",
  "LONG_DISTANCE",
  "NIGHT_RAIL",
  "HIGHSPEED_RAIL",
  "METRO",
]);
const DROPPED_MODES = new Set(["AIRPLANE", "SUBWAY"]); // Riga has no metro; flights are not public transport here.

function inRegion(lat: number, lon: number): boolean {
  return (
    lat >= REGION.minLat && lat <= REGION.maxLat && lon >= REGION.minLon && lon <= REGION.maxLon
  );
}

function sec(iso: unknown): number | null {
  if (typeof iso !== "string") return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.round(ms / 1000) : null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function strOrNull(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}

/** Splits a Transitous trip id: `YYYYMMDD_HH:MM_<feed>_<gtfs trip id>`. */
export function parseTripId(
  tripId: string,
): { date: string; feed: string; gtfsId: string } | null {
  const m = /^(\d{8})_\d{2}:\d{2}_([^_]+)_(.+)$/.exec(tripId);
  if (!m) return null;
  return { date: m[1] ?? "", feed: m[2] ?? "", gtfsId: m[3] ?? "" };
}

function opOf(feed: string, gtfsId: string): string {
  if (feed !== LV_FEED) return feed;
  return gtfsId.split("-")[0] ?? "";
}

export function categorize(mode: string, feed: string, gtfsId: string): Cat | null {
  if (DROPPED_MODES.has(mode)) return null;
  if (feed === LV_FEED && gtfsId.startsWith("rs-")) {
    if (gtfsId.startsWith("rs-TROL")) return "trolleybus";
    if (gtfsId.startsWith("rs-TRAM")) return "tram";
    if (mode === "TRAM") return "tram";
    return "bus";
  }
  if (RAIL_MODES.has(mode)) return "train";
  if (mode === "TRAM") return "tram";
  if (mode === "FERRY") return "ferry";
  if (mode === "COACH") return "coach";
  if (mode === "BUS") return "regional";
  return "other";
}

async function fetchWithTimeout(url: string, accept: string): Promise<Response> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: accept },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

async function transitous(path: string, params: Record<string, string>): Promise<unknown> {
  const qs = new URLSearchParams(params).toString();
  const res = await fetchWithTimeout(`${TRANSITOUS}${path}?${qs}`, "application/json");
  return res.json();
}

function errText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  console.error("radar source error:", msg);
  if (/timeout|aborted/i.test(msg)) return "zdroj neodpověděl včas";
  const http = /HTTP (\d+)/.exec(msg);
  if (http) return `zdroj vrátil chybu ${http[1]}`;
  return "zdroj není dostupný";
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null;

const rigaDateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Riga",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function lineFromRoute(v: RtVehicle): string {
  const prefix = v.tripId.split("-")[0] ?? "";
  if (prefix === "rs") {
    const m = /_(?:bus|trol|tram|nightbus|minibus)_(.+)$/.exec(v.routeId);
    return m?.[1] ?? "";
  }
  if (prefix === "pv") return v.tripId.slice(3);
  if (prefix === "js") return v.routeId.slice(3);
  return "";
}

function catFromRt(v: RtVehicle): Cat {
  const prefix = v.tripId.split("-")[0] ?? "";
  if (prefix === "rs") {
    if (v.routeId.includes("_trol_")) return "trolleybus";
    if (v.routeId.includes("_tram_")) return "tram";
    return "bus";
  }
  if (prefix === "pv") return "train";
  if (prefix === "") return "other";
  return "regional";
}

/** The timetable part of a snapshot: every running section in the region, without GPS. */
export interface Schedule {
  places: Place[];
  vehicles: Veh[];
}

/**
 * Start time of a trip the way the timetable source writes it in trip ids: the clock
 * time counted from the service day, so a trip that starts at 03:00 after midnight
 * of service day D is "27:00" on D.
 */
export function gtfsStartTime(startDate: string, epoch: number): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(startDate);
  if (!m) return null;
  const parts: Record<string, number> = {};
  for (const part of rigaDateTime.formatToParts(new Date(epoch * 1000))) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  const local = Date.UTC(parts["year"] ?? 0, (parts["month"] ?? 1) - 1, parts["day"] ?? 1);
  const service = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const days = Math.round((local - service) / 86_400_000);
  if (days < 0 || days > 1) return null;
  const hh = ((parts["hour"] ?? 0) % 24) + 24 * days;
  return `${String(hh).padStart(2, "0")}:${String(parts["minute"] ?? 0).padStart(2, "0")}`;
}

const DUPLICATE_STOP_METERS = 1500;

/**
 * One long-distance service can reach the timetable source through several feeds
 * (the operator's, a partner's, a national aggregator's). It is one vehicle, so it is
 * drawn once: sections from different feeds with the same scheduled times between
 * the same two places are the same service.
 */
function dropCrossFeedDuplicates(vehicles: Veh[], places: Place[]): Veh[] {
  const feedOf = (v: Veh) => parseTripId(v.id)?.feed ?? "";
  const rank = (v: Veh) => (feedOf(v) === LV_FEED ? 0 : v.rt ? 1 : 2);
  const near = (x: number, y: number) => {
    const p = places[x];
    const q = places[y];
    return !!p && !!q && distMeters([p.lat, p.lon], [q.lat, q.lon]) < DUPLICATE_STOP_METERS;
  };
  const kept = new Map<string, { v: Veh; s: Seg }[]>();
  const dropped = new Set<Veh>();
  for (const v of [...vehicles].sort((x, y) => rank(x) - rank(y))) {
    const feed = feedOf(v);
    const isDup = v.segs.some((s) =>
      (kept.get(`${s.sd}|${s.sa}`) ?? []).some(
        (o) =>
          feedOf(o.v) !== feed &&
          (o.v.cat === "train") === (v.cat === "train") &&
          near(s.f, o.s.f) &&
          near(s.t, o.s.t),
      ),
    );
    if (isDup) {
      dropped.add(v);
      continue;
    }
    for (const s of v.segs) {
      const key = `${s.sd}|${s.sa}`;
      const list = kept.get(key);
      if (list) list.push({ v, s });
      else kept.set(key, [{ v, s }]);
    }
  }
  return dropped.size ? vehicles.filter((v) => !dropped.has(v)) : vehicles;
}

export function buildSchedule(trips: unknown): Schedule {
  const places: Place[] = [];
  const placeIdx = new Map<string, number>();
  const placeOf = (p: Rec): number => {
    const id = str(p["stopId"]);
    const known = placeIdx.get(id);
    if (known !== undefined) return known;
    const idx = places.length;
    places.push({
      id,
      n: str(p["name"]),
      lat: Number(p["lat"]),
      lon: Number(p["lon"]),
      tr: strOrNull(p["track"]),
    });
    placeIdx.set(id, idx);
    return idx;
  };

  const byTrip = new Map<string, Veh>();
  if (Array.isArray(trips)) {
    for (const raw of trips) {
      if (!isRec(raw)) continue;
      const from = raw["from"];
      const to = raw["to"];
      const tripList = raw["trips"];
      if (!isRec(from) || !isRec(to) || !Array.isArray(tripList)) continue;
      const first: unknown = tripList[0];
      if (!isRec(first)) continue;
      const tripId = str(first["tripId"]);
      const parsed = parseTripId(tripId);
      if (!parsed) continue;
      // The source also returns far-away services whose straight line merely crosses the area.
      const fromIn = inRegion(Number(from["lat"]), Number(from["lon"]));
      const toIn = inRegion(Number(to["lat"]), Number(to["lon"]));
      if (!fromIn && !toIn) continue;
      const cat = categorize(str(raw["mode"]), parsed.feed, parsed.gtfsId);
      if (!cat) continue;
      const d = sec(raw["departure"]);
      const a = sec(raw["arrival"]);
      if (d === null || a === null) continue;
      const seg: Seg = {
        d,
        a,
        sd: sec(raw["scheduledDeparture"]) ?? d,
        sa: sec(raw["scheduledArrival"]) ?? a,
        f: placeOf(from),
        t: placeOf(to),
        p: str(raw["polyline"]),
      };
      let veh = byTrip.get(tripId);
      if (!veh) {
        veh = {
          id: tripId,
          tripId,
          line: str(first["routeShortName"]) || str(first["displayName"]),
          cat,
          op: opOf(parsed.feed, parsed.gtfsId),
          rt: raw["realTime"] === true,
          segs: [],
          gps: null,
        };
        byTrip.set(tripId, veh);
      }
      veh.segs.push(seg);
    }
  }
  for (const v of byTrip.values()) v.segs.sort((x, y) => x.d - y.d);
  return { places, vehicles: dropCrossFeedDuplicates([...byTrip.values()], places) };
}

/** Adds the real GPS fixes to the timetable trips; each physical vehicle is drawn once. */
export function composeSnapshot(
  nowMs: number,
  schedule: Schedule | null,
  scheduleStatus: SourceStatus,
  feed: RtFeed | null,
  gpsStatus: SourceStatus,
): Snapshot {
  const now = Math.round(nowMs / 1000);
  const vehicles: Veh[] = [];
  const byGtfs = new Map<string, Veh>();
  for (const v of schedule?.vehicles ?? []) {
    const copy: Veh = { ...v, gps: null };
    vehicles.push(copy);
    const parsed = parseTripId(copy.id);
    if (parsed?.feed === LV_FEED) byGtfs.set(`${parsed.date}|${parsed.gtfsId}`, copy);
  }

  if (feed) {
    const seenVid = new Set<string>();
    const seenGpsOnly = new Set<string>();
    // Newest fix first, so a vehicle reported twice keeps its newest position.
    for (const rv of [...feed.vehicles].sort((x, y) => y.ts - x.ts)) {
      if (!inRegion(rv.lat, rv.lon)) continue;
      if (rv.ts <= 0 || feed.timestamp - rv.ts > GPS_KEEP_SECONDS) continue;
      if (rv.vid) {
        if (seenVid.has(rv.vid)) continue;
        seenVid.add(rv.vid);
      }
      const gps = {
        lat: rv.lat,
        lon: rv.lon,
        ts: rv.ts,
        speed: rv.speed,
        bearing: rv.bearing,
        vid: rv.vid,
        label: rv.label,
      };
      const matched = rv.tripId ? byGtfs.get(`${rv.startDate}|${rv.tripId}`) : undefined;
      if (matched && !matched.gps) {
        matched.gps = gps;
        continue;
      }
      // A vehicle the live feed reports whose trip is not in the timetable window
      // (for example waiting at a terminus): shown from its real GPS fix only.
      const id = `gps:${rv.vid || rv.tripId}`;
      if (seenGpsOnly.has(id)) continue;
      seenGpsOnly.add(id);
      let tripId: string | null = null;
      const fs = rv.tripId ? feed.firstStops.get(rv.tripId) : undefined;
      if (fs && fs.seq <= 1 && rv.startDate) {
        const start = gtfsStartTime(rv.startDate, fs.time - fs.delay);
        if (start) tripId = `${rv.startDate}_${start}_${LV_FEED}_${rv.tripId}`;
      }
      vehicles.push({
        id,
        tripId,
        line: lineFromRoute(rv),
        cat: catFromRt(rv),
        op: rv.tripId.split("-")[0] ?? "",
        rt: true,
        segs: [],
        gps,
      });
    }
  }
  return {
    now,
    places: schedule?.places ?? [],
    vehicles,
    schedule: scheduleStatus,
    gps: gpsStatus,
  };
}

/** One-shot build from raw source answers (used by the tests). */
export function buildSnapshot(
  nowMs: number,
  trips: unknown,
  tripsErr: string | null,
  feed: RtFeed | null,
  feedErr: string | null,
): Snapshot {
  const now = Math.round(nowMs / 1000);
  return composeSnapshot(
    nowMs,
    tripsErr === null ? buildSchedule(trips) : null,
    { ok: tripsErr === null, error: tripsErr, fetchedAt: now, dataTs: tripsErr === null ? now : null },
    feed,
    { ok: feedErr === null, error: feedErr, fetchedAt: now, dataTs: feed ? feed.timestamp : null },
  );
}

// Short server cache. Only finished values are kept here, never a pending request:
// each request that finds the cache stale makes its own call.
interface Slot<T> {
  good: { at: number; value: T } | null;
  fail: { at: number; error: string } | null;
}
const scheduleSlot: Slot<Schedule> = { good: null, fail: null };
const feedSlot: Slot<RtFeed> = { good: null, fail: null };

async function refresh<T>(slot: Slot<T>, ttlMs: number, load: () => Promise<T>): Promise<void> {
  const now = Date.now();
  if (slot.good && now - slot.good.at < ttlMs) return;
  if (slot.fail && now - slot.fail.at < RETRY_MS) return;
  try {
    const value = await load();
    slot.good = { at: Date.now(), value };
    slot.fail = null;
  } catch (e) {
    slot.fail = { at: Date.now(), error: errText(e) };
  }
}

function statusOfSlot<T>(slot: Slot<T>, keepMs: number, nowMs: number, dataTs: (v: T) => number) {
  const good = slot.good && nowMs - slot.good.at < keepMs ? slot.good : null;
  const status: SourceStatus = good
    ? { ok: true, error: null, fetchedAt: Math.round(good.at / 1000), dataTs: dataTs(good.value) }
    : {
        ok: false,
        error: slot.fail?.error ?? "zdroj není dostupný",
        fetchedAt: Math.round((slot.fail?.at ?? nowMs) / 1000),
        dataTs: null,
      };
  return { value: good ? good.value : null, status };
}

async function loadSchedule(): Promise<Schedule> {
  const nowMs = Date.now();
  const raw = await transitous("/v6/map/trips", {
    min: `${REGION.minLat},${REGION.maxLon}`,
    max: `${REGION.maxLat},${REGION.minLon}`,
    startTime: new Date(nowMs - 30_000).toISOString(),
    endTime: new Date(nowMs + SCHEDULE_WINDOW_MS).toISOString(),
    zoom: "16",
    precision: "5",
    language: "en",
  });
  if (!Array.isArray(raw)) throw new Error("unexpected answer");
  return buildSchedule(raw);
}

async function loadFeed(): Promise<RtFeed> {
  const res = await fetchWithTimeout(GTFS_RT_URL, "application/octet-stream");
  return decodeGtfsRt(new Uint8Array(await res.arrayBuffer()));
}

export async function getSnapshotData(): Promise<Snapshot> {
  await Promise.all([
    refresh(scheduleSlot, SCHEDULE_TTL_MS, loadSchedule),
    refresh(feedSlot, GPS_TTL_MS, loadFeed),
  ]);
  const nowMs = Date.now();
  const sched = statusOfSlot(scheduleSlot, SCHEDULE_KEEP_MS, nowMs, () =>
    Math.round((scheduleSlot.good?.at ?? nowMs) / 1000),
  );
  const gps = statusOfSlot(feedSlot, GPS_KEEP_MS, nowMs, (f) => f.timestamp);
  return composeSnapshot(nowMs, sched.value, sched.status, gps.value, gps.status);
}

function tripStop(p: Rec, legLive: boolean): TripStop {
  const reason = str(p["departureTimestampReason"]) || str(p["arrivalTimestampReason"]);
  return {
    id: str(p["stopId"]),
    n: str(p["name"]),
    desc: strOrNull(p["description"]),
    tr: strOrNull(p["track"]) ?? strOrNull(p["scheduledTrack"]),
    arr: sec(p["arrival"]),
    dep: sec(p["departure"]),
    sArr: sec(p["scheduledArrival"]),
    sDep: sec(p["scheduledDeparture"]),
    live: legLive && reason !== "" && reason !== "NO_RT_DATA",
    cancelled: p["cancelled"] === true,
  };
}

export async function getTripData(tripId: string): Promise<TripDetail> {
  try {
    const data = await transitous("/v6/trip", {
      tripId,
      joinInterlinedLegs: "false",
      detailedLegs: "false",
      language: "en",
    });
    const legs = isRec(data) && Array.isArray(data["legs"]) ? data["legs"].filter(isRec) : [];
    const leg = legs.find((l) => l["tripId"] === tripId) ?? legs[0];
    if (!leg) return { ok: false, error: "zdroj spoj nevrátil" };
    const live = leg["realTime"] === true;
    const stops: TripStop[] = [];
    if (isRec(leg["from"])) stops.push(tripStop(leg["from"], live));
    if (Array.isArray(leg["intermediateStops"])) {
      for (const s of leg["intermediateStops"]) if (isRec(s)) stops.push(tripStop(s, live));
    }
    if (isRec(leg["to"])) stops.push(tripStop(leg["to"], live));
    const parsed = parseTripId(tripId);
    const alerts: string[] = [];
    if (Array.isArray(leg["alerts"])) {
      for (const a of leg["alerts"]) {
        if (!isRec(a)) continue;
        const text = [str(a["headerText"]), str(a["descriptionText"])].filter(Boolean).join(": ");
        if (text && !alerts.includes(text)) alerts.push(text);
      }
    }
    return {
      ok: true,
      tripId,
      agency: str(leg["agencyName"]),
      line: str(leg["routeShortName"]) || str(leg["displayName"]),
      longName: str(leg["routeLongName"]),
      headsign: str(leg["headsign"]),
      cat: categorize(str(leg["mode"]), parsed?.feed ?? "", parsed?.gtfsId ?? "") ?? "other",
      realTime: live,
      cancelled: leg["cancelled"] === true,
      stops,
      alerts,
      fetchedAt: Math.round(Date.now() / 1000),
    };
  } catch (e) {
    return { ok: false, error: errText(e) };
  }
}

export async function getBoardData(stopId: string): Promise<Board> {
  try {
    const data = await transitous("/v6/stoptimes", { stopId, n: "40", language: "en" });
    const list = isRec(data) && Array.isArray(data["stopTimes"]) ? data["stopTimes"] : [];
    const rows: BoardRow[] = [];
    for (const st of list) {
      if (!isRec(st) || !isRec(st["place"])) continue;
      const place = st["place"];
      const time = sec(place["departure"]);
      if (time === null) continue;
      const mode = str(st["mode"]);
      const tripId = str(st["tripId"]);
      const parsed = parseTripId(tripId);
      const cat = categorize(mode, parsed?.feed ?? "", parsed?.gtfsId ?? "");
      if (!cat) continue;
      const reason = str(place["departureTimestampReason"]);
      rows.push({
        tripId,
        line: str(st["routeShortName"]) || str(st["displayName"]),
        headsign: str(st["headsign"]),
        agency: str(st["agencyName"]),
        cat,
        time,
        sched: sec(place["scheduledDeparture"]) ?? time,
        live: st["realTime"] === true && reason !== "NO_RT_DATA",
        track: strOrNull(place["track"]) ?? strOrNull(place["scheduledTrack"]),
        stopName: str(place["name"]),
        stopDesc: strOrNull(place["description"]),
        cancelled: st["cancelled"] === true || st["tripCancelled"] === true,
      });
    }
    return { ok: true, rows, fetchedAt: Math.round(Date.now() / 1000) };
  } catch (e) {
    return { ok: false, error: errText(e) };
  }
}

let stopsCache: { at: number; stops: StopLite[] } | null = null;

export async function getStopsData(): Promise<StopsResult> {
  if (stopsCache && Date.now() - stopsCache.at < STOPS_TTL_MS) {
    return { ok: true, stops: stopsCache.stops };
  }
  try {
    const data = await transitous("/v6/map/stops", {
      min: `${REGION.minLat},${REGION.maxLon}`,
      max: `${REGION.maxLat},${REGION.minLon}`,
      language: "en",
    });
    const stops: StopLite[] = [];
    if (Array.isArray(data)) {
      for (const s of data) {
        if (!isRec(s)) continue;
        const modes = Array.isArray(s["modes"]) ? s["modes"] : [];
        if (modes.length > 0 && modes.every((m) => typeof m === "string" && DROPPED_MODES.has(m))) {
          continue;
        }
        const lat = Number(s["lat"]);
        const lon = Number(s["lon"]);
        const id = str(s["stopId"]);
        if (!id || !inRegion(lat, lon)) continue;
        stops.push([id, str(s["name"]), Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5]);
      }
    }
    stopsCache = { at: Date.now(), stops };
    return { ok: true, stops };
  } catch (e) {
    return { ok: false, error: errText(e) };
  }
}
