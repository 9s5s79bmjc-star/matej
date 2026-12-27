import { describe, expect, it } from "vitest";

import { dropStaticDuplicates } from "@/lib/radar/dedupe";
import { applyTrainGps, decodeVehiclePositions, oasaVehicles, parseLines, parseOasaTime } from "@/lib/radar/gps";
import { convertKerkyra } from "@/lib/radar/gtfs-convert";
import { serviceActive } from "@/lib/radar/kerkyra";
import { MAK_HUB, makedoniaBoard, makedoniaRuns, runsOnWeekday, type MakData } from "@/lib/radar/makedonia";
import { athensToUtc, parseInputValue, serviceDayStart, toInputValue, weekdayMon0 } from "@/lib/radar/time";
import { keepSegment, kindOf } from "@/lib/radar/transitous";

describe("řecký čas", () => {
  it("zimní čas je UTC+2, letní UTC+3", () => {
    expect(athensToUtc(2026, 12, 11, 12, 0)).toBe(Date.UTC(2026, 11, 11, 10, 0));
    expect(athensToUtc(2026, 7, 1, 12, 0)).toBe(Date.UTC(2026, 6, 1, 9, 0));
  });
  it("vstup data a času se čte jako Europe/Athens", () => {
    const ms = parseInputValue("2026-12-11T08:30");
    expect(ms).toBe(Date.UTC(2026, 11, 11, 6, 30));
    expect(toInputValue(ms ?? 0)).toBe("2026-12-11T08:30");
  });
  it("provozní den začíná o místní půlnoci a 25:00 padne na další den", () => {
    const start = serviceDayStart(2026, 12, 11);
    expect(start).toBe(Date.UTC(2026, 11, 10, 22, 0));
    expect(start + 25 * 3600_000).toBe(athensToUtc(2026, 12, 12, 1, 0));
  });
});

describe("kalendář KTEL Kerkyras", () => {
  const weekdays = { d: [1, 1, 1, 1, 1, 0, 0], from: "20240101", to: "20261231", rm: ["20261231"], add: [] };
  it("jede jen ve své dny, v platnosti a mimo výjimky", () => {
    expect(serviceActive(weekdays, "20261211", weekdayMon0(2026, 12, 11))).toBe(true);
    expect(serviceActive(weekdays, "20261212", weekdayMon0(2026, 12, 12))).toBe(false);
    expect(serviceActive(weekdays, "20261231", weekdayMon0(2026, 12, 31))).toBe(false);
    expect(serviceActive(weekdays, "20270104", weekdayMon0(2027, 1, 4))).toBe(false);
  });
});

describe("dálkové autobusy ze Soluně", () => {
  const line: [number, number][] = [
    [40.6, 22.9],
    [38.0, 23.7],
  ];
  const dest = { name: "Athens (Kifisos)", tid: "1", op: "", lat: 38, lon: 23.7, km: 500, line };
  const data: MakData = {
    meta: { fetched: "2026-12-11", hub: "x", hubLat: 40.6, hubLon: 22.9 },
    dests: [dest],
    // 23:15 denně 6 h; 24:15 denně 6 h; 10:00 jen po–pá 6 h
    trips: [
      [0, 1, 23 * 60 + 15, 360, 0b1111111, "", []],
      [0, 1, 24 * 60 + 15, 360, 0b1111111, "", []],
      [0, 1, 600, 360, 0b1111100, "", []],
    ],
  };
  const at = (y: number, m: number, d: number, h: number, mi: number) => makedoniaRuns(data, athensToUtc(y, m, d, h, mi));
  it("provozní dny: pondělí je nejvyšší bit", () => {
    expect(runsOnWeekday(0b1111100, 0)).toBe(true);
    expect(runsOnWeekday(0b1111100, 5)).toBe(false);
    expect(runsOnWeekday(0b0000001, 6)).toBe(true);
  });
  it("spoj přes půlnoc jede i po půlnoci a patří k dni odjezdu", () => {
    expect(at(2026, 12, 11, 23, 30).map((r) => r.ref)).toEqual(["mak:20261211:0"]);
    expect(at(2026, 12, 12, 2, 0).map((r) => r.ref).sort()).toEqual(["mak:20261211:0", "mak:20261211:1"]);
    expect(at(2026, 12, 12, 5, 30).map((r) => r.ref)).toEqual(["mak:20261211:1"]);
  });
  it("všední spoj nejede v sobotu a nic nejede mimo ověřené období", () => {
    expect(at(2026, 12, 11, 12, 0)).toHaveLength(1);
    expect(at(2026, 12, 12, 12, 0)).toHaveLength(0);
    expect(at(2027, 7, 1, 12, 0)).toHaveLength(0);
    expect(at(2027, 1, 5, 12, 0)).toHaveLength(1);
  });
  it("přes změnu času platí hodiny na hodinkách (28. 3. 2027 začíná letní čas)", () => {
    const run = at(2027, 3, 28, 23, 30).find((r) => r.ref === "mak:20270328:0");
    expect(run?.dep).toBe(Date.UTC(2027, 2, 28, 20, 15));
  });
});

