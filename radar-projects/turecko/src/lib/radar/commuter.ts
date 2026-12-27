// Trains from the snapshot of the official TCDD Taşımacılık web timetable in commuter-data.ts:
// commuter lines (Marmaray, Başkentray, İZBAN, Adapazarı–Arifiye, Sirkeci–Kazlıçeşme,
// Halkalı–Bahçeşehir), metro M11, and YHT and regional trains. Pure: no network, no DOM.
// Positions run on straight lines between stations with a known open coordinate.
import type { ApiStop, BoardRow } from "./api";
import { COMMUTER_LINES, COMMUTER_PATTERNS, COMMUTER_SNAPSHOT, COMMUTER_STATIONS, COMMUTER_TRIPS } from "./commuter-data";
import { KIND_OF, distKm, fromWall, localDay, type Category, type Seg, type Trip } from "./core";

export const COMMUTER_FEED = "tcdd-web";
/** The snapshot has no end of validity; it is used only this many days around its date. */
export const COMMUTER_WINDOW_DAYS = 30;
const ALL_DAYS = 63;
const DAY_MS = 86_400_000;
/** A board of one stop also lists snapshot trains from stations this close (km). */
const NEAR_KM = 0.35;

const dayUtc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)));

/** Whether the snapshot is used for this local day (YYYYMMDD). */
export function commuterValid(day: string): boolean {
  return Math.abs(dayUtc(day) - dayUtc(COMMUTER_SNAPSHOT)) <= COMMUTER_WINDOW_DAYS * DAY_MS;
}

/**
 * Does a trip with these day flags run on this local day? The source has six day columns,
 * read as Monday to Saturday. It has no Sunday column: on Sunday only trains flagged for
 * all six days are shown.
 */
export function runsOn(mask: number, day: string): boolean {
  const dow = new Date(dayUtc(day)).getUTCDay(); // 0 = Sunday
  if (dow === 0) return mask === ALL_DAYS;
  return (mask & (1 << (dow - 1))) !== 0;
}

const lineOf = (li: number): [string, Category] => COMMUTER_LINES[li] ?? ["", "sub"];
/** YHT and regional trains: the same trains are in the open TCDD GTFS while that feed is valid. */
const isMainline = (c: Category) => c === "hs" || c === "reg";
/** The source lists every timing point; equal arrival and departure on the way = no dwell. */
const isPass = (c: Category, offs: number[], i: number, last: number) =>
  isMainline(c) && i > 0 && i < last && offs[2 * i] === offs[2 * i + 1];

