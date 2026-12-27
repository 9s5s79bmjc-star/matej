import type { Kind, Vehicle } from "@/lib/radar/types";

import type { KindMeta } from "./RadarApp";

export function CoverageDialog(props: {
  onClose: () => void;
  counts: Record<Kind, number>;
  vehicles: Vehicle[];
  kinds: KindMeta[];
  enabled: Set<Kind>;
  onToggle: (code: string) => void;
  timeValue: string;
  timeSet: boolean;
  onTime: (v: string | null) => void;
  query: string;
  onQuery: (q: string) => void;
  fullLoaded: boolean;
  kerkMeta: { feedEnd: string; live: boolean } | null;
  oasaLines: string;
  onOasa: (v: string) => void;
  live: boolean;
  athens: boolean;
}) {
  const gpsCount = props.vehicles.filter((v) => v.gps).length;
  const kerkEnd = props.kerkMeta
    ? `${Number(props.kerkMeta.feedEnd.slice(6, 8))}. ${Number(props.kerkMeta.feedEnd.slice(4, 6))}. ${props.kerkMeta.feedEnd.slice(0, 4)}`
    : "neznámo";
  const { onClose, counts } = props;
  const groups = new Map<string, number>();
  for (const v of props.vehicles) groups.set(v.group, (groups.get(v.group) ?? 0) + 1);
  const rows = [...groups.entries()].sort((a, b) => b[1] - a[1]);
  return (
    <div className="fixed inset-0 z-[2000] flex items-end justify-center bg-foreground/40 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Pokrytí dat"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-card p-5 text-sm shadow-2xl sm:rounded-2xl"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <h2 className="text-lg font-extrabold text-primary">Radar Řecko – pokrytí, mezery a nastavení</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zavřít pokrytí"
            className="rounded-full border border-border bg-secondary px-3 py-1 font-bold"
          >
            ✕
          </button>
        </div>
        <p className="mt-2 font-semibold">
          Radar není úplný přehled dopravy v Řecku. Ukazuje jen spoje, pro které existují veřejná data čitelná bez klíče
          a registrace. Tečka s <b>bílým obrysem je odhad polohy z jízdního řádu</b>; tečka s <b>tmavým obrysem je
          skutečná hlášená poloha (GPS)</b> – tu mají jen vlaky a zvolené linky athénských autobusů, a jen v režimu
          „Teď“. Právě teď má skutečnou polohu <span data-testid="gps-count">{gpsCount}</span> z {props.vehicles.length} teček.
        </p>

        <h3 className="mt-4 font-extrabold">Barvy teček a zobrazené druhy</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {props.kinds.map((k) => {
            const on = props.enabled.has(k.kind);
            return (
              <button
                key={k.code}
                type="button"
                aria-pressed={on}
                onClick={() => props.onToggle(k.code)}
                className={`rounded-full border px-3 py-1.5 text-xs font-bold ${on ? k.chipOn : "border-border bg-card text-muted-foreground"}`}
              >
                {k.label} <span data-testid={`count-${k.kind}`}>{counts[k.kind]}</span>
              </button>
            );
          })}
        </div>
        {!props.fullLoaded && (
          <p className="mt-2 text-xs text-muted-foreground">
            Metro, tramvaje, městské autobusy a autobusy Hellenic Train se stahují až po přiblížení mapy (větší objem dat),
            proto teď mohou mít počet 0.
          </p>
        )}

        <h3 className="mt-4 font-extrabold">Datum, čas a hledání</h3>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            type="datetime-local"
            aria-label="Datum a čas (Athény)"
            value={props.timeValue}
            onChange={(e) => props.onTime(e.target.value)}
            className="h-9 rounded-md border border-input bg-card px-2 text-xs text-foreground"
          />
          <button
            type="button"
            onClick={() => props.onTime(null)}
            disabled={!props.timeSet}
            className="h-9 rounded-md border border-input bg-card px-3 text-xs font-bold text-primary disabled:text-muted-foreground"
          >
            Teď
          </button>
          <input
            type="search"
            aria-label="Hledat spoj"
            placeholder="Hledat číslo, stanici, dopravce"
            value={props.query}
            onChange={(e) => props.onQuery(e.target.value)}
            className="h-9 min-w-0 flex-1 rounded-md border border-input bg-card px-2 text-xs"
          />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">Čas je vždy řecký (Europe/Athens). Hledání nechá na mapě jen odpovídající tečky.</p>

        <h3 className="mt-4 font-extrabold">Athénské autobusy a trolejbusy se skutečnou polohou</h3>
        <form
          className="mt-2 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = new FormData(e.currentTarget).get("oasa");
            props.onOasa(typeof v === "string" ? v.trim() || "-" : "-");
          }}
        >
          <input
            name="oasa"
            aria-label="Linky OASA"
            defaultValue={props.oasaLines}
            placeholder="např. X95, 040, 11"
            className="h-9 min-w-0 flex-1 rounded-md border border-input bg-card px-2 text-xs"
          />
          <button type="submit" className="h-9 rounded-md border border-input bg-card px-3 text-xs font-bold text-primary">
            Použít
          </button>
        </form>
        <p className="mt-1 text-xs text-muted-foreground">
          Nejvýše 12 linek oddělených čárkou; výchozí jsou letištní X93, X95, X96 a X97. Každá trasa linky znamená
          samostatný dotaz na telematiku OASA jednou za minutu, proto radar nečte všech 471 linek najednou. Polohy se
          načítají jen při přiblížení mapy na Athény a v režimu „Teď“
          {props.live ? (props.athens ? " – právě se načítají." : " – přibližte mapu na Athény.") : " – teď je zvolen jiný čas, GPS je vypnuté."}
        </p>

        <h3 className="mt-4 font-extrabold">Počty podle zdroje ve zvoleném čase</h3>
        {rows.length === 0 ? (
          <p className="mt-1 text-muted-foreground">V tomto čase žádný zdroj nevrací jedoucí spoj.</p>
        ) : (
          <table className="mt-1 w-full text-xs" data-testid="groups">
            <tbody>
              {rows.map(([name, n]) => (
                <tr key={name} className="border-t border-border">
                  <td className="py-1 pr-2">{name}</td>
                  <td className="py-1 text-right font-bold tabular-nums">{n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <h3 className="mt-4 font-extrabold">Co radar zobrazuje</h3>
        <ul className="mt-1 list-disc space-y-1.5 pl-5">
          <li>
            <b>Vlaky Hellenic Train</b> včetně Proastiakos – přes Transitous. Řád vlaků pochází ze státního portálu
            railway.gov.gr (převod jbb.ghsq.de) a <b>vychází jen na několik dní dopředu</b>: 27. 12. 2026 obsahoval
            dny 27.–31. 12. 2026. Že konec 31. 12. je jen klouzavé okno, a ne konec provozu, zdroj výslovně neuvádí;
            samostatný oficiální řád na rok 2027 se najít nepodařilo. Radar čte data živě, takže další dny ukáže, jakmile
            je zdroj zveřejní, a sám nic neprodlužuje.
          </li>
          <li>
            <b>Skutečné polohy vlaků (GPS)</b> – hlášení z railway.gov.gr (GTFS-RT, jbb.ghsq.de), čtená jednou za 30 s.
            Vlak bez čerstvého hlášení (starší než 5 minut) zůstává odhadem z řádu.
          </li>
          <li>
            <b>Autobusy Hellenic Train s kódem C</b> – řazené mezi autobusy, i když je část z nich ve zdroji vedena jako
            vlak. Zda jde o náhradní dopravu, zdroj neuvádí. Jejich řád ve zdroji končí 31. 12. 2026.
          </li>
          <li>
            <b>Athénské autobusy a trolejbusy (OASA/OSY)</b> – jen skutečné polohy vozů zvolených linek z veřejné
            telematiky OASA, ve výchozím stavu letištní linky X93, X95, X96 a X97. Bez jízdního řádu a bez odjezdové
            tabule.
          </li>
          <li>
            <b>Dálkové autobusy KTEL ze Soluně a do Soluně</b> – tabulky stanice Makedonia s odjezdem, provozními dny,
            příjezdem a dobou jízdy (přečteno 11. 12. 2026). Stanice neuvádí platnost od–do; odjezdy se shodují s řádem
            KTEL Magnisias platným 11. 9. 2026 – 21. 6. 2027 (Volos) a s GTFS KTEL Kerkyras (Korfu). Radar je proto
            ukazuje jen v tomto období. Poloha je odhad po nejrychlejší silnici, mezizastávky známy nejsou.
          </li>
          <li>
            <b>KTEL Kerkyras (Korfu, Green Buses)</b> – oficiální GTFS dopravce,{" "}
            {props.kerkMeta?.live ? "právě načtený z webu dopravce" : "uložená kopie z 11. 12. 2026 (aktuální feed se teď nenačetl)"}
            , <b>platný do <span data-testid="kerk-end">{kerkEnd}</span></b>. Po tomto dni radar žádný autobus na Korfu
            neukáže, dokud dopravce nevydá navazující řád; ten se pak načte sám.
          </li>
          <li>
            <b>Metro a tramvaje Athén, metro Soluně</b> – přes Transitous z komunitně sestaveného GTFS
            (gtfs.sorunome.de). Jen jízdní řád, bez živých dat.
          </li>
          <li>
            <b>Městské autobusy Soluně (OASTH)</b> – přes Transitous z otevřených dat OSETH na data.gov.gr. Jen jízdní řád.
          </li>
          <li>
            <b>Trajekty a lodě</b> – jen plavby čtyř značek skupiny Attica (Blue Star Ferries, Hellenic Seaways,
            Superfast Ferries, Anek Lines) z komunitního balíku GTFS (jbb.ghsq.de), ve zdroji do 7. 3. 2027. Proti
            dopravci ověřeny 27. 12. 2026 jen dvě linky Blue Star Ferries: Pireus–Syros–Tinos–Mykonos (časy tam i zpět
            včetně víkendových se shodují se zimním řádem oznámeným dopravcem) a odjezd 06:45 Pireus–Paros–Naxos–Thira.
            <b> Ostatní plavby ověřeny nejsou.</b> Zrušení kvůli počasí se nepromítají a trasa přes moře je jen odhad.
          </li>
          <li>
            <b>Letištní spoje</b> – vlaky Proastiakos a metro na letiště Athény podle řádu, letištní autobusy X93–X97
            jako skutečné polohy.
          </li>
          <li>
            <b>Odjezdová tabule</b> – po klepnutí na název zastávky v detailu spoje (ne u vozů OASA).
          </li>
          <li>
            <b>Mezinárodní autobusy</b> se zastávkou v Řecku z Transitous (FlixBus, agregátory) a mezinárodní linky ze
            Soluně do 16 hodin jízdy. Řády od agregátorů u dopravce ověřeny nebyly.
          </li>
        </ul>

        <h3 className="mt-4 font-extrabold">Co chybí</h3>
        <ul className="mt-1 list-disc space-y-1.5 pl-5">
          <li>
            <b>Většina athénských autobusů a trolejbusů.</b> Jízdní řád OASA na data.gov.gr je pro strojové čtení
            uzavřený (odpověď 403) a Transitous z něj nevrací žádný spoj. Radar proto ukazuje jen vozy zvolených linek
            (nejvýše 12), ne celou síť.
          </li>
          <li>
            <b>Linky KTEL, které nejedou přes Soluň.</b> Athény–Peloponés, Athény–střední Řecko, místní linky v krajích
            a téměř všechny ostrovy. Prověřené weby (Attikis, Thessalonikis, Achaias, Messinias, Ioanninon, Larissas,
            Magnisias, Rhodos, Heraklion–Lasithi, Chania–Rethymno a další) nenabízejí otevřený GTFS ani tabulky s časem
            příjezdu; zveřejňují nanejvýš odjezdy.
          </li>
          <li>
            <b>MHD dalších měst</b> (Patra, Iraklio, Larisa, Volos, Ioannina, Chania, Kalamata, Kavala a další) – 27. 12.
            2026 znovu prověřeno 34 webů dopravců a katalog Mobility Database; otevřený řád nemá žádný.
          </li>
          <li>
            <b>Kréta.</b> Dřívější tečky Chania → Rethymno byly odstraněny: dopravce uvádí jen odjezdy a dobu jízdy ani
            párování spojů se nepodařilo doložit z nezávislého oficiálního zdroje.
          </li>
          <li>
            <b>Linky ze Soluně na ostrovy přes trajekt</b> (Heraklion, Chania, Zakynthos), spoje delší než 16 hodin a
            řádky bez času příjezdu (např. Sofie) – vynechány.
          </li>
          <li>
            <b>Noční a mezinárodní vlaky.</b> V řádu Hellenic Train není žádná železniční zastávka mimo Řecko a
            nejpozdější vlaky končí krátce po půlnoci. Lůžkový vlak doložen není.
          </li>
          <li>
            <b>Spací autobusy.</b> U žádného spoje nejsou doložena lůžka, proto se tak neoznačují.
          </li>
          <li>
            <b>Svátky.</b> Tabulky stanice Makedonia svátky nerozlišují datem; o svátcích se skutečnost může lišit.
          </li>
          <li>
            <b>Většina trajektů.</b> Chybí všechny společnosti mimo skupinu Attica (např. Seajets, Minoan Lines, Fast
            Ferries, místní linky). Úplné lodní řády jsou jen v komerčních rezervačních systémech, které se hromadně
            přebírat nesmějí. Volná místa a ceny radar neukazuje nikdy.
          </li>
          <li>
            <b>GPS u všeho ostatního.</b> Metro, tramvaje, autobusy KTEL, MHD Soluně ani lodě veřejnou polohu čitelnou
            bez klíče nemají; jejich tečky jsou odhad z jízdního řádu.
          </li>
          <li>
            <b>Záměrně vynecháno:</b> školní linky, nákladní a vojenská doprava, letadla, sdílená kola a koloběžky.
          </li>
        </ul>

        <h3 className="mt-4 font-extrabold">Zdroje</h3>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          <li>
            <a className="text-primary underline" href="https://transitous.org/sources/" target="_blank" rel="noreferrer">
              Transitous
            </a>{" "}
            – dotazy po jednom, jeden balík na 10 minut provozu; velký balík s MHD až po přiblížení mapy.
          </li>
          <li>
            <a className="text-primary underline" href="https://ktelmacedonia.gr/en/routes/map/" target="_blank" rel="noreferrer">
              Stanice Makedonia, Soluň
            </a>{" "}
            a{" "}
            <a className="text-primary underline" href="https://ktelkerkyras.gr/" target="_blank" rel="noreferrer">
              KTEL Kerkyras
            </a>{" "}
            – řád stanice Makedonia je jednorázově převzatý a uložený v aplikaci; GTFS KTEL Kerkyras se načítá z webu
            dopravce při každém otevření (uložená kopie je záloha).
          </li>
          <li>
            <a className="text-primary underline" href="https://railway.gov.gr/" target="_blank" rel="noreferrer">
              railway.gov.gr
            </a>{" "}
            (přes jbb.ghsq.de) a{" "}
            <a className="text-primary underline" href="https://telematics.oasa.gr/" target="_blank" rel="noreferrer">
              telematika OASA
            </a>{" "}
            – skutečné polohy; čte je malá serverová část aplikace, protože prohlížeči je tyto weby nezpřístupní.
          </li>
          <li>Mapový podklad a silniční trasy © OpenStreetMap contributors (OSRM). Časy jsou v pásmu Europe/Athens.</li>
        </ul>
      </div>
    </div>
  );
}
