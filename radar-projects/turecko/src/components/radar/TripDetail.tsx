import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, X } from "lucide-react";
import { useEffect, useState } from "react";

import { fetchNearbyStopTimes, fetchStopTimes, fetchTrip, NEARBY_M, POLL_MS, type ApiStop, type BoardRow } from "@/lib/radar/api";
import { commuterDepartures } from "@/lib/radar/commuter";
import {
  CATEGORY_LABEL, feedLabel, KIND_LABEL, TZ, avgSpeedKmh, dayOffset, delayMinutes, fmtTime, fmtTimeSec,
  positionAt, type Category, type Trip,
} from "@/lib/radar/core";

const ms = (iso: string | undefined) => (iso ? Date.parse(iso) : undefined);

const TEXT: Record<Category, string> = {
  hs: "text-cat-hs", ld: "text-cat-ld", reg: "text-cat-reg", sub: "text-cat-sub", coach: "text-cat-coach",
  metro: "text-cat-metro", tram: "text-cat-tram", city: "text-cat-city",
};

const MODE_ICON: Record<string, string> = {
  BUS: "🚍", COACH: "🚌", TRAM: "🚊", SUBWAY: "🚇", METRO: "🚇", SUBURBAN: "🚈", FERRY: "⛴️",
};

function Rows({ rows, testId }: { rows: BoardRow[]; testId: string }) {
  const hasTracks = rows.some((r) => r.track);
  return (
    <table className="w-full text-left" data-testid={testId}>
      <thead className="text-xs text-muted-foreground">
        <tr>
          <th className="py-1 font-normal">Odj.</th>
          <th className="px-1 font-normal">Spoj</th>
          <th className="px-1 font-normal">Směr</th>
          {hasTracks && <th className="pl-1 font-normal">Nást.</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className={`border-t border-border/60 ${r.cancelled ? "line-through" : ""}`}>
            <td className="whitespace-nowrap py-1 pr-1 align-top tabular-nums">
              {fmtTime(r.sched)}
              {r.realTime && <Delay real={r.time} sched={r.sched} />}
            </td>
            <td className="px-1 align-top">{MODE_ICON[r.mode] ?? "🚆"} {r.line || "–"}</td>
            <td className="px-1 align-top">
              {r.to || "–"}
              {r.stop && <span className="block text-xs text-muted-foreground">ze zastávky {r.stop}</span>}
            </td>
            {hasTracks && <td className="whitespace-nowrap pl-1 align-top tabular-nums">{r.track ?? "–"}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Departure board of one stop: trains of the built-in official timetable from the station at this
 * place, plus the departures of the source (from the stop itself, or from the stops around a
 * station the source does not know).
 */
function Board({ stop, now, fixed, mainline }: { stop: ApiStop; now: number; fixed: boolean; mainline: boolean }) {
  const hour = Math.floor(now / 3_600_000);
  const hasPoint = stop.lat !== undefined && stop.lon !== undefined;
  const around = fixed && hasPoint;
  const q = useQuery({
    queryKey: ["radar-board", fixed ? `${stop.lat},${stop.lon}` : stop.stopId, hour],
    queryFn: () =>
      around ? fetchNearbyStopTimes(stop.lat ?? 0, stop.lon ?? 0, now) : fetchStopTimes(stop.stopId ?? "", now),
    staleTime: POLL_MS,
    retry: 1,
    enabled: around || (!fixed && !!stop.stopId),
  });
  const place: { name?: string; lat?: number; lon?: number } = {};
  if (fixed) place.name = stop.name;
  if (stop.lat !== undefined && stop.lon !== undefined) {
    place.lat = stop.lat;
    place.lon = stop.lon;
  }
  const official = commuterDepartures(place, now, mainline);
  const rows = (q.data?.rows ?? []).filter((r) => r.time >= now - 60_000).slice(0, 40);
  const asked = around || (!fixed && !!stop.stopId);
  return (
    <>
      {official.length > 0 && (
        <>
          <h4 className="mt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Vlaky a metro z řádu na webu TCDD
          </h4>
          <Rows rows={official} testId="board-official" />
        </>
      )}
      <h4 className="mt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {around ? `Ostatní spoje ze zastávek do ${NEARBY_M} m (Transitous)` : "Odjezdy ze zastávky (Transitous)"}
      </h4>
      {!asked ? (
        <p className="py-2 text-muted-foreground">
          {fixed ? "Poloha této stanice není doložena, okolní spoje nelze dohledat." : "Zdroj pro tuto zastávku odjezdy nenabízí."}
        </p>
      ) : q.isPending ? (
        <p className="py-2 text-muted-foreground">Načítám odjezdy…</p>
      ) : q.isError ? (
        <p role="alert" className="py-2 text-destructive">Zdroj nedostupný – odjezdy se nepodařilo načíst.</p>
      ) : rows.length === 0 ? (
        <p className="py-2 text-muted-foreground">Zdroj pro nejbližší dobu neuvádí žádný odjezd.</p>
      ) : (
        <Rows rows={rows} testId="board-rows" />
      )}
      <p className="py-2 text-xs text-muted-foreground">
        Vše podle jízdních řádů; zpoždění jen tam, kde je dopravce posílá. Tabule obsahuje jen spoje, které radar má
        v datech (viz Pokrytí). Časy v pásmu {TZ}.
      </p>
    </>
  );
}

function Delay({ real, sched }: { real: number | undefined; sched: number | undefined }) {
  if (real === undefined || sched === undefined) return null;
  const d = delayMinutes(real, sched);
  if (d === 0) return null;
  return <span className={d > 0 ? "text-destructive" : "text-cat-coach"}> {d > 0 ? `+${d}` : d}</span>;
}

function TimeCell({ real, sched, day, live }: { real: string | undefined; sched: string | undefined; day: string; live: boolean }) {
  const s = ms(sched) ?? ms(real);
  if (s === undefined) return <td className="px-1 text-muted-foreground">–</td>;
  const off = dayOffset(day, s);
  return (
    <td className="whitespace-nowrap px-1 tabular-nums">
      {fmtTime(s)}
      {off !== 0 && <sup title="den vůči provoznímu dni">{off > 0 ? `+${off}` : off}</sup>}
      {live && <Delay real={ms(real)} sched={ms(sched)} />}
    </td>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 py-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

export function TripDetail(
  { trip, now, planned, mainline, onClose }: { trip: Trip; now: number; planned: boolean; mainline: boolean; onClose: () => void },
) {
  const q = useQuery({
    queryKey: ["radar-trip", trip.id],
    queryFn: () => fetchTrip(trip.id),
    staleTime: POLL_MS,
    retry: 1,
    enabled: !trip.staticLeg,
  });
  const leg = trip.staticLeg ?? q.data?.leg;
  const loading = !trip.staticLeg && q.isPending;
  const stops: ApiStop[] = leg ? [leg.from, ...(leg.intermediateStops ?? []), leg.to] : [];
  const live = leg?.realTime === true;
  const hasTracks = stops.some((s) => s.track ?? s.scheduledTrack);
  const pos = positionAt(trip, now);
  const delay = pos && pos.seg.realTime ? delayMinutes(pos.seg.arr, pos.seg.schedArr) : null;
  const speed = pos?.moving ? avgSpeedKmh(pos.seg) : null;
  // The live headsign of the TCDD feed is "<number> <name>"; show the name without the number.
  const headsign = leg?.headsign?.replace(/^\d+\s+/, "").trim();
  const title = trip.title || (trip.kind === "train" ? headsign : "") || "";
  const [board, setBoard] = useState<ApiStop | null>(null);
  useEffect(() => setBoard(null), [trip.id]);

  return (
    <aside
      data-testid="trip-detail"
      aria-label="Detail spoje"
      className="absolute inset-x-0 bottom-0 z-20 flex max-h-[45dvh] flex-col rounded-t-xl border border-border bg-card text-sm shadow-xl md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[24rem] md:rounded-none md:border-y-0 md:border-r-0"
    >
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0">
          <p className={`text-base font-bold ${TEXT[trip.category]}`} data-testid="trip-kind">
            {KIND_LABEL[trip.kind]}
          </p>
          <h2 className="truncate text-lg font-semibold leading-tight" data-testid="trip-name">
            {trip.number}
            {title ? ` · ${title}` : ""}
          </h2>
          <p className="text-xs text-muted-foreground">{CATEGORY_LABEL[trip.category]}</p>
        </div>
        <button onClick={onClose} aria-label="Zavřít detail" className="shrink-0 rounded-md p-2 hover:bg-muted">
          <X className="size-5" />
        </button>
      </header>
      {board && (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2" data-testid="board">
          <button
            type="button"
            onClick={() => setBoard(null)}
            className="mb-1 inline-flex items-center gap-1 rounded-md py-1 pr-2 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" /> Zpět na spoj
          </button>
          <h3 className="font-semibold" data-testid="board-title">Odjezdy · {board.name}</h3>
          <Board stop={board} now={now} fixed={!!trip.staticLeg} mainline={mainline} />
        </div>
      )}
      <div className={`min-h-0 flex-1 overflow-y-auto px-3 py-2 ${board ? "hidden" : ""}`}>
        <dl>
          <Row label="Číslo / linka">{leg?.tripShortName && leg.tripShortName !== "#" ? leg.tripShortName : trip.number}</Row>
          <Row label="Dopravce">{leg ? leg.agencyName || "zdroj neuvádí" : q.isError ? "nenačteno" : "…"}</Row>
          <Row label="Směr">{leg ? `${leg.from.name} → ${leg.to.name}` : q.isError ? "nenačteno" : "…"}</Row>
          {leg?.routeLongName && <Row label="Trasa">{leg.routeLongName}</Row>}
          <Row label="Stav">
            {trip.realTime
              ? "v provozu – dopravce posílá aktuální zpoždění"
              : planned
                ? "plánovaný spoj podle řádu pro zvolený čas"
                : "podle řádu má být právě na cestě; jízda není potvrzena"}
          </Row>
          <Row label="Zpoždění">
            {delay === null
              ? "neznámé – zdroj má jen jízdní řád"
              : delay === 0
                ? "bez zpoždění (podle dopravce)"
                : `${delay > 0 ? "+" : ""}${delay} min (podle dopravce)`}
          </Row>
          <Row label="Poloha">
            {pos ? (
              <>
                <strong>Odhad, ne GPS.</strong>{" "}
                {pos.moving
                  ? `Dopočteno z časů mezi ${pos.seg.fromName} a ${pos.seg.toName} ${
                      pos.seg.straight ? "po přímce mezi stanicemi (bez tvaru trati)" : "po trase ze zdroje"
                    }.`
                  : `Podle časů stojí: ${now < pos.seg.dep ? pos.seg.fromName : pos.seg.toName}.`}
              </>
            ) : (
              "pro tento okamžik není v datech"
            )}
          </Row>
          <Row label="Rychlost">
            {speed === null || !pos
              ? "zdroj neuvádí"
              : `≈ ${speed} km/h – vypočtený průměr úseku${pos.seg.straight ? " po přímce" : ""}, ne měřená`}
          </Row>
          <Row label="Provozní den">
            {`${trip.serviceDay.slice(6, 8)}. ${trip.serviceDay.slice(4, 6)}. ${trip.serviceDay.slice(0, 4)}`}
            {trip.overnight && " · podle řádu jede i v noci"}
            {trip.international && " · mezinárodní"}
          </Row>
          <Row label="Zdroj">
            {trip.staticLeg ? "" : "Transitous · "}
            {feedLabel(trip.feed)}
            <br />
            <span className="text-muted-foreground">
              {trip.realTime ? "jízdní řád + zpoždění od dopravce" : "pouze jízdní řád"}
              {q.data && ` · načteno ${fmtTimeSec(q.data.fetchedAt)}`}
            </span>
          </Row>
          <Row label="Rezervace">
            {leg?.agencyUrl ? (
              <a className="underline" href={leg.agencyUrl} target="_blank" rel="noreferrer">web dopravce</a>
            ) : (
              "odkaz zdroj neuvádí"
            )}
            <span className="text-muted-foreground"> · volná místa a ceny nejsou veřejně v datech</span>
          </Row>
        </dl>

        <h3 className="mt-2 border-t border-border pt-2 font-semibold">
          Zastávky <span className="text-xs font-normal text-muted-foreground">– klepnutím odjezdy</span>
        </h3>
        {loading && <p className="py-3 text-muted-foreground">Načítám zastávky…</p>}
        {q.isError && (
          <p role="alert" className="py-3 text-destructive">
            Zdroj nedostupný – zastávky tohoto spoje se nepodařilo načíst.
          </p>
        )}
        {leg?.cancelled && <p className="py-2 font-medium text-destructive">Spoj je podle zdroje zrušen.</p>}
        {stops.length > 0 && (
          <table className="mt-1 w-full text-left" data-testid="trip-stops">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1 font-normal">Zastávka</th>
                <th className="px-1 font-normal">Příj.</th>
                <th className="px-1 font-normal">Odj.</th>
                {hasTracks && <th className="pl-1 font-normal">Nást.</th>}
              </tr>
            </thead>
            <tbody>
              {stops.map((s, i) => {
                const passed = (ms(s.departure) ?? ms(s.arrival) ?? 0) < now;
                const track = s.track ?? s.scheduledTrack;
                return (
                  <tr key={i} className={`border-t border-border/60 ${passed ? "text-muted-foreground" : ""}`}>
                    <td className={`py-1 pr-1 ${s.cancelled ? "line-through" : ""}`}>
                      <button type="button" onClick={() => setBoard(s)} className="text-left underline decoration-dotted underline-offset-2">
                        {s.name}
                      </button>
                      {s.pass && <span className="text-xs text-muted-foreground"> · bez pobytu</span>}
                    </td>
                    <TimeCell real={s.arrival} sched={s.scheduledArrival} day={trip.serviceDay} live={live} />
                    <TimeCell real={s.departure} sched={s.scheduledDeparture} day={trip.serviceDay} live={live} />
                    {hasTracks && <td className="whitespace-nowrap pl-1 tabular-nums">{track ?? "–"}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="py-2 text-xs text-muted-foreground">
          Časy v pásmu {TZ}; +1, +2 = další dny po provozním dni. Zpoždění a nástupiště jen tam, kde je zdroj uvádí.
          {stops.some((x) => x.pass) && " „Bez pobytu“ = řád uvádí jen jeden čas: vlak projíždí nebo zastaví bez pobytu."}
        </p>
      </div>
    </aside>
  );
}
