// Dopravní radar Rusko: pure logic + hand-transcribed timetables.
// Transitous has no feeds for Russia (checked 2026-12-11), so every service below is transcribed from an
// operator's or bus station's official public timetable page (URL per service). Nothing is inferred:
// only published days, validity, stops and times. Positions are straight-line estimates between listed stops.

export type Region = "KGD" | "NW" | "C" | "S" | "VOL" | "URAL" | "SIB" | "FE" | "SAKH" | "N";
export const REGIONS: Region[] = ["KGD", "NW", "C", "S", "VOL", "URAL", "SIB", "FE", "SAKH", "N"];
export const REG_LABEL: Record<Region, string> = {
  KGD: "Kaliningrad", NW: "Severozápad", C: "Střed", S: "Jih a Kavkaz", VOL: "Povolží", URAL: "Ural",
  SIB: "Sibiř", FE: "Dálný východ", SAKH: "Sachalin", N: "Sever",
};

/** q: "stop" = station / forecourt node in OpenStreetMap, "place" = centroid of the town (station not geocoded). reg null = outside Russia. */
export interface Station { name: string; lat: number; lon: number; tz: string; reg: Region | null; q: "stop" | "place" }
const KG = "Europe/Kaliningrad", MSK = "Europe/Moscow", SAM = "Europe/Samara", YEK = "Asia/Yekaterinburg", KRA = "Asia/Krasnoyarsk", YAK = "Asia/Yakutsk";
const st = (name: string, lat: number, lon: number, tz: string, reg: Region | null, q: "stop" | "place" = "stop"): Station => ({ name, lat, lon, tz, reg, q });
export const STATIONS: Record<string, Station> = {
  msk: st("Moskva (Leningradský vokzal)", 55.77883, 37.65372, MSK, "C"),
  spb: st("Sankt-Petěrburg (Moskovský vokzal)", 59.92742, 30.36376, MSK, "NW"),
  kgd_s: st("Kaliningrad-Južnyj", 54.69312, 20.49833, KG, "KGD"), kgd_n: st("Kaliningrad-Severnyj", 54.72172, 20.50058, KG, "KGD"),
  kutuz: st("Kutuzovo-Novoje", 54.74628, 20.53197, KG, "KGD"), zel: st("Zelenogradsk-Novyj", 54.95841, 20.47268, KG, "KGD"),
  pion: st("Pionerskij Kurort", 54.94883, 20.22552, KG, "KGD"), svet1: st("Svetlogorsk-1", 54.93329, 20.16028, KG, "KGD"), svet2: st("Svetlogorsk-2", 54.94413, 20.14705, KG, "KGD"),
  kgd_av: st("Kaliningrad, autobusové nádraží", 54.69338, 20.50209, KG, "KGD"), sov: st("Sovětsk", 55.08097, 21.88827, KG, "KGD", "place"),
  gus: st("Gusev, autobusová stanice", 54.58566, 22.19863, KG, "KGD"), waw: st("Varšava, Dworzec Zachodni", 52.21841, 20.96402, "Europe/Warsaw", null),
  sam: st("Samara", 53.19563, 50.10149, SAM, "VOL", "place"), bezym: st("Bezymjanka", 53.21284, 50.24844, SAM, "VOL"), srvolzh: st("Sredněvolžskaja", 53.23356, 50.28827, SAM, "VOL"),
  novosem: st("Novosemejkino", 53.36994, 50.35365, SAM, "VOL", "place"), tsarev: st("Carevščina", 53.41994, 50.19604, SAM, "VOL"), kurum: st("Kurumoč", 53.48918, 50.04059, SAM, "VOL", "place"),
  kinel: st("Kiněl", 53.21974, 50.63323, SAM, "VOL", "place"), novootr: st("Novootradnaja", 53.3592, 51.34725, SAM, "VOL"), pokhv: st("Pochvistněvo", 53.6533, 52.12314, SAM, "VOL", "place"),
  bugur: st("Buguruslan", 53.65278, 52.43405, YEK, "URAL", "place"), abdul: st("Abdulino", 53.69099, 53.6475, YEK, "URAL", "place"), priyut: st("Prijutovo", 53.89393, 53.93133, YEK, "URAL", "place"),
  aksak: st("Aksakovo", 54.0209, 54.14919, YEK, "URAL", "place"), raevka: st("Rajevka", 54.06869, 54.94163, YEK, "URAL", "place"), ufa: st("Ufa", 54.72614, 55.9475, YEK, "URAL", "place"),
  nn: st("Nižnij Novgorod-Moskovskij", 56.32138, 43.9434, MSK, "VOL"), dzer: st("Dzeržinsk", 56.23822, 43.46174, MSK, "VOL", "place"),
  ilyino: st("Iljino", 56.23111, 42.9082, MSK, "VOL", "place"), gorokh: st("Gorochovec", 56.20657, 42.67903, MSK, "C", "place"),
  krs: st("Krasnojarsk", 56.00592, 92.82904, KRA, "SIB"), enis: st("Jenisej", 55.97994, 92.84172, KRA, "SIB"), divn: st("Divnogorsk", 55.95964, 92.37542, KRA, "SIB", "place"),
  uyar: st("Ujar", 55.80999, 94.32777, KRA, "SIB", "place"), zaoz: st("Zaozjornaja", 55.95607, 94.7079, KRA, "SIB"), kansk: st("Kansk-Jenisejskij", 56.19851, 95.70405, KRA, "SIB"), ilan: st("Ilanskaja", 56.23936, 96.07082, KRA, "SIB"),
  nb: st("Nižnij Besťach", 61.86767, 129.95728, YAK, "FE"), tommot: st("Tommot", 58.96172, 126.2795, YAK, "FE", "place"), aldan: st("Aldan", 58.61558, 125.39608, YAK, "FE", "place"),
  ner: st("Něrjungri-Passažirskaja", 56.65005, 124.75793, YAK, "FE"), berk: st("Berkakit", 56.57642, 124.77315, YAK, "FE", "place"), tynda: st("Tynda", 55.14042, 124.73779, YAK, "FE"),
  skov: st("Skovorodino", 53.97994, 123.94235, YAK, "FE", "place"), magd: st("Magdagači", 53.45091, 125.80354, YAK, "FE", "place"), shim: st("Šimanovskaja", 52.00348, 127.68363, YAK, "FE"),
  svob: st("Svobodnyj", 51.37735, 128.13475, YAK, "FE", "place"), belog: st("Bělogorsk", 50.87964, 128.48127, YAK, "FE", "place"), blag: st("Blagověščensk", 50.2873, 127.54107, YAK, "FE"),
};

