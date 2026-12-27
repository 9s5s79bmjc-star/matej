import { describe, expect, it } from "vitest";
import { buildFeed, fmtTime, kuwaitNow, parseTime, serviceActive, stopBoard, tripOffsets, vehiclesAt } from "./gtfs";
import { inKuwait } from "./geo";

const tables = {
  "stops.txt": "stop_id,stop_name,stop_lat,stop_lon,platform_code\nA,Alfa,29.30,47.90,3\nB,Beta,29.30,48.00,\n",
  "routes.txt": "route_id,route_short_name,route_long_name,route_type\nR,N1,Night,3\nF,F1,Freq,3\nAIR,X,Flight,1100\n",
  "trips.txt": "route_id,service_id,trip_id\nR,WK,night\nF,WK,freq\nAIR,WK,fly\n",
  "stop_times.txt":
    "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n" +
    "night,23:50:00,23:50:00,A,1\nnight,24:10:00,24:10:00,B,2\n" +
    "freq,06:00:00,06:00:00,A,1\nfreq,06:20:00,06:20:00,B,2\n" +
    "fly,06:00:00,06:00:00,A,1\nfly,07:00:00,07:00:00,B,2\n",
  // Monday–Friday in December 2026; 2026-12-14 is a Monday.
  "calendar.txt":
    "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWK,1,1,1,1,1,0,0,20261201,20261231\n",
  "calendar_dates.txt": "service_id,date,exception_type\nWK,20261215,2\nWK,20261219,1\n",
  "frequencies.txt": "trip_id,start_time,end_time,headway_secs\nfreq,08:00:00,09:00:00,1200\n",
};
const feed = buildFeed(tables, "test", 0);

describe("GTFS timetable rules", () => {
  it("uses Asia/Kuwait (UTC+3) for the service day", () => {
    expect(kuwaitNow(Date.UTC(2026, 11, 14, 21, 30, 0))).toEqual({ date: "2026-12-15", sec: 1800 });
  });

  it("parses times past midnight", () => {
    expect(parseTime("24:10:00")).toBe(87000);
    expect(fmtTime(87000)).toEqual({ text: "00:10", plus: 1 });
  });

  it("applies calendar weekdays and calendar_dates exceptions", () => {
    expect(serviceActive(feed, "WK", "2026-12-14")).toBe(true); // Monday
    expect(serviceActive(feed, "WK", "2026-12-15")).toBe(false); // removed
    expect(serviceActive(feed, "WK", "2026-12-19")).toBe(true); // Saturday added
    expect(serviceActive(feed, "WK", "2026-12-20")).toBe(false); // Sunday
    expect(serviceActive(feed, "WK", "2027-01-04")).toBe(false); // outside validity
  });

  it("expands frequencies into runs", () => {
    const freq = feed.trips.find((t) => t.id === "freq");
    expect(freq && tripOffsets(freq)).toEqual([7200, 8400, 9600]);
  });

  it("never imports air services", () => {
    expect(feed.routes.map((r) => r.id)).toEqual(["R", "F"]);
  });

  it("estimates a night trip after midnight from the previous service day", () => {
    // 00:00 on Tuesday 15th: Tuesday is removed, but Monday's 23:50 trip is still running.
    const v = vehiclesAt(feed, "2026-12-15", 0);
    expect(v).toHaveLength(1);
    expect(v[0]?.serviceDate).toBe("2026-12-14");
    // No shape in this feed: never interpolated on a straight line, the dot waits at the last stop.
    expect(v[0]?.shaped).toBe(false);
    expect(v[0]?.between).toBe(true);
    expect(v[0]?.lon).toBe(47.9);
    expect(v[0]?.speedKmh).toBeNull();
  });

  it("moves along the route shape, not the straight line between stops", () => {
    // The shape detours north via 29.35; halfway in time the trip is at the top of the detour.
    const shaped = buildFeed(
      {
        ...tables,
        "trips.txt": "route_id,service_id,trip_id,shape_id\nR,WK,night,S\n",
        "shapes.txt":
          "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nS,29.30,47.90,1\nS,29.35,47.95,2\nS,29.30,48.00,3\n",
      },
      "shaped",
      0,
    );
    const v = vehiclesAt(shaped, "2026-12-15", 0);
    expect(v[0]?.shaped).toBe(true);
    expect(v[0]?.lat).toBeCloseTo(29.35, 3);
    expect(v[0]?.lon).toBeCloseTo(47.95, 3);
    expect(v[0]?.speedKmh).toBeGreaterThan(0);
  });

  it("ignores a shape that does not pass the trip's stops", () => {
    const wrong = buildFeed(
      {
        ...tables,
        "trips.txt": "route_id,service_id,trip_id,shape_id\nR,WK,night,S\n",
        "shapes.txt": "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nS,28.60,47.00,1\nS,28.60,47.10,2\n",
      },
      "wrong",
      0,
    );
    const v = vehiclesAt(wrong, "2026-12-15", 0);
    expect(v[0]?.shaped).toBe(false);
    expect(v[0]?.lon).toBe(47.9);
  });

  it("shows a run listed twice in the feed as one vehicle", () => {
    const dup = buildFeed(
      {
        ...tables,
        "trips.txt": tables["trips.txt"] + "R,WK,night2\n",
        "stop_times.txt": tables["stop_times.txt"] + "night2,23:50:00,23:50:00,A,1\nnight2,24:10:00,24:10:00,B,2\n",
      },
      "dup",
      0,
    );
    expect(vehiclesAt(dup, "2026-12-15", 0)).toHaveLength(1);
  });

  it("shows no vehicles when no service is valid", () => {
    expect(vehiclesAt(feed, "2027-02-01", 8 * 3600)).toEqual([]);
  });

  it("lists departures across midnight on the stop board", () => {
    const rows = stopBoard(feed, 0, "2026-12-14", 7 * 3600, "dep");
    expect(rows.map((r) => fmtTime(r.time).text)).toEqual(["08:00", "08:20", "08:40", "23:50"]);
    const arr = stopBoard(feed, 1, "2026-12-15", 0, "arr");
    expect(fmtTime(arr[0]?.time ?? -1).text).toBe("00:10");
    expect(arr[0]?.place).toBe("Alfa");
  });
});

describe("Kuwait territory filter", () => {
  it("keeps Kuwait City and Failaka, drops Basra and Hafar al-Batin", () => {
    expect(inKuwait(29.3759, 47.9774)).toBe(true);
    expect(inKuwait(29.44, 48.33)).toBe(true);
    expect(inKuwait(30.5081, 47.7835)).toBe(false);
    expect(inKuwait(28.4337, 45.9601)).toBe(false);
  });
});
