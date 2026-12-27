import { GPS_MAX_AGE } from "@/lib/position";
import type { Snapshot } from "@/lib/radar-types";
import { fmtAge } from "./format";

export interface Status {
  tone: "ok" | "warn" | "bad";
  text: string;
}

/** What the status pill says. It never reports "live" while a source is down or stale. */
export function statusOf(snapshot: Snapshot | undefined, failed: boolean, now: number): Status {
  if (!snapshot) {
    return failed
      ? { tone: "bad", text: "Bez spojení – data nelze načíst" }
      : { tone: "warn", text: "Načítám skutečná data…" };
  }
  const age = now - snapshot.now;
  if (age > 75) return { tone: "bad", text: `Data se neobnovují (${fmtAge(age)})` };
  if (!snapshot.schedule.ok && !snapshot.gps.ok) {
    return { tone: "bad", text: "Zdroje dat nedostupné" };
  }
  if (!snapshot.gps.ok) return { tone: "warn", text: "Bez GPS – jen jízdní řád" };
  if (snapshot.gps.dataTs !== null && now - snapshot.gps.dataTs > GPS_MAX_AGE) {
    return { tone: "warn", text: `GPS zastaralá (${fmtAge(now - snapshot.gps.dataTs)}) – jen jízdní řád` };
  }
  if (!snapshot.schedule.ok) return { tone: "warn", text: "Jen GPS – jízdní řády nedostupné" };
  return { tone: "ok", text: "Živě" };
}
