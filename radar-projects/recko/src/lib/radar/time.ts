// Všechny výpočty kalendáře a časů běží v řeckém místním čase (Europe/Athens), ne v čase prohlížeče.
export const TZ = "Europe/Athens";

export interface WallTime {
  y: number;
  m: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

export function wallTime(ms: number, tz: string = TZ): WallTime {
  const out: Record<string, number> = {};
  for (const p of partsFormatter(tz).formatToParts(new Date(ms))) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return {
    y: out["year"] ?? 0,
    m: out["month"] ?? 1,
    d: out["day"] ?? 1,
    h: out["hour"] ?? 0,
    mi: out["minute"] ?? 0,
    s: out["second"] ?? 0,
  };
}

/** Řecký místní čas -> UTC milisekundy (respektuje letní/zimní čas). */
export function athensToUtc(y: number, m: number, d: number, h = 0, mi = 0, s = 0): number {
  const target = Date.UTC(y, m - 1, d, h, mi, s);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = wallTime(guess);
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
    guess += target - shown;
  }
  return guess;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function ymd(y: number, m: number, d: number): string {
  return `${y}${pad(m)}${pad(d)}`;
}

export function addDays(y: number, m: number, d: number, n: number): { y: number; m: number; d: number } {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** 0 = pondělí … 6 = neděle */
export function weekdayMon0(y: number, m: number, d: number): number {
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** Začátek provozního dne podle GTFS: místní poledne minus 12 hodin. */
export function serviceDayStart(y: number, m: number, d: number): number {
  return athensToUtc(y, m, d, 12) - 12 * 3600_000;
}

export function fmtTime(ms: number, tz: string = TZ): string {
  const p = wallTime(ms, tz);
  return `${pad(p.h)}:${pad(p.mi)}`;
}

export function fmtDate(ms: number, tz: string = TZ): string {
  const p = wallTime(ms, tz);
  return `${p.d}. ${p.m}. ${p.y}`;
}

/** Hodnota pro <input type="datetime-local"> v řeckém čase. */
export function toInputValue(ms: number): string {
  const p = wallTime(ms);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
}

export function parseInputValue(v: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v);
  if (!m) return null;
  const n = m.slice(1).map(Number);
  return athensToUtc(n[0] ?? 0, n[1] ?? 1, n[2] ?? 1, n[3] ?? 0, n[4] ?? 0);
}
