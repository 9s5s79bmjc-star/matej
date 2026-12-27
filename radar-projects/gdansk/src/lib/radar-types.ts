// Shared DTOs between the server data layer and the map UI.

export type Mode =
  | "tram"
  | "bus"
  | "nightbus"
  | "trolleybus"
  | "suburban"
  | "regional"
  | "longdistance"
  | "ferry"
  | "coach"
  | "other";

export const MODE_LABEL: Record<Mode, string> = {
  tram: "Tramvaj",
  bus: "Autobus",
  nightbus: "Noční autobus",
  trolleybus: "Trolejbus",
  suburban: "Příměstský vlak (SKM/PKM)",
  regional: "Regionální vlak",
  longdistance: "Dálkový vlak",
  ferry: "Přívoz / vodní tramvaj",
  coach: "Dálkový / regionální autobus",
  other: "Jiný spoj",
};

/** A vehicle with a real GPS fix from ZTM Gdańsk open data. */
export interface GpsVehicle {
  id: string;
  line: string;
  headsign: string;
  mode: Mode;
  lat: number;
  lon: number;
  /** km/h as reported by the vehicle GPS */
  speed: number | null;
  /** seconds, positive = late; null when the feed gives none */
  delay: number | null;
  /** epoch ms of the GPS fix */
  ts: number;
  code: string | null;
  service: string | null;
  carrier: string | null;
  vehicleType: string | null;
  vehicleModel: string | null;
  /** Transitous trip id used to load the stop list; null when no match exists */
  tripId: string | null;
  startTime: number | null;
}

export interface Segment {
  /** departure / arrival (predicted when realTime), epoch ms */
  d: number;
  a: number;
  /** scheduled departure / arrival, epoch ms */
  sd: number;
  sa: number;
  from: string;
  to: string;
  /** encoded polyline, precision 5 */
  poly: string;
}

/** A trip whose position is computed from timetable (and prediction) data. */
export interface SchedTrip {
  tripId: string;
  line: string;
  name: string;
  mode: Mode;
  feed: string;
  realTime: boolean;
  segs: Segment[];
}

export interface SourceState {
  ok: boolean;
  error: string | null;
  /** epoch ms of the upstream data, when known */
  updated: number | null;
  count: number;
}

export interface VehiclesPayload {
  now: number;
  gps: GpsVehicle[];
  trips: SchedTrip[];
  sources: {
    ztmGps: SourceState;
    transitous: SourceState;
    ztmVehicleDb: SourceState;
  };
}

export interface StopDto {
  id: string;
  name: string;
  lat: number;
  lon: number;
  modes: Mode[];
  code: string | null;
}

export interface TripStop {
  name: string;
  lat: number;
  lon: number;
  arr: number | null;
  dep: number | null;
  sArr: number | null;
  sDep: number | null;
  track: string | null;
  cancelled: boolean;
}

export interface TripDetail {
  tripId: string;
  agency: string | null;
  line: string;
  headsign: string | null;
  mode: Mode;
  realTime: boolean;
  cancelled: boolean;
  stops: TripStop[];
  fetchedAt: number;
}

export interface DepartureRow {
  tripId: string;
  line: string;
  headsign: string;
  agency: string | null;
  mode: Mode;
  sched: number;
  est: number;
  realTime: boolean;
  track: string | null;
  cancelled: boolean;
}

export interface DepartureBoard {
  stopName: string;
  rows: DepartureRow[];
  fetchedAt: number;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };
