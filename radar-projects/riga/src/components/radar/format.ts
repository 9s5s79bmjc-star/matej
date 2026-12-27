import type { Cat } from "@/lib/radar-types";

export const CAT_LABEL: Record<Cat, string> = {
  bus: "Autobus",
  trolleybus: "Trolejbus",
  tram: "Tramvaj",
  train: "Vlak",
  regional: "Regionální autobus",
  coach: "Dálkový autobus",
  ferry: "Přívoz",
  other: "Jiný spoj",
};

const timeFmt = new Intl.DateTimeFormat("cs-CZ", {
  timeZone: "Europe/Riga",
  hour: "2-digit",
  minute: "2-digit",
});

/** Clock time in Riga (the timetable's own time zone). */
export function fmtTime(sec: number): string {
  return timeFmt.format(new Date(sec * 1000));
}

export function fmtAge(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 90) return `${s} s`;
  return `${Math.round(s / 60)} min`;
}

export function fmtDelay(seconds: number): string {
  if (Math.abs(seconds) < 30) return "včas";
  const min = Math.round(Math.abs(seconds) / 60);
  return seconds > 0 ? `+${min} min` : `−${min} min (náskok)`;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
