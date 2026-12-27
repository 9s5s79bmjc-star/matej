import { unzipSync, strFromU8 } from "fflate";
import { haversineKm } from "./geo";

/** Kuwait has no daylight saving time: Asia/Kuwait is always UTC+3. */
export const KUWAIT_OFFSET_S = 3 * 3600;
const DAY = 86400;

export function kuwaitNow(ms: number): { date: string; sec: number } {
  const d = new Date(ms + KUWAIT_OFFSET_S * 1000);
  return {
    date: d.toISOString().slice(0, 10),
    sec: d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds(),
  };
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** GTFS time "H:MM:SS"; hours may exceed 23 for trips running past midnight. */
export function parseTime(v: string): number | null {
  const m = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(v.trim());
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
}

/** Clock time for display; `plus` is the number of days past the service day. */
export function fmtTime(sec: number): { text: string; plus: number } {
  const plus = Math.floor(sec / DAY);
  const s = ((sec % DAY) + DAY) % DAY;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return { text: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`, plus };
}

export function parseCsv(input: string): Record<string, string>[] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n") {
      row.push(cur);
      cur = "";
      rows.push(row);
      row = [];
    } else if (c !== "\r") cur += c;
  }
  if (cur !== "" || row.length) {
    row.push(cur);
    rows.push(row);
  }
  const head = (rows.shift() ?? []).map((h) => h.trim());
  return rows
    .filter((r) => r.length > 1 || r[0] !== "")
    .map((r) => {
      const o: Record<string, string> = {};
      head.forEach((h, i) => {
        o[h] = (r[i] ?? "").trim();
      });
      return o;
    });
}

export interface GStop {
  id: string;
  name: string;
  lat: number;
  lon: number;
  platform: string;
}
export interface GRoute {
  id: string;
  short: string;
  long: string;
  type: number;
  color: string;
  agency: string;
}
export interface GStopTime {
  s: number;
  a: number;
  d: number;
}
export interface GFreq {
  start: number;
  end: number;
  headway: number;
}
export interface GTrip {
  id: string;
  number: string;
  route: number;
  service: string;
  headsign: string;
  st: GStopTime[];
  freqs: GFreq[];
  /** Index into Feed.shapes, -1 when the feed gives the trip no shape. */
  shape: number;
  /** Kilometres along the shape for each stop; null when there is no usable shape. */
  sd: number[] | null;
}
export interface GShape {
  pts: [number, number][];
  /** Cumulative kilometres at each point. */
  cum: number[];
}
export interface GCalendar {
  days: boolean[]; // monday..sunday
  start: string;
  end: string;
}
export interface Feed {
  name: string;
  importedAt: number;
  publisher: string;
  version: string;
  timezone: string;
  stops: GStop[];
  routes: GRoute[];
  trips: GTrip[];
  calendar: Record<string, GCalendar>;
  dates: Record<string, Record<string, number>>;
  shapes: GShape[];
  validFrom: string;
  validTo: string;
  stopTrips: number[][];
}

const iso = (d: string) => (d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : d);
const g = (r: Record<string, string>, k: string) => r[k] ?? "";

/** Stops farther than this from the shape mean the shape does not describe the trip. */
const MAX_OFF_SHAPE_KM = 1;

/** Distance along the shape for each stop in travel order, or null when a stop is off the shape. */
export function projectStops(shape: GShape, stops: { lat: number; lon: number }[]): number[] | null {
  const out: number[] = [];
  let from = 0;
  let prev = 0;
  for (const s of stops) {
    const kx = Math.cos((s.lat * Math.PI) / 180);
    let best = Infinity;
    let bestD = prev;
    let bestI = from;
    for (let i = from; i < shape.pts.length - 1; i++) {
      const p = shape.pts[i];
      const q = shape.pts[i + 1];
      if (!p || !q) continue;
      const ax = (p[1] - s.lon) * kx;
      const ay = p[0] - s.lat;
      const dx = (q[1] - s.lon) * kx - ax;
      const dy = q[0] - s.lat - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
      const d2 = (ax + dx * t) ** 2 + (ay + dy * t) ** 2;
      if (d2 < best) {
        best = d2;
        bestI = i;
        const c0 = shape.cum[i] ?? 0;
        bestD = c0 + ((shape.cum[i + 1] ?? c0) - c0) * t;
      }
    }
    if (Math.sqrt(best) * 111.2 > MAX_OFF_SHAPE_KM) return null;
    prev = Math.max(prev, bestD);
    out.push(prev);
    from = bestI;
  }
  return out;
}

/** Point on the shape at the given distance (km) from its start. */
export function pointAt(shape: GShape, km: number): [number, number] {
  const { pts, cum } = shape;
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((cum[mid] ?? 0) <= km) lo = mid;
    else hi = mid;
  }
  const p = pts[lo] ?? [0, 0];
  const q = pts[hi] ?? p;
  const c0 = cum[lo] ?? 0;
  const seg = (cum[hi] ?? c0) - c0;
  const t = seg > 0 ? Math.min(1, Math.max(0, (km - c0) / seg)) : 0;
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
}

export function buildFeed(tables: Record<string, string>, name: string, importedAt: number): Feed {
  for (const req of ["stops.txt", "routes.txt", "trips.txt", "stop_times.txt"]) {
    if (!tables[req]) throw new Error(`V GTFS chybí povinný soubor ${req}.`);
  }
  if (!tables["calendar.txt"] && !tables["calendar_dates.txt"]) {
    throw new Error("V GTFS chybí calendar.txt i calendar_dates.txt – platnost spojů nelze určit.");
  }
  const table = (f: string) => parseCsv(tables[f] ?? "");

  const agencies = new Map<string, string>();
  let timezone = "";
  for (const r of table("agency.txt")) {
    agencies.set(g(r, "agency_id"), g(r, "agency_name"));
    timezone ||= g(r, "agency_timezone");
  }
  const firstAgency = [...agencies.values()][0] ?? "";

  const stops: GStop[] = [];
  const stopIdx = new Map<string, number>();
  for (const r of table("stops.txt")) {
    const lat = Number(g(r, "stop_lat"));
    const lon = Number(g(r, "stop_lon"));
    if (!g(r, "stop_id") || !Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
    stopIdx.set(g(r, "stop_id"), stops.length);
    stops.push({ id: g(r, "stop_id"), name: g(r, "stop_name") || g(r, "stop_id"), lat, lon, platform: g(r, "platform_code") });
  }

  const routes: GRoute[] = [];
  const routeIdx = new Map<string, number>();
  for (const r of table("routes.txt")) {
    const type = Number(g(r, "route_type"));
    // Air services are never shown.
    if (type === 1100 || (type > 1100 && type < 1200)) continue;
    routeIdx.set(g(r, "route_id"), routes.length);
    const color = g(r, "route_color");
    routes.push({
      id: g(r, "route_id"),
      short: g(r, "route_short_name"),
      long: g(r, "route_long_name"),
      type,
      color: /^[0-9a-fA-F]{6}$/.test(color) ? `#${color}` : "",
      agency: agencies.get(g(r, "agency_id")) ?? firstAgency,
    });
  }

  const shapes: GShape[] = [];
  const shapeIdx = new Map<string, number>();
  const shapeRaw = new Map<string, { seq: number; lat: number; lon: number }[]>();
  for (const r of table("shapes.txt")) {
    const lat = Number(g(r, "shape_pt_lat"));
    const lon = Number(g(r, "shape_pt_lon"));
    if (!g(r, "shape_id") || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    let list = shapeRaw.get(g(r, "shape_id"));
    if (!list) shapeRaw.set(g(r, "shape_id"), (list = []));
    list.push({ seq: Number(g(r, "shape_pt_sequence")), lat, lon });
  }
  for (const [id, list] of shapeRaw) {
    if (list.length < 2) continue;
    list.sort((x, y) => x.seq - y.seq);
    const cum = [0];
    for (let i = 1; i < list.length; i++) {
      const p = list[i - 1];
      const q = list[i];
      cum.push((cum[i - 1] ?? 0) + (p && q ? haversineKm(p.lat, p.lon, q.lat, q.lon) : 0));
    }
    shapeIdx.set(id, shapes.length);
    shapes.push({ pts: list.map((x) => [x.lat, x.lon]), cum });
  }

  const trips: GTrip[] = [];
  const tripIdx = new Map<string, number>();
  for (const r of table("trips.txt")) {
    const route = routeIdx.get(g(r, "route_id"));
    if (route === undefined) continue;
    tripIdx.set(g(r, "trip_id"), trips.length);
    trips.push({
      id: g(r, "trip_id"),
      number: g(r, "trip_short_name"),
      route,
      service: g(r, "service_id"),
      headsign: g(r, "trip_headsign"),
      st: [],
      freqs: [],
      shape: shapeIdx.get(g(r, "shape_id")) ?? -1,
      sd: null,
    });
  }

  const raw = new Map<number, { seq: number; s: number; a: number | null; d: number | null }[]>();
  for (const r of table("stop_times.txt")) {
    const t = tripIdx.get(g(r, "trip_id"));
    const s = stopIdx.get(g(r, "stop_id"));
    if (t === undefined || s === undefined) continue;
    const a = parseTime(g(r, "arrival_time"));
    const d = parseTime(g(r, "departure_time"));
    let list = raw.get(t);
    if (!list) raw.set(t, (list = []));
    list.push({ seq: Number(g(r, "stop_sequence")), s, a: a ?? d, d: d ?? a });
  }
  for (const [t, list] of raw) {
    list.sort((x, y) => x.seq - y.seq);
    // Fill untimed stops by linear interpolation between timed neighbours.
    for (let i = 0; i < list.length; i++) {
      const cur = list[i];
      if (!cur || cur.d !== null) continue;
      let p = i - 1;
      while (p >= 0 && list[p]?.d == null) p--;
      let n = i + 1;
      while (n < list.length && list[n]?.a == null) n++;
      const pv = list[p]?.d;
      const nv = list[n]?.a;
      if (pv == null || nv == null) continue;
      const v = Math.round(pv + ((nv - pv) * (i - p)) / (n - p));
      cur.a = v;
      cur.d = v;
    }
    const st = list.flatMap((x) => (x.a !== null && x.d !== null ? [{ s: x.s, a: x.a, d: x.d }] : []));
    const trip = trips[t];
    if (trip) trip.st = st;
  }

  for (const r of table("frequencies.txt")) {
    const t = tripIdx.get(g(r, "trip_id"));
    const start = parseTime(g(r, "start_time"));
    const end = parseTime(g(r, "end_time"));
    const headway = Number(g(r, "headway_secs"));
    const trip = t === undefined ? undefined : trips[t];
    if (trip && start !== null && end !== null && headway > 0) trip.freqs.push({ start, end, headway });
  }

  const calendar: Record<string, GCalendar> = {};
  let validFrom = "";
  let validTo = "";
  const widen = (d: string) => {
    if (!d) return;
    if (!validFrom || d < validFrom) validFrom = d;
    if (!validTo || d > validTo) validTo = d;
  };
  for (const r of table("calendar.txt")) {
    const days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map(
      (k) => g(r, k) === "1",
    );
    const start = iso(g(r, "start_date"));
    const end = iso(g(r, "end_date"));
    calendar[g(r, "service_id")] = { days, start, end };
    widen(start);
    widen(end);
  }
  const dates: Record<string, Record<string, number>> = {};
  for (const r of table("calendar_dates.txt")) {
    const d = iso(g(r, "date"));
    (dates[g(r, "service_id")] ??= {})[d] = Number(g(r, "exception_type"));
    widen(d);
  }
  const info = table("feed_info.txt")[0] ?? {};
  if (g(info, "feed_start_date")) validFrom = iso(g(info, "feed_start_date"));
  if (g(info, "feed_end_date")) validTo = iso(g(info, "feed_end_date"));

  const usable = trips.filter((t) => t.st.length >= 2);
  const projected = new Map<string, number[] | null>();
  for (const t of usable) {
    const shape = shapes[t.shape];
    if (!shape) continue;
    const key = `${t.shape}|${t.st.map((x) => x.s).join(",")}`;
    let sd = projected.get(key);
    if (sd === undefined) {
      const pts = t.st.flatMap((x) => (stops[x.s] ? [stops[x.s] as GStop] : []));
      sd = pts.length === t.st.length ? projectStops(shape, pts) : null;
      projected.set(key, sd);
    }
    t.sd = sd;
  }
  const stopTrips: number[][] = stops.map(() => []);
  usable.forEach((t, i) => {
    for (const s of new Set(t.st.map((x) => x.s))) stopTrips[s]?.push(i);
  });

  return {
    name,
    importedAt,
    publisher: g(info, "feed_publisher_name") || firstAgency,
    version: g(info, "feed_version"),
    timezone,
    stops,
    routes,
    trips: usable,
    calendar,
    dates,
    shapes,
    validFrom,
    validTo,
    stopTrips,
  };
}