/** [station key, arrival, departure] in the station's own local time ("H:MM" or "H:MM:SS"); "" = not published. One time = arr and dep. */
export type T = [string, string, string?];
type Parity = "o" | "e"; // odd / even calendar day of departure
export interface Service {
  id: string; no: string; name: string; kind: "train" | "bus"; suburban?: true; express?: true; sleeper?: true; intl?: true;
  operator: string; source: string; sourceLabel: string;
  weekdays?: number[]; // 0 = Sunday, in the zone of the first stop; omitted = daily as published
  parity?: Parity[]; // per month Jan..Dec, as published
  from: string; to: string; // inclusive departure dates (first stop's zone)
  calendar: string; // Czech wording of the published calendar + validity
  time: "local" | "unstated"; // what the source says about its clock
  note?: string; stops: T[];
}

// Sources without a stated end date were read on 2026-12-11; show them only near that date.
const READ_FROM = "2026-11-27", READ_TO = "2027-01-10";
const GE = "https://grandtrain.ru/trains/ge/", YAKU = "https://rw-y.ru/passengers/schedule/traffic/", KPPK = "https://kppk39.ru/raspisanie/kaliningrad-zelenogradsk-svetlogorsk/";
const SAMP = "https://samppk.ru/passengers/plakatnoe-raspisanie/", VVPPK = "https://vvppk.ru/passazhiram/skachat-raspisanie/", KRAS = "https://kraspg.ru/passenger/new_raspisanie";
const AVL = "https://avl39.ru/routes/reg/kaliningrad/", AVL_PL = "https://avl39.ru/routes/int/polsha/";
const yak = (id: string, no: string, name: string, parity: Parity[], stops: T[]): Service => ({
  id, no, name, kind: "train", sleeper: true, operator: "Železnyje dorogi Jakutii (AK ŽDJa)", source: YAKU, sourceLabel: "rw-y.ru – grafikon, dny jízdy a tarify 2026",
  parity, from: "2026-01-01", to: "2026-12-31", calendar: "liché/sudé dny odjezdu dle měsíce, jízdní řád na rok 2026", time: "unstated",
  note: "Lůžka: dopravce uvádí tarify plackart a kupé. Zobrazeny jen vybrané stanice; trasa mezi nimi je přímka.", stops,
});
const NB_TYNDA: T[] = [["nb", "", "17:00"], ["tommot", "3:06", "3:11"], ["aldan", "4:50", "5:20"], ["ner", "10:55", "11:35"], ["berk", "11:49", "11:52"]];
const TYNDA_NB: T[] = [["berk", "15:54", "15:57"], ["ner", "16:10", "16:50"], ["aldan", "22:28", "22:48"], ["tommot", "0:29", "0:34"], ["nb", "10:20", ""]];
const kppk = (id: string, no: string, name: string, stops: T[]): Service => ({
  id, no, name, kind: "train", suburban: true, operator: "Kaliningradskaja PPK (KPPK)", source: KPPK, sourceLabel: "kppk39.ru – řád od 1. 10. 2026",
  from: "2026-10-01", to: READ_TO, calendar: "denně, řád platný od 1. 10. 2026 (konec platnosti neuveden)", time: "unstated",
  note: "Zobrazeny jen hlavní stanice; mimořádné změny (výluky, svátky) nejsou zahrnuty.", stops,
});
const kgdBus = (id: string, no: string, name: string, stops: T[]): Service => ({
  id, no, name, kind: "bus", operator: "řád AO Avtovokzal Kaliningrad", source: AVL, sourceLabel: "avl39.ru – řád autobusového nádraží Kaliningrad",
  from: READ_FROM, to: READ_TO, calendar: "bez omezení dnů v řádu; platnost neuvedena (čteno 11. 12. 2026)", time: "unstated",
  note: "Zdroj uvádí jen odjezd a příjezd do cílové stanice, bez mezizastávek.", stops,
});

