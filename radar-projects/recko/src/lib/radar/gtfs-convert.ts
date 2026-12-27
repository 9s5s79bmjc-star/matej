// Převod oficiálního GTFS KTEL Kerkyras do kompaktního tvaru, který čte kerkyra.ts.
// Platnost a provozní dny se přebírají přesně tak, jak je feed uvádí – nic se neprodlužuje.
import type { KerkData, KerkService, KerkTrip } from "./kerkyra";

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  const head = rows[0] ?? [];
  return rows.slice(1).map((r) => {
    const o: Record<string, string> = {};
    head.forEach((h, i) => {
      o[h.trim()] = r[i] ?? "";
    });
    return o;
  });
}

function seconds(v: string): number | null {
  const m = /^(\d+):(\d{2}):(\d{2})$/.exec(v.trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
/** Školní linky se do radaru neberou. */
const SKIP_ROUTES = new Set(["STN", "STS"]);

export function convertKerkyra(files: Record<string, string | undefined>, fetched: string): KerkData {
  const read = (name: string) => parseCsv(files[name] ?? "");
  const routes = new Map(read("routes.txt").map((r) => [r["route_id"] ?? "", r]));
  const stops: [string, number, number][] = [];
  const stopIdx = new Map<string, number>();
  for (const s of read("stops.txt")) {
    stopIdx.set(s["stop_id"] ?? "", stops.length);
    stops.push([s["stop_name"] ?? "?", Number(s["stop_lat"]), Number(s["stop_lon"])]);
  }
  const services: Record<string, KerkService> = {};
  for (const c of read("calendar.txt")) {
    services[c["service_id"] ?? ""] = {
      d: DAYS.map((d) => (c[d] === "1" ? 1 : 0)),
      from: c["start_date"] ?? "",
      to: c["end_date"] ?? "",
      rm: [],
      add: [],
    };
  }
  for (const c of read("calendar_dates.txt")) {
    const id = c["service_id"] ?? "";
    const svc = (services[id] ??= { d: [0, 0, 0, 0, 0, 0, 0], from: "0", to: "0", rm: [], add: [] });
    if (c["exception_type"] === "2") svc.rm.push(c["date"] ?? "");
    else if (c["exception_type"] === "1") svc.add.push(c["date"] ?? "");
  }
  const times = new Map<string, { seq: number; idx: number; arr: number; dep: number }[]>();
  for (const s of read("stop_times.txt")) {
    const idx = stopIdx.get(s["stop_id"] ?? "");
    const arr = seconds(s["arrival_time"] ?? "") ?? seconds(s["departure_time"] ?? "");
    const dep = seconds(s["departure_time"] ?? "") ?? arr;
    if (idx === undefined || arr === null || dep === null) continue;
    const id = s["trip_id"] ?? "";
    const list = times.get(id);
    const item = { seq: Number(s["stop_sequence"]), idx, arr, dep };
    if (list) list.push(item);
    else times.set(id, [item]);
  }
  const trips: KerkTrip[] = [];
  for (const t of read("trips.txt")) {
    const routeId = t["route_id"] ?? "";
    const route = routes.get(routeId);
    const list = times.get(t["trip_id"] ?? "")?.sort((a, b) => a.seq - b.seq);
    const first = list?.[0];
    if (!route || SKIP_ROUTES.has(routeId) || !list || !first || list.length < 2) continue;
    if (!services[t["service_id"] ?? ""]) continue;
    const t0 = first.dep;
    trips.push({
      id: t["trip_id"] ?? "",
      r: route["route_short_name"] || routeId,
      rl: route["route_long_name"] ?? "",
      h: t["trip_headsign"] ?? "",
      s: t["service_id"] ?? "",
      t0,
      st: list.flatMap((x) => [x.idx, x.arr - t0, x.dep - t0]),
    });
  }
  const info = read("feed_info.txt")[0];
  const svcList = Object.values(services).filter((s) => s.from.length === 8);
  return {
    meta: {
      feedStart: info?.["feed_start_date"] || svcList.map((s) => s.from).sort()[0] || "",
      feedEnd: info?.["feed_end_date"] || svcList.map((s) => s.to).sort().pop() || "",
      version: info?.["feed_version"] ?? "",
      fetched,
    },
    stops,
    services,
    trips,
  };
}
