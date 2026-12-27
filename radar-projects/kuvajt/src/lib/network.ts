import data from "@/data/kuwait-network.json";

export type Category = "main" | "express" | "airport";

export interface StaticRoute {
  id: string;
  ref: string;
  from: string;
  to: string;
  category: Category;
  /** Operator confirmed from its own published line list; null = not confirmed. */
  operator: string | null;
  /** What the operator confirmation rests on. */
  basis: string;
  checked: string | null;
  /** Operating window published by an official source; null = not published. Never an interval or timetable. */
  hours: string | null;
  stops: { name: string; lat: number | null; lon: number | null }[];
}

export interface StaticStop {
  id: string;
  name: string;
  lat: number;
  lon: number;
  routes: string[];
}

export const NETWORK_FETCHED = data.fetched;

/** Line numbers on KPTC's own "K-Bus Network Map" (kptc.com.kw/routes.aspx, file dated 8 May 2023, checked 16 Dec 2026). */
export const KPTC_LISTED = [
  "11", "12", "13", "15", "16", "18", "21", "23", "34", "39", "40", "41", "51", "59", "66", "66X", "77",
  "102A", "102X", "103", "105", "106", "106X", "507", "999", "A2",
];

/**
 * KPTC airport lines and their operating window as published by Kuwait International Airport
 * (kuwaitairport.gov.kw, "Airport Taxies & Buses", checked 27 Dec 2026): 21 buses a day on the three lines together.
 * No interval per line and no journey time is published, so these lines get no dots, modelled or otherwise.
 */
export const AIRPORT_KPTC = { refs: ["13", "99", "501"], hours: "04:30–23:45", busesPerDay: 21 };

export const staticRoutes: StaticRoute[] = (data.routes as unknown as Array<Record<string, unknown>>).map((r) => {
  const city = (r["operator"] as string | null) ?? null;
  const kptc = KPTC_LISTED.includes(String(r["ref"]));
  const airport = AIRPORT_KPTC.refs.includes(String(r["ref"]));
  return {
  id: String(r["id"]),
  ref: String(r["ref"]),
  from: String(r["from"]),
  to: String(r["to"]),
  category: r["category"] as Category,
  operator: [city, kptc || airport ? "KPTC" : null].filter(Boolean).join(" + ") || null,
  basis: [city ? "seznam linek CityBus, 12/2026" : null, kptc ? "mapa sítě KPTC z 5/2023" : null, airport ? "web letiště Kuvajt, 12/2026" : null].filter(Boolean).join("; "),
  hours: airport ? AIRPORT_KPTC.hours : null,
  checked: (r["checked"] as string | null) ?? null,
  stops: (r["stops"] as [string, number | null, number | null][]).map(([name, lat, lon]) => ({ name, lat, lon })),
  };
});

export const stopId = (name: string) => `s:${name.toLowerCase()}`;

export const staticStops: StaticStop[] = (() => {
  const map = new Map<string, StaticStop>();
  for (const r of staticRoutes) {
    for (const s of r.stops) {
      if (s.lat === null || s.lon === null) continue;
      const id = stopId(s.name);
      let stop = map.get(id);
      if (!stop) map.set(id, (stop = { id, name: s.name, lat: s.lat, lon: s.lon, routes: [] }));
      if (!stop.routes.includes(r.id)) stop.routes.push(r.id);
    }
  }
  return [...map.values()];
})();

/** Line numbers CityBus publishes on citygroupco.com/citybus-digital (checked 16 Dec 2026). */
export const CITYBUS_LISTED = [
  "15", "16", "21", "21A", "39A", "51", "59", "66", "77", "102A", "103", "106", "205", "360F",
  "507", "507A", "747", "999", "A1", "A2", "66X", "77X", "102X", "106X", "X1",
];

export const citybusWithoutRouteData = CITYBUS_LISTED.filter((n) => !staticRoutes.some((r) => r.ref === n));
export const kptcWithoutRouteData = KPTC_LISTED.filter((n) => !staticRoutes.some((r) => r.ref === n));

export const routeToken = (r: StaticRoute) =>
  !r.operator ? "--route-unconfirmed" : r.category === "airport" ? "--route-airport" : r.category === "express" ? "--route-express" : "--route-main";

export type SourceState = "ok" | "partial" | "none";
export interface SourceInfo {
  name: string;
  url: string;
  state: SourceState;
  checked: string;
  license: string;
  text: string;
}

