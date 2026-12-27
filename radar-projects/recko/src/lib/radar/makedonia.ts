// Meziměstské autobusy ze/do Soluně podle tabulek stanice „Makedonia“ (ktelmacedonia.gr, sekce Routes):
// odjezd, provozní dny, příjezd a doba jízdy pro každý cíl. Přečteno jednorázově 11. 12. 2026 a uloženo
// v public/data/ktel-makedonia.json. Stanice neuvádí platnost od–do; shoda byla ověřena proti řádu
// KTEL Magnisias (platný 11. 9. 2026 – 21. 6. 2027, linka Volos) a GTFS KTEL Kerkyras (linka Korfu).
// Proto se spoje zobrazují jen v tomto ověřeném zimním období. Silniční trasy: OSRM / OpenStreetMap.
import { addDays, athensToUtc, wallTime, weekdayMon0, ymd } from "./time";
import { alongLine, type BoardRow, type Detail, type Vehicle } from "./types";

export interface MakDest {
  name: string;
  tid: string;
  op: string;
  lat: number;
  lon: number;
  km: number;
  line: [number, number][];
}
/** [cíl, 1 = ze Soluně / 0 = do Soluně, odjezd v min od půlnoci, doba jízdy v min, dny (bit 6 = po … bit 0 = ne), poznámka,
 * mezicíle téhož autobusu jako [cíl, doba jízdy od/do Soluně v min]] */
export type MakTrip = [number, number, number, number, number, string, [number, number][]];
export interface MakData {
  meta: { fetched: string; hub: string; hubLat: number; hubLon: number };
  dests: MakDest[];
  trips: MakTrip[];
}

export const MAK_VALID_FROM = "20260911";
export const MAK_VALID_TO = "20270621";
const SOURCE_URL = "https://ktelmacedonia.gr/en/routes/map/";
const ABROAD = new Set([
  "Bansko", "Blagoevgrad", "Bucharest", "Budapest", "Burgas", "Dimitrovgrad", "Dupnica", "Haskovo",
  "Istanbul - Otogar Esenler Bus Terminals", "Nova Zagora", "Pazardzhik", "Pleven", "Plovdiv", "Ruse",
  "Sandanski", "Sliven", "Sofia", "Stara Zagora", "Varna",
]);

export function runsOnWeekday(mask: number, weekday: number): boolean {
  return ((mask >> (6 - weekday)) & 1) === 1;
}
export function makValidOn(date: string): boolean {
  return date >= MAK_VALID_FROM && date <= MAK_VALID_TO;
}

let cached: Promise<MakData> | null = null;
export function loadMakedonia(): Promise<MakData> {
  cached ??= fetch("/data/ktel-makedonia.json").then((r) => {
    if (!r.ok) throw new Error("ktel-makedonia.json " + r.status);
    return r.json() as Promise<MakData>;
  });
  cached.catch(() => {
    cached = null;
  });
  return cached;
}

interface Run {
  ref: string;
  trip: MakTrip;
  dest: MakDest;
  dep: number;
  arr: number;
}

/** Spoje, které v daný okamžik jedou. Odjezd 24:15 patří k provoznímu dni, pod kterým je v tabulce. */
export function makedoniaRuns(data: MakData, nowMs: number): Run[] {
  const p = wallTime(nowMs);
  const out: Run[] = [];
  for (const off of [0, -1]) {
    const day = addDays(p.y, p.m, p.d, off);
    const date = ymd(day.y, day.m, day.d);
    if (!makValidOn(date)) continue;
    const wd = weekdayMon0(day.y, day.m, day.d);
    const midnight = athensToUtc(day.y, day.m, day.d);
    data.trips.forEach((trip, i) => {
      if (!runsOnWeekday(trip[4], wd)) return;
      // Čas na hodinách v Athénách; přes změnu času (DST) platí hodiny, ne uplynulé minuty.
      const dep = trip[2] < 1440 ? athensToUtc(day.y, day.m, day.d, 0, trip[2]) : midnight + trip[2] * 60_000;
      const arr = dep + trip[3] * 60_000;
      if (nowMs < dep || nowMs > arr) return;
      const dest = data.dests[trip[0]];
      if (dest) out.push({ ref: `mak:${date}:${i}`, trip, dest, dep, arr });
    });
  }
  return out;
}

export const MAK_HUB = "Thessaloniki – stanice Makedonia";
const hub = MAK_HUB;
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const operatorOf = (d: MakDest) => (d.op ? `${d.op} (dle stanice Makedonia)` : "KTEL – dopravce dle stanice Makedonia");