describe("odstranění duplicit", () => {
  const base = { kind: "bus" as const, sub: "", number: "", operator: "", headsign: "", segFrom: "", segTo: "", posNote: "", realTime: false, delayMin: null, speedKmh: null, international: false, group: "", ref: "", hay: "" };
  const s = { ...base, id: "s", lat: 40, lon: 22, source: "makedonia" as const, startMs: 1_000_000_000 };
  it("zahodí statický spoj, když stejný autobus vede i Transitous", () => {
    const same = { ...base, id: "t", lat: 40.05, lon: 22, source: "transitous" as const, startMs: 1_000_000_000 + 5 * 60_000 };
    const other = { ...same, startMs: 1_000_000_000 + 60 * 60_000 };
    expect(dropStaticDuplicates([s], [same])).toHaveLength(0);
    expect(dropStaticDuplicates([s], [other])).toHaveLength(1);
  });
});

describe("výběr spojů z Transitous", () => {
  it("bere každý známý druh s řeckou zastávkou a zahazuje cizí spoje", () => {
    expect(keepSegment("LONG_DISTANCE", "Europe/Athens", "Europe/Athens")).toBe(true);
    expect(keepSegment("COACH", "Europe/Sofia", "Europe/Athens")).toBe(true);
    expect(keepSegment("FERRY", "Europe/Athens", "Europe/Rome")).toBe(true);
    expect(keepSegment("SUBWAY", "Europe/Athens", "Europe/Athens")).toBe(true);
    expect(keepSegment("COACH", "Europe/Istanbul", "Europe/Istanbul")).toBe(false);
    expect(keepSegment("BUS", "Europe/Moscow", undefined)).toBe(false);
    expect(keepSegment("AIRPLANE", "Europe/Athens", "Europe/Athens")).toBe(false);
  });
  it("rozlišuje druhy: MHD, metro, tramvaj, loď a autobus Hellenic Train s kódem C", () => {
    expect(kindOf("BUS", "gr-Thessaloniki-OSETH", "72")).toBe("citybus");
    expect(kindOf("BUS", "gr-Hellenic-Train", "C9")).toBe("bus");
    expect(kindOf("REGIONAL_RAIL", "gr-Hellenic-Train", "C12")).toBe("bus");
    expect(kindOf("COACH", "eu-flixbus", "N1")).toBe("bus");
    expect(kindOf("SUBWAY", "gr-Athens-Rail", "M2")).toBe("metro");
    expect(kindOf("TRAM", "gr-Athens-Rail", "T6")).toBe("tram");
    expect(kindOf("FERRY", "gr-Hellenic-Train", "18513")).toBe("ferry");
    expect(kindOf("SUBURBAN", "gr-Hellenic-Train", "1210")).toBe("suburban");
  });
});

describe("odjezdová tabule ze statického řádu", () => {
  const data: MakData = {
    meta: { fetched: "2026-12-11", hub: "x", hubLat: 40.6, hubLon: 22.9 },
    dests: [{ name: "Volos", tid: "1", op: "KTEL", lat: 39.36, lon: 22.94, km: 210, line: [[40.6, 22.9], [39.36, 22.94]] }],
    // denně 23:15 ze Soluně (135 min) a denně 06:00 z Volosu
    trips: [
      [0, 1, 23 * 60 + 15, 135, 127, "", []],
      [0, 0, 6 * 60, 135, 127, "", []],
    ],
  };
  it("ukáže odjezd před půlnocí i ranní odjezd dalšího dne z cílového města", () => {
    const now = athensToUtc(2026, 12, 11, 23, 0);
    const hub = makedoniaBoard(data, MAK_HUB, now);
    expect(hub.map((r) => r.time)).toEqual([athensToUtc(2026, 12, 11, 23, 15), athensToUtc(2026, 12, 12, 23, 15)].slice(0, 1));
    const volos = makedoniaBoard(data, "Volos", now);
    expect(volos.map((r) => r.time)).toEqual([athensToUtc(2026, 12, 12, 6, 0)]);
    expect(volos[0]?.headsign).toBe("Thessaloniki");
  });
});

