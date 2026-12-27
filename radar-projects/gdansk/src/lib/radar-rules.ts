// Client-safe rules that decide what may be shown on the map.
import { decodePolyline, haversine } from "./geo";

/** Gdańsk, Sopot, Gdynia and the surrounding area served from the city. */
export const AREA = { minLat: 54.2, minLon: 18.25, maxLat: 54.66, maxLon: 18.97 };

/** ZTM vehicles normally report every ~20 s. */
export const GPS_STALE_MS = 90_000;
export const GPS_DROP_MS = 5 * 60_000;
/** The whole GPS feed counts as down when its own timestamp is older than this. */
export const GPS_FEED_MAX_AGE_MS = 2 * 60_000;
/** A section without intermediate stops longer than this gives only a rough position. */
export const LONG_SECTION_MS = 30 * 60_000;

export type Freshness = "live" | "stale" | "gone";

/** A GPS fix is live, shown greyed as "last known", or not shown at all. */
export function gpsFreshness(ageMs: number): Freshness {
  if (ageMs >= GPS_DROP_MS) return "gone";
  return ageMs >= GPS_STALE_MS ? "stale" : "live";
}

export function inArea(lat: number | null, lon: number | null): boolean {
  return (
    lat !== null && lon !== null &&
    lat >= AREA.minLat && lat <= AREA.maxLat && lon >= AREA.minLon && lon <= AREA.maxLon
  );
}

interface Pt {
  lat: number | null;
  lon: number | null;
}

/**
 * Polish feeds are always relevant. Foreign feeds are kept only for coaches and
 * ferries that actually stop in the area (the map query also returns flights
 * and transit traffic that merely cross it).
 */
export function keepSegment(feed: string, mode: string | null, from: Pt, to: Pt): boolean {
  if (feed.startsWith("pl-")) return true;
  if (mode !== "COACH" && mode !== "FERRY") return false;
  return inArea(from.lat, from.lon) || inArea(to.lat, to.lon);
}

/** False for a bare straight line between distant stops: no documented route to follow. */
export function hasRouteShape(poly: string): boolean {
  const pts = decodePolyline(poly);
  const a = pts[0];
  const b = pts[pts.length - 1];
  if (!a || !b) return false;
  return pts.length >= 3 || haversine(a, b) < 3000;
}