export const SOURCES: SourceInfo[] = [
  {
    name: "CityBus (City Group)",
    url: "https://citygroupco.com/citybus-digital/",
    state: "partial",
    checked: "27. 12. 2026",
    license: "Bez otevřené licence; použit jen zveřejněný seznam čísel linek.",
    text: "Dopravce zveřejňuje čísla linek (hlavní, X-Press, letištní X1). Jízdní řád, GTFS ani veřejné API nezveřejňuje. Živé polohy jsou jen v aplikaci Citybuskw, bez veřejného přístupu.",
  },
  {
    name: "KPTC",
    url: "https://www.kptc.com.kw/",
    state: "partial",
    checked: "27. 12. 2026",
    license: "Bez otevřené licence; použita jen čísla linek z mapy sítě.",
    text: "Web je dál označen „ve vývoji“, ale zveřejňuje mapu sítě K-Bus (soubor z 8. 5. 2023) s 26 čísly linek. Mapa je starší a dopravce ji jinak neaktualizuje. Jízdní řády, polohy vozidel ani trajekt na Failaku na webu nejsou.",
  },
  {
    name: "Letiště Kuvajt (DGCA) – autobusy KPTC",
    url: "https://www.kuwaitairport.gov.kw/en/from-and-to-the-airport/transport/airport-taxies-and-buses/",
    state: "partial",
    checked: "27. 12. 2026",
    license: "Bez otevřené licence; převzata jen čísla linek a provozní doba s uvedením zdroje.",
    text: "Úřad letiště uvádí linky KPTC 13, 99 a 501, provoz 04:30–23:45 a 21 autobusů denně na všech třech linkách dohromady. Interval jednotlivé linky, časy odjezdů ani dobu jízdy neuvádí, proto tyto linky nemají žádné tečky.",
  },
  {
    name: "KGL (Mowasalat)",
    url: "https://www.kgl.com/passenger-and-travel/",
    state: "none",
    checked: "27. 12. 2026",
    license: "—",
    text: "Web skupiny KGL (kgl.com) popisuje KGL Passenger Transport Services jen obecně; seznam linek, jízdní řád ani intervaly nezveřejňuje. Proto mu není přiřazena žádná linka.",
  },
  {
    name: "GulfCommute – trasy a zastávky",
    url: "https://gulfcommute.com/kuwait/bus",
    state: "partial",
    checked: "27. 12. 2026 (seznam linek)",
    license: "Nezávislý projekt, licence dat neuvedena; převzaty názvy a polohy zastávek s uvedením zdroje.",
    text: "56 linek se zastávkami v jednom směru. Provozní doba „neuvedena“, časy odjezdů nejsou. U linek mimo seznam CityBus zdroj sám uvádí, že provoz v roce 2026 nepotvrdil.",
  },
  {
    name: "Joan Al Kuwait – trajekt Failaka",
    url: "https://joanalkuwait.com/en/ferry-schedule",
    state: "ok",
    checked: "27. 12. 2026",
    license: "Bez otevřené licence; převzaty jen zveřejněné časy plaveb s uvedením zdroje.",
    text: "Provozovatel zveřejňuje plavby Ras Al Ard ↔ Failaka po dnech na prosinec 2026 (jeho stav k 13. 12. 2026 13:09). K 27. 12. 2026 se stav nezměnil a leden 2027 zveřejněn není. Aplikace si při otevření a pak každých 30 minut načte veřejný kalendář dopravce – nové plavby, změněné časy a zrušení se tím doplní samy; když kalendář načíst nejde, platí uložený stav. Časy se mění podle počasí a přílivu. Polohu lodi nezveřejňuje – tečka je odhad mezi zveřejněným odjezdem a příjezdem. Rezervace jen u dopravce (WhatsApp, telefon), bez veřejného přehledu volných míst.",
  },
  {
    name: "Mezinárodní autobusy (úřad TGA, Saúdská Arábie)",
    url: "https://saudigazette.com.sa/article/660162/saudi-arabia/saudi-arabia-announces-new-bus-routes-for-passengers-to-and-from-kuwait",
    state: "none",
    checked: "14. 12. 2026",
    license: "—",
    text: "TGA 31. 3. 2026 oznámil autobusy od přechodů Al-Khafji a Al-Ruqai na letiště Dammám a Al-Qaisumah (6 spojů denně každým směrem). Jezdí jen po saúdském území a časy odjezdů zveřejněny nejsou. Autobus přes kuvajtskou hranici s veřejným jízdním řádem se doložit nepodařilo, proto na mapě žádný není.",
  },
  {
    name: "SAT (Saptco Alsa) – dálkové autobusy",
    url: "https://satrans.com.sa/trips-schedule/",
    state: "none",
    checked: "27. 12. 2026",
    license: "—",
    text: "Saúdský dálkový dopravce má rozpis mezinárodních spojů, ale ve veřejně čitelné části se žádný spoj do Kuvajtu najít nepodařilo. Přehled mezinárodních linek SAPTCO/SAT uvádí jen Bahrajn, SAE, Katar a Omán. Na mapě proto není.",
  },
  {
    name: "Naqqal Sabeel – Kuvajt ↔ Rijád",
    url: "https://sabeelumrah.com/en/naqqal/kuwait-to-riyadh",
    state: "none",
    checked: "27. 12. 2026",
    license: "—",
    text: "Přijímá jen poptávky na místa; časy, cenu a nástupní místo sděluje až po žádosti. Nezveřejňuje jízdní řád, takže nejde o doložený pravidelný spoj a na mapě není.",
  },
  {
    name: "Irák (přechod Abdali – Safwan)",
    url: "https://visitbasra.com/transport/basra-kuwait-border-crossing-safwan-abdali/",
    state: "none",
    checked: "16. 12. 2026",
    license: "—",
    text: "Podle průvodce (stav 19. 7. 2026) k hranici jezdí jen sdílené taxi a minibusy bez jízdního řádu; pravidelný autobus ani vlak mezi Basrou a Kuvajtem doložen není.",
  },
  {
    name: "Mobility Database – katalog GTFS",
    url: "https://mobilitydatabase.org/",
    state: "none",
    checked: "16. 12. 2026",
    license: "—",
    text: "Světový katalog otevřených jízdních řádů a živých poloh (GTFS, GTFS-Realtime) neobsahuje žádný zdroj z Kuvajtu. Veřejné GPS polohy vozidel tedy nejsou k dispozici.",
  },
  {
    name: "Státní portál e.gov.kw",
    url: "https://e.gov.kw/",
    state: "none",
    checked: "12. 12. 2026",
    license: "—",
    text: "Automatické čtení portál odmítl (HTTP 403). Žádná data o veřejné dopravě se z něj nepodařilo ověřit.",
  },
  {
    name: "OpenStreetMap – hranice a mapa",
    url: "https://www.openstreetmap.org/relation/305099",
    state: "ok",
    checked: "12. 12. 2026",
    license: "ODbL 1.0 © přispěvatelé OpenStreetMap",
    text: "Státní hranice Kuvajtu (relace 305099, včetně pobřežních vod a ostrova Failaka) slouží pro filtr území. Mapový podklad jsou dlaždice OSM. Z OSM je i trasa trajektu Ras Al Ard – Failaka (cesta 635674739, staženo 27. 12. 2026), po které se odhaduje poloha lodi.",
  },
];

