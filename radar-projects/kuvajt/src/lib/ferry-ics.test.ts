import { describe, expect, it } from "vitest";
import { mergeSailings, parseFerryIcs, type Sailing } from "./ferry-ics";
import { fmtTime } from "./gtfs";

const ev = (start: string, end: string, summary: string, status = "CONFIRMED") =>
  `BEGIN:VEVENT\r\nUID:x\r\nDTSTART:${start}\r\nDTEND:${end}\r\nSUMMARY:${summary}\r\nSTATUS:${status}\r\nEND:VEVENT\r\n`;
const cal = (...e: string[]) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-TIMEZONE:Asia/Kuwait\r\n${e.join("")}END:VCALENDAR\r\n`;
const t = (s: number) => fmtTime(s).text;
const S = (date: string, from: 0 | 1, dep: number, cancelled = false): Sailing => ({
  date, from, to: from === 0 ? 1 : 0, dep: dep * 3600, arr: dep * 3600 + 5400, cancelled,
});

describe("Failaka ferry – operator calendar feed", () => {
  it("reads the 27 Dec 2026 sailings as 12:15 → 13:45 out and 14:45 → 16:15 back (Kuwait time)", () => {
    const got = parseFerryIcs(
      cal(
        ev("20261227T114500Z", "20261227T131500Z", "Ferry Failaka → Ras Al Ard"),
        ev("20261227T091500Z", "20261227T104500Z", "Ferry Ras Al Ard → Failaka"),
      ),
    );
    expect(got.map((s) => [s.date, s.from, t(s.dep), t(s.arr), s.cancelled])).toEqual([
      ["2026-12-27", 0, "12:15", "13:45", false],
      ["2026-12-27", 1, "14:45", "16:15", false],
    ]);
  });

  it("keeps a cancelled sailing marked as cancelled and puts a late UTC start on the next Kuwait day", () => {
    const got = parseFerryIcs(cal(ev("20270102T213000Z", "20270102T230000Z", "Ferry Ras Al Ard → Failaka", "CANCELLED")));
    expect(got.map((s) => [s.date, t(s.dep), s.cancelled])).toEqual([["2027-01-03", "00:30", true]]);
  });

  it("ignores events without both piers, without an end, or with an impossible duration", () => {
    const noEnd = "BEGIN:VEVENT\r\nDTSTART:20270102T090000Z\r\nSUMMARY:Ferry Ras Al Ard → Failaka\r\nEND:VEVENT\r\n";
    const got = parseFerryIcs(
      cal(noEnd, ev("20270102T090000Z", "20270102T103000Z", "Office closed"), ev("20270102T090000Z", "20270103T090000Z", "Ferry Failaka → Ras Al Ard")),
    );
    expect(got).toEqual([]);
  });
});

describe("Failaka ferry – stored schedule updated by the calendar", () => {
  const stored = [S("2026-12-27", 0, 12), S("2026-12-28", 0, 12), S("2026-12-28", 1, 16), S("2026-12-30", 0, 13)];
  const now = { date: "2026-12-27", sec: 13 * 3600 };

  it("adds newly published January sailings and takes changed times and cancellations from the calendar", () => {
    const live = [S("2026-12-28", 0, 14, true), S("2027-01-02", 0, 9)];
    const got = mergeSailings(stored, live, now);
    expect(got.find((s) => s.date === "2026-12-28" && s.from === 0)).toEqual(live[0]);
    expect(got[got.length - 1]?.date).toBe("2027-01-02");
  });

  it("drops an upcoming stored sailing the calendar no longer lists, keeps past ones and days beyond the calendar", () => {
    const got = mergeSailings(stored, [S("2026-12-28", 0, 12), S("2026-12-29", 0, 12)], now);
    expect(got.map((s) => `${s.date}|${s.from}`)).toEqual(["2026-12-27|0", "2026-12-28|0", "2026-12-29|0", "2026-12-30|0"]);
  });

  it("never adds a day the operator has not published", () => {
    expect(mergeSailings(stored, [], now)).toEqual(stored);
    const got = mergeSailings(stored, [S("2026-12-30", 0, 13)], now);
    expect(got.some((s) => s.date > "2026-12-30")).toBe(false);
  });
});