const midnightOf = (day: string) => fromWall(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}T00:00`);

const WAIT_BEFORE_MS = 180_000;
const HOLD_AFTER_MS = 120_000;

/**
 * Snapshot trains that are on the way at `now`. `mainline` = include YHT and regional trains;
 * pass false while the same trains come from Transitous, so nothing shows twice.
 */
export function commuterTrips(now: number, mainline = true): Trip[] {
  const out: Trip[] = [];
  // Yesterday's service day too: late trains run past midnight.
  for (const back of [1, 0]) {
    const day = localDay(now - back * DAY_MS);
    if (!commuterValid(day)) continue;
    const midnight = midnightOf(day);
    if (midnight === null) continue;
    for (const [pi, start, mask, code] of COMMUTER_TRIPS) {
      const pattern = COMMUTER_PATTERNS[pi];
      if (!pattern || !runsOn(mask, day)) continue;
      const [li, stationIdx, offs] = pattern;
      const [line, category] = lineOf(li);
      if (!mainline && isMainline(category)) continue;
      const t0 = midnight + start * 60_000;
      const tEnd = t0 + (offs[offs.length - 1] ?? 0) * 60_000;
      if (now < t0 - WAIT_BEFORE_MS || now > tEnd + HOLD_AFTER_MS) continue;

      const stops: ApiStop[] = [];
      const segs: Seg[] = [];
      const lastIdx = stationIdx.length - 1;
      let prev: { name: string; dep: number; p: [number, number] } | null = null;
      stationIdx.forEach((si, i) => {
        const st = COMMUTER_STATIONS[si];
        if (!st) return;
        const [name, lat, lon] = st;
        const arr = t0 + (offs[2 * i] ?? 0) * 60_000;
        const dep = t0 + (offs[2 * i + 1] ?? 0) * 60_000;
        const stop: ApiStop = { name };
        if (i > 0) {
          stop.arrival = new Date(arr).toISOString();
          stop.scheduledArrival = stop.arrival;
        }
        if (i < lastIdx) {
          stop.departure = new Date(dep).toISOString();
          stop.scheduledDeparture = stop.departure;
        }
        if (isPass(category, offs, i, lastIdx)) stop.pass = true;
        if (lat !== null && lon !== null) {
          stop.lat = lat;
          stop.lon = lon;
        }
        stops.push(stop);
        if (lat === null || lon === null) return; // no open coordinate: the line skips this stop
        const p: [number, number] = [lat, lon];
        if (prev) {
          segs.push({
            dep: prev.dep, arr, schedDep: prev.dep, schedArr: arr,
            fromName: prev.name, toName: name, realTime: false,
            pts: [prev.p, p], cum: [0, distKm(prev.p, p)], straight: true, fromTR: true, toTR: true,
          });
        }
        prev = { name, dep, p };
      });
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (!first || !last || segs.length === 0) continue;
      out.push({
        id: `${day}_${COMMUTER_FEED}_${code}`,
        number: code,
        title: line,
        category,
        kind: KIND_OF[category],
        feed: COMMUTER_FEED,
        serviceDay: day,
        international: false,
        overnight: tEnd - midnight > DAY_MS || start < 300,
        realTime: false,
        segs,
        staticLeg: {
          from: first,
          to: last,
          intermediateStops: stops.slice(1, -1),
          agencyName: line === "İZBAN" ? "İZBAN (řád z webu TCDD Taşımacılık)" : "TCDD Taşımacılık",
          agencyUrl: "https://www.tcddtasimacilik.gov.tr/",
          routeLongName: `${line}: ${first.name} – ${last.name}`,
          tripShortName: code,
        },
      });
    }
  }
  return out;
}

const BOARD_MODE: Record<Category, string> = {
  hs: "HIGHSPEED_RAIL", ld: "LONG_DISTANCE", reg: "REGIONAL_RAIL", sub: "SUBURBAN",
  coach: "COACH", metro: "SUBWAY", tram: "TRAM", city: "BUS",
};

/**
 * Next departures of snapshot trains from a place, from `now` on: stations of this name and
 * stations within NEAR_KM of the point. Timing points without a dwell are not departures.
 */
export function commuterDepartures(
  place: { name?: string; lat?: number; lon?: number }, now: number, mainline = true, limit = 20,
): BoardRow[] {
  const here = new Set<number>();
  COMMUTER_STATIONS.forEach(([name, lat, lon], i) => {
    if (place.name !== undefined && name === place.name) here.add(i);
    else if (
      place.lat !== undefined && place.lon !== undefined && lat !== null && lon !== null &&
      distKm([place.lat, place.lon], [lat, lon]) <= NEAR_KM
    ) here.add(i);
  });
  const rows: BoardRow[] = [];
  if (here.size === 0) return rows;
  for (const back of [1, 0, -1]) {
    const day = localDay(now - back * DAY_MS);
    if (!commuterValid(day)) continue;
    const midnight = midnightOf(day);
    if (midnight === null) continue;
    for (const [pi, start, mask, code] of COMMUTER_TRIPS) {
      const pattern = COMMUTER_PATTERNS[pi];
      if (!pattern || !runsOn(mask, day)) continue;
      const [li, stationIdx, offs] = pattern;
      const [line, category] = lineOf(li);
      if (!mainline && isMainline(category)) continue;
      const last = stationIdx.length - 1;
      const i = stationIdx.findIndex((si, k) => k < last && here.has(si) && !isPass(category, offs, k, last));
      if (i < 0) continue;
      const time = midnight + (start + (offs[2 * i + 1] ?? 0)) * 60_000;
      if (time < now - 30_000) continue;
      const end = COMMUTER_STATIONS[stationIdx[last] ?? -1]?.[0] ?? "";
      rows.push({ time, sched: time, line: `${line.replace(/^Metro (M\d+).*/, "$1")} ${code}`, to: end, mode: BOARD_MODE[category], realTime: false });
    }
  }
  return rows.sort((a, b) => a.time - b.time).slice(0, limit);
}

/** How many trains per day the snapshot holds, by category. */
export function commuterCounts(): Partial<Record<Category, number>> {
  const out: Partial<Record<Category, number>> = {};
  for (const [pi] of COMMUTER_TRIPS) {
    const c = lineOf(COMMUTER_PATTERNS[pi]?.[0] ?? -1)[1];
    out[c] = (out[c] ?? 0) + 1;
  }
  return out;
}
