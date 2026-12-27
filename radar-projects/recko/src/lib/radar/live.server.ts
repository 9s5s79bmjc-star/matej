// Serverová část radaru: jen čte veřejné adresy bez klíče, které prohlížeči nedovolí čtení (chybí CORS),
// a oficiální GTFS KTEL Kerkyras. Nic neukládá a nepoužívá žádná tajemství.
import { strFromU8, unzipSync } from "fflate";

import { decodeVehiclePositions, normLine, parseOasaTime, type OasaBus, type OasaRoute, type TrainPos } from "./gps";
import { convertKerkyra } from "./gtfs-convert";
import { KERKYRA_FEED_URL, type KerkData } from "./kerkyra";

const TRAIN_RT = "https://jbb.ghsq.de/gtfs/railway-gov-gr/VehiclePositions";
const OASA = "https://telematics.oasa.gr/api/";
const UA = { "User-Agent": "radar-recko (osobni nekomercni mapa verejne dopravy)" };

async function get(url: string, ms = 12_000): Promise<Response> {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return r;
}

export async function fetchTrainPositions(): Promise<TrainPos[]> {
  const r = await get(TRAIN_RT);
  return decodeVehiclePositions(new Uint8Array(await r.arrayBuffer()));
}

async function oasa(act: string, p1?: number): Promise<unknown> {
  const r = await get(`${OASA}?act=${act}${p1 === undefined ? "" : `&p1=${p1}`}`);
  const text = await r.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

export async function fetchOasaRoutes(lines: string[]): Promise<OasaRoute[]> {
  const want = new Set(lines.map(normLine));
  const out: OasaRoute[] = [];
  for (const l of rows(await oasa("webGetLines"))) {
    const id = String(l["LineID"] ?? "").trim();
    if (!want.has(normLine(id)) || out.length >= 40) continue;
    for (const r of rows(await oasa("webGetRoutes", Number(l["LineCode"])))) {
      out.push({
        line: id,
        lineDescr: String(l["LineDescr"] ?? ""),
        route: Number(r["RouteCode"]),
        routeDescr: String(r["RouteDescr"] ?? ""),
      });
    }
  }
  return out.slice(0, 40);
}

export async function fetchOasaLocations(routes: number[]): Promise<OasaBus[]> {
  const out: OasaBus[] = [];
  for (const route of routes) {
    let list: Record<string, unknown>[] = [];
    try {
      list = rows(await oasa("getBusLocation", route));
    } catch {
      continue;
    }
    for (const b of list) {
      const t = parseOasaTime(String(b["CS_DATE"] ?? ""));
      const lat = Number(b["CS_LAT"]);
      const lon = Number(b["CS_LNG"]);
      if (t === null || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      out.push({ veh: String(b["VEH_NO"] ?? ""), route, lat, lon, t });
    }
  }
  return out;
}

export async function fetchOasaStops(route: number): Promise<string[]> {
  return rows(await oasa("webGetStops", route))
    .sort((a, b) => Number(a["RouteStopOrder"]) - Number(b["RouteStopOrder"]))
    .map((s) => String(s["StopDescr"] ?? "?"));
}

const KERK_FILES = ["routes.txt", "trips.txt", "stop_times.txt", "stops.txt", "calendar.txt", "calendar_dates.txt", "feed_info.txt"];

export async function fetchKerkyraFeed(): Promise<KerkData> {
  const r = await get(KERKYRA_FEED_URL, 20_000);
  const zip = unzipSync(new Uint8Array(await r.arrayBuffer()), { filter: (f) => KERK_FILES.includes(f.name) });
  const files: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(zip)) files[name] = strFromU8(bytes);
  const data = convertKerkyra(files, new Date().toISOString().slice(0, 10));
  if (data.trips.length === 0 || data.stops.length === 0) throw new Error("KTEL Kerkyras: prázdný feed");
  return data;
}
