import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getBoardData, getSnapshotData, getStopsData, getTripData } from "./radar.server";

// Ids are passed on to the timetable source, so only the shapes that source uses are accepted.
const tripIdSchema = z.object({
  tripId: z
    .string()
    .max(200)
    .regex(/^\d{8}_\d{2}:\d{2}_[A-Za-z0-9-]+_[^\s]+$/),
});
const stopIdSchema = z.object({
  stopId: z
    .string()
    .max(200)
    .regex(/^[A-Za-z0-9-]+_[^\s]+$/),
});

export const getSnapshot = createServerFn({ method: "GET" }).handler(async () => getSnapshotData());

export const getStops = createServerFn({ method: "GET" }).handler(async () => getStopsData());

export const getTrip = createServerFn({ method: "GET" })
  .inputValidator((d) => tripIdSchema.parse(d))
  .handler(async ({ data }) => getTripData(data.tripId));

export const getBoard = createServerFn({ method: "GET" })
  .inputValidator((d) => stopIdSchema.parse(d))
  .handler(async ({ data }) => getBoardData(data.stopId));
