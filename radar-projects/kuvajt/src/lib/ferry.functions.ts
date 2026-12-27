import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { parseFerryIcs, type Sailing } from "./ferry-ics";

const CALENDAR = "https://joanalkuwait.com/en/ferry-schedule/calendar.ics";

type FerryCalendar = { ok: true; at: number; sailings: Sailing[] } | { ok: false };

/** Reads the ferry operator's public "Add to calendar" feed (no key, no sign-in); the browser cannot fetch it directly. */
export const getFerryCalendar = createServerFn({ method: "GET" }).handler(async (): Promise<FerryCalendar> => {
  try {
    const res = await fetch(CALENDAR, {
      headers: { accept: "text/calendar", "user-agent": "RadarKuvajt/1.0 (ferry schedule reader)" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false };
    const text = (await res.text()).slice(0, 400_000);
    if (!text.includes("BEGIN:VCALENDAR")) return { ok: false };
    // Let browsers reuse the answer so the operator's site is asked at most every 15 minutes per visitor.
    setResponseHeader("Cache-Control", "public, max-age=900");
    return { ok: true, at: Date.now(), sailings: parseFerryIcs(text) };
  } catch (e) {
    console.error("ferry calendar", e);
    return { ok: false };
  }
});
