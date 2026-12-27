import { describe, expect, it } from "vitest";

import { commuterDepartures, commuterTrips, runsOn } from "@/lib/radar/commuter";
import {
  avgSpeedKmh, buildTrips, classify, dayOffset, fromWall, isNightHour, positionAt, snapBox, toWall,
  type ApiSegment,
} from "@/lib/radar/core";

const TR = "Europe/Istanbul";
const seg = (over: Partial<ApiSegment> & { id: string }): ApiSegment => ({
  trips: [{ tripId: over.id, displayName: "81002" }],
  mode: "HIGHSPEED_RAIL",
  from: { name: "ESKİŞEHİR", lat: 39.78, lon: 30.5, tz: TR },
  to: { name: "POLATLI YHT", lat: 39.58, lon: 32.18, tz: TR },
  departure: "2026-12-11T06:00:00Z",
  arrival: "2026-12-11T07:00:00Z",
  scheduledDeparture: "2026-12-11T06:00:00Z",
  scheduledArrival: "2026-12-11T07:00:00Z",
  realTime: false,
  polyline: "",
  ...over,
});
describe("what the radar shows", () => {
  it("shows metro, trams and city buses only from Turkish city feeds", () => {
    expect(classify("SUBWAY", "tr-ankara", "A1-D")).toBe("metro");
    expect(classify("TRAM", "tr-izmir-tram", "T1")).toBe("tram");
    expect(classify("BUS", "tr-istanbul-iett", "500T")).toBe("city");
    expect(classify("REGIONAL_RAIL", "tr-erzurum", "B1")).toBe("city"); // city buses mislabelled as rail
    expect(classify("BUS", "tr-gaziantep", "B84")).toBe("city");
  });
  it("drops ferries, flights listed as buses, foreign railways and city modes on long-distance feeds", () => {
    expect(classify("BUS", "ru-Bustime-RU-Moscow", "TK3164")).toBeNull(); // flights to Turkish airports
    expect(classify("FERRY", "gr-Hellenic-Train", "F")).toBeNull();
    expect(classify("FERRY", "tr-ankara", "F")).toBeNull();
    expect(classify("REGIONAL_RAIL", "ge-georgian-railway", "12")).toBeNull();
    expect(classify("BUS", "tr-tcdd", "1")).toBeNull();
    expect(classify("BUS", "tr-flixbus", "1")).toBeNull();
    expect(classify("REGIONAL_RAIL", "tr-gaziantep", "X1")).toBeNull();
  });
  it("snaps the visible area outward to a 0.05° grid", () => {
    expect(snapBox([39.912, 32.831, 39.958, 32.879])).toEqual([39.9, 32.8, 40, 32.9]);
  });
  it("sorts TCDD trains, the Gaziray commuter line and coaches into their types", () => {
    expect(classify("HIGHSPEED_RAIL", "tr-tcdd", "81002")).toBe("hs");
    expect(classify("LONG_DISTANCE", "tr-tcdd", "92009")).toBe("ld");
    expect(classify("REGIONAL_RAIL", "tr-tcdd", "32601")).toBe("reg");
    expect(classify("REGIONAL_RAIL", "tr-gaziantep", "Gr01")).toBe("sub");
    expect(classify("COACH", "tr-flixbus", "FlixBus K123")).toBe("coach");
    expect(classify("SUBURBAN", "tr-istanbul-iett", "Marmaray")).toBeNull(); // commuter lines come from the snapshot only
  });
  it("names and flags trains from the open TCDD timetable", () => {
    const [dogu] = buildTrips(
      [seg({ id: "20261211_08:00_tr-tcdd_185775", mode: "LONG_DISTANCE", trips: [{ tripId: "20261211_08:00_tr-tcdd_185775", displayName: "92009" }] })],
      new Map(),
    );
    expect(dogu?.title).toBe("DOĞU EKSPRESİ");
    expect(dogu?.overnight).toBe(true);
    expect(dogu?.kind).toBe("train");
    expect(dogu?.international).toBe(false);
  });
  it("keeps a coach only when it stops in Turkey and marks border crossings as international", () => {
    const abroad = seg({
      id: "20261211_10:00_eu-flixbus_A", mode: "COACH",
      from: { name: "Sofia", lat: 42.7, lon: 23.3, tz: "Europe/Sofia" },
      to: { name: "Plovdiv", lat: 42.1, lon: 24.7, tz: "Europe/Sofia" },
    });
    const cross = seg({
      id: "20261211_10:00_tr-flixbus_B", mode: "COACH",
      from: { name: "Bucharest", lat: 44.4, lon: 26.0, tz: "Europe/Bucharest" },
      to: { name: "İstanbul Esenler", lat: 41.04, lon: 28.89, tz: TR },
    });
    const home = seg({ id: "20261211_10:00_tr-flixbus_C", mode: "COACH" });
    const trips = buildTrips([abroad, cross, home], new Map());
    expect(trips.map((t) => [t.id.slice(-1), t.international])).toEqual([["B", true], ["C", false]]);
  });
});

