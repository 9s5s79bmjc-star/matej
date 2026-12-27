import { haversineM, type Vehicle } from "./types";

/**
 * Statický řád a Transitous mohou popisovat tentýž autobus. Statický spoj se zahodí, když poblíž
 * (do 30 km) jede autobus z Transitous se začátkem jízdy do 10 minut od jeho odjezdu.
 */
export function dropStaticDuplicates(staticList: Vehicle[], live: Vehicle[]): Vehicle[] {
  const buses = live.filter((v) => v.kind === "bus" && v.startMs !== undefined);
  if (buses.length === 0) return staticList;
  return staticList.filter((s) => {
    const start = s.startMs;
    if (start === undefined) return true;
    return !buses.some(
      (b) => Math.abs((b.startMs ?? 0) - start) <= 10 * 60_000 && haversineM(s.lat, s.lon, b.lat, b.lon) <= 30_000,
    );
  });
}
