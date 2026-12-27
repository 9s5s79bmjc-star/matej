import type { Place, Seg, Veh } from "./radar-types";

/** A GPS fix older than this is not shown as the current position. */
export const GPS_MAX_AGE = 180;
/** How long before departure a not-yet-started section is shown at its stop. */
const PRE_DEPARTURE = 60;
/** How long after the last known arrival the vehicle stays at that stop. */
const POST_ARRIVAL = 120;

export type PosKind = "gps" | "predicted" | "schedule";

export interface Pos {
  lat: number;
  lon: number;
  kind: PosKind;
  atStop: boolean;
  seg: Seg | null;
  prev: number | null; // place index
  next: number | null;
}

export function decodePolyline(str: string, precision = 5): [number, number][] {
  const factor = 10 ** precision;
  const out: [number, number][] = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  while (i < str.length) {
    for (let k = 0; k < 2; k++) {
      let result = 0;
      let shift = 0;
      let b = 0;
      do {
        b = str.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20 && i < str.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (k === 0) lat += delta;
      else lon += delta;
    }
    out.push([lat / factor, lon / factor]);
  }
  return out;
}

export function distMeters(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const x = (b[1] - a[1]) * rad * Math.cos(((a[0] + b[0]) / 2) * rad);
  const y = (b[0] - a[0]) * rad;
  return Math.sqrt(x * x + y * y) * 6371000;
}

interface Path {
  pts: [number, number][];
  cum: number[];
  total: number;
}

const pathCache = new WeakMap<Seg, Path>();

function pathOf(seg: Seg, from: Place | undefined, to: Place | undefined): Path {
  const cached = pathCache.get(seg);
  if (cached) return cached;
  let pts = decodePolyline(seg.p);
  if (pts.length < 2 && from && to) {
    pts = [
      [from.lat, from.lon],
      [to.lat, to.lon],
    ];
  }
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a && b) total += distMeters(a, b);
    cum.push(total);
  }
  const path = { pts, cum, total };
  pathCache.set(seg, path);
  return path;
}

export function segLengthMeters(seg: Seg, places: Place[]): number {
  return pathOf(seg, places[seg.f], places[seg.t]).total;
}

function along(path: Path, frac: number): [number, number] | null {
  const first = path.pts[0];
  if (!first) return null;
  if (path.total <= 0 || frac <= 0) return first;
  const target = Math.min(1, frac) * path.total;
  for (let i = 1; i < path.pts.length; i++) {
    const c1 = path.cum[i] ?? 0;
    if (c1 >= target) {
      const c0 = path.cum[i - 1] ?? 0;
      const a = path.pts[i - 1];
      const b = path.pts[i];
      if (!a || !b) break;
      const f = c1 > c0 ? (target - c0) / (c1 - c0) : 0;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
  }
  return path.pts[path.pts.length - 1] ?? first;
}

function atPlace(places: Place[], idx: number): [number, number] | null {
  const p = places[idx];
  return p ? [p.lat, p.lon] : null;
}

/**
 * Where a vehicle is at time `t` (epoch seconds).
 * A fresh GPS fix always wins. Without one, the position is computed along
 * the route from the stop times the source gives (predictions when the trip
 * has live data, the timetable otherwise). Returns null when the data does
 * not say where the vehicle is: nothing is guessed.
 */
export function positionAt(v: Veh, places: Place[], t: number): Pos | null {
  const kind: PosKind = v.rt ? "predicted" : "schedule";
  let seg: Seg | null = null;
  let atStop = false;
  let point: [number, number] | null = null;
  let prev: number | null = null;
  let next: number | null = null;

  const segs = v.segs;
  const idx = segs.findIndex((s) => t <= s.a);
  if (idx >= 0) {
    const s = segs[idx];
    if (s) {
      if (t >= s.d) {
        seg = s;
        const dur = s.a - s.d;
        const frac = dur > 0 ? (t - s.d) / dur : 1;
        point = along(pathOf(s, places[s.f], places[s.t]), frac);
        prev = s.f;
        next = s.t;
      } else if (idx > 0 || s.d - t <= PRE_DEPARTURE) {
        seg = s;
        atStop = true;
        point = atPlace(places, s.f);
        prev = s.f;
        next = s.t;
      }
    }
  } else {
    const last = segs[segs.length - 1];
    if (last && t - last.a <= POST_ARRIVAL) {
      seg = last;
      atStop = true;
      point = atPlace(places, last.t);
      prev = last.t;
    }
  }

  if (v.gps && t - v.gps.ts <= GPS_MAX_AGE) {
    return { lat: v.gps.lat, lon: v.gps.lon, kind: "gps", atStop, seg, prev, next };
  }
  if (!point) return null;
  return { lat: point[0], lon: point[1], kind, atStop, seg, prev, next };
}
