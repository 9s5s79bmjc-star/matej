import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { RadarMap } from "@/components/radar/RadarMap";
import { TripDetail } from "@/components/radar/TripDetail";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchCitySegments, fetchSegments, POLL_MS, TOO_MANY } from "@/lib/radar/api";
import { COMMUTER_WINDOW_DAYS, commuterCounts, commuterTrips, commuterValid } from "@/lib/radar/commuter";
import { COMMUTER_SNAPSHOT } from "@/lib/radar/commuter-data";
import {
  CATEGORIES, CITY_MIN_ZOOM, TCDD_FEED, buildTrips, fmtDate, fmtTime, fmtTimeSec, fromWall, localDay, positionAt, snapBox,
  type Category, type Trip, type TripMemory,
} from "@/lib/radar/core";
import { TCDD_FEED_DATE } from "@/lib/radar/tcdd-names";

interface RadarSearch {
  /** chosen Turkish wall-clock time YYYY-MM-DDTHH:mm; absent = now */
  cas?: string;
  /** start view "lat,lon,zoom"; absent = the whole country */
  pohled?: string;
}

const text = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

const TITLE = "Dopravní radar Turecko – vlaky, autobusy a MHD na mapě";
const DESCRIPTION =
  "Vlaky TCDD, příměstské vlaky, dálkové autobusy a MHD tureckých měst jako pohyblivé tečky na mapě: odhad polohy z jízdních řádů, zastávky, časy a odjezdové tabule.";

