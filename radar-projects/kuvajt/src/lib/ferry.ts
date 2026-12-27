import data from "@/data/failaka-ferry.json";
import { parseTime, pointAt, type GShape } from "./gtfs";
import { haversineKm } from "./geo";
import { mergeSailings, type Sailing } from "./ferry-ics";

export type { Sailing };

/**
 * Failaka ferry sailings exactly as published by the operator (snapshot, see `updated`).
 * The operator publishes departure and arrival times but no vessel position: a vessel dot is only ever an
 * estimate between those two times along the ferry route mapped in OpenStreetMap, never a GPS position.
 */
export const FERRY = {
  operator: data.operator,
  source: data.source,
  updated: data.updated,
  checked: data.checked,
  stops: (data.stops as [string, number, number][]).map(([name, lat, lon]) => ({ name, lat, lon })),
};

export const sailings: Sailing[] = (data.sailings as string[][]).flatMap(([date = "", od, oa, bd, ba, flag]) => {
  const leg = (from: 0 | 1, d?: string, a?: string): Sailing[] => {
    const dep = parseTime(d ?? "");
    const arr = parseTime(a ?? "");
    return dep === null || arr === null ? [] : [{ date, from, to: from === 0 ? 1 : 0, dep, arr, cancelled: flag === "cancelled" }];
  };
  // "No outbound/return trip" in the operator's table means that leg does not sail.
  return [...(flag === "noOut" ? [] : leg(0, od, oa)), ...(flag === "noBack" ? [] : leg(1, bd, ba))];
});

export const FERRY_VALID = { from: sailings[0]?.date ?? "", to: sailings[sailings.length - 1]?.date ?? "" };

/** Updates the list in place from the operator's calendar feed; the validity only ever follows published sailings. */
export function applyLiveSailings(live: Sailing[], now: { date: string; sec: number }) {
  sailings.splice(0, sailings.length, ...mergeSailings(sailings, live, now));
  FERRY_VALID.from = sailings[0]?.date ?? "";
  FERRY_VALID.to = sailings[sailings.length - 1]?.date ?? "";
}

/** Next published departures from / arrivals at a ferry stop, starting at date + fromSec (Asia/Kuwait). */
export function ferryBoard(stop: 0 | 1, date: string, fromSec: number, mode: "dep" | "arr", limit = 8): Sailing[] {
  return sailings
    .filter((s) => (mode === "dep" ? s.from === stop : s.to === stop))
    .filter((s) => s.date > date || (s.date === date && (mode === "dep" ? s.dep : s.arr) >= fromSec))
    .slice(0, limit);
}

const shapePts = data.shape as [number, number][];
/** Ferry route as mapped in OpenStreetMap, ordered Ras Al Ard → Failaka. */
export const FERRY_SHAPE: GShape = {
  pts: shapePts,
  cum: shapePts.reduce<number[]>((acc, p, i) => {
    const q = shapePts[i - 1];
    acc.push(q ? (acc[i - 1] ?? 0) + haversineKm(q[0], q[1], p[0], p[1]) : 0);
    return acc;
  }, []),
};
export const FERRY_KM = FERRY_SHAPE.cum[FERRY_SHAPE.cum.length - 1] ?? 0;
export const FERRY_SHAPE_SOURCE = data.shapeSource;

export const sailingKey = (s: Sailing) => `${s.date}|${s.from}`;

export interface Vessel {
  key: string;
  sailing: Sailing;
  lat: number;
  lon: number;
  /** Route length divided by the published crossing time – an estimate. */
  speedKmh: number;
}

/** Sailings under way at date + sec (Asia/Kuwait), placed along the route by elapsed share of the published crossing time. */
export function ferryVessels(date: string, sec: number): Vessel[] {
  return sailings
    .filter((s) => s.date === date && !s.cancelled && s.arr > s.dep && sec >= s.dep && sec <= s.arr)
    .map((s) => {
      const f = (sec - s.dep) / (s.arr - s.dep);
      const [lat, lon] = pointAt(FERRY_SHAPE, FERRY_KM * (s.from === 0 ? f : 1 - f));
      return { key: sailingKey(s), sailing: s, lat, lon, speedKmh: (FERRY_KM / (s.arr - s.dep)) * 3600 };
    });
}
