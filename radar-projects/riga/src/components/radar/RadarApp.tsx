import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getSnapshot, getStops } from "@/lib/radar.functions";
import type { Snapshot, StopLite, Veh } from "@/lib/radar-types";
import { MapView } from "./MapView";
import { SourceSheet, StopSheet, VehicleSheet } from "./sheets";
import { statusOf } from "./status";

type Selection =
  | { kind: "vehicle"; id: string; tripId: string | null; vid: string | null }
  | { kind: "stop"; stop: StopLite }
  | { kind: "source" }
  | null;

const NO_STOPS: StopLite[] = [];

function useNow(offsetMs: number): number {
  const [now, setNow] = useState(() => (Date.now() + offsetMs) / 1000);
  useEffect(() => {
    const tick = () => setNow((Date.now() + offsetMs) / 1000);
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [offsetMs]);
  return now;
}

function findVehicle(snapshot: Snapshot | undefined, sel: Selection): Veh | null {
  if (!snapshot || sel?.kind !== "vehicle") return null;
  const list = snapshot.vehicles;
  return (
    list.find((v) => v.id === sel.id) ??
    (sel.tripId ? list.find((v) => v.tripId === sel.tripId) : undefined) ??
    (sel.vid ? list.find((v) => v.gps?.vid === sel.vid) : undefined) ??
    null
  );
}

export default function RadarApp() {
  const snapshotFn = useServerFn(getSnapshot);
  const stopsFn = useServerFn(getStops);
  const snap = useQuery({
    queryKey: ["radar", "snapshot"],
    queryFn: () => snapshotFn(),
    refetchInterval: 15_000,
    retry: 1,
  });
  const stopsQ = useQuery({
    queryKey: ["radar", "stops"],
    queryFn: () => stopsFn(),
    staleTime: Infinity,
    retry: 2,
  });
  const [sel, setSel] = useState<Selection>(null);

  const snapshot = snap.data;
  const offsetMs = useMemo(
    () => (snapshot ? snapshot.now * 1000 - snap.dataUpdatedAt : 0),
    [snapshot, snap.dataUpdatedAt],
  );
  const now = useNow(offsetMs);
  const stops = stopsQ.data?.ok ? stopsQ.data.stops : NO_STOPS;
  const stopsError = stopsQ.isError
    ? "bez spojení"
    : stopsQ.data && !stopsQ.data.ok
      ? stopsQ.data.error
      : null;
  const vehicle = findVehicle(snapshot, sel);
  const status = statusOf(snapshot, snap.isError, now);

  return (
    <div className="fixed inset-0 overflow-hidden bg-background">
      <h1 className="sr-only">MHD Riga Radar</h1>
      <MapView
        snapshot={snapshot}
        stops={stops}
        offsetMs={offsetMs}
        selectedVehicleId={vehicle?.id ?? null}
        selectedStopId={sel?.kind === "stop" ? sel.stop[0] : null}
        onVehicle={(v) =>
          setSel({ kind: "vehicle", id: v.id, tripId: v.tripId, vid: v.gps?.vid ?? null })
        }
        onStop={(stop) => setSel({ kind: "stop", stop })}
        onBackground={() => setSel(null)}
      />

      <button
        type="button"
        aria-label={`Stav zdroje dat: ${status.text}`}
        className={`source-pill tone-${status.tone}`}
        onClick={() => setSel({ kind: "source" })}
      >
        <span className="source-dot" aria-hidden="true" />
        {status.text}
      </button>

      {sel?.kind === "vehicle" && snapshot && (
        <VehicleSheet
          vehicle={vehicle}
          snapshot={snapshot}
          now={now}
          onClose={() => setSel(null)}
        />
      )}
      {sel?.kind === "stop" && (
        <StopSheet stop={sel.stop} now={now} onClose={() => setSel(null)} />
      )}
      {sel?.kind === "source" && (
        <SourceSheet
          snapshot={snapshot}
          failed={snap.isError}
          stopsError={stopsError}
          now={now}
          onClose={() => setSel(null)}
        />
      )}
    </div>
  );
}
