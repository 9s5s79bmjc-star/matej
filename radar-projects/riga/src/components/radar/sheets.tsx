import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { X } from "lucide-react";
import { getBoard, getTrip } from "@/lib/radar.functions";
import { positionAt, segLengthMeters } from "@/lib/position";
import type { Cat, Snapshot, StopLite, TripStop, Veh } from "@/lib/radar-types";
import { CAT_LABEL, fmtAge, fmtDelay, fmtTime } from "./format";

function Sheet(props: { label: string; onClose: () => void; children: ReactNode }) {
  return (
    <section className="radar-sheet" role="dialog" aria-label={props.label}>
      <button type="button" className="sheet-close" onClick={props.onClose} aria-label="Zavřít">
        <X className="size-5" aria-hidden="true" />
      </button>
      {props.children}
    </section>
  );
}

function LineBadge({ cat, line }: { cat: Cat; line: string }) {
  return <span className={`line-badge cat-${cat}`}>{line || "?"}</span>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 font-medium text-foreground">{children}</dd>
    </div>
  );
}

const MISSING = <span className="font-normal text-muted-foreground">zdroj neuvádí</span>;

const OP_NAME: Record<string, string> = {
  rs: "Rīgas satiksme",
  pv: "Vivi (Pasažieru vilciens)",
  atd: "Regionální autobusy (ATD)",
  js: "Jūrmala",
  lux: "Lux Express",
  "eu-flixbus": "FlixBus",
  "lt-kautra": "Kautra",
  "fi-fintraffic": "Dálkové autobusy (zdroj Fintraffic)",
  "lt-LTG-Link": "LTG Link",
  "ee-elron": "Elron",
};

function stopTime(s: TripStop): number | null {
  return s.dep ?? s.arr;
}