describe("position and speed estimate", () => {
  it("interpolates between two documented stop times, on a straight line without a shape", () => {
    const [trip] = buildTrips([seg({ id: "20261211_09:00_tr-tcdd_x" })], new Map());
    if (!trip) throw new Error("no trip");
    const mid = positionAt(trip, Date.parse("2026-12-11T06:30:00Z"));
    expect(mid?.moving).toBe(true);
    expect(mid?.seg.straight).toBe(true);
    expect(mid?.lat).toBeCloseTo(39.68, 2);
    expect(mid?.lon).toBeCloseTo(31.34, 2);
    expect(positionAt(trip, Date.parse("2026-12-11T05:00:00Z"))).toBeNull();
    expect(positionAt(trip, Date.parse("2026-12-11T08:00:00Z"))).toBeNull();
    // ~145 km straight in one hour
    const v = avgSpeedKmh(trip.segs[0]!);
    expect(v).toBeGreaterThan(140);
    expect(v).toBeLessThan(150);
  });
});

describe("Turkish time and calendar", () => {
  it("converts Turkish wall time (UTC+3 all year) both ways", () => {
    expect(fromWall("2026-12-11T09:00")).toBe(Date.UTC(2026, 11, 11, 6, 0));
    expect(fromWall("2026-07-01T00:30")).toBe(Date.UTC(2026, 5, 30, 21, 30));
    expect(toWall(Date.UTC(2026, 11, 31, 21, 30))).toBe("2027-01-01T00:30");
    expect(fromWall("nesmysl")).toBeNull();
  });
  it("treats 00:00–04:59 Turkish time as night", () => {
    expect(isNightHour(Date.UTC(2026, 11, 10, 21, 30))).toBe(true); // 00:30
    expect(isNightHour(Date.UTC(2026, 11, 11, 1, 59))).toBe(true); // 04:59
    expect(isNightHour(Date.UTC(2026, 11, 11, 2, 0))).toBe(false); // 05:00
  });
  it("counts days of a multi-day service from its service day", () => {
    expect(dayOffset("20261211", Date.UTC(2026, 11, 11, 20, 59))).toBe(0); // 23:59
    expect(dayOffset("20261211", Date.UTC(2026, 11, 11, 21, 1))).toBe(1); // 00:01 next day
    expect(dayOffset("20261211", Date.UTC(2026, 11, 13, 5, 0))).toBe(2);
  });
});

