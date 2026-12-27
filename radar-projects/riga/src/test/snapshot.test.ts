import { describe, expect, it } from "vitest";
import { statusOf } from "@/components/radar/status";
import type { RtFeed, RtVehicle } from "@/lib/gtfsrt";
import { positionAt } from "@/lib/position";
import { buildSnapshot, gtfsStartTime } from "@/lib/radar.server";

const epoch = (iso: string) => Math.round(Date.parse(iso) / 1000);

interface P {
  id: string;
  lat: number;
  lon: number;
}
const RIGA_A: P = { id: "lv-pieturas_rs-1", lat: 56.95, lon: 24.1 };
const RIGA_B: P = { id: "lv-pieturas_rs-2", lat: 56.96, lon: 24.12 };

function section(tripId: string, mode: string, from: P, to: P, dep: string, arr: string, name = "1") {
  const place = (p: P) => ({ stopId: p.id, name: p.id, lat: p.lat, lon: p.lon });
  return {
    trips: [{ tripId, displayName: name }],
    mode,
    from: place(from),
    to: place(to),
    departure: dep,
    arrival: arr,
    scheduledDeparture: dep,
    scheduledArrival: arr,
    realTime: false,
    polyline: "",
  };
}

function fix(over: Partial<RtVehicle>): RtVehicle {
  return {
    vid: "rs:1",
    label: "1",
    tripId: "",
    routeId: "rs-riga_tram_1",
    startDate: "20261227",
    lat: 56.951,
    lon: 24.101,
    bearing: null,
    speed: null,
    ts: 0,
    ...over,
  };
}

function feedOf(timestamp: number, vehicles: RtVehicle[]): RtFeed {
  return { timestamp, vehicles, firstStops: new Map() };
}

// Ids, dates and times below are in the shape the sources really send.
const NIGHT_TRAM = "20261227_24:06_lv-pieturas_rs-TRAM1-07-6-261120-bc-2410";

describe("trips over midnight", () => {
  // 00:06 Riga time on Dec 28 belongs to the service day Dec 27 ("24:06").
  const trips = [
    section(NIGHT_TRAM, "TRAM", RIGA_A, RIGA_B, "2026-12-27T22:06:00Z", "2026-12-27T22:10:00Z"),
  ];
  const now = Date.parse("2026-12-27T22:08:00Z");

  it("puts the GPS fix on the trip of the previous service day", () => {
    const feed = feedOf(now / 1000, [
      fix({ tripId: "rs-TRAM1-07-6-261120-bc-2410", ts: now / 1000 - 10 }),
    ]);
    const snap = buildSnapshot(now, trips, null, feed, null);
    expect(snap.vehicles).toHaveLength(1);
    expect(snap.vehicles[0]?.gps?.vid).toBe("rs:1");
    expect(positionAt(snap.vehicles[0]!, snap.places, now / 1000)?.kind).toBe("gps");
  });

  it("computes the position from the stop times after midnight when there is no GPS", () => {
    const snap = buildSnapshot(now, trips, null, null, "zdroj není dostupný");
    const pos = positionAt(snap.vehicles[0]!, snap.places, now / 1000);
    expect(pos?.kind).toBe("schedule");
    expect(pos?.lat).toBeCloseTo(56.955, 3);
  });

  it("names a night trip by its service-day time, as the timetable source does", () => {
    expect(gtfsStartTime("20270102", epoch("2027-01-03T01:00:00Z"))).toBe("27:00");
    expect(gtfsStartTime("20261227", epoch("2026-12-27T05:48:00Z"))).toBe("07:48");
    expect(gtfsStartTime("20261227", epoch("2026-12-30T05:48:00Z"))).toBeNull();

    const start = epoch("2027-01-03T01:00:00Z");
    const feed = feedOf(start, [
      fix({
        vid: "rs:77",
        tripId: "rs-AUTON22-01-6-261025-ab-2700",
        routeId: "rs-riga_nightbus_N22",
        startDate: "20270102",
        ts: start - 5,
      }),
    ]);
    feed.firstStops.set("rs-AUTON22-01-6-261025-ab-2700", {
      seq: 1,
      time: start + 120,
      delay: 120,
      startDate: "20270102",
    });
    const snap = buildSnapshot(start * 1000, [], null, feed, null);
    expect(snap.vehicles[0]?.tripId).toBe(
      "20270102_27:00_lv-pieturas_rs-AUTON22-01-6-261025-ab-2700",
    );
    expect(snap.vehicles[0]?.line).toBe("N22");
  });
});

