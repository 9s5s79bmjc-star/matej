import { describe, expect, it } from "vitest";
import { positionAt } from "@/lib/position";
import { categorize, parseTripId } from "@/lib/radar.server";
import type { Place, Veh } from "@/lib/radar-types";

const places: Place[] = [
  { id: "a", n: "A", lat: 56.9, lon: 24.1, tr: null },
  { id: "b", n: "B", lat: 56.92, lon: 24.1, tr: null },
];

function veh(over: Partial<Veh> = {}): Veh {
  return {
    id: "t",
    tripId: "t",
    line: "1",
    cat: "tram",
    op: "rs",
    rt: false,
    // empty polyline -> straight line between the two stops
    segs: [{ d: 1000, a: 1100, sd: 1000, sa: 1100, f: 0, t: 1, p: "" }],
    gps: null,
    ...over,
  };
}

describe("vehicle position", () => {
  it("is halfway along the section halfway through its timetable time", () => {
    const pos = positionAt(veh(), places, 1050);
    expect(pos?.kind).toBe("schedule");
    expect(pos?.lat).toBeCloseTo(56.91, 4);
    expect(pos?.prev).toBe(0);
    expect(pos?.next).toBe(1);
  });

  it("is marked as computed from live predictions when the trip has them", () => {
    expect(positionAt(veh({ rt: true }), places, 1050)?.kind).toBe("predicted");
  });

  it("is not shown before the trip is about to depart or long after it arrived", () => {
    expect(positionAt(veh(), places, 800)).toBeNull();
    expect(positionAt(veh(), places, 1400)).toBeNull();
  });

  it("uses a fresh GPS fix instead of the computed position", () => {
    const gps = { lat: 56.95, lon: 24.2, ts: 1040, speed: 5, bearing: null, vid: "v", label: "v" };
    const pos = positionAt(veh({ gps }), places, 1050);
    expect(pos?.kind).toBe("gps");
    expect(pos?.lat).toBe(56.95);
  });

  it("falls back to the computed position when the GPS fix is stale", () => {
    const gps = { lat: 56.95, lon: 24.2, ts: 500, speed: 5, bearing: null, vid: "v", label: "v" };
    expect(positionAt(veh({ gps }), places, 1050)?.kind).toBe("schedule");
  });

  it("shows a GPS-only vehicle with no timetable section", () => {
    const gps = { lat: 56.95, lon: 24.2, ts: 1040, speed: null, bearing: null, vid: "v", label: "v" };
    expect(positionAt(veh({ segs: [], gps }), places, 1050)?.kind).toBe("gps");
    expect(positionAt(veh({ segs: [] }), places, 1050)).toBeNull();
  });
});

describe("kinds of transport", () => {
  it("tells Rīgas satiksme trolleybuses, trams and buses apart", () => {
    expect(categorize("BUS", "lv-pieturas", "rs-TROL15-01")).toBe("trolleybus");
    expect(categorize("TRAM", "lv-pieturas", "rs-TRAM10-01")).toBe("tram");
    expect(categorize("BUS", "lv-pieturas", "rs-AUTO22-01")).toBe("bus");
    expect(categorize("REGIONAL_RAIL", "lv-pieturas", "pv-6401")).toBe("train");
  });

  it("never shows a metro or flights", () => {
    expect(categorize("SUBWAY", "x", "y")).toBeNull();
    expect(categorize("AIRPLANE", "x", "y")).toBeNull();
  });

  it("reads the source trip id", () => {
    expect(parseTripId("20261227_05:47_lv-pieturas_rs-TRAM10-01-6")).toEqual({
      date: "20261227",
      feed: "lv-pieturas",
      gtfsId: "rs-TRAM10-01-6",
    });
  });
});
