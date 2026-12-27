import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { DepartureBoard, Result, StopDto, TripDetail, VehiclesPayload } from "./radar-types";
import {
  AREA,
  TILE_LAT,
  TILE_LON,
  describeError,
  loadDepartures,
  loadStops,
  loadTrip,
  loadVehicles,
} from "./radar.server";

const idSchema = z.string().min(3).max(200).regex(/^[^\s<>"'\\]+$/u);

export const getVehicles = createServerFn({ method: "GET" }).handler(
  async (): Promise<VehiclesPayload> => loadVehicles(),
);

export const getStops = createServerFn({ method: "GET" })
  .inputValidator((d) =>
    z
      .object({
        tx: z.number().int().min(Math.floor(AREA.minLon / TILE_LON)).max(Math.ceil(AREA.maxLon / TILE_LON)),
        ty: z.number().int().min(Math.floor(AREA.minLat / TILE_LAT)).max(Math.ceil(AREA.maxLat / TILE_LAT)),
      })
      .parse(d),
  )
  .handler(async ({ data }): Promise<Result<StopDto[]>> => {
    try {
      return { ok: true, data: await loadStops(data.tx, data.ty) };
    } catch (e) {
      console.error("stops failed", e);
      return { ok: false, error: describeError(e) };
    }
  });

export const getTrip = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ tripId: idSchema }).parse(d))
  .handler(async ({ data }): Promise<Result<TripDetail>> => {
    try {
      return { ok: true, data: await loadTrip(data.tripId) };
    } catch (e) {
      console.error("trip failed", e);
      return { ok: false, error: describeError(e) };
    }
  });

export const getDepartures = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ stopId: idSchema }).parse(d))
  .handler(async ({ data }): Promise<Result<DepartureBoard>> => {
    try {
      return { ok: true, data: await loadDepartures(data.stopId) };
    } catch (e) {
      console.error("departures failed", e);
      return { ok: false, error: describeError(e) };
    }
  });
