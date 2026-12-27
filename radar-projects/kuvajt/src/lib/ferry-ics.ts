/** One published ferry crossing; times are seconds after midnight, Asia/Kuwait. */
export interface Sailing {
  date: string;
  /** 0 = Ras Al Ard, 1 = Failaka */
  from: 0 | 1;
  to: 0 | 1;
  dep: number;
  arr: number;
  /** Cancelled by the operator in the published schedule. */
  cancelled: boolean;
}

const KUWAIT_MS = 3 * 3600 * 1000;

/** iCalendar date-time → Kuwait date and seconds; UTC ("Z") or Kuwait local, anything else is ignored. */
function stamp(params: string, value: string): { date: string; sec: number } | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})\d{0,2}(Z?)$/.exec(value.trim());
  if (!m) return null;
  const utc = m[6] === "Z";
  if (!utc && /TZID=/i.test(params) && !/TZID=Asia\/Kuwait/i.test(params)) return null;
  const t = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) + (utc ? KUWAIT_MS : 0));
  return { date: t.toISOString().slice(0, 10), sec: t.getUTCHours() * 3600 + t.getUTCMinutes() * 60 };
}

/**
 * Sailings from the operator's public calendar feed. Only events that name both piers and carry a start and
 * an end are read; nothing is derived or extended.
 */
export function parseFerryIcs(text: string): Sailing[] {
  const seen = new Set<string>();
  const out: Sailing[] = [];
  let ev: Map<string, [string, string]> | null = null;
  for (const line of text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    if (line === "BEGIN:VEVENT") ev = new Map();
    else if (line === "END:VEVENT") {
      const e = ev;
      ev = null;
      const summary = e?.get("SUMMARY")?.[1] ?? "";
      const a = summary.indexOf("Ras Al Ard");
      const b = summary.indexOf("Failaka");
      const s = e?.get("DTSTART");
      const f = e?.get("DTEND");
      const dep = s ? stamp(s[0], s[1]) : null;
      const arr = f ? stamp(f[0], f[1]) : null;
      if (a < 0 || b < 0 || !dep || !arr) continue;
      const arrSec = arr.sec + (arr.date > dep.date ? 86400 : 0);
      if (arrSec <= dep.sec || arrSec - dep.sec > 6 * 3600) continue;
      const from: 0 | 1 = a < b ? 0 : 1;
      const key = `${dep.date}|${from}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const cancelled = (e?.get("STATUS")?.[1] ?? "").toUpperCase() === "CANCELLED" || /cancel/i.test(summary);
      out.push({ date: dep.date, from, to: from === 0 ? 1 : 0, dep: dep.sec, arr: arrSec, cancelled });
    } else if (ev) {
      const i = line.indexOf(":");
      if (i <= 0) continue;
      const head = line.slice(0, i);
      const j = head.indexOf(";");
      ev.set((j < 0 ? head : head.slice(0, j)).toUpperCase(), [j < 0 ? "" : head.slice(j), line.slice(i + 1)]);
    }
  }
  return out.sort((x, y) => (x.date === y.date ? x.dep - y.dep : x.date < y.date ? -1 : 1));
}

/**
 * Stored snapshot updated by the operator's calendar. The calendar wins for every crossing it lists and adds
 * new ones. A stored crossing that has not left yet and is missing from the calendar is dropped when the
 * calendar already lists later days (the operator removed it). Past crossings and days beyond the calendar stay
 * as stored; no day is ever filled in.
 */
export function mergeSailings(stored: Sailing[], live: Sailing[], now: { date: string; sec: number }): Sailing[] {
  if (!live.length) return stored.slice();
  const key = (s: Sailing) => `${s.date}|${s.from}`;
  const liveKeys = new Set(live.map(key));
  const first = live[0]?.date ?? "";
  const last = live[live.length - 1]?.date ?? "";
  const kept = stored.filter((s) => {
    if (liveKeys.has(key(s))) return false;
    const upcoming = s.date > now.date || (s.date === now.date && s.dep > now.sec);
    return !(upcoming && s.date >= first && s.date < last);
  });
  return [...kept, ...live].sort((x, y) => (x.date === y.date ? x.dep - y.dep : x.date < y.date ? -1 : 1));
}