export function parseGtfsZip(bytes: Uint8Array, name: string, importedAt: number): Feed {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name.endsWith(".txt") });
  } catch {
    throw new Error("Soubor není platný ZIP archiv GTFS.");
  }
  const tables: Record<string, string> = {};
  for (const [path, data] of Object.entries(files)) {
    tables[path.split("/").pop() ?? path] = strFromU8(data);
  }
  return buildFeed(tables, name, importedAt);
}

/** calendar.txt weekday/range rules, overridden by calendar_dates.txt (1 = added, 2 = removed). */
export function serviceActive(feed: Feed, service: string, date: string): boolean {
  const ex = feed.dates[service]?.[date];
  if (ex === 1) return true;
  if (ex === 2) return false;
  const cal = feed.calendar[service];
  if (!cal || date < cal.start || date > cal.end) return false;
  const dow = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return cal.days[dow] === true;
}

/** Shifts (seconds) to apply to a trip's stop times for each run on a service day. */
export function tripOffsets(trip: GTrip): number[] {
  if (!trip.freqs.length) return [0];
  const base = trip.st[0]?.d ?? 0;
  const out: number[] = [];
  for (const f of trip.freqs) for (let t = f.start; t < f.end; t += f.headway) out.push(t - base);
  return out;
}

export interface Vehicle {
  key: string;
  trip: number;
  offset: number;
  serviceDate: string;
  lat: number;
  lon: number;
  /** Position follows the feed's route shape; false = no shape, the dot waits at the last stop served. */
  shaped: boolean;
  /** Between two stops according to the timetable. */
  between: boolean;
  /** Estimated from the timetable along the shape, never measured; null when it cannot be estimated. */
  speedKmh: number | null;
  nextStop: number;
}