describe("skutečné polohy (GPS)", () => {
  // Dvě entity GTFS-RT: trip-A (37.9375, 23.9375, čas 1798344962) a trip-B (40.5, 22.5, čas 1798342943).
  const bytes = Uint8Array.from(atob("CgsKAzIuMBiMosLZBhIhCgFhIhwKCAoGdHJpcC1BEgoNAMAXQhUAgL9BKIKiwtkGEiEKAWIiHAoICgZ0cmlwLUISCg0AACJCFQAAtEEon5LC2QY="), (c) => c.charCodeAt(0));
  const base = {
    kind: "train" as const, sub: "", number: "", operator: "", headsign: "", lat: 1, lon: 2, segFrom: "a", segTo: "b",
    posNote: "odhad", realTime: false, delayMin: null, speedKmh: null, international: false, source: "transitous" as const,
    group: "", ref: "", hay: "",
  };
  it("čte trip_id, polohu a čas hlášení z GTFS-RT", () => {
    expect(decodeVehiclePositions(bytes)).toEqual([
      { trip: "trip-A", lat: 37.9375, lon: 23.9375, ts: 1798344962 },
      { trip: "trip-B", lat: 40.5, lon: 22.5, ts: 1798342943 },
    ]);
  });
  it("GPS dostane jen vlak s hlášením mladším než 5 minut; starší zůstává odhadem", () => {
    const gps = new Map(decodeVehiclePositions(bytes).map((p) => [p.trip, p]));
    const now = 1798344972_000;
    const out = applyTrainGps(
      [
        { ...base, id: "20261227_06:00_gr-Hellenic-Train_trip-A" },
        { ...base, id: "20261227_05:00_gr-Hellenic-Train_trip-B" },
        { ...base, id: "20261227_06:00_eu-flixbus_trip-A" },
      ],
      gps,
      now,
    );
    expect(out.map((v) => [v.gps === true, v.lat])).toEqual([[true, 37.9375], [false, 1], [false, 1]]);
    expect(out[1]?.posNote).toBe("odhad");
  });
  it("čas telematiky OASA je řecký místní čas", () => {
    expect(parseOasaTime("2026-12-27 06:20:12.000")).toBe(Date.UTC(2026, 11, 27, 4, 20, 12));
  });
  it("linky OASA: řecká písmena, nejvýše 12, výchozí letištní", () => {
    expect(parseLines(undefined)).toEqual(["X93", "X95", "X96", "X97"]);
    expect(parseLines("χ95, 10Β ;040")).toEqual(["X95", "10B", "040"]);
    expect(parseLines("-")).toEqual([]);
    expect(parseLines(Array.from({ length: 20 }, (_, i) => String(i + 100)).join(","))).toHaveLength(12);
  });
  it("starou polohu vozu OASA nezobrazí", () => {
    const routes = [{ line: "Χ95", lineDescr: "", route: 2051, routeDescr: "ΣΥΝΤΑΓΜΑ - ΑΕΡΟΛ." }];
    const now = Date.UTC(2026, 11, 27, 4, 21, 0);
    const out = oasaVehicles(routes, [
      { veh: "1", route: 2051, lat: 37.9, lon: 23.7, t: now - 60_000 },
      { veh: "2", route: 2051, lat: 37.9, lon: 23.7, t: now - 6 * 60_000 },
      { veh: "3", route: 999, lat: 37.9, lon: 23.7, t: now },
    ], now);
    expect(out.map((v) => v.id)).toEqual(["oasa:1"]);
    expect(out[0]?.gps).toBe(true);
  });
});

describe("převod GTFS KTEL Kerkyras", () => {
  const files = {
    "feed_info.txt": "feed_publisher_name,feed_start_date,feed_end_date,feed_version\nWeb Lab,20240101,20261231,v1\n",
    "routes.txt": 'route_id,route_short_name,route_long_name\nA1,A1,"Άγιος, Στέφανος"\nSTN,STN,Školní\n',
    "stops.txt": "stop_id,stop_name,stop_lat,stop_lon\nS1,Kerkyra,39.6,19.9\nS2,Sidari,39.8,19.7\n",
    "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS0,1,1,1,1,1,0,0,20240101,20261231\n",
    "calendar_dates.txt": "service_id,date,exception_type\nS0,20261231,2\n",
    "trips.txt": "route_id,service_id,trip_id,trip_headsign\nA1,S0,T1,Sidari\nSTN,S0,T2,Škola\n",
    "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\nT1,25:10:00,25:10:00,S2,2\nT1,24:30:00,24:30:00,S1,1\nT2,08:00:00,08:00:00,S1,1\nT2,08:30:00,08:30:00,S2,2\n",
  };
  const data = convertKerkyra(files, "2026-12-27");
  it("přebírá spoje bez školních linek a časy přes půlnoc", () => {
    expect(data.trips).toEqual([{ id: "T1", r: "A1", rl: "Άγιος, Στέφανος", h: "Sidari", s: "S0", t0: 88200, st: [0, 0, 0, 1, 2400, 2400] }]);
  });
  it("platnost bere z feedu a po jejím konci nic nejede (žádné prodloužení)", () => {
    expect(data.meta.feedEnd).toBe("20261231");
    expect(serviceActive(data.services["S0"], "20261230", 2)).toBe(true);
    expect(serviceActive(data.services["S0"], "20261231", 3)).toBe(false);
    expect(serviceActive(data.services["S0"], "20270104", 0)).toBe(false);
  });
});
