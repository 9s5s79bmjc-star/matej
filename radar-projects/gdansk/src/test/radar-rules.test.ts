import { describe, expect, it } from "vitest";
import { gpsFreshness, hasRouteShape, keepSegment } from "@/lib/radar-rules";
import { parseTripId, parseZtmGtfsId } from "@/lib/radar.server";

const gdansk = { lat: 54.35, lon: 18.64 };
const torun = { lat: 53.01, lon: 18.6 };
const far = { lat: 59.8, lon: 30.26 };

describe("GPS freshness", () => {
  it("is live for a normal 20 s old fix", () => expect(gpsFreshness(20_000)).toBe("live"));
  it("is marked stale from 90 s", () => expect(gpsFreshness(90_000)).toBe("stale"));
  it("is not shown at all from 5 minutes", () => expect(gpsFreshness(300_000)).toBe("gone"));
});

describe("which trips belong on the map", () => {
  it("keeps Polish feeds", () => expect(keepSegment("pl-Gdynia", "BUS", gdansk, gdansk)).toBe(true));
  it("keeps a FlixBus coach that stops in the area", () =>
    expect(keepSegment("eu-flixbus", "COACH", torun, gdansk)).toBe(true));
  it("drops foreign traffic that only crosses the area", () => {
    expect(keepSegment("ru-Bustime-RU-Moscow", "BUS", far, torun)).toBe(false);
    expect(keepSegment("eu-flixbus", "COACH", far, torun)).toBe(false);
  });
  it("drops a foreign non-coach trip even when it stops in the area", () =>
    expect(keepSegment("ru-Bustime-RU-Moscow", "BUS", far, gdansk)).toBe(false));
  it("shows no position along a bare straight line between distant stops", () => {
    expect(hasRouteShape("_p~iF~ps|U_ulLnnqC")).toBe(false);
    expect(hasRouteShape("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toBe(true);
  });
});

describe("trips after midnight", () => {
  it("reads a service-day time past 24:00", () =>
    expect(parseTripId("20261227_24:10_pl-Gdańsk_N12026122700240_3_N01-02")).toEqual({
      feed: "pl-Gdańsk",
      gtfsId: "N12026122700240_3_N01-02",
    }));
  it("reads the ZTM trip number and vehicle block", () =>
    expect(parseZtmGtfsId("6202612270447_41_006-01")).toEqual({ route: "6", hhmm: "0447", tripNo: "41", service: "006-01" }));
});
