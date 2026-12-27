// Minimal GTFS-Realtime (protobuf) reader: vehicle positions and the first
// stop_time_update of each trip update. No dependencies, runs on Workers.

export interface RtVehicle {
  vid: string;
  label: string;
  tripId: string;
  routeId: string;
  startDate: string;
  lat: number;
  lon: number;
  bearing: number | null;
  speed: number | null; // m/s as sent by the source
  ts: number; // epoch seconds
}

export interface RtFirstStop {
  seq: number;
  time: number; // epoch seconds (predicted)
  delay: number; // seconds
  startDate: string;
}

export interface RtFeed {
  timestamp: number;
  vehicles: RtVehicle[];
  firstStops: Map<string, RtFirstStop>;
}

const decoder = new TextDecoder();

class Reader {
  pos = 0;
  lo = 0;
  private view: DataView;
  constructor(readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  private byte(): number {
    if (this.pos >= this.buf.length) throw new Error("GTFS-RT: unexpected end of data");
    return this.buf[this.pos++] ?? 0;
  }
  varint(): number {
    let lo = 0;
    let hi = 0;
    let b = 0;
    for (let i = 0; i < 4; i++) {
      b = this.byte();
      lo |= (b & 0x7f) << (7 * i);
      if (b < 0x80) {
        this.lo = lo >>> 0;
        return this.lo;
      }
    }
    b = this.byte();
    lo |= (b & 0x7f) << 28;
    hi = (b & 0x7f) >> 4;
    if (b >= 0x80) {
      for (let i = 0; i < 5; i++) {
        b = this.byte();
        hi |= (b & 0x7f) << (7 * i + 3);
        if (b < 0x80) break;
      }
    }
    this.lo = lo >>> 0;
    return (hi >>> 0) * 4294967296 + this.lo;
  }
  int32(): number {
    this.varint();
    return this.lo | 0;
  }
  float(): number {
    if (this.pos + 4 > this.buf.length) throw new Error("GTFS-RT: unexpected end of data");
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }
  str(): string {
    const len = this.varint();
    const s = decoder.decode(this.buf.subarray(this.pos, this.pos + len));
    this.pos += len;
    return s;
  }
  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) {
      const len = this.varint();
      this.pos += len;
    }
    else if (wire === 5) this.pos += 4;
    else throw new Error("GTFS-RT: unsupported wire type " + wire);
  }
}

function each(r: Reader, end: number, fn: (field: number, wire: number) => boolean): void {
  while (r.pos < end) {
    const tag = r.varint();
    const wire = tag & 7;
    if (!fn(tag >>> 3, wire)) r.skip(wire);
  }
  r.pos = end;
}

function sub<T>(r: Reader, parse: (r: Reader, end: number) => T): T {
  const len = r.varint();
  const end = r.pos + len;
  const out = parse(r, end);
  r.pos = end;
  return out;
}

interface TripDesc {
  tripId: string;
  routeId: string;
  startDate: string;
}

function parseTrip(r: Reader, end: number): TripDesc {
  const t: TripDesc = { tripId: "", routeId: "", startDate: "" };
  each(r, end, (f, w) => {
    if (w !== 2) return false;
    if (f === 1) t.tripId = r.str();
    else if (f === 3) t.startDate = r.str();
    else if (f === 5) t.routeId = r.str();
    else return false;
    return true;
  });
  return t;
}

function parseVehiclePosition(r: Reader, end: number): RtVehicle {
  const v: RtVehicle = {
    vid: "",
    label: "",
    tripId: "",
    routeId: "",
    startDate: "",
    lat: NaN,
    lon: NaN,
    bearing: null,
    speed: null,
    ts: 0,
  };
  each(r, end, (f, w) => {
    if (f === 1 && w === 2) {
      const t = sub(r, parseTrip);
      v.tripId = t.tripId;
      v.routeId = t.routeId;
      v.startDate = t.startDate;
      return true;
    }
    if (f === 2 && w === 2) {
      sub(r, (r2, e2) =>
        each(r2, e2, (pf, pw) => {
          if (pw !== 5) return false;
          const val = r2.float();
          if (pf === 1) v.lat = val;
          else if (pf === 2) v.lon = val;
          else if (pf === 3) v.bearing = val;
          else if (pf === 5) v.speed = val;
          return true;
        }),
      );
      return true;
    }
    if (f === 5 && w === 0) {
      v.ts = r.varint();
      return true;
    }
    if (f === 8 && w === 2) {
      sub(r, (r2, e2) =>
        each(r2, e2, (df, dw) => {
          if (dw !== 2) return false;
          if (df === 1) v.vid = r2.str();
          else if (df === 2) v.label = r2.str();
          else return false;
          return true;
        }),
      );
      return true;
    }
    return false;
  });
  return v;
}

function parseEvent(r: Reader, end: number): { delay: number; time: number } {
  const ev = { delay: 0, time: 0 };
  each(r, end, (f, w) => {
    if (w !== 0) return false;
    if (f === 1) ev.delay = r.int32();
    else if (f === 2) ev.time = r.varint();
    else return false;
    return true;
  });
  return ev;
}

function parseTripUpdate(r: Reader, end: number): { trip: TripDesc; first: RtFirstStop | null } {
  let trip: TripDesc = { tripId: "", routeId: "", startDate: "" };
  let first: RtFirstStop | null = null;
  let seen = false;
  each(r, end, (f, w) => {
    if (f === 1 && w === 2) {
      trip = sub(r, parseTrip);
      return true;
    }
    if (f === 2 && w === 2 && !seen) {
      seen = true;
      sub(r, (r2, e2) => {
        let seq = -1;
        let arr: { delay: number; time: number } | null = null;
        let dep: { delay: number; time: number } | null = null;
        each(r2, e2, (sf, sw) => {
          if (sf === 1 && sw === 0) seq = r2.varint();
          else if (sf === 2 && sw === 2) arr = sub(r2, parseEvent);
          else if (sf === 3 && sw === 2) dep = sub(r2, parseEvent);
          else return false;
          return true;
        });
        const ev = (dep ?? arr) as { delay: number; time: number } | null;
        if (ev && ev.time > 0) first = { seq, time: ev.time, delay: ev.delay, startDate: "" };
      });
      return true;
    }
    return false;
  });
  return { trip, first };
}

export function decodeGtfsRt(bytes: Uint8Array): RtFeed {
  const r = new Reader(bytes);
  const feed: RtFeed = { timestamp: 0, vehicles: [], firstStops: new Map() };
  each(r, bytes.length, (f, w) => {
    if (f === 1 && w === 2) {
      sub(r, (r2, e2) =>
        each(r2, e2, (hf, hw) => {
          if (hf === 3 && hw === 0) {
            feed.timestamp = r2.varint();
            return true;
          }
          return false;
        }),
      );
      return true;
    }
    if (f === 2 && w === 2) {
      sub(r, (r2, e2) =>
        each(r2, e2, (ef, ew) => {
          if (ef === 3 && ew === 2) {
            const tu = sub(r2, parseTripUpdate);
            if (tu.first && tu.trip.tripId) {
              feed.firstStops.set(tu.trip.tripId, { ...tu.first, startDate: tu.trip.startDate });
            }
            return true;
          }
          if (ef === 4 && ew === 2) {
            const v = sub(r2, parseVehiclePosition);
            if (Number.isFinite(v.lat) && Number.isFinite(v.lon)) feed.vehicles.push(v);
            return true;
          }
          return false;
        }),
      );
      return true;
    }
    return false;
  });
  return feed;
}
