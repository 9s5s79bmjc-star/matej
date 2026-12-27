import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";

import { fetchKerkyraFeed, fetchOasaLocations, fetchOasaRoutes, fetchOasaStops, fetchTrainPositions } from "./live.server";

/** Skutečné polohy vlaků (GTFS-RT z railway.gov.gr přes jbb.ghsq.de). */
export const getTrainPositions = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const items = await fetchTrainPositions();
    setResponseHeader("Cache-Control", "public, max-age=20");
    return { ok: true as const, items };
  } catch (e) {
    console.error("train positions", e);
    return { ok: false as const, items: [] };
  }
});

/** Trasy zvolených linek OASA. */
export const getOasaRoutes = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ lines: z.array(z.string().regex(/^[A-Z0-9]{1,5}$/)).max(12) }).parse(d))
  .handler(async ({ data }) => {
    try {
      const routes = await fetchOasaRoutes(data.lines);
      setResponseHeader("Cache-Control", "public, max-age=3600");
      return { ok: true as const, routes };
    } catch (e) {
      console.error("oasa routes", e);
      return { ok: false as const, routes: [] };
    }
  });

/** Skutečné polohy vozů na daných trasách OASA. */
export const getOasaLocations = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ routes: z.array(z.number().int().positive()).max(40) }).parse(d))
  .handler(async ({ data }) => {
    try {
      return { ok: true as const, buses: await fetchOasaLocations(data.routes) };
    } catch (e) {
      console.error("oasa locations", e);
      return { ok: false as const, buses: [] };
    }
  });

export const getOasaStops = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ route: z.number().int().positive() }).parse(d))
  .handler(async ({ data }) => {
    try {
      const stops = await fetchOasaStops(data.route);
      setResponseHeader("Cache-Control", "public, max-age=3600");
      return { ok: true as const, stops };
    } catch (e) {
      console.error("oasa stops", e);
      return { ok: false as const, stops: [] };
    }
  });

/** Aktuální oficiální GTFS KTEL Kerkyras převedený do tvaru radaru. */
export const getKerkyraFeed = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const data = await fetchKerkyraFeed();
    setResponseHeader("Cache-Control", "public, max-age=21600");
    return { ok: true as const, data };
  } catch (e) {
    console.error("kerkyra feed", e);
    return { ok: false as const, data: null };
  }
});