/**
 * Positions estimated from the valid timetable at Kuwait date + seconds of day.
 * Between stops a trip moves only along its GTFS shape; without one it is never
 * interpolated on a straight line and stays at the stop it last served.
 */
export function vehiclesAt(feed: Feed, date: string, sec: number): Vehicle[] {
  const out: Vehicle[] = [];
  // The same run listed twice in a feed (same line, stops and times) is one vehicle, not two.
  const seen = new Set<string>();
  for (let k = 0; k <= 1; k++) {
    const serviceDate = addDays(date, -k);
    const s = sec + DAY * k;
    const active = new Map<string, boolean>();
    feed.trips.forEach((trip, ti) => {
      let on = active.get(trip.service);
      if (on === undefined) active.set(trip.service, (on = serviceActive(feed, trip.service, serviceDate)));
      if (!on) return;
      const first = trip.st[0];
      const last = trip.st[trip.st.length - 1];
      if (!first || !last) return;
      for (const off of tripOffsets(trip)) {
        if (s < first.d + off || s > last.a + off) continue;
        const sig = `${serviceDate}|${trip.route}|${off}|${trip.st.map((x) => `${x.s}@${x.a}-${x.d}`).join(",")}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        for (let i = 0; i < trip.st.length - 1; i++) {
          const a = trip.st[i];
          const b = trip.st[i + 1];
          if (!a || !b || s > b.a + off) continue;
          const sa = feed.stops[a.s];
          const sb = feed.stops[b.s];
          if (!sa || !sb) break;
          const span = b.a - a.d;
          const f = s <= a.d + off || span <= 0 ? 0 : (s - a.d - off) / span;
          const moving = f > 0 && f < 1;
          const shape = trip.sd ? feed.shapes[trip.shape] : undefined;
          let pos: [number, number] = [sa.lat, sa.lon];
          let speedKmh: number | null = moving ? null : 0;
          if (shape && trip.sd) {
            const d0 = trip.sd[i] ?? 0;
            const d1 = trip.sd[i + 1] ?? d0;
            pos = pointAt(shape, d0 + (d1 - d0) * f);
            if (moving) speedKmh = ((d1 - d0) / span) * 3600;
          }
          out.push({
            key: `${ti}|${serviceDate}|${off}`,
            trip: ti,
            offset: off,
            serviceDate,
            lat: pos[0],
            lon: pos[1],
            shaped: !!shape,
            between: moving,
            speedKmh,
            nextStop: i + 1,
          });
          break;
        }
      }
    });
  }
  return out;
}

export interface BoardRow {
  time: number; // seconds relative to 00:00 of the selected date
  trip: number;
  offset: number;
  serviceDate: string;
  place: string; // destination (departures) or origin (arrivals)
  platform: string;
}

/** Departures or arrivals at a stop for 24 h from date + fromSec, like a station board. */
export function stopBoard(
  feed: Feed,
  stop: number,
  date: string,
  fromSec: number,
  mode: "dep" | "arr",
  limit = 60,
): BoardRow[] {
  const rows: BoardRow[] = [];
  for (const k of [-1, 0, 1]) {
    const serviceDate = addDays(date, k);
    for (const ti of feed.stopTrips[stop] ?? []) {
      const trip = feed.trips[ti];
      if (!trip || !serviceActive(feed, trip.service, serviceDate)) continue;
      const endStop = feed.stops[(mode === "dep" ? trip.st[trip.st.length - 1] : trip.st[0])?.s ?? -1];
      for (const off of tripOffsets(trip)) {
        trip.st.forEach((x, i) => {
          if (x.s !== stop) return;
          if (mode === "dep" ? i === trip.st.length - 1 : i === 0) return;
          const time = (mode === "dep" ? x.d : x.a) + off + DAY * k;
          if (time < fromSec || time >= fromSec + DAY) return;
          rows.push({
            time,
            trip: ti,
            offset: off,
            serviceDate,
            place: mode === "dep" ? trip.headsign || endStop?.name || "" : endStop?.name || "",
            platform: feed.stops[stop]?.platform ?? "",
          });
        });
      }
    }
  }
  return rows.sort((a, b) => a.time - b.time).slice(0, limit);
}
