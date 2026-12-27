// Skutečné polohy (GPS) ze dvou veřejných zdrojů bez klíče:
// - vlaky: GTFS-RT VehiclePositions z railway.gov.gr, zveřejňuje jbb.ghsq.de (tentýž zdroj používá Transitous),
// - autobusy a trolejbusy Athén: telematika OASA (telematics.oasa.gr/api), po jednom dotazu na trasu linky.
// Prohlížeč tyto adresy číst nesmí (chybí CORS), proto jdou přes tenké serverové funkce v live.functions.ts.
import { athensToUtc } from "./time";
import type { Detail, Vehicle } from "./types";

export interface TrainPos {
  trip: string;
  lat: number;
  lon: number;
  /** čas hlášení polohy, UTC sekundy */
  ts: number;
}
export interface OasaRoute {
  line: string;
  lineDescr: string;
  route: number;
  routeDescr: string;
}
export interface OasaBus {
  veh: string;
  route: number;
  lat: number;
  lon: number;
  /** čas hlášení polohy, UTC ms */
  t: number;
}

/** Poloha starší než tohle se za GPS nevydává. */
export const GPS_MAX_AGE_MS = 5 * 60_000;
export const OASA_DEFAULT_LINES = ["X93", "X95", "X96", "X97"];
export const OASA_MAX_LINES = 12;

/** Minimální čtečka GTFS-RT (protobuf): z entit bere trip_id, polohu a čas hlášení. */
export function decodeVehiclePositions(buf: Uint8Array): TrainPos[] {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const text = new TextDecoder();
  type Visit = (field: number, wire: number, a: number, b: number) => void;
  const walk = (start: number, end: number, visit: Visit) => {
    let i = start;
    const varint = () => {
      let v = 0;
      let mul = 1;
      for (;;) {
        const b = buf[i++] ?? 0;
        v += (b & 127) * mul;
        mul *= 128;
        if (b < 128 || i >= end) return v;
      }
    };
    while (i < end) {
      const key = varint();
      const field = Math.floor(key / 8);
      const wire = key % 8;
      if (wire === 0) visit(field, wire, varint(), 0);
      else if (wire === 1) {
        visit(field, wire, i, 0);
        i += 8;
      } else if (wire === 2) {
        const len = varint();
        visit(field, wire, i, i + len);
        i += len;
      } else if (wire === 5) {
        visit(field, wire, i, 0);
        i += 4;
      } else return;
    }
  };
  const out: TrainPos[] = [];
  walk(0, buf.length, (f, w, a, b) => {
    if (f !== 2 || w !== 2) return;
    walk(a, b, (f2, w2, a2, b2) => {
      if (f2 !== 4 || w2 !== 2) return;
      let trip = "";
      let lat = NaN;
      let lon = NaN;
      let ts = 0;
      walk(a2, b2, (f3, w3, a3, b3) => {
        if (f3 === 1 && w3 === 2) {
          walk(a3, b3, (f4, w4, a4, b4) => {
            if (f4 === 1 && w4 === 2) trip = text.decode(buf.subarray(a4, b4));
          });
        } else if (f3 === 2 && w3 === 2) {
          walk(a3, b3, (f4, w4, a4) => {
            if (w4 !== 5) return;
            if (f4 === 1) lat = view.getFloat32(a4, true);
            else if (f4 === 2) lon = view.getFloat32(a4, true);
          });
        } else if (f3 === 5 && w3 === 0) ts = a3;
      });
      if (trip && Number.isFinite(lat) && Number.isFinite(lon) && ts > 0) out.push({ trip, lat, lon, ts });
    });
  });
  return out;
}

/** Identifikátor jízdy v GTFS z identifikátoru Transitous („datum_čas_feed_tripId“). */
export function gtfsTripId(transitousId: string): string {
  return transitousId.split("_").slice(3).join("_");
}

