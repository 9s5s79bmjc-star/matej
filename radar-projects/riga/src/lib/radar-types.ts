// Shared (client-safe) types for the radar. All times are epoch seconds.

export type Cat =
  | "bus"
  | "trolleybus"
  | "tram"
  | "train"
  | "regional"
  | "coach"
  | "ferry"
  | "other";

export interface Place {
  id: string;
  n: string;
  lat: number;
  lon: number;
  tr: string | null;
}

/** One stop-to-stop section of a trip, with the times the source gives. */
export interface Seg {
  d: number; // departure from `f` (prediction when the trip has live data)
  a: number; // arrival at `t`
  sd: number; // scheduled departure
  sa: number; // scheduled arrival
  f: number; // index into Snapshot.places
  t: number;
  p: string; // encoded polyline, precision 5
}

export interface Gps {
  lat: number;
  lon: number;
  ts: number;
  speed: number | null; // m/s
  bearing: number | null;
  vid: string;
  label: string;
}

export interface Veh {
  id: string;
  tripId: string | null;
  line: string;
  cat: Cat;
  op: string; // operator group code from the source (rs, pv, atd, js, ...)
  rt: boolean; // the source has live predictions for this trip
  segs: Seg[];
  gps: Gps | null;
}

export interface SourceStatus {
  ok: boolean;
  error: string | null;
  fetchedAt: number;
  dataTs: number | null;
}

export interface Snapshot {
  now: number;
  places: Place[];
  vehicles: Veh[];
  schedule: SourceStatus;
  gps: SourceStatus;
}

export interface TripStop {
  id: string;
  n: string;
  desc: string | null;
  tr: string | null;
  arr: number | null;
  dep: number | null;
  sArr: number | null;
  sDep: number | null;
  live: boolean;
  cancelled: boolean;
}

export type TripDetail =
  | {
      ok: true;
      tripId: string;
      agency: string;
      line: string;
      longName: string;
      headsign: string;
      cat: Cat;
      realTime: boolean;
      cancelled: boolean;
      stops: TripStop[];
      alerts: string[];
      fetchedAt: number;
    }
  | { ok: false; error: string };

export interface BoardRow {
  tripId: string;
  line: string;
  headsign: string;
  agency: string;
  cat: Cat;
  time: number;
  sched: number;
  live: boolean;
  track: string | null;
  stopName: string;
  stopDesc: string | null;
  cancelled: boolean;
}

export type Board =
  | { ok: true; rows: BoardRow[]; fetchedAt: number }
  | { ok: false; error: string };

/** [stopId, name, lat, lon] */
export type StopLite = [string, string, number, number];

export type StopsResult = { ok: true; stops: StopLite[] } | { ok: false; error: string };
