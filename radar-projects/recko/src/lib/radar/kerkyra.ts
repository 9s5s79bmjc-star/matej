// KTEL Kerkyras (Green Buses): oficiální GTFS dopravce, https://ktelkerkyras.gr/gtfs/feed.zip,
// staženo 11. 12. 2026 a převedeno do public/data/ktel-kerkyra.json (bez školních linek STN/STS).
// Za běhu se navíc přes live.functions.ts načítá aktuální feed dopravce; uložená kopie je jen záloha.
import { addDays, serviceDayStart, wallTime, weekdayMon0, ymd } from "./time";
import { haversineM, type BoardRow, type Detail, type Vehicle } from "./types";

export interface KerkService {
  d: number[];
  from: string;
  to: string;
  rm: string[];
  add: string[];
}
export interface KerkTrip {
  id: string;
  r: string;
  rl: string;
  h: string;
  s: string;
  t0: number;
  /** trojice: index zastávky, příjezd, odjezd (sekundy od t0) */
  st: number[];
}
export interface KerkData {
  meta: { feedStart: string; feedEnd: string; version: string; fetched: string };
  stops: [string, number, number][];
  services: Record<string, KerkService>;
  trips: KerkTrip[];
}

export const KERKYRA_FEED_URL = "https://ktelkerkyras.gr/gtfs/feed.zip";
const OPERATOR = "ΚΤΕΛ Κέρκυρας (Green Buses)";

export function serviceActive(svc: KerkService | undefined, date: string, weekday: number): boolean {
  if (!svc) return false;
  if (svc.add.includes(date)) return true;
  if (svc.rm.includes(date)) return false;
  return date >= svc.from && date <= svc.to && svc.d[weekday] === 1;
}

let cached: Promise<KerkData> | null = null;
export function loadKerkyra(): Promise<KerkData> {
  cached ??= fetch("/data/ktel-kerkyra.json").then((r) => {
    if (!r.ok) throw new Error("ktel-kerkyra.json " + r.status);
    return r.json() as Promise<KerkData>;
  });
  cached.catch(() => {
    cached = null;
  });
  return cached;
}

const isLong = (t: KerkTrip) => t.r.startsWith("X");

function daysAround(nowMs: number, offsets: number[] = [0, -1]) {
  const p = wallTime(nowMs);
  return offsets.map((off) => {
    const day = addDays(p.y, p.m, p.d, off);
    return {
      date: ymd(day.y, day.m, day.d),
      wd: weekdayMon0(day.y, day.m, day.d),
      start: serviceDayStart(day.y, day.m, day.d),
    };
  });
}

export function kerkyraVehicles(data: KerkData, nowMs: number): Vehicle[] {
  const out: Vehicle[] = [];
  for (const day of daysAround(nowMs)) {
    const sec = (nowMs - day.start) / 1000;
    for (const t of data.trips) {
      const rel = sec - t.t0;
      const n = t.st.length / 3;
      const end = t.st[(n - 1) * 3 + 1] ?? 0;
      if (rel < 0 || rel > end) continue;
      if (!serviceActive(data.services[t.s], day.date, day.wd)) continue;
      let i = 0;
      while (i < n - 2 && (t.st[(i + 1) * 3 + 1] ?? 0) <= rel) i++;
      const a = data.stops[t.st[i * 3] ?? -1];
      const b = data.stops[t.st[(i + 1) * 3] ?? -1];
      if (!a || !b) continue;
      const dep = t.st[i * 3 + 2] ?? 0;
      const arr = t.st[(i + 1) * 3 + 1] ?? 0;
      const f = arr > dep ? Math.min(1, Math.max(0, (rel - dep) / (arr - dep))) : 0;
      const dist = haversineM(a[1], a[2], b[1], b[2]);
      const ref = `kerk:${day.date}:${t.id}`;
      out.push({
        id: ref,
        kind: "bus",
        sub: isLong(t) ? "Dálkový autobus" : "Regionální autobus",
        number: t.r,
        operator: OPERATOR,
        headsign: t.h,
        lat: a[1] + (b[1] - a[1]) * f,
        lon: a[2] + (b[2] - a[2]) * f,
        segFrom: a[0],
        segTo: b[0],
        posNote: "Odhad po přímce mezi sousedními zastávkami podle oficiálního jízdního řádu. Bez GPS.",
        realTime: false,
        delayMin: null,
        speedKmh: arr > dep && dist > 0 ? Math.round(dist / 1000 / ((arr - dep) / 3600)) : null,
        international: false,
        source: "kerkyra",
        group: "KTEL Kerkyras (Korfu)",
        ...(isLong(t) ? { startMs: day.start + t.t0 * 1000 } : {}),
        ref,
        hay: `${t.r} ${t.h} ${t.rl} ktel kerkyra korfu corfu green buses`.toLowerCase(),
      });
    }
  }
  return out;
}

