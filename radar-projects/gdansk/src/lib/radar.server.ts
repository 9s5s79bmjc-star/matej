// Server-only data layer: fetches public open data, merges it and removes duplicates.
// Sources (no key, no registration):
//  - ZTM Gdańsk open data (CC BY): real GPS positions, vehicle database, routes, carriers
//  - Transitous (MOTIS API): GTFS timetables + GTFS-RT predictions for all other operators
import type {
  DepartureBoard,
  DepartureRow,
  GpsVehicle,
  Mode,
  SchedTrip,
  Segment,
  SourceState,
  StopDto,
  TripDetail,
  TripStop,
  VehiclesPayload,
} from "./radar-types";
import { AREA, GPS_DROP_MS, GPS_FEED_MAX_AGE_MS, hasRouteShape, keepSegment } from "./radar-rules";

const UA = "MHD-Gdansk-Radar/1.0 (open-data transit map; contact via lovable.app project)";
const TRANSITOUS = "https://api.transitous.org/api";
const CKAN = "https://ckan.multimediagdansk.pl/dataset/c24aa637-3619-4dc2-a171-a23eec8f2172/resource";
const ZTM_GPS = "https://ckan2.multimediagdansk.pl/gpsPositions?v=2";
const ZTM_VEHICLES = "https://files.cloudgdansk.pl/d/otwarte-dane/ztm/baza-pojazdow.json?v=2";
const ZTM_ROUTES = `${CKAN}/22313c56-5acf-41c7-a5fd-dc5dc72b3851/download/routes.json`;
const ZTM_AGENCIES = `${CKAN}/dff5f71f-0134-4ef3-8116-73c1a8e929a5/download/agencies.json`;

export { AREA };
export const TILE_LAT = 0.02;
export const TILE_LON = 0.04;


type Json = Record<string, unknown>;