export function VehicleSheet(props: {
  vehicle: Veh | null;
  snapshot: Snapshot;
  now: number;
  onClose: () => void;
}) {
  const { vehicle: v, snapshot, now } = props;
  const tripFn = useServerFn(getTrip);
  const tripId = v?.tripId ?? null;
  const trip = useQuery({
    queryKey: ["radar", "trip", tripId],
    queryFn: () => tripFn({ data: { tripId: tripId ?? "" } }),
    enabled: tripId !== null,
    refetchInterval: 30_000,
    retry: 1,
  });

  if (!v) {
    return (
      <Sheet label="Detail spoje" onClose={props.onClose}>
        <p className="pr-10 text-sm text-muted-foreground">
          Tento spoj už v aktuálních datech není – dojel, nebo o něm zdroj přestal posílat údaje.
        </p>
      </Sheet>
    );
  }

  const detail = trip.data?.ok ? trip.data : null;
  const detailError = trip.isError
    ? "bez spojení"
    : trip.data && !trip.data.ok
      ? trip.data.error
      : null;
  const pos = positionAt(v, snapshot.places, now);
  const gpsFresh = pos?.kind === "gps" && v.gps;

  // Previous / next stop: from the running section, else from the trip's stop times.
  let prevName: string | null = null;
  let nextName: string | null = null;
  let nextIdx = -1;
  if (detail) {
    nextIdx = detail.stops.findIndex((s) => (s.arr ?? s.dep ?? 0) > now);
  }
  if (pos?.seg && pos.next !== null) {
    prevName = pos.prev !== null ? (snapshot.places[pos.prev]?.n ?? null) : null;
    nextName = snapshot.places[pos.next]?.n ?? null;
  } else if (detail && nextIdx >= 0) {
    nextName = detail.stops[nextIdx]?.n ?? null;
    prevName = nextIdx > 0 ? (detail.stops[nextIdx - 1]?.n ?? null) : null;
  } else if (pos?.seg && pos.prev !== null) {
    prevName = snapshot.places[pos.prev]?.n ?? null;
  }

  // Delay: only from live data of the source, never estimated.
  let delay: number | null = null;
  if (pos?.seg && v.rt && v.segs.length > 0) {
    delay = pos.atStop ? pos.seg.d - pos.seg.sd : pos.seg.a - pos.seg.sa;
  } else if (detail && nextIdx >= 0) {
    const s = detail.stops[nextIdx];
    if (s && s.live && s.arr !== null && s.sArr !== null) delay = s.arr - s.sArr;
  }

  let speed: ReactNode = MISSING;
  if (gpsFresh && v.gps && v.gps.speed !== null) {
    speed = `${Math.round(v.gps.speed * 3.6)} km/h (GPS)`;
  } else if (pos?.seg && !gpsFresh) {
    if (pos.atStop) speed = "stojí v zastávce (odhad z časů)";
    else {
      const dur = pos.seg.a - pos.seg.d;
      const len = segLengthMeters(pos.seg, snapshot.places);
      if (dur > 0 && len > 0) {
        speed = `≈ ${Math.round((len / dur) * 3.6)} km/h (odhad z časů úseku, ne měření)`;
      }
    }
  }

  let positionText: string;
  if (gpsFresh && v.gps) positionText = `Skutečná GPS, stará ${fmtAge(now - v.gps.ts)}`;
  else if (!pos) positionText = "Zdroj teď polohu neuvádí";
  else if (pos.kind === "predicted")
    positionText = "Vypočteno po trase z živé predikce časů (bez GPS)";
  else positionText = "Vypočteno po trase z jízdního řádu (bez GPS, bez živých dat)";

  const line = v.line || detail?.line || "";
  const agency = detail?.agency || OP_NAME[v.op] || "";

  return (
    <Sheet label="Detail spoje" onClose={props.onClose}>
      <header className="flex items-center gap-3 pr-10">
        <LineBadge cat={v.cat} line={line} />
        <div className="min-w-0">
          <p className="truncate font-display text-lg leading-tight font-semibold text-foreground">
            {detail?.headsign ? `→ ${detail.headsign}` : CAT_LABEL[v.cat]}
          </p>
          <p className="truncate text-sm text-muted-foreground">
            {CAT_LABEL[v.cat]}
            {agency ? ` · ${agency}` : ""}
          </p>
        </div>
      </header>

      <dl className="mt-3 divide-y divide-border">
        <Row label="Dopravce">{agency || MISSING}</Row>
        <Row label="Linka">
          {line || MISSING}
          {detail?.longName ? (
            <span className="font-normal text-muted-foreground"> · {detail.longName}</span>
          ) : null}
        </Row>
        <Row label="Cíl">{detail?.headsign || MISSING}</Row>
        <Row label="Poloha">{positionText}</Row>
        <Row label="Předchozí">{prevName ?? MISSING}</Row>
        <Row label="Příští">{nextName ?? MISSING}</Row>
        <Row label="Zpoždění">
          {delay !== null ? (
            <span className={delay >= 180 ? "text-destructive" : ""}>
              {fmtDelay(delay)}{" "}
              <span className="font-normal text-muted-foreground">(živá data zdroje)</span>
            </span>
          ) : (
            <span className="font-normal text-muted-foreground">
              neznámé – spoj teď nemá živá data
            </span>
          )}
        </Row>
        <Row label="Rychlost">{speed}</Row>
        <Row label="Vozidlo">
          {v.gps ? `č. ${v.gps.label || v.gps.vid}` : MISSING}
          {v.gps && v.gps.vid && v.gps.vid !== v.gps.label ? (
            <span className="font-normal text-muted-foreground"> · {v.gps.vid}</span>
          ) : null}
        </Row>
        <Row label="Typ vozidla">{MISSING}</Row>
        <Row label="Zdroj">
          {v.gps ? "GPS: Pieturas GTFS‑Realtime" : "bez GPS"}
          <span className="font-normal text-muted-foreground">
            {" "}
            · časy: Transitous (GTFS), staženo před {fmtAge(now - snapshot.now)}
          </span>
        </Row>
      </dl>

      {detail?.alerts.map((a) => (
        <p key={a} className="mt-3 rounded-md bg-muted px-3 py-2 text-xs text-foreground">
          {a}
        </p>
      ))}

      <h2 className="mt-4 mb-1 font-display text-sm font-semibold tracking-wide text-muted-foreground uppercase">
        Zastávky a časy
      </h2>
      {tripId === null && (
        <p className="text-sm text-muted-foreground">
          Živý zdroj u tohoto vozidla neuvádí spoj, který by šlo dohledat v jízdním řádu.
        </p>
      )}
      {tripId !== null && trip.isPending && (
        <p className="text-sm text-muted-foreground">Načítám jízdní řád spoje…</p>
      )}
      {detailError && (
        <p className="text-sm text-destructive">Jízdní řád spoje se nepodařilo načíst: {detailError}.</p>
      )}
      {detail && (
        <ol className="stop-list" aria-label="Zastávky spoje">
          {detail.stops.map((s, i) => {
            const planned = s.sDep ?? s.sArr;
            const real = stopTime(s);
            const shifted = s.live && planned !== null && real !== null && Math.abs(real - planned) >= 60;
            const passed = nextIdx < 0 || i < nextIdx;
            return (
              <li
                key={`${s.id}-${i}`}
                className={`stop-row${passed ? " is-passed" : ""}${i === nextIdx ? " is-next" : ""}`}
              >
                <span className="stop-time">
                  {shifted && real !== null ? (
                    <>
                      <s className="text-muted-foreground">{planned !== null ? fmtTime(planned) : ""}</s>{" "}
                      <strong>{fmtTime(real)}</strong>
                    </>
                  ) : planned !== null ? (
                    fmtTime(planned)
                  ) : real !== null ? (
                    fmtTime(real)
                  ) : (
                    "–"
                  )}
                </span>
                <span className="min-w-0 truncate">
                  {s.n}
                  {s.tr ? <span className="text-muted-foreground"> · nást. {s.tr}</span> : null}
                  {s.cancelled ? <span className="text-destructive"> · zrušeno</span> : null}
                </span>
                <span className="text-xs text-muted-foreground">
                  {i === nextIdx ? "příští" : s.live ? "živě" : "JŘ"}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Časy jsou v místním čase Rigy. „živě“ = predikce zdroje, „JŘ“ = jen jízdní řád.
      </p>
    </Sheet>
  );
}

export function StopSheet(props: { stop: StopLite; now: number; onClose: () => void }) {
  const boardFn = useServerFn(getBoard);
  const stopId = props.stop[0];
  const board = useQuery({
    queryKey: ["radar", "board", stopId],
    queryFn: () => boardFn({ data: { stopId } }),
    refetchInterval: 30_000,
    retry: 1,
  });
  const data = board.data?.ok ? board.data : null;
  const error = board.isError ? "bez spojení" : board.data && !board.data.ok ? board.data.error : null;

  return (
    <Sheet label="Odjezdy ze zastávky" onClose={props.onClose}>
      <header className="pr-10">
        <p className="font-display text-lg leading-tight font-semibold text-foreground">
          {props.stop[1]}
        </p>
        <p className="text-sm text-muted-foreground">Odjezdy · místní čas Rigy</p>
      </header>
      {board.isPending && <p className="mt-3 text-sm text-muted-foreground">Načítám odjezdy…</p>}
      {error && (
        <p className="mt-3 text-sm text-destructive">Odjezdy se nepodařilo načíst: {error}.</p>
      )}
      {data && data.rows.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          Zdroj pro tuto zastávku teď neuvádí žádné odjezdy.
        </p>
      )}
      {data && data.rows.length > 0 && (
        <ol className="board" aria-label="Odjezdová tabule">
          {data.rows.map((r, i) => {
            const diff = r.time - r.sched;
            return (
              <li key={`${r.tripId}-${i}`} className={`board-row${r.cancelled ? " is-cancelled" : ""}`}>
                <span className="board-time">
                  {fmtTime(r.sched)}
                  <span
                    className={`board-delay${r.live && diff >= 180 ? " text-destructive" : ""}`}
                  >
                    {r.cancelled ? "zrušeno" : r.live ? fmtDelay(diff) : "jen JŘ"}
                  </span>
                </span>
                <LineBadge cat={r.cat} line={r.line} />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-foreground">{r.headsign}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[
                      r.agency,
                      r.track ? `nást. ${r.track}` : null,
                      r.stopDesc ?? (r.stopName !== props.stop[1] ? r.stopName : null),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {data && (
        <p className="mt-3 text-xs text-muted-foreground">
          Zpoždění jen tam, kde zdroj posílá živá data; „jen JŘ“ = čas podle jízdního řádu. Zdroj:
          Transitous, staženo před {fmtAge(props.now - data.fetchedAt)}.
        </p>
      )}
    </Sheet>
  );
}

export function SourceSheet(props: {
  snapshot: Snapshot | undefined;
  failed: boolean;
  stopsError: string | null;
  now: number;
  onClose: () => void;
}) {
  const { snapshot: s, now } = props;
  const groups = new Map<string, { gps: boolean; live: boolean }>();
  if (s) {
    for (const v of s.vehicles) {
      const g = groups.get(v.op) ?? { gps: false, live: false };
      if (v.gps) g.gps = true;
      if (v.rt) g.live = true;
      groups.set(v.op, g);
    }
  }
  return (
    <Sheet label="Zdroje dat" onClose={props.onClose}>
      <header className="pr-10">
        <p className="font-display text-lg leading-tight font-semibold text-foreground">
          Zdroje dat a pokrytí
        </p>
        <p className="text-sm text-muted-foreground">MHD Riga Radar · Riga a okolí</p>
      </header>

      {!s && (
        <p className="mt-3 text-sm text-destructive">
          {props.failed
            ? "Data se nepodařilo načíst. Zkouším to znovu každých 20 s."
            : "Načítám první data…"}
        </p>
      )}

      {s && (
        <dl className="mt-3 divide-y divide-border">
          <Row label="GPS vozidel">
            {s.gps.ok ? (
              <>
                v pořádku
                <span className="font-normal text-muted-foreground">
                  {s.gps.dataTs ? ` · data stará ${fmtAge(now - s.gps.dataTs)}` : ""}
                </span>
              </>
            ) : (
              <span className="text-destructive">nedostupné – {s.gps.error}</span>
            )}
            <span className="block text-xs font-normal text-muted-foreground">
              Pieturas GTFS‑Realtime (rt.pieturas.lv), užití s uvedením zdroje
            </span>
          </Row>
          <Row label="Jízdní řády">
            {s.schedule.ok ? (
              <>
                v pořádku
                <span className="font-normal text-muted-foreground">
                  {" "}
                  · staženo před {fmtAge(now - s.schedule.fetchedAt)}
                </span>
              </>
            ) : (
              <span className="text-destructive">nedostupné – {s.schedule.error}</span>
            )}
            <span className="block text-xs font-normal text-muted-foreground">
              Transitous (GTFS Pieturas + živé predikce)
            </span>
          </Row>
          <Row label="Zastávky">
            {props.stopsError ? (
              <span className="text-destructive">nedostupné – {props.stopsError}</span>
            ) : (
              "v pořádku"
            )}
          </Row>
        </dl>
      )}

      {s && groups.size > 0 && (
        <>
          <h2 className="mt-4 mb-1 font-display text-sm font-semibold tracking-wide text-muted-foreground uppercase">
            Pokrytí právě teď
          </h2>
          <ul className="text-sm">
            {[...groups.entries()].map(([op, g]) => (
              <li key={op} className="flex justify-between gap-3 border-b border-border py-1.5">
                <span className="min-w-0 truncate text-foreground">{OP_NAME[op] ?? op}</span>
                <span className="shrink-0 text-muted-foreground">
                  {g.gps ? "skutečná GPS (ne u všech vozů)" : g.live ? "živé predikce, bez GPS" : "jen jízdní řád"}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2 className="mt-4 mb-1 font-display text-sm font-semibold tracking-wide text-muted-foreground uppercase">
        Jak číst mapu
      </h2>
      <ul className="space-y-1.5 text-sm text-foreground">
        <li className="flex items-center gap-2">
          <span className="veh veh-legend cat-tram k-gps" /> plný okraj = skutečná GPS poloha
        </li>
        <li className="flex items-center gap-2">
          <span className="veh veh-legend cat-tram k-predicted" /> čárkovaný okraj = poloha
          vypočtená po trase z časů zastávek
        </li>
      </ul>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
        {(Object.keys(CAT_LABEL) as Cat[]).map((c) => (
          <li key={c} className="flex items-center gap-1.5">
            <span className={`veh veh-legend-sm cat-${c} k-gps`} /> {CAT_LABEL[c]}
          </li>
        ))}
      </ul>

      <h2 className="mt-4 mb-1 font-display text-sm font-semibold tracking-wide text-muted-foreground uppercase">
        Co v datech chybí
      </h2>
      <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">
        <li>Spoj bez GPS i bez jízdního řádu ve zdroji se na mapě neobjeví – nic se nedomýšlí.</li>
        <li>
          Přívozy: v platném jízdním řádu zdroje není žádná linka přívozu, proto se nezobrazují.
        </li>
        <li>
          Oficiální servery Rīgas satiksme z tohoto serveru neodpovídají; její polohy a jízdní
          řády přicházejí přes Pieturas.
        </li>
        <li>Mikrobusy bez jízdního řádu ve zdroji se nezobrazují.</li>
        <li>Typ vozidla zdroj neuvádí; rychlost z GPS posílají jen někteří dopravci.</li>
        <li>
          Anglické názvy zastávek zdroj nemá (kromě několika dálkových linek), zůstávají původní
          lotyšské názvy.
        </li>
        <li>Riga nemá metro.</li>
      </ul>

      <p className="mt-4 text-xs text-muted-foreground">
        Jízdní řády a polohy:{" "}
        <a className="underline" href="https://pieturas.lv" target="_blank" rel="noreferrer">
          pieturas.lv
        </a>{" "}
        (Gustavs Švalbe; původní data Rīgas satiksme, Vivi, Autotransporta direkcija, Jūrmalas
        satiksme a další dopravci). Vyhledávání spojů a predikce:{" "}
        <a
          className="underline"
          href="https://transitous.org/sources/"
          target="_blank"
          rel="noreferrer"
        >
          Transitous a jeho zdroje
        </a>
        . Mapový podklad ©{" "}
        <a
          className="underline"
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          přispěvatelé OpenStreetMap
        </a>{" "}
        (ODbL), knihovna Leaflet. Nekomerční použití, bez záruky správnosti.
      </p>
    </Sheet>
  );
}
