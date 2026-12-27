import type { SchedTrip, Segment } from "./radar-types";

export type LatLon = [number, number];

/** Decode a Google encoded polyline (precision 5). */
export function decodePolyline(str: string, precision = 5): LatLon[] {
  const factor = 10 ** precision;
  const out: LatLon[] = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  while (i < str.length) {
    for (let k = 0; k < 2; k++) {
      let shift = 0;
      let result = 0;
      let b: number;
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

export function haversine(a: LatLon, b: LatLon): number {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toRad;
  const dLon = (b[1] - a[1]) * toRad;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * toRad) * Math.cos(b[0] * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

interface Path {
  pts: LatLon[];
  cum: number[];
  total: number;
}

const pathCache = new Map<string, Path>();

function pathOf(poly: string): Path {
  const hit = pathCache.get(poly);
  if (hit) return hit;
  const pts = decodePolyline(poly);
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a && b) total += haversine(a, b);
    cum.push(total);
  }
  const p = { pts, cum, total };
  if (pathCache.size > 6000) pathCache.clear();
  pathCache.set(poly, p);
  return p;
}

function pointAt(path: Path, fraction: number): LatLon | null {
  const first = path.pts[0];
  const last = path.pts[path.pts.length - 1];
  if (!first || !last) return null;
  if (fraction <= 0 || path.total === 0) return first;
  if (fraction >= 1) return last;
  const target = fraction * path.total;
  let lo = 0;
  let hi = path.cum.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if ((path.cum[mid] ?? 0) <= target) lo = mid;
    else hi = mid;
  }
  const a = path.pts[lo];
  const b = path.pts[hi];
  if (!a || !b) return first;
  const span = (path.cum[hi] ?? 0) - (path.cum[lo] ?? 0);
  const f = span > 0 ? (target - (path.cum[lo] ?? 0)) / span : 0;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

export interface TripState {
  pos: LatLon;
  seg: Segment;
  /** true while between two stops, false while standing at a stop */
  moving: boolean;
  /** average speed of the current stop-to-stop section from the timetable, km/h */
  speedKmh: number | null;
}

/**
 * Position of a timetable trip at `now`: linear in time along the documented
 * route shape between the departure from one stop and the arrival at the next.
 * Returns null when `now` is outside every known section (trip not running).
 */
export function tripStateAt(trip: SchedTrip, now: number): TripState | null {
  const segs = trip.segs;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (!seg) continue;
    const path = pathOf(seg.poly);
    if (now >= seg.d && now <= seg.a) {
      const dur = seg.a - seg.d;
      const pos = pointAt(path, dur > 0 ? (now - seg.d) / dur : 1);
      if (!pos) return null;
      const speedKmh = dur > 0 ? (path.total / (dur / 1000)) * 3.6 : null;
      return { pos, seg, moving: true, speedKmh };
    }
    const next = segs[i + 1];
    // Standing at the stop between two consecutive sections.
    if (next && now > seg.a && now < next.d) {
      const pos = pointAt(path, 1);
      if (!pos) return null;
      return { pos, seg: next, moving: false, speedKmh: 0 };
    }
  }
  return null;
}
