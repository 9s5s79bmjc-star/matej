import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { fmtAge, fmtDelay, fmtIn, fmtTime } from "@/lib/format";
import { getDepartures } from "@/lib/radar.functions";
import { MODE_LABEL, type StopDto } from "@/lib/radar-types";
import { LineBadge, Notice, Sheet } from "./Sheet";

export function StopSheet({
  stop,
  now,
  onClose,
  onOpenTrip,
}: {
  stop: StopDto;
  now: number;
  onClose: () => void;
  onOpenTrip: (tripId: string) => void;
}) {
  const fetchBoard = useServerFn(getDepartures);
  const q = useQuery({
    queryKey: ["departures", stop.id],
    queryFn: () => fetchBoard({ data: { stopId: stop.id } }),
    refetchInterval: 20_000,
  });
  const board = q.data?.ok ? q.data.data : null;
  const error = q.isError ? "Spojení se serverem selhalo" : q.data && !q.data.ok ? q.data.error : null;
  const rows = board?.rows.filter((r) => r.est > now - 60_000) ?? [];

  return (
    <Sheet
      label="Odjezdy ze zastávky"
      onClose={onClose}
      header={
        <>
          <h2 className="truncate text-lg leading-tight font-semibold">{stop.name}</h2>
          <p className="truncate text-sm text-muted-foreground">
            Odjezdy · {stop.modes.map((m) => MODE_LABEL[m]).join(", ") || "zastávka"}
          </p>
        </>
      }
    >
      {error ? <Notice tone="error">Odjezdy se nepodařilo načíst: {error}</Notice> : null}
      {q.isLoading ? <Notice tone="info">Načítám odjezdy…</Notice> : null}
      {board && rows.length === 0 ? <Notice tone="info">Zdroj teď pro tuto zastávku neuvádí žádné další odjezdy.</Notice> : null}
      {rows.length > 0 ? (
        <ul data-testid="departures">
          {rows.map((r) => {
            const diff = r.est - r.sched;
            return (
              <li key={`${r.tripId}-${r.sched}`} className="border-t border-border">
                <button
                  type="button"
                  onClick={() => onOpenTrip(r.tripId)}
                  className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2 text-left"
                >
                  <LineBadge line={r.line} mode={r.mode} />
                  <span className="min-w-0">
                    <span className={`block truncate text-sm font-medium ${r.cancelled ? "line-through" : ""}`}>{r.headsign || "–"}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {r.agency ?? "dopravce neuveden"}
                      {r.track ? ` · nást. ${r.track}` : ""}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm font-semibold tabular-nums">
                      {Math.abs(diff) >= 60_000 ? <s className="mr-1 text-xs font-normal text-muted-foreground">{fmtTime(r.sched)}</s> : null}
                      {fmtTime(r.est)}
                    </span>
                    <span className={`block text-xs ${r.cancelled || diff >= 180_000 ? "text-destructive" : "text-muted-foreground"}`}>
                      {r.cancelled ? "zrušeno" : r.realTime ? `${fmtDelay(diff / 1000)} · ${fmtIn(r.est - now)}` : `jízdní řád · ${fmtIn(r.est - now)}`}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <p className="py-3 text-xs text-muted-foreground">
        Zdroj: Transitous (jízdní řády dopravců a predikce v reálném čase, kde je dopravce zveřejňuje).
        {board ? ` Načteno před ${fmtAge(now - board.fetchedAt)}.` : ""} Řádek „jízdní řád“ znamená, že zpoždění není známé.
      </p>
    </Sheet>
  );
}