function isObj(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function str(v: unknown): string | null {
  if (typeof v === "string") return v.trim() === "" ? null : v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function time(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}
function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function describeError(e: unknown): string {
  if (e instanceof Error) {
    if (e.name === "TimeoutError" || e.name === "AbortError") return "Zdroj neodpověděl včas";
    return e.message;
  }
  return "Neznámá chyba zdroje";
}

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Zdroj vrátil chybu HTTP ${res.status}`);
  return (await res.json()) as unknown;
}

interface Entry {
  at: number;
  value?: unknown;
  pending?: Promise<unknown>;
}
const cache = new Map<string, Entry>();

/** In-memory cache; `keepStale` serves the last good value when a refresh fails. */
async function cached<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
  keepStale = false,
): Promise<T> {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && hit.value !== undefined && now - hit.at < ttlMs) return hit.value as T;
  if (hit?.pending) return hit.pending as Promise<T>;
  const pending = load()
    .then((value) => {
      cache.set(key, { at: Date.now(), value });
      return value;
    })
    .catch((e: unknown) => {
      if (keepStale && hit && hit.value !== undefined) {
        cache.set(key, { at: hit.at, value: hit.value });
        return hit.value as T;
      }
      cache.delete(key);
      throw e;
    });
  cache.set(key, { at: hit?.at ?? 0, ...(hit?.value !== undefined ? { value: hit.value } : {}), pending });
  if (cache.size > 800) {
    for (const [k, v] of cache) if (!v.pending && now - v.at > 10 * 60_000) cache.delete(k);
  }
  return pending;
}

// ---------- modes ----------

function isCityFeed(feed: string): boolean {
  const f = feed.toLowerCase();
  return f.startsWith("pl-gda") || f.startsWith("pl-gdy");
}

function motisMode(mode: string | null, line: string, feed: string, routeType?: number | null): Mode {
  if (routeType === 800 || routeType === 11) return "trolleybus";
  switch (mode) {
    case "TRAM":
      return "tram";
    case "BUS":
      return isCityFeed(feed) && /^N\d/i.test(line) ? "nightbus" : "bus";
    case "COACH":
      return "coach";
    case "SUBURBAN":
    case "SUBWAY":
    case "METRO":
      return "suburban";
    case "REGIONAL_RAIL":
    case "REGIONAL_FAST_RAIL":
    case "RAIL":
      return "regional";
    case "LONG_DISTANCE":
    case "HIGHSPEED_RAIL":
    case "NIGHT_RAIL":
      return "longdistance";
    case "FERRY":
      return "ferry";
    default:
      return "other";
  }
}

/** "20261227_04:47_pl-Gdańsk_6202612270447_41_006-01" -> feed + GTFS trip id */
export function parseTripId(tripId: string): { feed: string; gtfsId: string } | null {
  const m = /^\d{8}_\d\d:\d\d_([^_]+)_(.+)$/.exec(tripId);
  if (!m || !m[1] || !m[2]) return null;
  return { feed: m[1], gtfsId: m[2] };
}

/** ZTM GTFS trip id "<route><yyyymmdd><hhmm>_<tripNo>_<service>" */
export function parseZtmGtfsId(
  gtfsId: string,
): { route: string; hhmm: string; tripNo: string; service: string } | null {
  const m = /^(\d+)\d{8}(\d{4})_(\d+)_(.+)$/.exec(gtfsId);
  if (!m || !m[1] || !m[2] || !m[3] || !m[4]) return null;
  return { route: m[1], hhmm: m[2], tripNo: m[3], service: m[4] };
}

const warsawHm = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Warsaw",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function localHhmm(ms: number): string {
  return warsawHm.format(new Date(ms)).replace(":", "");
}

// ---------- ZTM static reference data ----------

interface VehicleInfo {
  type: string | null;
  carrier: string | null;
  model: string | null;
}
interface ZtmRef {
  vehicles: Map<string, VehicleInfo>;
  routes: Map<string, { type: string | null; agency: string | null }>;
}

async function loadZtmRef(): Promise<ZtmRef> {
  const [veh, routes, agencies] = await Promise.allSettled([
    fetchJson(ZTM_VEHICLES, 9000),
    fetchJson(ZTM_ROUTES, 9000),
    fetchJson(ZTM_AGENCIES, 9000),
  ]);
  if (veh.status === "rejected" && routes.status === "rejected") throw veh.reason;

  const vehicles = new Map<string, VehicleInfo>();
  if (veh.status === "fulfilled" && isObj(veh.value)) {
    for (const r of arr(veh.value["results"])) {
      if (!isObj(r)) continue;
      const code = str(r["vehicleCode"]);
      if (!code) continue;
      const brand = str(r["brand"]);
      const model = str(r["model"]);
      const year = num(r["productionYear"]);
      const label = [brand, model].filter(Boolean).join(" ");
      vehicles.set(code, {
        type: str(r["transportationType"]),
        carrier: str(r["carrirer"]) ?? str(r["carrier"]),
        model: label ? (year ? `${label} (${year})` : label) : null,
      });
    }
  }

  const agencyNames = new Map<string, string>();
  if (agencies.status === "fulfilled" && isObj(agencies.value)) {
    for (const a of arr(agencies.value["agency"])) {
      if (!isObj(a)) continue;
      const id = str(a["agencyId"]);
      const name = str(a["agencyName"]);
      if (id && name) agencyNames.set(id, name);
    }
  }

  const routeMap = new Map<string, { type: string | null; agency: string | null }>();
  if (routes.status === "fulfilled" && isObj(routes.value)) {
    for (const day of Object.values(routes.value)) {
      if (!isObj(day)) continue;
      for (const r of arr(day["routes"])) {
        if (!isObj(r)) continue;
        const id = str(r["routeId"]);
        if (!id) continue;
        const agencyId = str(r["agencyId"]);
        routeMap.set(id, {
          type: str(r["routeType"]),
          agency: agencyId ? (agencyNames.get(agencyId) ?? null) : null,
        });
      }
    }
  }
  return { vehicles, routes: routeMap };
}

// ---------- live feeds ----------

interface RawGps {
  lastUpdate: number | null;
  vehicles: Json[];
}

async function loadGps(): Promise<RawGps> {
  const data = await fetchJson(ZTM_GPS, 8000);
  if (!isObj(data) || !Array.isArray(data["vehicles"])) {
    throw new Error("Zdroj vrátil neočekávaný formát dat");
  }
  return { lastUpdate: time(data["lastUpdate"]), vehicles: data["vehicles"].filter(isObj) };
}

async function loadTransitTrips(): Promise<SchedTrip[]> {
  const now = Date.now();
  const q = new URLSearchParams({
    min: `${AREA.minLat},${AREA.minLon}`,
    max: `${AREA.maxLat},${AREA.maxLon}`,
    startTime: new Date(now - 60_000).toISOString(),
    endTime: new Date(now + 5 * 60_000).toISOString(),
    zoom: "16",
  });
  const data = await fetchJson(`${TRANSITOUS}/v5/map/trips?${q.toString()}`, 20_000);
  if (!Array.isArray(data)) throw new Error("Zdroj vrátil neočekávaný formát dat");

  const byTrip = new Map<string, SchedTrip>();
  for (const s of data) {
    if (!isObj(s)) continue;
    const first = arr(s["trips"])[0];
    if (!isObj(first)) continue;
    const tripId = str(first["tripId"]);
    const parsed = tripId ? parseTripId(tripId) : null;
    if (!tripId || !parsed) continue;
    const from = isObj(s["from"]) ? s["from"] : null;
    const to = isObj(s["to"]) ? s["to"] : null;
    const d = time(s["departure"]);
    const a = time(s["arrival"]);
    const poly = str(s["polyline"]);
    if (!from || !to || d === null || a === null || !poly || a < d) continue;
    // Polish feeds, plus foreign coaches and ferries that stop in the area (FlixBus etc.).
    if (
      !keepSegment(
        parsed.feed,
        str(s["mode"]),
        { lat: num(from["lat"]), lon: num(from["lon"]) },
        { lat: num(to["lat"]), lon: num(to["lon"]) },
      )
    )
      continue;
    // No documented route between the stops: a position would be a guess, so show none.
    if (!hasRouteShape(poly)) continue;
    const seg: Segment = {
      d,
      a,
      sd: time(s["scheduledDeparture"]) ?? d,
      sa: time(s["scheduledArrival"]) ?? a,
      from: str(from["name"]) ?? "",
      to: str(to["name"]) ?? "",
      poly,
    };
    let trip = byTrip.get(tripId);
    if (!trip) {
      const name = str(first["displayName"]) ?? "";
      // "FlixBus N1210" -> the dot shows the line number, the name keeps the brand.
      const line = name.replace(/^FlixBus\s+/i, "").split(" ")[0] ?? name;
      trip = {
        tripId,
        line,
        name,
        mode: motisMode(str(s["mode"]), line, parsed.feed),
        feed: parsed.feed,
        realTime: s["realTime"] === true,
        segs: [],
      };
      byTrip.set(tripId, trip);
    }
    if (s["realTime"] === true) trip.realTime = true;
    if (!trip.segs.some((x) => x.d === seg.d && x.from === seg.from)) trip.segs.push(seg);
  }
  const trips = [...byTrip.values()];
  for (const t of trips) t.segs.sort((x, y) => x.d - y.d);
  return trips;
}

function fail(e: unknown): SourceState {
  return { ok: false, error: describeError(e), updated: null, count: 0 };
}

async function buildVehicles(): Promise<VehiclesPayload> {
  const [gpsR, tripsR, refR] = await Promise.allSettled([
    cached("gps", 9000, loadGps),
    cached("trips", 25_000, loadTransitTrips),
    cached("ztmref", 12 * 3600_000, loadZtmRef, true),
  ]);
  const now = Date.now();
  const ref = refR.status === "fulfilled" ? refR.value : null;
  const allTrips = tripsR.status === "fulfilled" ? tripsR.value : [];

  // Index ZTM timetable trips by vehicle block so GPS vehicles can be linked to them.
  const ztmTrips = new Map<string, { trip: SchedTrip; hhmm: string; route: string; tripNo: string }[]>();
  for (const t of allTrips) {
    if (!t.feed.toLowerCase().startsWith("pl-gda")) continue;
    const p = parseTripId(t.tripId);
    const z = p ? parseZtmGtfsId(p.gtfsId) : null;
    if (!z) continue;
    const list = ztmTrips.get(z.service) ?? [];
    list.push({ trip: t, hhmm: z.hhmm, route: z.route, tripNo: z.tripNo });
    ztmTrips.set(z.service, list);
  }

  let ztmGps: SourceState;
  const gps: GpsVehicle[] = [];
  const liveServices = new Set<string>();
  if (gpsR.status === "rejected") {
    ztmGps = fail(gpsR.reason);
  } else if (gpsR.value.lastUpdate !== null && now - gpsR.value.lastUpdate > GPS_FEED_MAX_AGE_MS) {
    ztmGps = {
      ok: false,
      error: `Polohy ze zdroje jsou ${Math.round((now - gpsR.value.lastUpdate) / 60_000)} min staré, nezobrazuji je`,
      updated: gpsR.value.lastUpdate,
      count: 0,
    };
  } else {
    for (const v of gpsR.value.vehicles) {
      const lat = num(v["lat"]);
      const lon = num(v["lon"]);
      const ts = time(v["generated"]);
      const line = str(v["routeShortName"]);
      if (lat === null || lon === null || ts === null || !line) continue;
      if (lat < 53.5 || lat > 55.5 || lon < 17 || lon > 20) continue;
      if (now - ts > GPS_DROP_MS) continue;
      const routeId = str(v["routeId"]);
      const tripNo = str(v["tripId"]);
      const service = str(v["vehicleService"]);
      const code = str(v["vehicleCode"]);
      const startTime = time(v["scheduledTripStartTime"]);
      const info = code ? ref?.vehicles.get(code) : undefined;
      const route = routeId ? ref?.routes.get(routeId) : undefined;

      let tripId: string | null = null;
      let tripMode: Mode | null = null;
      if (service) {
        liveServices.add(service);
        const candidates = (ztmTrips.get(service) ?? []).filter(
          (c) => c.route === routeId && c.tripNo === tripNo,
        );
        const hhmm = startTime !== null ? localHhmm(startTime) : null;
        const exact = candidates.find(
          (c) => hhmm !== null && Number(c.hhmm) % 2400 === Number(hhmm) % 2400,
        );
        const match = exact ?? (candidates.length === 1 ? candidates[0] : undefined);
        if (match) {
          tripId = match.trip.tripId;
          tripMode = match.trip.mode;
        }
      }

      let mode: Mode = "other";
      const type = (route?.type ?? "").toUpperCase();
      const vehType = (info?.type ?? "").toLowerCase();
      if (type === "TRAM" || vehType.startsWith("tram")) mode = "tram";
      else if (type === "BUS" || vehType.startsWith("auto")) mode = /^N\d/i.test(line) ? "nightbus" : "bus";
      else if (tripMode) mode = tripMode;

      gps.push({
        id: `ztm-${str(v["vehicleId"]) ?? code ?? `${line}-${service ?? gps.length}`}`,
        line,
        headsign: str(v["headsign"]) ?? "",
        mode,
        lat,
        lon,
        speed: num(v["speed"]),
        delay: num(v["delay"]),
        ts,
        code,
        service,
        carrier: info?.carrier ?? route?.agency ?? null,
        vehicleType: info?.type ?? null,
        vehicleModel: info?.model ?? null,
        tripId,
        startTime,
      });
    }
    ztmGps = { ok: true, error: null, updated: gpsR.value.lastUpdate, count: gps.length };
  }

  // De-duplicate: a ZTM timetable trip is dropped when its vehicle block reports real GPS.
  const trips = allTrips.filter((t) => {
    if (!ztmGps.ok || !t.feed.toLowerCase().startsWith("pl-gda")) return true;
    const p = parseTripId(t.tripId);
    const z = p ? parseZtmGtfsId(p.gtfsId) : null;
    return !z || !liveServices.has(z.service);
  });

  return {
    now,
    gps,
    trips,
    sources: {
      ztmGps,
      transitous:
        tripsR.status === "fulfilled"
          ? { ok: true, error: null, updated: cache.get("trips")?.at ?? now, count: trips.length }
          : fail(tripsR.reason),
      ztmVehicleDb:
        refR.status === "fulfilled"
          ? { ok: true, error: null, updated: null, count: refR.value.vehicles.size }
          : fail(refR.reason),
    },
  };
}

export function loadVehicles(): Promise<VehiclesPayload> {
  return cached("merged", 8000, buildVehicles);
}

// ---------- stops ----------

export async function loadStops(tx: number, ty: number): Promise<StopDto[]> {
  return cached(
    `stops:${tx}:${ty}`,
    6 * 3600_000,
    async () => {
      const minLat = ty * TILE_LAT;
      const minLon = tx * TILE_LON;
      const q = new URLSearchParams({
        min: `${minLat.toFixed(4)},${minLon.toFixed(4)}`,
        max: `${(minLat + TILE_LAT).toFixed(4)},${(minLon + TILE_LON).toFixed(4)}`,
        language: "en",
      });
      const data = await fetchJson(`${TRANSITOUS}/v1/map/stops?${q.toString()}`, 12_000);
      if (!Array.isArray(data)) throw new Error("Zdroj vrátil neočekávaný formát dat");
      const groups = new Map<string, { name: string; lat: number; lon: number; n: number; modes: Set<Mode>; code: string | null }>();
      for (const s of data) {
        if (!isObj(s)) continue;
        const stopId = str(s["stopId"]);
        const name = str(s["name"]);
        const lat = num(s["lat"]);
        const lon = num(s["lon"]);
        if (!stopId || !name || lat === null || lon === null) continue;
        const stopModes = arr(s["modes"]).map(str);
        // Foreign feeds only for coach and ferry stops (FlixBus etc.), never airports.
        if (!stopId.startsWith("pl-") && !stopModes.some((m) => m === "COACH" || m === "FERRY")) continue;
        const feed = stopId.split("_")[0] ?? "";
        const id = str(s["parentId"]) ?? stopId;
        const g = groups.get(id) ?? { name, lat: 0, lon: 0, n: 0, modes: new Set<Mode>(), code: null };
        g.lat += lat;
        g.lon += lon;
        g.n += 1;
        if (!s["parentId"]) g.code = str(s["stopCode"]);
        for (const m of arr(s["modes"])) g.modes.add(motisMode(str(m), "", feed));
        groups.set(id, g);
      }
      return [...groups.entries()].map(([id, g]) => ({
        id,
        name: g.name,
        lat: g.lat / g.n,
        lon: g.lon / g.n,
        modes: [...g.modes],
        code: g.code,
      }));
    },
    true,
  );
}

// ---------- trip detail ----------

function tripStop(p: Json): TripStop | null {
  const name = str(p["name"]);
  const lat = num(p["lat"]);
  const lon = num(p["lon"]);
  if (!name || lat === null || lon === null) return null;
  return {
    name,
    lat,
    lon,
    arr: time(p["arrival"]),
    dep: time(p["departure"]),
    sArr: time(p["scheduledArrival"]),
    sDep: time(p["scheduledDeparture"]),
    track: str(p["track"]) ?? str(p["scheduledTrack"]),
    cancelled: p["cancelled"] === true,
  };
}

export async function loadTrip(tripId: string): Promise<TripDetail> {
  return cached(`trip:${tripId}`, 20_000, async () => {
    const q = new URLSearchParams({ tripId, language: "en" });
    const data = await fetchJson(`${TRANSITOUS}/v5/trip?${q.toString()}`, 12_000);
    const leg = isObj(data) ? arr(data["legs"])[0] : null;
    if (!isObj(leg)) throw new Error("Zdroj tento spoj nezná");
    const parsed = parseTripId(tripId);
    const stops: TripStop[] = [];
    for (const p of [leg["from"], ...arr(leg["intermediateStops"]), leg["to"]]) {
      const s = isObj(p) ? tripStop(p) : null;
      if (s) stops.push(s);
    }
    const display = str(leg["displayName"]) ?? "";
    const line = str(leg["routeShortName"]) ?? display.split(" ")[0] ?? display;
    return {
      tripId,
      agency: str(leg["agencyName"]),
      line,
      headsign: str(leg["headsign"]),
      mode: motisMode(str(leg["mode"]), line, parsed?.feed ?? "", num(leg["routeType"])),
      realTime: leg["realTime"] === true,
      cancelled: leg["cancelled"] === true || leg["tripCancelled"] === true,
      stops,
      fetchedAt: Date.now(),
    };
  });
}

// ---------- departure board ----------

export async function loadDepartures(stopId: string): Promise<DepartureBoard> {
  return cached(`dep:${stopId}`, 15_000, async () => {
    const q = new URLSearchParams({
      stopId,
      n: "40",
      time: new Date().toISOString(),
      language: "en",
    });
    const data = await fetchJson(`${TRANSITOUS}/v5/stoptimes?${q.toString()}`, 12_000);
    if (!isObj(data)) throw new Error("Zdroj vrátil neočekávaný formát dat");
    const feed = stopId.split("_")[0] ?? "";
    const rows: DepartureRow[] = [];
    for (const r of arr(data["stopTimes"])) {
      if (!isObj(r) || !isObj(r["place"])) continue;
      const place = r["place"];
      const tripId = str(r["tripId"]);
      const sched = time(place["scheduledDeparture"]);
      const est = time(place["departure"]) ?? sched;
      // Trips that only end here are arrivals, not departures.
      if (!tripId || sched === null || est === null || place["pickupType"] === "NOT_ALLOWED") continue;
      const display = str(r["displayName"]) ?? "";
      const line = str(r["routeShortName"]) ?? display.split(" ")[0] ?? display;
      rows.push({
        tripId,
        line,
        headsign: str(r["headsign"]) ?? "",
        agency: str(r["agencyName"]),
        mode: motisMode(str(r["mode"]), line, parseTripId(tripId)?.feed ?? feed, num(r["routeType"])),
        sched,
        est,
        realTime: r["realTime"] === true,
        track: str(place["track"]) ?? str(place["scheduledTrack"]),
        cancelled: r["cancelled"] === true || r["tripCancelled"] === true || place["cancelled"] === true,
      });
    }
    rows.sort((a, b) => a.est - b.est);
    const place = isObj(data["place"]) ? data["place"] : null;
    return { stopName: (place ? str(place["name"]) : null) ?? "", rows, fetchedAt: Date.now() };
  });
}

export { describeError };