describe("commuter trains from the official timetable snapshot", () => {
  const at = (wall: string) => fromWall(wall)!;
  const lines = (now: number) => new Set(commuterTrips(now).map((t) => t.title));
  it("shows Marmaray, Başkentray, İZBAN, metro M11 and the Sirkeci line at midday, never Gaziray twice", () => {
    const trips = commuterTrips(at("2026-12-11T12:00"), false);
    const titles = new Set(trips.map((t) => t.title));
    for (const l of ["Marmaray", "Başkentray", "İZBAN", "Adapazarı–Arifiye", "Sirkeci–Kazlıçeşme (U3)"]) expect(titles.has(l)).toBe(true);
    expect(trips.every((t) => !t.realTime && t.segs.every((s) => s.straight))).toBe(true);
    expect(new Set(trips.map((t) => t.kind))).toEqual(new Set(["sub", "metro"]));
    expect(trips.filter((t) => t.kind === "metro").every((t) => t.title.startsWith("Metro M11"))).toBe(true);
    expect(trips.some((t) => /Başpınar|Taşlıca/.test(t.staticLeg?.routeLongName ?? ""))).toBe(false);
    expect(new Set(trips.map((t) => t.id)).size).toBe(trips.length);
  });
  it("adds YHT and regional trains of the official timetable only when asked, so they never show twice", () => {
    const now = at("2027-01-05T12:00");
    const cats = (mainline: boolean) => new Set(commuterTrips(now, mainline).map((t) => t.category));
    expect(cats(false).has("hs") || cats(false).has("reg")).toBe(false);
    expect(cats(true).has("hs") && cats(true).has("reg")).toBe(true);
  });
  it("marks timing points without a dwell on a YHT and lists no departure from them", () => {
    const now = at("2027-01-05T07:30");
    const yht = commuterTrips(now, true).find((t) => t.category === "hs" && t.staticLeg?.from.name === "Halkalı");
    const stops = yht?.staticLeg?.intermediateStops ?? [];
    expect(stops.find((x) => x.name === "Erenköy")?.pass).toBe(true);
    expect(stops.find((x) => x.name === "Pendik")?.pass).toBeUndefined();
    expect(commuterDepartures({ name: "Erenköy" }, now, true).some((r) => r.mode === "HIGHSPEED_RAIL")).toBe(false);
    expect(commuterDepartures({ name: "Pendik" }, now, true, 200).some((r) => r.mode === "HIGHSPEED_RAIL")).toBe(true);
  });
  it("has no Başkentray at 03:00 and keeps late trains past midnight on their service day", () => {
    expect(lines(at("2026-12-11T03:00")).has("Başkentray")).toBe(false);
    const late = commuterTrips(at("2026-12-12T00:10")).filter((t) => t.serviceDay === "20261211");
    expect(late.length).toBeGreaterThan(0);
    const last = late[0]?.staticLeg?.to.arrival;
    expect(dayOffset("20261211", Date.parse(last ?? ""))).toBe(1);
  });
  it("reads the six day columns as Monday to Saturday and shows only all-day trains on Sunday", () => {
    expect(runsOn(31, "20261211")).toBe(true); // Friday, weekday train
    expect(runsOn(31, "20261212")).toBe(false); // Saturday
    expect(runsOn(32, "20261212")).toBe(true); // Saturday-only train
    expect(runsOn(31, "20261213")).toBe(false); // Sunday
    expect(runsOn(63, "20261213")).toBe(true);
  });
  it("lists the next departures of a commuter station in time order, none at its terminus", () => {
    const now = at("2026-12-11T12:00");
    const rows = commuterDepartures({ name: "Sincan" }, now, false);
    expect(rows.length).toBe(20);
    expect(rows.every((r, i) => r.time >= now - 30_000 && (i === 0 || r.time >= (rows[i - 1]?.time ?? 0)))).toBe(true);
    expect(rows.every((r) => r.line.startsWith("Başkentray") && r.to !== "Sincan" && !r.realTime)).toBe(true);
    expect(commuterDepartures({ name: "Neexistuje" }, now)).toEqual([]);
    // A stop of another source next to the station gets the same trains, found by position.
    const near = commuterDepartures({ lat: 40.8797, lon: 29.2308 }, now, false);
    expect(near.length).toBeGreaterThan(0);
    expect(near.every((r) => r.line.startsWith("Marmaray"))).toBe(true);
  });
  it("is not used far from the snapshot date", () => {
    expect(commuterTrips(at("2027-03-01T12:00"))).toEqual([]);
  });
});
