import boundary from "@/data/kuwait-boundary.json";

type Ring = number[][];
const polygons = boundary.coordinates as unknown as Ring[][];

/** Boundary rings as [lat, lon] pairs for drawing. */
export const kuwaitRings: [number, number][][] = polygons.flatMap((p) =>
  p.map((ring) => ring.map((c) => [c[1] ?? 0, c[0] ?? 0] as [number, number])),
);

export const KUWAIT_BOUNDS: [[number, number], [number, number]] = [
  [28.52, 46.55],
  [30.11, 48.5],
];

function inRing(lon: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (!a || !b) continue;
    const [xi = 0, yi = 0] = a;
    const [xj = 0, yj = 0] = b;
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** True when the point lies inside the OSM boundary of Kuwait (incl. territorial waters). */
export function inKuwait(lat: number, lon: number): boolean {
  return polygons.some((poly) => {
    const outer = poly[0];
    if (!outer || !inRing(lon, lat, outer)) return false;
    return !poly.slice(1).some((hole) => inRing(lon, lat, hole));
  });
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r;
  const dLon = (lon2 - lon1) * r;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}