export const MISSING_COVERAGE = [
  "Jízdní řády a časy odjezdů všech autobusových linek (žádný dopravce je nezveřejňuje).",
  "Intervaly a doby jízdy autobusů – k 27. 12. 2026 je nezveřejňuje CityBus, KPTC, KGL ani letiště. Bez nich aplikace neukazuje ani ilustrační model intervalového provozu. Doložena je jen provozní doba linek KPTC 13, 99 a 501 (04:30–23:45).",
  "Letištní linka CityBus X1 – dopravce nezveřejňuje provozní dobu ani interval.",
  "Skutečné polohy (GPS) vozidel a zpoždění – žádný veřejný zdroj.",
  "KPTC – čísla linek jen ze starší mapy sítě (5/2023); aktuální seznam ani časy dopravce nezveřejňuje.",
  "KGL (Mowasalat) – nezveřejňuje seznam linek, žádná mu není přiřazena.",
  "Veřejné minibusy – žádný zdroj s linkami se nepodařilo doložit.",
  "Noční linky – nejsou doloženy žádným zdrojem.",
  "Mezinárodní autobusy (denní i noční, oba směry) – žádný pravidelný spoj přes kuvajtskou hranici s veřejným jízdním řádem není doložen; ověřeno 16. 12. 2026 u KPTC, SAT/SAPTCO, TGA, Naqqal Sabeel a pro Irák.",
  "Mezinárodní vlaky – Kuvajt nemá žádnou železnici v provozu, přes hranice nejezdí žádný osobní vlak.",
  "Dálkové vnitrostátní autobusy – nedoloženy.",
  "Trajekt na Failaku – dopravce k 27. 12. 2026 zveřejnil plavby jen do 31. 12. 2026; leden 2027 chybí a aplikace ho nedopočítává, objeví se až s kalendářem dopravce. Skutečná poloha lodi není zveřejněna, tečka je jen odhad podle jízdního řádu.",
  "Lodní spojení Umm Qasr (Irák) – Kuwait City je v OpenStreetMap jen jako čára bez dopravce a jízdního řádu; provoz není doložen, na mapě není.",
  "Rezervační přehledy – žádný dopravce v Kuvajtu nezveřejňuje volně čitelné časy spojů v rezervačním systému; rozpis SAT (27. 12. 2026) žádný spoj do Kuvajtu neobsahuje.",
  "Druhý lodní dopravce na Failaku (Ikarus Marine) – podle cestovních průvodců z roku 2026 jízdní řád nezveřejňuje.",
  "Spací autobusy – nedoloženy.",
  "Vlaky, metro a tramvaje – v Kuvajtu nejsou v provozu (metro a železnice jsou jen plánované), nezobrazují se.",
  "Importovaný jízdní řád bez tvaru trasy – tečka se mezi zastávkami neposouvá, čeká na poslední zastávce.",
];