export function kerkyraDetail(data: KerkData, ref: string): Detail | null {
  const [, date, ...rest] = ref.split(":");
  const id = rest.join(":");
  const t = data.trips.find((x) => x.id === id);
  if (!t || !date) return null;
  const start = serviceDayStart(Number(date.slice(0, 4)), Number(date.slice(4, 6)), Number(date.slice(6, 8)));
  const stops = [];
  for (let i = 0; i < t.st.length / 3; i++) {
    const s = data.stops[t.st[i * 3] ?? -1];
    if (!s) continue;
    const arr = start + (t.t0 + (t.st[i * 3 + 1] ?? 0)) * 1000;
    const dep = start + (t.t0 + (t.st[i * 3 + 2] ?? 0)) * 1000;
    stops.push({
      name: s[0],
      tz: "Europe/Athens",
      arr,
      dep,
      schedArr: arr,
      schedDep: dep,
      track: null,
      cancelled: false,
    });
  }
  const m = data.meta;
  const d = (v: string) => `${Number(v.slice(6, 8))}. ${Number(v.slice(4, 6))}. ${v.slice(0, 4)}`;
  const notes = ["Časy mezizastávek jsou v GTFS dopravce dopočtené po trase; berte je jako orientační."];
  if (isLong(t)) {
    notes.push("Dálková linka překonává moře na palubě trajektu; pohyb tečky přes moře je jen odhad podle řádu.");
  }
  return {
    operator: OPERATOR,
    number: t.r,
    headsign: t.h,
    stops,
    realTime: false,
    sourceLabel: `Oficiální GTFS KTEL Kerkyras ${m.version}, platnost ${d(m.feedStart)} – ${d(m.feedEnd)}, načteno ${m.fetched}`,
    sourceUrl: "https://ktelkerkyras.gr/",
    notes,
  };
}

/** Odjezdy ze zastávek daného názvu v příštích 24 hodinách podle GTFS dopravce. */
export function kerkyraBoard(data: KerkData, stopName: string, nowMs: number): BoardRow[] {
  const rows: BoardRow[] = [];
  for (const day of daysAround(nowMs, [-1, 0, 1])) {
    for (const t of data.trips) {
      if (!serviceActive(data.services[t.s], day.date, day.wd)) continue;
      const n = t.st.length / 3;
      for (let i = 0; i < n - 1; i++) {
        if (data.stops[t.st[i * 3] ?? -1]?.[0] !== stopName) continue;
        const time = day.start + (t.t0 + (t.st[i * 3 + 2] ?? 0)) * 1000;
        if (time < nowMs || time > nowMs + 24 * 3600_000) continue;
        rows.push({
          time,
          sched: time,
          tz: "Europe/Athens",
          line: t.r,
          headsign: t.h,
          label: isLong(t) ? "Dálkový autobus" : "Regionální autobus",
          track: null,
          realTime: false,
          cancelled: false,
        });
      }
    }
  }
  return rows.sort((a, b) => a.time - b.time).slice(0, 15);
}
