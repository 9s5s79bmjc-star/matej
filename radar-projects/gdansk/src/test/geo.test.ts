import { describe, expect, it } from "vitest";
import { decodePolyline, tripStateAt } from "@/lib/geo";
import type { SchedTrip } from "@/lib/radar-types";

// "_p~iF~ps|U_ulLnnqC_mqNvxq`@" is Google's reference polyline.
const POLY = "_p~iF~ps|U_ulLnnqC";

const trip: SchedTrip = {
  tripId: "t",
  line: "S1",
  name: "S1",
  mode: "suburban",
  feed: "pl-Polish-Trains",
  realTime: false,
  segs: [
    { d: 1000, a: 2000, sd: 1000, sa: 2000, from: "A", to: "B", poly: POLY },
    { d: 2600, a: 3600, sd: 2600, sa: 3600, from: "B", to: "C", poly: POLY },
  ],
};

describe("timetable position", () => {
  it("decodes the reference polyline", () => {
    expect(decodePolyline(POLY)).toEqual([
      [38.5, -120.2],
      [40.7, -120.95],
    ]);
  });

  it("is halfway along the shape halfway through the section", () => {
    const s = tripStateAt(trip, 1500);
    expect(s?.moving).toBe(true);
    expect(s?.pos[0]).toBeCloseTo(39.6, 3);
    expect(s?.pos[1]).toBeCloseTo(-120.575, 3);
  });

  it("stands at the stop between arrival and next departure", () => {
    const s = tripStateAt(trip, 2300);
    expect(s?.moving).toBe(false);
    expect(s?.pos).toEqual([40.7, -120.95]);
    expect(s?.seg.from).toBe("B");
  });

  it("shows no vehicle before the first departure or after the last arrival", () => {
    expect(tripStateAt(trip, 999)).toBeNull();
    expect(tripStateAt(trip, 3601)).toBeNull();
  });
});

describe("midnight", () => {
  // 23:58 -> 00:04 Europe/Warsaw on 27/28 Dec 2026
  const d = Date.parse("2026-12-27T22:58:00Z");
  const a = Date.parse("2026-12-27T23:04:00Z");
  const night: SchedTrip = { ...trip, tripId: "n", segs: [{ d, a, sd: d, sa: a, from: "A", to: "B", poly: POLY }] };

  it("keeps a trip moving across midnight", () => {
    const s = tripStateAt(night, Date.parse("2026-12-27T23:01:00Z"));
    expect(s?.moving).toBe(true);
    expect(s?.pos[0]).toBeCloseTo(39.6, 3);
  });
});
