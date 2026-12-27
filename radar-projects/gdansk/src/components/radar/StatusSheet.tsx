import { fmtAge, fmtTimeSec } from "@/lib/format";
import { MODE_LABEL, type Mode, type SourceState, type VehiclesPayload } from "@/lib/radar-types";
import { Notice, Sheet } from "./Sheet";

const LEGEND: Mode[] = ["tram", "bus", "nightbus", "trolleybus", "suburban", "regional", "longdistance", "coach", "ferry"];

function Source({ name, state, unit, now }: { name: string; state: SourceState | null; unit: string; now: number }) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 border-t border-border py-2 text-sm">
      <span className={`mt-1.5 size-2.5 rounded-full ${state?.ok ? "bg-status-ok" : "bg-destructive"}`} aria-hidden />
      <span className="min-w-0">
        <span className="block font-medium">{name}</span>
        <span className={`block ${state?.ok ? "text-muted-foreground" : "text-destructive"}`}>
          {!state
            ? "Zatím bez odpovědi"
            : state.ok
              ? `V pořádku · ${state.count} ${unit}${state.updated ? ` · data z ${fmtTimeSec(state.updated)} (před ${fmtAge(now - state.updated)})` : ""}`
              : `Nedostupné: ${state.error ?? "neznámá chyba"}`}
        </span>
      </span>
    </li>
  );
}

export function StatusSheet({
  data,
  fetchError,
  stopsError,
  now,
  onClose,
}: {
  data: VehiclesPayload | undefined;
  fetchError: boolean;
  stopsError: string | null;
  now: number;
  onClose: () => void;
}) {
  const feeds = new Map<string, { n: number; rt: number }>();
  let ferries = 0;
  for (const t of data?.trips ?? []) {
    const f = feeds.get(t.feed) ?? { n: 0, rt: 0 };
    f.n += 1;
    if (t.realTime) f.rt += 1;
    feeds.set(t.feed, f);
    if (t.mode === "ferry") ferries += 1;
  }
  const ztmFallback = data ? !data.sources.ztmGps.ok && data.sources.transitous.ok : false;

  return (
    <Sheet
      label="Stav zdrojů dat"
      onClose={onClose}
      header={
        <>
          <h2 className="text-lg leading-tight font-semibold">MHD Gdaňsk Radar</h2>
          <p className="text-sm text-muted-foreground">Stav zdrojů dat a pokrytí</p>
        </>
      }
    >
      {fetchError ? <Notice tone="error">Spojení se serverem aplikace selhalo, mapa ukazuje poslední načtený stav.</Notice> : null}
      {ztmFallback ? (
        <Notice tone="error">GPS polohy ZTM Gdańsk teď nejsou dostupné. Tramvaje a autobusy ZTM jsou proto dočasně vypočtené z jízdního řádu a predikcí.</Notice>
      ) : null}
      <ul>
        <Source name="ZTM Gdańsk – skutečné GPS polohy" state={data?.sources.ztmGps ?? null} unit="vozidel" now={now} />
        <Source name="Transitous – jízdní řády a predikce" state={data?.sources.transitous ?? null} unit="spojů mimo GPS" now={now} />
        <Source name="ZTM Gdańsk – databáze vozidel a dopravců" state={data?.sources.ztmVehicleDb ?? null} unit="vozidel" now={now} />
      </ul>
      {stopsError ? <Notice tone="error">Zastávky se nepodařilo načíst: {stopsError}</Notice> : null}

      <h3 className="mt-4 mb-1 text-sm font-semibold">Co je na mapě</h3>
      <ul className="space-y-1.5 text-sm text-muted-foreground">
        <li>Tramvaje a autobusy ZTM Gdańsk včetně nočních a letištních linek: skutečná GPS (tečka s plným okrajem). Poloha starší než 90 s zešedne, starší než 5 minut zmizí.</li>
        <li>SKM, vlaky po trati PKM (provozují je SKM a POLREGIO), POLREGIO, PKP Intercity, ZKM Gdynia, regionální autobusy a dálkové autobusy se zastávkou v oblasti (FlixBus aj.): poloha vypočtená po trase z platného jízdního řádu a predikcí (tečka s přerušovaným okrajem). Veřejná GPS těchto dopravců není k dispozici.</li>
        <li>Zastávky se zobrazí po přiblížení mapy.</li>
        <li>
          Přívozy, trajekty a vodní tramvaje: {ferries > 0 ? `teď v datech ${ferries}` : "v dostupných datech teď žádný spoj není"}. Vodní tramvaje ZTM (F5, F6) v datech mimo sezonu nejsou.
        </li>
        <li>Spoje, u kterých zdroj nezná trasu mezi zastávkami, a dopravci bez veřejných jízdních řádů na mapě chybí.</li>
      </ul>

      {feeds.size > 0 ? (
        <>
          <h3 className="mt-4 mb-1 text-sm font-semibold">Spoje vypočtené z jízdních řádů</h3>
          <ul className="text-sm text-muted-foreground">
            {[...feeds.entries()].map(([feed, f]) => (
              <li key={feed} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-t border-border py-1.5">
                <span className="truncate">{feed.replace(/^pl-/, "")}</span>
                <span className="tabular-nums">
                  {f.n} spojů · {f.rt} s predikcí
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h3 className="mt-4 mb-2 text-sm font-semibold">Barvy</h3>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-2 pb-3 text-sm">
        {LEGEND.map((m) => (
          <li key={m} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
            <span className="legend-dot" data-mode={m} aria-hidden />
            <span className="min-w-0 truncate">{MODE_LABEL[m]}</span>
          </li>
        ))}
      </ul>
      <p className="pb-3 text-xs text-muted-foreground">
        Data: ZTM Gdańsk – Otwarte dane (CC BY), Transitous a dopravci, mapa © OpenStreetMap contributors. Aplikace neprodává jízdenky a nezobrazuje žádné vymyšlené spoje.
      </p>
    </Sheet>
  );
}
