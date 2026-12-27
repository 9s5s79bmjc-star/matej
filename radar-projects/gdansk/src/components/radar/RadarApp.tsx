import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { fmtAge } from "@/lib/format";
import { getStops, getVehicles } from "@/lib/radar.functions";
import type { GpsVehicle, SchedTrip, StopDto } from "@/lib/radar-types";
import RadarMap from "./RadarMap";
import { StatusSheet } from "./StatusSheet";
import { StopSheet } from "./StopSheet";
import { VehicleSheet, type VehicleSelection } from "./VehicleSheet";

type Selection =
  | { kind: "vehicle"; id: string }
  | { kind: "trip"; tripId: string }
  | { kind: "stop"; stop: StopDto }
  | { kind: "status" }
  | null;

export default function RadarApp() {
  const queryClient = useQueryClient();
  const fetchVehicles = useServerFn(getVehicles);
  const fetchStops = useServerFn(getStops);
  const [selection, setSelection] = useState<Selection>(null);
  const [stopsError, setStopsError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const offsetRef = useRef(0);
  const lastGps = useRef(new Map<string, GpsVehicle>());
  const lastTrip = useRef(new Map<string, SchedTrip>());

  const q = useQuery({
    queryKey: ["vehicles"],
    queryFn: async () => {
      const sent = Date.now();
      const data = await fetchVehicles();
      // Align the device clock with the server so timetable positions are not shifted.
      offsetRef.current = data.now - (sent + Date.now()) / 2;
      return data;
    },
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
    retry: 1,
  });
  const data = q.data;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const serverNow = now + offsetRef.current;

  const loadStops = useCallback(
    (tx: number, ty: number) =>
      queryClient.fetchQuery({
        queryKey: ["stops", tx, ty],
        staleTime: 6 * 3600_000,
        queryFn: async () => {
          const r = await fetchStops({ data: { tx, ty } });
          if (!r.ok) throw new Error(r.error);
          return r.data;
        },
      }),
    [queryClient, fetchStops],
  );

  const vehicleSelection = useMemo<VehicleSelection | null>(() => {
    if (!selection) return null;
    if (selection.kind === "trip") {
      const trip = data?.trips.find((t) => t.tripId === selection.tripId) ?? lastTrip.current.get(selection.tripId) ?? null;
      const gps = data?.gps.find((v) => v.tripId === selection.tripId);
      if (gps) return { kind: "gps", vehicle: gps };
      return { kind: "trip", tripId: selection.tripId, trip };
    }
    if (selection.kind !== "vehicle") return null;
    const gps = data?.gps.find((v) => v.id === selection.id) ?? lastGps.current.get(selection.id);
    if (gps) {
      lastGps.current.set(gps.id, gps);
      return { kind: "gps", vehicle: gps };
    }
    const trip = data?.trips.find((t) => t.tripId === selection.id) ?? lastTrip.current.get(selection.id) ?? null;
    if (trip) lastTrip.current.set(trip.tripId, trip);
    return { kind: "trip", tripId: selection.id, trip };
  }, [selection, data]);

  const selectedId =
    vehicleSelection?.kind === "gps" ? vehicleSelection.vehicle.id : vehicleSelection?.kind === "trip" ? vehicleSelection.tripId : null;

  const close = useCallback(() => setSelection(null), []);
  const onSelectVehicle = useCallback((id: string) => setSelection({ kind: "vehicle", id }), []);
  const onSelectStop = useCallback((stop: StopDto) => setSelection({ kind: "stop", stop }), []);

  const src = data?.sources;
  const allDown = !data || (!src?.ztmGps.ok && !src?.transitous.ok);
  const partial = !!src && (!src.ztmGps.ok || !src.transitous.ok) && !allDown;
  const stale = data ? serverNow - data.now > 45_000 : false;
  const level = q.isLoading && !data ? "load" : allDown || q.isError || stale ? "bad" : partial || stopsError ? "warn" : "ok";
  const chipText =
    level === "load"
      ? "Načítám data…"
      : level === "bad"
        ? !data
          ? "Zdroje nedostupné"
          : stale || q.isError
            ? `Bez spojení · data ${fmtAge(serverNow - data.now)} stará`
            : "Zdroje nedostupné"
        : level === "warn"
          ? "Částečná data"
          : `Živě · ${fmtAge(serverNow - (data?.now ?? serverNow))}`;

  return (
    <div className="absolute inset-0 overflow-hidden">
      <RadarMap
        data={data}
        clockOffset={offsetRef.current}
        selectedId={selectedId}
        onSelectVehicle={onSelectVehicle}
        onSelectStop={onSelectStop}
        onBackground={close}
        loadStops={loadStops}
        onStopsError={setStopsError}
      />
      {selection === null ? (
        <button
          type="button"
          onClick={() => setSelection({ kind: "status" })}
          aria-label={`Stav zdrojů dat: ${chipText}`}
          data-level={level}
          className="status-chip absolute bottom-[max(1.75rem,calc(env(safe-area-inset-bottom)+1.25rem))] left-3 z-[1000]"
        >
          <span className="status-led" aria-hidden />
          {chipText}
        </button>
      ) : null}
      {vehicleSelection ? <VehicleSheet selection={vehicleSelection} now={serverNow} onClose={close} /> : null}
      {selection?.kind === "stop" ? (
        <StopSheet stop={selection.stop} now={serverNow} onClose={close} onOpenTrip={(tripId) => setSelection({ kind: "trip", tripId })} />
      ) : null}
      {selection?.kind === "status" ? (
        <StatusSheet data={data} fetchError={q.isError} stopsError={stopsError} now={serverNow} onClose={close} />
      ) : null}
    </div>
  );
}