export const SERVICES: Service[] = [
  { id: "ge-054", no: "054A", name: "Grand Express", kind: "train", sleeper: true, operator: "Grand Servis Express", source: GE, sourceLabel: "grandtrain.ru – vlak 53/54",
    from: READ_FROM, to: READ_TO, calendar: "denně („odjíždíme každý den“); platnost neuvedena (čteno 11. 12. 2026)", time: "unstated",
    note: "Lůžka: dopravce popisuje kupé, SV a lux s lůžky. Zdroj uvádí jen výchozí a cílovou stanici.", stops: [["msk", "", "23:00"], ["spb", "8:00", ""]] },
  { id: "ge-053", no: "053A", name: "Grand Express", kind: "train", sleeper: true, operator: "Grand Servis Express", source: GE, sourceLabel: "grandtrain.ru – vlak 53/54",
    from: READ_FROM, to: READ_TO, calendar: "denně („odjíždíme každý den“); platnost neuvedena (čteno 11. 12. 2026)", time: "unstated",
    note: "Lůžka: dopravce popisuje kupé, SV a lux s lůžky. Zdroj uvádí jen výchozí a cílovou stanici.", stops: [["spb", "", "23:00"], ["msk", "8:00", ""]] },

  yak("yak-327", "327", "Nižnij Besťach – Tynda", ["e", "o", "o", "e", "e", "o", "o", "e", "o", "o", "e", "e"], [...NB_TYNDA, ["tynda", "16:06", ""]]),
  yak("yak-328", "328", "Tynda – Nižnij Besťach", ["o", "e", "e", "o", "o", "e", "o", "o", "e", "e", "o", "e"], [["tynda", "", "10:56"], ...TYNDA_NB]),
  yak("yak-317", "317", "Nižnij Besťach – Blagověščensk", ["o", "e", "e", "o", "o", "e", "e", "o", "e", "e", "o", "o"], [...NB_TYNDA, ["tynda", "16:06", "17:16"],
    ["skov", "22:10", "22:40"], ["magd", "1:49", "2:04"], ["shim", "5:12", "5:14"], ["svob", "6:32", "6:34"], ["belog", "7:24", "7:54"], ["blag", "10:01", ""]]),
  yak("yak-318", "318", "Blagověščensk – Nižnij Besťach", ["o", "e", "e", "o", "o", "e", "e", "o", "e", "e", "o", "o"], [["blag", "", "16:30"], ["belog", "18:30", "19:00"],
    ["svob", "19:48", "19:50"], ["shim", "21:15", "21:17"], ["magd", "0:37", "0:52"], ["skov", "4:16", "5:11"], ["tynda", "10:07", "10:56"], ...TYNDA_NB]),

  kppk("kppk-6803", "6803/6951", "Kaliningrad – Zelenogradsk – Svetlogorsk", [["kgd_s", "", "8:00"], ["kgd_n", "8:09"], ["kutuz", "8:15"], ["zel", "8:47", "9:00"], ["pion", "9:28"], ["svet1", "9:35"], ["svet2", "9:40", ""]]),
  kppk("kppk-7107", "7107", "Kaliningrad – Zelenogradsk", [["kgd_s", "", "11:12"], ["kgd_n", "11:21"], ["kutuz", "11:27"], ["zel", "11:44", ""]]),
  kppk("kppk-6952", "6952/6804", "Svetlogorsk – Zelenogradsk – Kaliningrad", [["svet2", "", "10:22"], ["svet1", "10:28"], ["pion", "10:35"], ["zel", "11:01", "11:15"], ["kutuz", "11:46"], ["kgd_n", "11:52"], ["kgd_s", "11:59", ""]]),

  { id: "sam-7006", no: "7006/7004/7002", name: "Samara – Ufa (rychlý „Vostočnyj Radius Povolžja“)", kind: "train", express: true, operator: "Samarskaja PPK", source: SAMP, sourceLabel: "samppk.ru – plakátový řád Samara–Ufa od 25. 10. 2026",
    weekdays: [5, 6, 0], from: "2026-10-25", to: READ_TO, calendar: "pátek, sobota, neděle; od 25. 10. 2026 (konec platnosti neuveden)", time: "local",
    note: "Zdroj výslovně uvádí místní čas: Samarská obl. MSK+1, Orenburská obl. a Baškortostán MSK+2. Vynechána stanice Ďoma (bez spolehlivé souřadnice).",
    stops: [["sam", "", "17:30"], ["kinel", "18:05", "18:06"], ["novootr", "18:39", "18:40"], ["pokhv", "19:21", "19:22"], ["bugur", "20:36", "20:37"], ["abdul", "21:47", "21:48"],
      ["priyut", "22:15", "22:16"], ["aksak", "22:31", "22:32"], ["raevka", "23:27", "23:28"], ["ufa", "0:58", ""]] },
  { id: "sam-7001", no: "7001/7003/7005", name: "Ufa – Samara (rychlý „Vostočnyj Radius Povolžja“)", kind: "train", express: true, operator: "Samarskaja PPK", source: SAMP, sourceLabel: "samppk.ru – plakátový řád Samara–Ufa od 25. 10. 2026",
    weekdays: [6, 0], from: "2026-10-25", to: READ_TO, calendar: "sobota, neděle; od 25. 10. 2026 (konec platnosti neuveden)", time: "local",
    note: "Zdroj výslovně uvádí místní čas: Baškortostán a Orenburská obl. MSK+2, Samarská obl. MSK+1. Vynechána stanice Ďoma (bez spolehlivé souřadnice).",
    stops: [["ufa", "", "6:50"], ["raevka", "8:20", "8:21"], ["aksak", "9:22", "9:23"], ["priyut", "9:36", "9:37"], ["abdul", "10:04", "10:05"], ["bugur", "11:13", "11:14"],
      ["pokhv", "10:29", "10:30"], ["novootr", "11:09", "11:10"], ["kinel", "11:44", "11:45"], ["sam", "12:18", ""]] },
  { id: "sam-6332", no: "6332/6331", name: "Samara – Kurumoč", kind: "train", suburban: true, operator: "Samarskaja PPK", source: SAMP, sourceLabel: "samppk.ru – plakátový řád Samara–Žigulevskoje More od 1. 11. 2026",
    from: "2026-11-01", to: READ_TO, calendar: "denně; od 1. 11. 2026 (konec platnosti neuveden)", time: "local", note: "Zdroj výslovně uvádí místní čas. Zobrazeny jen vybrané stanice.",
    stops: [["sam", "", "6:57"], ["bezym", "7:17:30", "7:18"], ["srvolzh", "7:30", "7:31"], ["novosem", "7:54:30", "7:55"], ["tsarev", "8:15", "8:16"], ["kurum", "8:29", ""]] },

  { id: "vv-6301", no: "6301", name: "Nižnij Novgorod – Gorochovec", kind: "train", suburban: true, operator: "Volgo-Vjatskaja PPK", source: VVPPK, sourceLabel: "vvppk.ru – řád N. Novgorod, prosinec 2026",
    from: "2026-12-01", to: "2026-12-31", calendar: "denně; řád na prosinec 2026", time: "unstated", note: "Zobrazeny jen vybrané stanice.",
    stops: [["nn", "", "4:34"], ["dzer", "5:27", "5:29"], ["ilyino", "6:06", "6:07"], ["gorokh", "6:24", ""]] },

  { id: "kr-6476", no: "6476/6475", name: "Krasnojarsk – Jenisej – Divnogorsk", kind: "train", suburban: true, operator: "Krasprigorod", source: KRAS, sourceLabel: "kraspg.ru – řád na období 2026, změna od 30. 11. 2026",
    from: "2026-11-30", to: "2026-12-31", calendar: "denně; od 30. 11. 2026, období 2026 (bez výluk a svátků)", time: "unstated", note: "Zobrazeny jen vybrané stanice.",
    stops: [["krs", "", "11:40"], ["enis", "11:50", "11:58"], ["divn", "12:42", ""]] },
  { id: "kr-6508", no: "6508", name: "Ujar – Ilanskaja (úsek Transsibiřské magistrály)", kind: "train", suburban: true, operator: "Krasprigorod", source: KRAS, sourceLabel: "kraspg.ru – řád na období 2026, úsek Ujar–Ilanskaja od 1. 11. 2026",
    weekdays: [1, 2, 3, 4, 5, 6], from: "2026-11-01", to: "2026-12-31", calendar: "denně kromě neděle; od 1. 11. 2026, období 2026 (bez výluk a svátků)", time: "unstated", note: "Zobrazeny jen vybrané stanice.",
    stops: [["uyar", "", "6:31"], ["zaoz", "7:13"], ["kansk", "8:53"], ["ilan", "9:44", ""]] },

  kgdBus("bus-601-a", "601э", "Kaliningrad – Sovětsk", [["kgd_av", "", "6:30"], ["sov", "8:15", ""]]),
  kgdBus("bus-601-b", "601э", "Sovětsk – Kaliningrad", [["sov", "", "6:15"], ["kgd_av", "8:00", ""]]),
  kgdBus("bus-580-a", "580", "Kaliningrad – Gusev", [["kgd_av", "", "7:10"], ["gus", "9:50", ""]]),
  kgdBus("bus-580-b", "580", "Gusev – Kaliningrad", [["gus", "", "8:45"], ["kgd_av", "11:23", ""]]),
  { id: "bus-247-a", no: "247", name: "Kaliningrad – Varšava", kind: "bus", intl: true, operator: "řád AO Avtovokzal Kaliningrad", source: AVL_PL, sourceLabel: "avl39.ru – mezinárodní linky, Polsko",
    weekdays: [0], from: "2026-12-06", to: READ_TO, calendar: "neděle; spoj jede od 6. 12. 2026 (konec platnosti neuveden)", time: "unstated",
    note: "Zdroj neuvádí časové pásmo – zobrazeno jako místní čas zastávky, možná odchylka ±1 h. Příjezd je dle zdroje orientační (hraniční kontrola).", stops: [["kgd_av", "", "15:50"], ["waw", "23:00", ""]] },
  { id: "bus-247-b", no: "247", name: "Varšava – Kaliningrad", kind: "bus", intl: true, operator: "řád AO Avtovokzal Kaliningrad", source: AVL_PL, sourceLabel: "avl39.ru – mezinárodní linky, Polsko",
    weekdays: [1], from: "2026-12-06", to: READ_TO, calendar: "pondělí; spoj jede od 6. 12. 2026 (konec platnosti neuveden)", time: "unstated",
    note: "Zdroj neuvádí časové pásmo – zobrazeno jako místní čas zastávky, možná odchylka ±1 h. Příjezd je dle zdroje orientační (hraniční kontrola).", stops: [["waw", "", "12:00"], ["kgd_av", "19:20", ""]] },
];