export const Route = createFileRoute("/")({
  validateSearch: (s: Record<string, unknown>): RadarSearch => {
    const out: RadarSearch = {};
    const cas = text(s["cas"]);
    const pohled = text(s["pohled"]);
    if (cas) out.cas = cas;
    if (pohled) out.pohled = pohled;
    return out;
  },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

const DOT: Record<Category, string> = {
  hs: "bg-cat-hs", ld: "bg-cat-ld", reg: "bg-cat-reg", sub: "bg-cat-sub", coach: "bg-cat-coach",
  metro: "bg-cat-metro", tram: "bg-cat-tram", city: "bg-cat-city",
};
const LEGEND: Record<Category, string> = {
  hs: "🚆 Vlak – vysokorychlostní YHT",
  ld: "🚆 Vlak – dálkový / expresní",
  reg: "🚆 Vlak – regionální",
  sub: "🚈 Příměstský vlak (Marmaray, Başkentray, İZBAN, Gaziray…)",
  coach: "🚌 Autobus – dálkový / mezinárodní",
  metro: "🚇 Metro",
  tram: "🚊 Tramvaj",
  city: "🚍 Městský / místní autobus",
};
const STALE_MS = 3 * POLL_MS;
const SNAPSHOT = `${Number(COMMUTER_SNAPSHOT.slice(6, 8))}. ${Number(COMMUTER_SNAPSHOT.slice(4, 6))}. ${COMMUTER_SNAPSHOT.slice(0, 4)}`;
const SNAP = commuterCounts();

interface View {
  zoom: number;
  bbox: [number, number, number, number];
}

function Index() {
  const search = Route.useSearch();
  const chosen = search.cas ? fromWall(search.cas) : null;
  const cas = chosen === null ? "" : (search.cas ?? "");
  const start = useMemo(() => {
    const v = (search.pohled ?? "").split(",").map(Number);
    const [lat, lon, zoom] = v;
    return v.length === 3 && lat !== undefined && lon !== undefined && zoom !== undefined && v.every(Number.isFinite)
      ? ([lat, lon, zoom] as [number, number, number])
      : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The radar clock: real time, or the chosen Turkish time that keeps running from the moment it was set.
  const getNow = useMemo(() => {
    const anchor = Date.now();
    return chosen === null ? () => Date.now() : () => chosen + (Date.now() - anchor);
  }, [chosen]);

  const feed = useQuery({
    queryKey: ["radar-segments", cas || "live"],
    queryFn: () => fetchSegments(getNow()),
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: false,
    staleTime: POLL_MS - 10_000,
    retry: 1,
  });

  // City transit only for the visible area, once the map is zoomed in on a city.
  const [view, setView] = useState<View | null>(null);
  const onView = useCallback((v: View) => setView(v), []);
  const box = view && view.zoom >= CITY_MIN_ZOOM ? snapBox(view.bbox) : null;
  const boxKey = box ? box.join(",") : "";
  const city = useQuery({
    queryKey: ["radar-city", cas || "live", boxKey],
    queryFn: () => fetchCitySegments(getNow(), box ?? [0, 0, 0, 0]),
    enabled: box !== null,
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: false,
    staleTime: POLL_MS - 10_000,
    retry: 0,
    placeholderData: keepPreviousData,
  });
  const citySegments = box ? city.data?.segments : undefined;

  // `now` only exists in the browser, so the server render carries no clock.
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(getNow());
    const id = window.setInterval(() => setNow(getNow()), 10_000);
    return () => window.clearInterval(id);
  }, [getNow, feed.dataUpdatedAt, city.dataUpdatedAt]);

  const memory = useRef<TripMemory>(new Map());
  const fetchedAt = feed.data?.fetchedAt ?? 0;
  const [wall, setWall] = useState(0);
  useEffect(() => setWall(Date.now()), [now]);
  const tooOld = fetchedAt > 0 && wall - fetchedAt > STALE_MS;
  // One list from both requests: a service present in both is built once, by its id.
  const transitTrips = useMemo(
    () => buildTrips([...(feed.data && !tooOld ? feed.data.segments : []), ...(citySegments ?? [])], memory.current),
    [feed.data, tooOld, citySegments],
  );
  // While the open TCDD timetable answers, YHT and regional trains come from it (with route shapes);
  // once it has no trains for this time, the same trains come from the official web snapshot.
  const tcddLive = useMemo(() => transitTrips.some((t) => t.feed === TCDD_FEED), [transitTrips]);
  const mainline = !tcddLive && !feed.isPending;
  // Commuter trains and metro M11 always come from the built-in snapshot of the official timetable.
  const commuter = useMemo(() => (now ? commuterTrips(now, mainline) : []), [now, mainline]);
  const allTrips = useMemo(() => [...transitTrips, ...commuter], [transitTrips, commuter]);

  const counts = useMemo(() => {
    const active = now ? allTrips.filter((t) => positionAt(t, now)) : [];
    return Object.fromEntries(
      CATEGORIES.map((c) => [c, active.filter((t) => t.category === c).length]),
    ) as Record<Category, number>;
  }, [allTrips, now]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [coverageOpen, setCoverageOpen] = useState(false);
  // The opened service stays readable when the map is moved away from it.
  const kept = useRef<Trip | null>(null);
  const selected = useMemo(() => {
    if (!selectedId) return null;
    const found = allTrips.find((t) => t.id === selectedId);
    if (found) kept.current = found;
    return found ?? (kept.current?.id === selectedId ? kept.current : null);
  }, [allTrips, selectedId]);

  const noTcdd = now > 0 && !!feed.data && !tooOld && !tcddLive;
  const noCommuter = now > 0 && !commuterValid(localDay(now));
  const notes: string[] = [];
  if (feed.isError || tooOld) {
    notes.push(
      `Zdroj nedostupný${fetchedAt ? `, poslední data ${fmtTimeSec(fetchedAt)}` : ""} – ${
        tooOld || !fetchedAt ? "vlaky a dálkové autobusy se nezobrazují" : "tečky jsou dopočtené ze starších dat"
      }.`,
    );
  } else if (feed.isPending) notes.push("Načítám spoje…");
  if (box && city.isError) {
    notes.push(
      city.error.message === TOO_MANY
        ? "V tomto výřezu je víc spojů MHD, než zdroj vrátí najednou – přibližte mapu."
        : "MHD pro tento výřez se nepodařilo načíst.",
    );
  } else if (box && city.isFetching) notes.push("Načítám MHD…");
  else if (view && !box && view.zoom >= 9) notes.push("Metro, tramvaje a městské autobusy se načtou po přiblížení na město.");
  if (cas && now) notes.push(`Plán pro ${fmtDate(now)} ${fmtTime(now)} (Turecko).`);
  if (noTcdd) {
    notes.push(
      noCommuter
        ? "Otevřený řád vlaků TCDD pro tento čas nic neobsahuje – dálkové vlaky nejsou v datech."
        : `Otevřený řád TCDD pro tento čas nic neobsahuje: YHT a regionální vlaky jsou z webu TCDD (stav ${SNAPSHOT}), dálkové expresy chybí.`,
    );
  }
  if (noCommuter) notes.push(`Řád z webu TCDD (stav ${SNAPSHOT}) se používá jen ±${COMMUTER_WINDOW_DAYS} dní – příměstské vlaky a metro M11 pro tento den chybí.`);

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-background text-foreground">
      <h1 className="sr-only">Dopravní radar Turecko</h1>
      <RadarMap
        trips={allTrips} selected={selected} focusNonce={0} getNow={getNow} onSelect={setSelectedId} onView={onView} start={start}
      />
      <div className="pointer-events-none absolute left-1 top-1 z-10 max-w-[calc(100%-0.5rem)] text-[11px] leading-snug">
        <p className="pointer-events-auto w-fit rounded-sm bg-card/80 px-1.5 py-0.5 text-muted-foreground">
          Polohy jsou odhad z jízdních řádů, ne GPS ·{" "}
          <button type="button" className="underline" onClick={() => setCoverageOpen(true)}>Pokrytí a zdroje</button>
        </p>
        {notes.length > 0 && (
          <p data-testid="notes" role="status" className="mt-0.5 w-fit max-w-80 rounded-sm bg-card/80 px-1.5 py-0.5 text-muted-foreground">
            {notes.join(" ")}
          </p>
        )}
      </div>
      {selected && <TripDetail trip={selected} now={now} planned={cas !== ""} mainline={mainline} onClose={() => setSelectedId(null)} />}

      <Dialog open={coverageOpen} onOpenChange={setCoverageOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Pokrytí a mezery v datech</DialogTitle>
            <DialogDescription>
              Přehled není úplný. Žádná poloha není GPS – vše je odhad z jízdních řádů.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2" data-testid="legend">
              {CATEGORIES.map((c) => (
                <li key={c} className="flex items-center gap-2">
                  <span className={`size-3 shrink-0 rounded-full ${DOT[c]}`} /> {LEGEND[c]}{" "}
                  <b className="tabular-nums" data-testid={`count-${c}`}>{counts[c]}</b>
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground">
              Čísla = spoje, které jsou {cas ? "ve zvolený čas" : "právě"} podle řádu na cestě v načtených datech (MHD jen z
              právě zobrazeného výřezu mapy). Tečka s kroužkem = dopravce posílá i zpoždění; čárkovaná trasa = přímka
              mezi zastávkami.
            </p>
            <div>
              <b>Co radar ukazuje</b>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                <li>
                  <b>Vlaky TCDD Taşımacılık do 31. 12. 2026</b> v evropské i asijské části: YHT, dálkové (Doğu
                  Ekspresi, Vangölü Ekspresi, Güney Ekspresi do Kurtalanu, 4 Eylül Mavi, İzmir Mavi, Konya Mavi, Ankara
                  Ekspresi, Ege, Pamukkale a další), regionální a mezinárodní vlaky do Sofie, Bukurešti a Teheránu
                  tak, jak je vede zdroj. Zdroj: komunitní otevřený GTFS generovaný z rozhraní TCDD (
                  <a className="underline" href="https://github.com/yasinkaraaslan/tcdd-gtfs" target="_blank" rel="noreferrer">tcdd-gtfs</a>
                  , MIT), stav k {TCDD_FEED_DATE}, kalendář končí 31. 12. 2026. Jen jízdní řád.
                </li>
                <li>
                  <b>YHT a regionální vlaky od 1. 1. 2027</b> (a kdykoli otevřený řád neodpovídá): {SNAP.hs ?? 0} vlaků
                  YHT a {SNAP.reg ?? 0} regionálních vlaků denně z veřejného řádu na oficiálním webu TCDD Taşımacılık,
                  stav k {SNAPSHOT}. Tečka jede po přímce mezi stanicemi, bez tvaru trati. Stejný vlak se nikdy
                  neukazuje z obou zdrojů. Řád uvádí i průjezdné body; ty jsou v detailu označené „bez pobytu“.
                </li>
                <li>
                  <b>Příměstské vlaky a metro M11 z webu TCDD</b> ({SNAP.sub ?? 0} příměstských vlaků a{" "}
                  {SNAP.metro ?? 0} vlaků metra denně, stav k {SNAPSHOT}): <b>Marmaray</b> (Halkalı–Gebze,
                  Ataköy–Pendik), <b>Başkentray</b> (Sincan–Kayaş), <b>İZBAN</b> (Aliağa–Menderes,
                  Menemen–Tepeköy–Selçuk), kyvadlo <b>Adapazarı–Arifiye</b>, nově městská trať{" "}
                  <b>Sirkeci–Kazlıçeşme</b>, vlaky <b>Halkalı–Bahçeşehir</b> a <b>metro M11
                  Gayrettepe–İstanbul Havalimanı–Halkalı</b> (provozuje TCDD Taşımacılık). Přesné odjezdy z každé
                  stanice; polohy stanic z OpenStreetMap, tečka jede po přímce. Zdroj neuvádí konec platnosti, proto
                  se snímek používá jen ±{COMMUTER_WINDOW_DAYS} dní od svého data a pak se musí pořídit znovu.
                </li>
                <li>
                  <b>Příměstský vlak Gaziray</b> (Gaziantep, dopravce Gaziulaş) z otevřených dat města přes Transitous
                  (stejná linka z webu TCDD se nenačítá, aby nebyla dvakrát). Jen jízdní řád.
                </li>
                <li>
                  <b>MHD po přiblížení na město</b> (z otevřených řádů měst přes Transitous, jen jízdní řád):
                  Ankara – metro, Ankaray a autobusy EGO; Istanbul – autobusy İETT jen do 31. 12. 2026;
                  İzmir – metro a tramvaje; Konya a Antalya – tramvaje a autobusy; Gaziantep – tramvaj a autobusy;
                  Kocaeli, Adana, Muğla a Erzurum – autobusy. Zdroj vede i menší města (Niğde, Burdur, Çanakkale,
                  Düzce, Kastamonu, Kırklareli, Lüleburgaz, Mardin, Ordu, Osmaniye, Safranbolu, Tokat); ta jsem
                  jednotlivě neověřoval.
                </li>
                <li>
                  <b>Odjezdová tabule</b> po klepnutí na zastávku v detailu spoje: vlaky a metro z řádu TCDD ze
                  stanice na tomto místě a k nim odjezdy ostatních spojů ze zdroje Transitous – u stanic z webu TCDD
                  ze zastávek do 300 m.
                </li>
                <li>
                  <b>Dálkové a mezinárodní autobusy</b> FlixBus Türkiye / Kamil Koç z řádu dopravce, u části spojů i
                  se zpožděním od dopravce. Autobusy jiných zemí jen tehdy, když prokazatelně zastavují v Turecku.
                </li>
              </ul>
            </div>
            <div>
              <b>Co chybí</b>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                <li>
                  <b>Dálkové expresy TCDD od 1. 1. 2027</b> (Doğu Ekspresi, Vangölü, Güney Kurtalan, Mavi vlaky,
                  mezinárodní vlaky): komunitní GTFS končí 31. 12. 2026 a od 14. 9. 2026 nebyl aktualizován; veřejný
                  řád na webu TCDD tyto vlaky neobsahuje. Od 1. 1. 2027 je radar neukáže, dokud otevřený zdroj
                  nevyjde – pak se objeví samy. Kalendář se neprodlužuje odhadem.
                </li>
                <li>
                  <b>Autobusy İETT v Istanbulu od 1. 1. 2027</b>: otevřený řád (poslední vydání 21. 10. 2026) končí
                  31. 12. 2026 a novější vydání při ověření 27. 12. 2026 neexistovalo. Po vydání nového řádu se
                  autobusy objeví samy.
                </li>
                <li>
                  <b>Řád z webu TCDD je snímek</b>, ne živé napojení: web ho vydává jen vlastním stránkám, takže ho
                  aplikace za běhu nenačítá. Po {COMMUTER_WINDOW_DAYS} dnech od {SNAPSHOT} se přestane používat a je
                  potřeba pořídit nový.
                </li>
                <li>
                  <b>Vlaky z webu TCDD v neděli</b>: web má jen šest sloupců provozních dnů (čteno jako pondělí až
                  sobota). V neděli se ukazují jen vlaky vedené ve všech šesti dnech; nedělní odchylky nejsou doloženy.
                </li>
                <li>
                  <b>Turistik Doğu Ekspresi</b> není na mapě: TCDD zveřejnilo sezónu (Ankara→Kars 21. 12. 2026 – 10. 3.
                  2027 v pondělí, středu a pátek ve 13:55; Kars→Ankara 23. 12. 2026 – 12. 3. 2027 ve středu, pátek a
                  neděli ve 21:05; jen lůžkové vozy), ale ani při novém ověření 27. 12. 2026 ne časy v zastávkách a
                  příjezd, takže polohu nelze poctivě dopočítat.
                </li>
                <li>
                  <b>Trajekty a lodě nejsou žádné.</b> Şehir Hatları, İDO, BUDO a Turyol nemají otevřený řád; odkaz
                  na řád İzdeniz v otevřených datech İzmiru (záznam z roku 2022) nevrací data.
                </li>
                <li>
                  <b>Istanbul bez metra (kromě M11), tramvají, lanovek a metrobusu</b>: otevřená sada Metro İstanbul
                  je z ledna 2023; datový portál a rozhraní města Istanbul se při ověření 27. 12. 2026 nepodařilo
                  načíst, novější řád tedy není doložen. <b>Bursa</b> nemá žádná otevřená data MHD.{" "}
                  <b>Autobusy ESHOT v İzmiru</b>: otevřený řád má kalendář jen do října 2026, proto je zdroj
                  nevrací. Letištní autobusy (Havaist, Havaş) otevřený řád nemají.
                </li>
                <li>
                  <b>Stanice bez doložené polohy</b>: Samatya a Kadırga (Sirkeci–Kazlıçeşme), Kentpark a Otuzikievler
                  (Adapazarı–Arifiye), İTOB a několik zastávek regionálních vlaků; tečka je tam vedena mezi sousedními
                  stanicemi a tabule u nich neukáže okolní spoje.
                </li>
                <li>
                  <b>Ostatní dálkoví dopravci</b> (Metro Turizm, Pamukkale a většina trhu) nezveřejňují otevřené
                  řády; časy mají jen ve vyhledávání jízdenek, které hromadně nečtu. Volná místa a ceny radar
                  neukazuje u nikoho.
                </li>
                <li>
                  <b>Lůžka a lehátka</b>: zdroj neuvádí řazení vlaků, lůžkové vozy proto nejsou rozlišeny. Autobus se
                  skutečnými lůžky není v žádném zdroji doložen, kategorie „spací autobus“ se nezobrazuje.
                </li>
                <li>
                  <b>Kalendář</b>: zdroje vedou většinu vlaků jako denní a jen u několika dny v týdnu; výluky,
                  sezónní omezení (např. u mezinárodních vlaků) a mimořádnosti neobsahují.
                </li>
                <li>
                  <b>Potvrzení jízdy</b>: jen u autobusů se zpožděním od dopravce (tečka s kroužkem). Vše ostatní je
                  plán podle řádu – výluky a zrušené vlaky se neprojeví.
                </li>
                <li>
                  <b>GPS, zpoždění vlaků, nástupiště a měřená rychlost</b> nejsou veřejně dostupné. Rychlost v
                  detailu je vypočtený průměr mezi dvěma zastávkami.
                </li>
              </ul>
            </div>
            <p>
              <b>Jak číst mapu.</b> Tečka se posouvá mezi dvěma zastávkami podle časů ze zdroje, po trase ze zdroje
              nebo po přímce (čárkovaně). Časy jsou v pásmu Europe/Istanbul, spoje přes půlnoc a vícedenní se počítají od provozního dne.
            </p>
            <p className="text-muted-foreground">
              Data načítá prohlížeč z otevřeného rozhraní{" "}
              <a className="underline" href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a>{" "}
              jedním dotazem za 5 minut pro celou zemi, jedním pro přiblížený výřez s MHD a jedním při otevření
              detailu nebo tabule. Mapa ©{" "}
              <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
