import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { tripStateAt } from "@/lib/geo";
import { fmtAge, fmtDelay, fmtTime } from "@/lib/format";
import { getTrip } from "@/lib/radar.functions";
import { LONG_SECTION_MS, gpsFreshness } from "@/lib/radar-rules";
import { MODE_LABEL, type GpsVehicle, type SchedTrip, type TripStop } from "@/lib/radar-types";
import { Fact, LineBadge, Notice, Sheet } from "./Sheet";

export type VehicleSelection =
  | { kind: "gps"; vehicle: GpsVehicle }
  | { kind: "trip"; tripId: string; trip: SchedTrip | null };

function stopTime(s: TripStop): number | null {
  return s.dep ?? s.arr;
}
function stopSched(s: TripStop): number | null {
  return s.sDep ?? s.sArr;
}

export function VehicleSheet({
  selection,
  now,
  onClose,
}: {
  selection: VehicleSelection;
  now: number;
  onClose: () => void;
}) {
  const gps = selection.kind === "gps" ? selection.vehicle : null;
  const trip = selection.kind === "trip" ? selection.trip : null;
  const tripId = selection.kind === "gps" ? selection.vehicle.tripId : selection.tripId;
  const fetchTrip = useServerFn(getTrip);
  const detailQ = useQuery({
    queryKey: ["trip", tripId],
    queryFn: () => fetchTrip({ data: { tripId: tripId ?? "" } }),
    enabled: tripId !== null,
    refetchInterval: 30_000,
  });
  const detail = detailQ.data?.ok ? detailQ.data.data : null;
  const detailError = detailQ.isError
    ? "Spojení se serverem selhalo"
    : detailQ.data && !detailQ.data.ok
      ? detailQ.data.error
      : null;

  const state = trip ? tripStateAt(trip, now) : null;
  const fresh = gps ? gpsFreshness(now - gps.ts) : "live";
  const rough = state ? state.seg.a - state.seg.d > LONG_SECTION_MS : false;
  const mode = gps?.mode ?? trip?.mode ?? detail?.mode ?? "other";
  const line = gps?.line ?? trip?.line ?? detail?.line ?? "?";
  const headsign = gps?.headsign || detail?.headsign || null;
  const stops = detail?.stops ?? [];

  let nextIdx = -1;
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    const t = s ? (s.arr ?? s.dep) : null;
    if (t !== null && t > now) {
      nextIdx = i;
      break;
    }
  }
  const prevStop = nextIdx > 0 ? stops[nextIdx - 1] : nextIdx === -1 ? stops[stops.length - 1] : undefined;
  const nextStop = nextIdx >= 0 ? stops[nextIdx] : undefined;
  const prevName = prevStop?.name ?? state?.seg.from ?? null;
  const nextName = nextStop?.name ?? (state ? state.seg.to : null);

  let delayText: string;
  if (gps) {
    delayText =
      gps.delay === null
        ? "zdroj neuvádí"
        : fresh === "live"
          ? `${fmtDelay(gps.delay)} · údaj ZTM z GPS vozidla`
          : `${fmtDelay(gps.delay)} · poslední údaj ZTM před ${fmtAge(now - gps.ts)}, teď neověřeno`;
  } else if (trip?.realTime && state) {
    delayText = `${fmtDelay((state.seg.d - state.seg.sd) / 1000)} · predikce v reálném čase`;
  } else if (detail?.realTime && nextStop) {
    const t = nextStop.arr ?? nextStop.dep;
    const s = nextStop.sArr ?? nextStop.sDep;
    delayText = t !== null && s !== null ? `${fmtDelay((t - s) / 1000)} · predikce v reálném čase` : "zdroj neuvádí";
  } else {
    delayText = "zdroj neuvádí – k dispozici je jen jízdní řád";
  }

  let speedText: string;
  if (gps) {
    speedText =
      gps.speed === null
        ? "zdroj neuvádí"
        : fresh === "live"
          ? `${Math.round(gps.speed)} km/h · GPS`
          : `${Math.round(gps.speed)} km/h · poslední údaj GPS před ${fmtAge(now - gps.ts)}`;
  } else if (state) {
    speedText = state.moving
      ? `≈ ${Math.round(state.speedKmh ?? 0)} km/h · odhad z jízdního řádu, ne měření`
      : "stojí v zastávce · podle jízdního řádu";
  } else {
    speedText = "nedostupná";
  }

  const vehicleBits = gps
    ? [gps.code ? `ev. č. ${gps.code}` : null, gps.vehicleType, gps.vehicleModel, gps.service ? `oběh ${gps.service}` : null].filter(Boolean)
    : [];

  return (
    <Sheet
      label="Detail spoje"
      onClose={onClose}
      header={
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
          <LineBadge line={line} mode={mode} />
          <div className="min-w-0">
            <h2 className="truncate text-lg leading-tight font-semibold">{headsign ? `→ ${headsign}` : (trip?.name ?? line)}</h2>
            <p className="truncate text-sm text-muted-foreground">
              {MODE_LABEL[mode]}
              {trip && trip.name !== line ? ` · ${trip.name}` : ""}
            </p>
          </div>
        </div>
      }
    >
      {fresh === "stale" ? (
        <Notice tone="error">Vozidlo neposlalo novou polohu už {fmtAge(now - (gps?.ts ?? now))}. Tečka ukazuje poslední známé místo, ne aktuální polohu.</Notice>
      ) : fresh === "gone" ? (
        <Notice tone="error">Poslední GPS poloha je {fmtAge(now - (gps?.ts ?? now))} stará, vozidlo proto na mapě není.</Notice>
      ) : null}
      {rough ? (
        <Notice tone="info">Úsek bez mezizastávek trvá přes 30 minut. Poloha je rovnoměrně rozpočítaná po trase a je jen orientační.</Notice>
      ) : null}
      {detail?.cancelled ? <Notice tone="error">Zdroj hlásí, že je tento spoj zrušen.</Notice> : null}
      <dl>
        <Fact label="Dopravce">{gps?.carrier ?? detail?.agency ?? (detailQ.isLoading ? "načítám…" : "zdroj neuvádí")}</Fact>
        <Fact label="Předchozí">{prevName ?? (detailQ.isLoading ? "načítám…" : "nedostupné")}</Fact>
        <Fact label="Příští zastávka">{nextName ?? (detailQ.isLoading ? "načítám…" : "nedostupné")}</Fact>
        <Fact label="Zpoždění">{delayText}</Fact>
        <Fact label="Rychlost">{speedText}</Fact>
        <Fact label="Vozidlo">{vehicleBits.length > 0 ? vehicleBits.join(" · ") : "zdroj neuvádí"}</Fact>
        <Fact label="Poloha">
          {gps
            ? fresh === "live"
              ? `skutečná GPS · stáří ${fmtAge(now - gps.ts)}`
              : fresh === "stale"
                ? `poslední známá GPS · stará ${fmtAge(now - gps.ts)}`
                : `není na mapě · poslední GPS stará ${fmtAge(now - gps.ts)}`
            : state
              ? trip?.realTime
                ? "vypočtená po trase z jízdního řádu a predikce – nejde o GPS"
                : "vypočtená po trase z jízdního řádu – nejde o GPS"
              : "spoj teď není na mapě"}
        </Fact>
        <Fact label="Zdroj dat">
          {gps ? "ZTM Gdańsk – otevřená data (CC BY)" : `Transitous · ${trip?.feed ?? "GTFS"}`}
          {gps && detail ? " · zastávky: Transitous" : ""}
          {detail ? ` · časy načteny před ${fmtAge(now - detail.fetchedAt)}` : ""}
        </Fact>
      </dl>

      <h3 className="mt-4 mb-1 text-sm font-semibold">Zastávky a časy</h3>
      {tripId === null ? (
        <Notice tone="info">Pro tento spoj se v jízdním řádu nenašel odpovídající záznam, seznam zastávek proto není k dispozici.</Notice>
      ) : detailError ? (
        <Notice tone="error">Seznam zastávek se nepodařilo načíst: {detailError}</Notice>
      ) : detailQ.isLoading ? (
        <Notice tone="info">Načítám zastávky…</Notice>
      ) : stops.length === 0 ? (
        <Notice tone="info">Zdroj pro tento spoj neuvádí žádné zastávky.</Notice>
      ) : (
        <ol className="pb-2" data-testid="trip-stops">
          {stops.map((s, i) => {
            const t = stopTime(s);
            const sch = stopSched(s);
            const late = t !== null && sch !== null && Math.abs(t - sch) >= 60_000;
            const past = nextIdx === -1 || i < nextIdx;
            return (
              <li
                key={`${s.name}-${i}`}
                className={`grid grid-cols-[4.25rem_minmax(0,1fr)_auto] items-baseline gap-2 border-t border-border py-1.5 text-sm ${past ? "text-muted-foreground" : ""} ${i === nextIdx ? "font-semibold" : ""}`}
              >
                <span className="tabular-nums">
                  {t !== null ? fmtTime(t) : "–"}
                  {late && sch !== null ? <s className="ml-1 text-xs font-normal text-muted-foreground">{fmtTime(sch)}</s> : null}
                </span>
                <span className="min-w-0 truncate">
                  {s.name}
                  {s.cancelled ? " (zrušeno)" : ""}
                </span>
                <span className="text-xs text-muted-foreground">{s.track ? `nást. ${s.track}` : ""}</span>
              </li>
            );
          })}
        </ol>
      )}
      {detail ? (
        <p className="pb-2 text-xs text-muted-foreground">
          {detail.realTime ? "Časy obsahují predikci v reálném čase; přeškrtnutý čas je jízdní řád." : "Časy jsou podle jízdního řádu, predikce není dostupná."}
        </p>
      ) : null}
    </Sheet>
  );
}
