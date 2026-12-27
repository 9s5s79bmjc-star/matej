const hm = new Intl.DateTimeFormat("cs-CZ", {
  timeZone: "Europe/Warsaw",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const hms = new Intl.DateTimeFormat("cs-CZ", {
  timeZone: "Europe/Warsaw",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Local Gdańsk time HH:MM */
export function fmtTime(ms: number): string {
  return hm.format(new Date(ms));
}
export function fmtTimeSec(ms: number): string {
  return hms.format(new Date(ms));
}

/** Delay in seconds -> "+3 min", "včas", "−1 min (napřed)" */
export function fmtDelay(seconds: number): string {
  const min = Math.round(seconds / 60);
  if (min === 0) return "včas";
  if (min > 0) return `+${min} min`;
  return `−${Math.abs(min)} min (napřed)`;
}

export function fmtAge(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s} s`;
  return `${Math.round(s / 60)} min`;
}

export function fmtIn(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min <= 0) return "teď";
  if (min < 60) return `za ${min} min`;
  return `za ${Math.floor(min / 60)} h ${min % 60} min`;
}
