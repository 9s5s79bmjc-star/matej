import { describe, expect, it } from "vitest";
import { FERRY, FERRY_KM, FERRY_VALID, ferryBoard, ferryVessels, sailings } from "./ferry";
import { fmtTime } from "./gtfs";
import { inKuwait } from "./geo";

const t = (s: number) => fmtTime(s).text;

describe("Failaka ferry – operator-published sailings", () => {
  it("lists the 15 Dec 2026 sailing 13:30 → 15:00 from Ras Al Ard", () => {
    const [first] = ferryBoard(0, "2026-12-15", 0, "dep");
    expect(first && [first.date, t(first.dep), t(first.arr), first.cancelled]).toEqual(["2026-12-15", "13:30", "15:00", false]);
  });

  it("lists the 15 Dec 2026 return arriving at Ras Al Ard at 17:00", () => {
    const [first] = ferryBoard(0, "2026-12-15", 0, "arr");
    expect(first && [t(first.dep), t(first.arr)]).toEqual(["15:30", "17:00"]);
  });

  it("skips a sailing that already left and moves to the next day", () => {
    expect(ferryBoard(0, "2026-12-15", 14 * 3600, "dep")[0]?.date).toBe("2026-12-16");
  });

  it("has no outbound trip on 14 Dec and no return trip on 17 Dec", () => {
    expect(sailings.filter((s) => s.date === "2026-12-14").map((s) => s.from)).toEqual([1]);
    expect(sailings.filter((s) => s.date === "2026-12-17").map((s) => s.from)).toEqual([0]);
  });

  it("keeps 2 Dec marked as cancelled and has no Friday sailings", () => {
    expect(sailings.filter((s) => s.date === "2026-12-02").every((s) => s.cancelled)).toBe(true);
    expect(sailings.some((s) => s.date === "2026-12-18")).toBe(false);
  });

  it("shows nothing beyond the published month", () => {
    expect(FERRY_VALID).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(ferryBoard(0, "2027-01-01", 0, "dep")).toEqual([]);
  });

  it("has both terminals inside Kuwait", () => {
    expect(FERRY.stops.map((s) => inKuwait(s.lat, s.lon))).toEqual([true, true]);
  });
});

describe("Failaka ferry – estimated vessel position", () => {
  it("places the 27 Dec 2026 12:15 → 13:45 sailing mid-route at 13:00, on the mapped route inside Kuwait", () => {
    const v = ferryVessels("2026-12-27", 13 * 3600);
    expect(v).toHaveLength(1);
    expect(v[0]?.sailing.from).toBe(0);
    expect(v[0]?.lon).toBeGreaterThan(48.1);
    expect(v[0]?.lon).toBeLessThan(48.27);
    expect(inKuwait(v[0]?.lat ?? 0, v[0]?.lon ?? 0)).toBe(true);
    expect(v[0]?.speedKmh).toBeCloseTo(FERRY_KM / 1.5, 5);
  });

  it("starts at the departure pier and ends at the arrival pier, both directions", () => {
    const out = ferryVessels("2026-12-27", 12 * 3600 + 15 * 60)[0];
    expect([out?.lat, out?.lon]).toEqual([FERRY.stops[0]?.lat, FERRY.stops[0]?.lon]);
    const back = ferryVessels("2026-12-27", 16 * 3600 + 15 * 60)[0];
    expect(back?.sailing.from).toBe(1);
    expect(back?.lat).toBeCloseTo(FERRY.stops[0]?.lat ?? 0, 6);
  });

  it("shows no vessel at night, between sailings, on a day without sailings or for a cancelled sailing", () => {
    expect(ferryVessels("2026-12-27", 2 * 3600)).toEqual([]);
    expect(ferryVessels("2026-12-27", 14 * 3600)).toEqual([]);
    expect(ferryVessels("2026-12-25", 13 * 3600)).toEqual([]);
    expect(ferryVessels("2026-12-02", 16 * 3600)).toEqual([]);
    expect(ferryVessels("2027-01-02", 13 * 3600)).toEqual([]);
  });
});