// ---------- time ----------
// Intl formatters are costly to build and the radar re-evaluates every few seconds, so keep one per zone and purpose.
const fmts = new Map<string, Intl.DateTimeFormat>();
function dtf(key: string, locale: string, opts: Intl.DateTimeFormatOptions) {
  let f = fmts.get(key); if (!f) { f = new Intl.DateTimeFormat(locale, opts); fmts.set(key, f); } return f;
}
/** Wall-clock "YYYY-MM-DDTHH:mm[:ss]" in zone `tz` -> epoch ms. */
export function zonedToEpoch(local: string, tz: string): number {
  const guess = Date.parse((local.length === 16 ? local + ":00" : local) + "Z");
  const offsetAt = (ms: number) => {
    const p = Object.fromEntries(dtf("full" + tz, "en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(+p["year"]!, +p["month"]! - 1, +p["day"]!, +p["hour"]!, +p["minute"]!, +p["second"]!) - ms;
  };
  let ms = guess - offsetAt(guess); ms = guess - offsetAt(ms); return ms;
}
export const ymdIn = (ms: number, tz: string) => dtf("ymd" + tz, "en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
export const ymdAdd = (ymd: string, n: number) => new Date(Date.parse(ymd + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const pad = (t: string) => { const [h = "0", m = "00", s = "00"] = t.split(":"); return `${h.padStart(2, "0")}:${m}:${s}`; };
export const hourIn = (ms: number, tz: string) => +dtf("h" + tz, "en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(new Date(ms));
export function fmtTime(ms: number, tz: string, withDate = true) {
  return dtf("cs" + withDate + tz, "cs-CZ", { timeZone: tz, hour: "2-digit", minute: "2-digit", ...(withDate ? { day: "numeric", month: "numeric" } : {}) }).format(new Date(ms));
}
/** "UTC+9" style label; Russian zones have no DST, so this is stable. */
export function utcLabel(ms: number, tz: string) {
  const p = dtf("off" + tz, "en-US", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(new Date(ms)).find((x) => x.type === "timeZoneName")?.value ?? "";
  return p.replace("GMT", "UTC") || "UTC";
}

// ---------- calendar + runs ----------
export function runsOn(s: Service, ymd: string): boolean {
  if (ymd < s.from || ymd > s.to) return false;
  const d = new Date(ymd + "T00:00:00Z");
  if (s.weekdays && !s.weekdays.includes(d.getUTCDay())) return false;
  if (s.parity) { const want = s.parity[d.getUTCMonth()]; if ((d.getUTCDate() % 2 === 1 ? "o" : "e") !== want) return false; }
  return true;
}
export interface RStop { key: string; st: Station; arrMs: number | null; depMs: number | null }
export interface Run { service: Service; date: string; stops: RStop[]; startMs: number; endMs: number; night: boolean }
/** Day offsets come from comparing instants in UTC, so a zone change (e.g. 11:14 MSK+2 -> 10:29 MSK+1) is not mistaken for midnight. */
const runs = new Map<string, Run>();
export function buildRun(s: Service, date: string): Run {
  const hit = runs.get(s.id + date); if (hit) return hit;
  let day = 0, prev = -Infinity;
  const at = (t: string, tz: string) => { let ms = zonedToEpoch(`${ymdAdd(date, day)}T${pad(t)}`, tz); while (ms < prev) { day++; ms = zonedToEpoch(`${ymdAdd(date, day)}T${pad(t)}`, tz); } prev = ms; return ms; };
  const stops = s.stops.map(([key, a, d]): RStop => {
    const stn = STATIONS[key]!;
    const arrMs = a ? at(a, stn.tz) : null;
    const depMs = d === undefined ? arrMs : d ? at(d, stn.tz) : null;
    return { key, st: stn, arrMs, depMs };
  });
  const startMs = stops[0]!.depMs!, endMs = stops[stops.length - 1]!.arrMs!;
  let nightMin = 0; const tz = stops[0]!.st.tz;
  for (let t = startMs; t < endMs; t += 10 * 60000) if (hourIn(t, tz) < 5) nightMin += 10;
  const run: Run = { service: s, date, stops, startMs, endMs, night: nightMin >= 120 }; // night = at least 2 h between 00:00 and 05:00 by timetable
  runs.set(s.id + date, run); return run;
}
export function runsAround(s: Service, now: number): Run[] {
  const tz = STATIONS[s.stops[0]![0]]!.tz, today = ymdIn(now, tz), out: Run[] = [];
  for (let k = -4; k <= 1; k++) { const d = ymdAdd(today, k); if (!runsOn(s, d)) continue; const r = buildRun(s, d); if (r.startMs <= now && now <= r.endMs) out.push(r); }
  return out;
}

export function haversine(a: [number, number], b: [number, number]) {
  const R = 6371e3, r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface Vehicle {
  id: string; run: Run; service: Service; pos: [number, number]; region: Region; abroad: boolean;
  prev: RStop; next: RStop | null; atStop: boolean; minKmh: number | null; nightNow: boolean;
}
export function vehiclesAt(now: number): Vehicle[] {
  const out: Vehicle[] = [];
  for (const s of SERVICES) for (const run of runsAround(s, now)) {
    const home = run.stops.find((x) => x.st.reg)!.st.reg!;
    for (let i = 0; i < run.stops.length; i++) {
      const a = run.stops[i]!, b = run.stops[i + 1] ?? null;
      const base = { id: `${s.id}@${run.date}`, run, service: s, prev: a };
      if ((a.arrMs !== null && a.depMs !== null && now >= a.arrMs && now <= a.depMs) || !b) {
        out.push({ ...base, pos: [a.st.lat, a.st.lon], region: a.st.reg ?? home, abroad: !a.st.reg, next: b, atStop: true, minKmh: null, nightNow: nightHour(now, a.st.tz) }); break;
      }
      const t0 = a.depMs!, t1 = b.arrMs!;
      if (now >= t0 && now <= t1) {
        const f = t1 > t0 ? (now - t0) / (t1 - t0) : 0, hrs = (t1 - t0) / 3.6e6;
        const km = haversine([a.st.lat, a.st.lon], [b.st.lat, b.st.lon]) / 1000;
        out.push({ ...base, pos: [a.st.lat + (b.st.lat - a.st.lat) * f, a.st.lon + (b.st.lon - a.st.lon) * f], region: a.st.reg ?? b.st.reg ?? home,
          abroad: (!a.st.reg && f < 0.5) || (!b.st.reg && f >= 0.5), next: b, atStop: false, minKmh: hrs > 0.05 ? Math.round(km / hrs) : null, nightNow: nightHour(now, a.st.tz) }); break;
      }
    }
  }
  return out;
}
const nightHour = (ms: number, tz: string) => { const h = hourIn(ms, tz); return h >= 22 || h < 5; };

// ---------- geographic scope ----------
// Rough outline of Ukraine in its internationally recognised borders (incl. Crimea, Donetsk, Luhansk, Zaporizhzhia, Kherson).
// Used as a guard: nothing inside it may ever be labelled or drawn as Russia.
const UA: [number, number][] = [[52.11, 31.78], [52.37, 33.2], [52.35, 33.82], [51.75, 34.25], [51.25, 34.3], [51.22, 35.12], [50.6, 35.45], [50.4, 35.62], [50.3, 35.75], [50.42, 36.2],
  [50.3, 36.6], [50.33, 36.95], [50.25, 37.5], [49.98, 38.0], [50.05, 38.3], [49.95, 38.7], [49.8, 39.2], [49.6, 40.1], [49.35, 40.14], [49.0, 39.75], [48.75, 39.8], [48.35, 39.93],
  [47.85, 39.75], [47.83, 38.85], [47.6, 38.5], [47.3, 38.25], [47.05, 38.22], [46.6, 37.4], [45.45, 36.62], [44.9, 36.55], [44.2, 35.0], [44.2, 33.0], [45.2, 29.6], [45.4, 28.2],
  [48.0, 22.0], [51.5, 23.6], [51.9, 25.5], [51.5, 27.6], [51.4, 30.5]];
export function inUkraine(lat: number, lon: number): boolean {
  let inside = false;
  for (let i = 0, j = UA.length - 1; i < UA.length; j = i++) {
    const [yi, xi] = UA[i]!, [yj, xj] = UA[j]!;
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