export function makedoniaVehicles(data: MakData, nowMs: number): Vehicle[] {
  return makedoniaRuns(data, nowMs).map(({ ref, trip, dest, dep, arr }) => {
    const outbound = trip[1] === 1;
    const f = (nowMs - dep) / (arr - dep);
    const [lat, lon] = alongLine(dest.line, outbound ? f : 1 - f);
    const from = outbound ? "Thessaloniki" : dest.name;
    const to = outbound ? dest.name : "Thessaloniki";
    return {
      id: ref,
      kind: "bus",
      sub: "Dálkový autobus",
      number: `${from} ${hhmm(trip[2])}`,
      operator: operatorOf(dest),
      headsign: to,
      lat,
      lon,
      segFrom: from,
      segTo: to,
      posNote:
        "Odhad rovnoměrně po nejrychlejší silniční trase (OSRM/OpenStreetMap) mezi odjezdem a příjezdem z tabulky stanice. Skutečná trasa a mezizastávky doloženy nejsou. Bez GPS.",
      realTime: false,
      delayMin: null,
      speedKmh: Math.round(dest.km / (trip[3] / 60)),
      international: ABROAD.has(dest.name),
      source: "makedonia",
      group: "KTEL ze/do Soluně (stanice Makedonia)",
      startMs: dep,
      ref,
      hay: `${from} ${to} ${dest.op} ktel makedonia soluň thessaloniki ${trip[5]}`.toLowerCase(),
    };
  });
}

export function makedoniaDetail(data: MakData, ref: string): Detail | null {
  const [, date, idx] = ref.split(":");
  const trip = data.trips[Number(idx)];
  const dest = trip ? data.dests[trip[0]] : undefined;
  if (!trip || !dest || !date) return null;
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(4, 6));
  const d = Number(date.slice(6, 8));
  const dep = trip[2] < 1440 ? athensToUtc(y, m, d, 0, trip[2]) : athensToUtc(y, m, d) + trip[2] * 60_000;
  const arr = dep + trip[3] * 60_000;
  const outbound = trip[1] === 1;
  const stop = (name: string, a: number | null, b: number | null) => ({
    name,
    tz: "Europe/Athens",
    arr: a,
    dep: b,
    schedArr: a,
    schedDep: b,
    track: null,
    cancelled: false,
  });
  // Řádky tabulky se stejným odjezdem v témže kraji jsou jeden autobus; kratší cíle jsou jeho zastávky.
  const via = trip[6]
    .map(([i, t]): [string, number] => [data.dests[i]?.name ?? "?", t])
    .sort((a, b) => (outbound ? a[1] - b[1] : b[1] - a[1]));
  const notes = [
    "Časy příjezdu uvádí stanice jako „vypočtené pro běžné podmínky“. Zastávky jsou jen cíle, které tabulka uvádí pro tentýž odjezd; další mezizastávky doloženy nejsou.",
    "Stanice neuvádí platnost od–do. Shoda odjezdů byla ověřena jen na linkách Volos a Korfu proti řádům platným v zimě 2026/27; svátky se mohou lišit.",
  ];
  if (trip[5]) notes.unshift(`Poznámka stanice: ${trip[5]}`);
  if (ABROAD.has(dest.name)) notes.push("Mezinárodní spoj: časy jsou uvedeny v čase Athén.");
  return {
    operator: operatorOf(dest),
    number: `${outbound ? "Thessaloniki" : dest.name} ${hhmm(trip[2])}`,
    headsign: outbound ? dest.name : "Thessaloniki",
    stops: outbound
      ? [stop(hub, null, dep), ...via.map(([n, t]) => stop(n, dep + t * 60_000, null)), stop(dest.name, arr, null)]
      : [stop(dest.name, null, dep), ...via.map(([n, t]) => stop(n, null, arr - t * 60_000)), stop(hub, arr, null)],
    realTime: false,
    sourceLabel: `Tabulky odjezdů a příjezdů stanice Makedonia (ktelmacedonia.gr), přečteno ${data.meta.fetched}`,
    sourceUrl: SOURCE_URL,
    notes,
  };
}

/** Doložené odjezdy v příštích 24 hodinách: ze stanice Makedonia, nebo z daného města do Soluně. */
export function makedoniaBoard(data: MakData, stopName: string, nowMs: number): BoardRow[] {
  const p = wallTime(nowMs);
  const rows: BoardRow[] = [];
  for (const off of [-1, 0, 1]) {
    const day = addDays(p.y, p.m, p.d, off);
    if (!makValidOn(ymd(day.y, day.m, day.d))) continue;
    const wd = weekdayMon0(day.y, day.m, day.d);
    for (const trip of data.trips) {
      if (!runsOnWeekday(trip[4], wd)) continue;
      const dest = data.dests[trip[0]];
      if (!dest) continue;
      const dep =
        trip[2] < 1440 ? athensToUtc(day.y, day.m, day.d, 0, trip[2]) : athensToUtc(day.y, day.m, day.d) + trip[2] * 60_000;
      let time: number;
      if (stopName === MAK_HUB) {
        if (trip[1] !== 1) continue;
        time = dep;
      } else {
        if (trip[1] !== 0) continue;
        if (dest.name === stopName) time = dep;
        else {
          const via = trip[6].find(([i]) => data.dests[i]?.name === stopName);
          if (!via) continue;
          time = dep + (trip[3] - via[1]) * 60_000;
        }
      }
      if (time < nowMs || time > nowMs + 24 * 3600_000) continue;
      rows.push({
        time,
        sched: time,
        tz: "Europe/Athens",
        line: "",
        headsign: trip[1] === 1 ? dest.name : "Thessaloniki",
        label: operatorOf(dest),
        track: null,
        realTime: false,
        cancelled: false,
      });
    }
  }
  return rows.sort((a, b) => a.time - b.time).slice(0, 15);
}
