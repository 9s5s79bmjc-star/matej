export type Kind = "train" | "suburban" | "bus" | "citybus" | "metro" | "tram" | "ferry";

export interface Vehicle {
  id: string;
  kind: Kind;
  /** Podtyp, např. „Dálkový vlak“ */
  sub: string;
  number: string;
  operator: string;
  headsign: string;
  lat: number;
  lon: number;
  segFrom: string;
  segTo: string;
  /** Jak byla poloha získána: odhad z řádu, nebo skutečné hlášení polohy (pak je gps = true). */
  posNote: string;
  realTime: boolean;
  delayMin: number | null;
  /** Vypočtený průměr úseku, ne měřená rychlost. */
  speedKmh: number | null;
  international: boolean;
  source: "transitous" | "kerkyra" | "makedonia" | "oasa";
  /** true jen tehdy, když jde o skutečnou hlášenou polohu vozidla. */
  gps?: boolean;
  /** Skupina pro přehled počtů podle dopravce/zdroje. */
  group: string;
  /** Začátek jízdy (UTC ms), pokud je znám – pro odstranění duplicit. */
  startMs?: number;
  /** Klíč pro dotažení detailu. */
  ref: string;
  /** Text pro hledání. */
  hay: string;
}

export interface StopRow {
  name: string;
  tz: string;
  arr: number | null;
  dep: number | null;
  schedArr: number | null;
  schedDep: number | null;
  track: string | null;
  cancelled: boolean;
  /** Identifikátor zastávky v Transitous – pro odjezdovou tabuli. */
  stopId?: string;
}

export interface BoardRow {
  time: number;
  sched: number | null;
  tz: string;
  line: string;
  headsign: string;
  label: string;
  track: string | null;
  realTime: boolean;
  cancelled: boolean;
}

export interface Detail {
  operator: string;
  number: string;
  headsign: string;
  stops: StopRow[];
  realTime: boolean;
  sourceLabel: string;
  sourceUrl: string;
  notes: string[];
}

export const KIND_LABEL: Record<Kind, string> = {
  train: "🚆 Vlak",
  suburban: "🚈 Příměstský vlak",
  bus: "🚌 Autobus",
  citybus: "🚍 Městský autobus",
  metro: "🚇 Metro",
  tram: "🚊 Tramvaj",
  ferry: "⛴️ Trajekt / loď",
};

export function haversineM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const dLat = (bLat - aLat) * r;
  const dLon = (bLon - aLon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** Bod na lomené čáře v daném podílu délky (0–1). */
export function alongLine(pts: [number, number][], frac: number): [number, number] {
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (!first || !last) return [0, 0];
  if (frac <= 0 || pts.length === 1) return first;
  if (frac >= 1) return last;
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = a && b ? haversineM(a[0], a[1], b[0], b[1]) : 0;
    seg.push(len);
    total += len;
  }
  if (total === 0) return first;
  let want = total * frac;
  for (let i = 0; i < seg.length; i++) {
    const len = seg[i] ?? 0;
    const a = pts[i];
    const b = pts[i + 1];
    if (!a || !b) break;
    if (want <= len) {
      const f = len === 0 ? 0 : want / len;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
    want -= len;
  }
  return last;
}

export function lineLengthM(pts: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a && b) total += haversineM(a[0], a[1], b[0], b[1]);
  }
  return total;
}