/** Vlakům, pro které existuje čerstvé hlášení polohy, nahradí odhad skutečnou polohou. */
export function applyTrainGps(list: Vehicle[], gps: Map<string, TrainPos>, nowMs: number): Vehicle[] {
  if (gps.size === 0) return list;
  return list.map((v) => {
    if (v.source !== "transitous" || !v.id.includes("_gr-Hellenic-Train_")) return v;
    const p = gps.get(gtfsTripId(v.id));
    if (!p) return v;
    const age = nowMs - p.ts * 1000;
    if (age > GPS_MAX_AGE_MS || age < -60_000) return v;
    return {
      ...v,
      lat: p.lat,
      lon: p.lon,
      gps: true,
      posNote: `GPS: poloha hlášená vlakem (railway.gov.gr, zveřejňuje jbb.ghsq.de), stará ${Math.max(0, Math.round(age / 1000))} s. Mezi hlášeními se tečka nehýbe.`,
    };
  });
}

/** „2026-12-27 06:20:12.000“ v řeckém čase -> UTC ms */
export function parseOasaTime(v: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(v);
  if (!m) return null;
  const n = m.slice(1).map(Number);
  return athensToUtc(n[0] ?? 0, n[1] ?? 1, n[2] ?? 1, n[3] ?? 0, n[4] ?? 0, n[5] ?? 0);
}

const GREEK_TO_LATIN: Record<string, string> = { Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M", Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X" };
/** Čísla linek OASA používají řecká písmena (Χ95, 10Β); pro porovnání se převádějí na latinku. */
export function normLine(v: string): string {
  return v
    .trim()
    .toUpperCase()
    .replace(/[Α-Ω]/g, (c) => GREEK_TO_LATIN[c] ?? c);
}
export function parseLines(v: string | undefined): string[] {
  if (v === undefined) return OASA_DEFAULT_LINES;
  const out = [...new Set(v.split(/[\s,;]+/).map(normLine).filter((x) => /^[A-Z0-9]{1,5}$/.test(x)))];
  return out.slice(0, OASA_MAX_LINES);
}

export const OASA_OPERATOR = "OASA / OSY – městská doprava Athény";

export function oasaVehicles(routes: OasaRoute[], buses: OasaBus[], nowMs: number): Vehicle[] {
  const byRoute = new Map(routes.map((r) => [r.route, r]));
  const out: Vehicle[] = [];
  const seen = new Set<string>();
  for (const b of buses) {
    const r = byRoute.get(b.route);
    const age = nowMs - b.t;
    if (!r || age > GPS_MAX_AGE_MS || age < -60_000 || seen.has(b.veh)) continue;
    seen.add(b.veh);
    out.push({
      id: `oasa:${b.veh}`,
      kind: "citybus",
      sub: `Městský autobus / trolejbus · vůz ${b.veh}`,
      number: r.line,
      operator: OASA_OPERATOR,
      headsign: r.routeDescr,
      lat: b.lat,
      lon: b.lon,
      segFrom: "",
      segTo: "",
      posNote: `GPS: poloha hlášená vozem (telematika OASA), stará ${Math.max(0, Math.round(age / 1000))} s. Mezi hlášeními se tečka nehýbe.`,
      realTime: true,
      delayMin: null,
      speedKmh: null,
      international: false,
      source: "oasa",
      gps: true,
      group: "MHD Athény – OASA, skutečné polohy (jen vybrané linky)",
      ref: String(b.route),
      hay: `${r.line} ${normLine(r.line)} ${r.lineDescr} ${r.routeDescr} oasa athény athens ${b.veh}`.toLowerCase(),
    });
  }
  return out;
}

export function oasaDetail(route: OasaRoute | undefined, stopNames: string[]): Detail {
  return {
    operator: OASA_OPERATOR,
    number: route?.line ?? "",
    headsign: route?.routeDescr ?? "",
    stops: stopNames.map((name) => ({
      name,
      tz: "Europe/Athens",
      arr: null,
      dep: null,
      schedArr: null,
      schedDep: null,
      track: null,
      cancelled: false,
    })),
    realTime: true,
    sourceLabel: "Telematika OASA (telematics.oasa.gr)",
    sourceUrl: "https://telematics.oasa.gr/",
    notes: [
      "Tečka je skutečná poloha vozu, ne odhad. Jízdní řád s časy zastávek pro jednotlivý vůz zdroj neuvádí, proto jsou zastávky bez časů.",
      "Polohy se čtou po jednom dotazu na každou trasu linky jednou za minutu, proto jen pro linky zvolené v nastavení (výchozí: letištní X93, X95, X96, X97).",
    ],
  };
}