describe("one vehicle is drawn once", () => {
  const now = Date.parse("2026-12-28T06:00:00Z");
  const dep = "2026-12-28T05:10:00Z";
  const arr = "2026-12-28T07:50:00Z";

  it("shows a coach that three feeds report as one vehicle", () => {
    const parnu = { lat: 58.384, lon: 24.5 };
    const trips = [
      section("20261227_16:55_eu-flixbus_N1205-1", "COACH", { id: "eu-flixbus_r", lat: 56.9449, lon: 24.1141 }, { id: "eu-flixbus_p", ...parnu }, dep, arr, "FlixBus N1205"),
      section("20261227_17:55_lt-kautra_45425", "COACH", { id: "lt-kautra_r", lat: 56.945, lon: 24.1145 }, { id: "lt-kautra_p", ...parnu }, dep, arr, "D-2280"),
      section("20261227_17:55_fi-fintraffic_390e", "BUS", { id: "fi-fintraffic_r", lat: 56.9447, lon: 24.114 }, { id: "fi-fintraffic_p", ...parnu }, dep, arr, "N1205"),
    ];
    expect(buildSnapshot(now, trips, null, null, null).vehicles).toHaveLength(1);
  });

  it("keeps two different trips of one feed that leave at the same minute", () => {
    const trips = [
      section("20261228_07:10_lv-pieturas_rs-AUTO3-01", "BUS", RIGA_A, RIGA_B, dep, arr, "3"),
      section("20261228_07:10_lv-pieturas_rs-AUTO3-02", "BUS", RIGA_A, RIGA_B, dep, arr, "3"),
    ];
    expect(buildSnapshot(now, trips, null, null, null).vehicles).toHaveLength(2);
  });

  it("keeps only the newest fix of a vehicle reported twice and drops stale fixes", () => {
    const t = now / 1000;
    const feed = feedOf(t, [
      fix({ vid: "rs:5", tripId: "rs-X", ts: t - 60, lat: 56.9 }),
      fix({ vid: "rs:5", tripId: "rs-X", ts: t - 5, lat: 56.95 }),
      fix({ vid: "rs:6", tripId: "rs-Y", ts: t - 900 }),
    ]);
    const snap = buildSnapshot(now, [], null, feed, null);
    expect(snap.vehicles).toHaveLength(1);
    expect(snap.vehicles[0]?.gps?.lat).toBe(56.95);
  });
});

describe("what is left out", () => {
  const now = Date.parse("2026-12-28T06:00:00Z");
  it("drops far-away services that only cross the area, and any metro", () => {
    const trips = [
      section("20261228_07:00_ru-Bustime-RU-Moscow_5_1", "BUS", { id: "ru_a", lat: 54.89, lon: 20.59 }, { id: "ru_b", lat: 59.8, lon: 30.26 }, "2026-12-28T04:00:00Z", "2026-12-29T16:09:00Z"),
      section("20261228_07:00_lv-pieturas_xx-1", "SUBWAY", RIGA_A, RIGA_B, "2026-12-28T05:58:00Z", "2026-12-28T06:02:00Z"),
    ];
    expect(buildSnapshot(now, trips, null, null, null).vehicles).toHaveLength(0);
  });
});

describe("source outages", () => {
  const now = Date.parse("2026-12-28T06:00:00Z");
  const t = now / 1000;
  const trips = [
    section("20261228_07:48_lv-pieturas_rs-TRAM11-03", "TRAM", RIGA_A, RIGA_B, "2026-12-28T05:58:00Z", "2026-12-28T06:02:00Z", "11"),
  ];
  const feed = feedOf(t, [fix({ tripId: "rs-TRAM11-03", startDate: "20261228", ts: t - 8 })]);

  it("shows real GPS vehicles alone when the timetable source is down", () => {
    const snap = buildSnapshot(now, null, "zdroj neodpověděl včas", feed, null);
    expect(snap.schedule.ok).toBe(false);
    expect(snap.vehicles).toHaveLength(1);
    expect(snap.vehicles[0]?.segs).toHaveLength(0);
    expect(statusOf(snap, false, t).text).toBe("Jen GPS – jízdní řády nedostupné");
  });

  it("falls back to timetable positions, marked as such, when GPS is down", () => {
    const snap = buildSnapshot(now, trips, null, null, "zdroj není dostupný");
    expect(snap.gps.ok).toBe(false);
    expect(positionAt(snap.vehicles[0]!, snap.places, t)?.kind).toBe("schedule");
    expect(statusOf(snap, false, t)).toEqual({ tone: "warn", text: "Bez GPS – jen jízdní řád" });
  });

  it("never says live when both sources are down, the GPS feed is stale or updates stopped", () => {
    const both = buildSnapshot(now, null, "x", null, "x");
    expect(both.vehicles).toHaveLength(0);
    expect(statusOf(both, false, t).tone).toBe("bad");

    const stale = buildSnapshot(now, trips, null, feedOf(t - 600, []), null);
    expect(statusOf(stale, false, t).tone).toBe("warn");
    expect(statusOf(stale, false, t).text).toContain("GPS zastaralá");

    const ok = buildSnapshot(now, trips, null, feed, null);
    expect(statusOf(ok, false, t)).toEqual({ tone: "ok", text: "Živě" });
    expect(statusOf(ok, false, t + 200).tone).toBe("bad");
    expect(statusOf(undefined, true, t).tone).toBe("bad");
  });
});
