import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { fmtAge } from "@/lib/format";
import { tripStateAt } from "@/lib/geo";
import { gpsFreshness } from "@/lib/radar-rules";
import { MODE_LABEL, type Mode, type StopDto, type VehiclesPayload } from "@/lib/radar-types";

const TILE_LAT = 0.02;
const TILE_LON = 0.04;
const STOPS_MIN_ZOOM = 15;

interface Props {
  data: VehiclesPayload | undefined;
  /** server clock minus device clock, ms */
  clockOffset: number;
  selectedId: string | null;
  onSelectVehicle: (id: string) => void;
  onSelectStop: (stop: StopDto) => void;
  onBackground: () => void;
  loadStops: (tx: number, ty: number) => Promise<StopDto[]>;
  onStopsError: (error: string | null) => void;
}

interface Dot {
  marker: L.Marker;
  key: string;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export default function RadarMap(props: Props) {
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const dotsRef = useRef(new Map<string, Dot>());
  const stopsRef = useRef(new Map<string, L.Marker>());
  const propsRef = useRef(props);
  propsRef.current = props;
  const drawRef = useRef<() => void>(() => {});

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const map = L.map(el, {
      center: [54.372, 18.628],
      zoom: 13,
      minZoom: 10,
      maxZoom: 18,
      zoomControl: false,
      maxBounds: [
        [53.9, 17.6],
        [54.95, 19.6],
      ],
      maxBoundsViscosity: 0.8,
    });
    mapRef.current = map;
    map.attributionControl.setPrefix(false);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> · data ZTM Gdańsk (CC BY), Transitous',
    }).addTo(map);

    const dots = dotsRef.current;
    const stops = stopsRef.current;

    const setZoomClass = () => {
      const z = map.getZoom();
      el.dataset["zoom"] = String(z);
      el.classList.toggle("z-far", z < 12);
      el.classList.toggle("z-mid", z >= 12 && z < 14);
    };

    const draw = () => {
      const p = propsRef.current;
      const data = p.data;
      const seen = new Set<string>();
      const place = (
        id: string,
        lat: number,
        lon: number,
        mode: Mode,
        line: string,
        gps: boolean,
        label: string,
        stale = false,
      ) => {
        seen.add(id);
        const key = `${mode}|${line}|${gps ? 1 : 0}|${stale ? 1 : 0}`;
        let dot = dots.get(id);
        if (dot && dot.key !== key) {
          dot.marker.remove();
          dots.delete(id);
          dot = undefined;
        }
        if (!dot) {
          const marker = L.marker([lat, lon], {
            icon: L.divIcon({
              className: "veh-icon",
              iconSize: [40, 40],
              iconAnchor: [20, 20],
              html: `<span class="veh" data-mode="${mode}" data-src="${gps ? "gps" : "plan"}"${stale ? ' data-stale="1"' : ""}>${esc(line)}</span>`,
            }),
            keyboard: true,
            bubblingMouseEvents: false,
            zIndexOffset: gps ? 500 : 300,
          });
          marker.on("click", () => propsRef.current.onSelectVehicle(id));
          marker.addTo(map);
          const node = marker.getElement();
          if (node) {
            node.setAttribute("role", "button");
            node.setAttribute("aria-label", label);
            node.setAttribute("data-testid", "vehicle");
            node.setAttribute("data-vehicle-id", id);
            node.setAttribute("data-src", gps ? "gps" : "plan");
            if (stale) node.setAttribute("data-stale", "1");
          }
          dot = { marker, key };
          dots.set(id, dot);
        } else {
          dot.marker.setLatLng([lat, lon]);
        }
        dot.marker.getElement()?.classList.toggle("is-selected", p.selectedId === id);
      };

      if (data) {
        const now = Date.now() + p.clockOffset;
        for (const v of data.gps) {
          // An old fix must never look current: grey it out, then drop it.
          const fresh = gpsFreshness(now - v.ts);
          if (fresh === "gone") continue;
          const what = `${MODE_LABEL[v.mode]} ${v.line}, směr ${v.headsign}`;
          place(
            v.id, v.lat, v.lon, v.mode, v.line, true,
            fresh === "stale" ? `${what}, poslední známá poloha GPS, stará ${fmtAge(now - v.ts)}` : `${what}, poloha GPS`,
            fresh === "stale",
          );
        }
        for (const t of data.trips) {
          const s = tripStateAt(t, now);
          if (!s) continue;
          place(t.tripId, s.pos[0], s.pos[1], t.mode, t.line, false, `${MODE_LABEL[t.mode]} ${t.name}, poloha vypočtená z jízdního řádu`);
        }
      }
      for (const [id, dot] of dots) {
        if (!seen.has(id)) {
          dot.marker.remove();
          dots.delete(id);
        }
      }
    };
    drawRef.current = draw;

    let stopsRun = 0;
    const refreshStops = () => {
      const run = ++stopsRun;
      if (map.getZoom() < STOPS_MIN_ZOOM) {
        for (const m of stops.values()) m.remove();
        stops.clear();
        return;
      }
      const b = map.getBounds();
      const tiles: [number, number][] = [];
      for (let tx = Math.floor(b.getWest() / TILE_LON); tx <= Math.floor(b.getEast() / TILE_LON); tx++) {
        for (let ty = Math.floor(b.getSouth() / TILE_LAT); ty <= Math.floor(b.getNorth() / TILE_LAT); ty++) {
          tiles.push([tx, ty]);
        }
      }
      if (tiles.length > 12) return;
      void Promise.allSettled(tiles.map(([tx, ty]) => propsRef.current.loadStops(tx, ty))).then((results) => {
        if (run !== stopsRun) return;
        const wanted = new Map<string, StopDto>();
        let error: string | null = null;
        for (const r of results) {
          if (r.status === "fulfilled") for (const s of r.value) wanted.set(s.id, s);
          else error = r.reason instanceof Error ? r.reason.message : "Zastávky se nepodařilo načíst";
        }
        propsRef.current.onStopsError(error);
        for (const [id, m] of stops) {
          if (!wanted.has(id)) {
            m.remove();
            stops.delete(id);
          }
        }
        for (const [id, s] of wanted) {
          if (stops.has(id)) continue;
          const rail = s.modes.some((m) => m === "suburban" || m === "regional" || m === "longdistance");
          const marker = L.marker([s.lat, s.lon], {
            icon: L.divIcon({
              className: "stop-icon",
              iconSize: [30, 30],
              iconAnchor: [15, 15],
              html: `<span class="stop${rail ? " stop-rail" : ""}"></span>`,
            }),
            keyboard: true,
            bubblingMouseEvents: false,
            zIndexOffset: -1000,
          });
          marker.on("click", () => propsRef.current.onSelectStop(s));
          marker.addTo(map);
          const node = marker.getElement();
          if (node) {
            node.setAttribute("role", "button");
            node.setAttribute("aria-label", `Zastávka ${s.name}`);
            node.setAttribute("data-testid", "stop");
          }
          stops.set(id, marker);
        }
      });
    };

    // Smooth gliding between positions; switched off while Leaflet re-projects on zoom.
    let animTimer: ReturnType<typeof setTimeout> | undefined;
    const animOff = () => {
      clearTimeout(animTimer);
      el.classList.remove("radar-anim");
    };
    const animOn = () => {
      clearTimeout(animTimer);
      animTimer = setTimeout(() => el.classList.add("radar-anim"), 80);
    };
    map.on("zoomstart", animOff);
    map.on("zoomend", () => {
      setZoomClass();
      animOn();
    });
    map.on("moveend", refreshStops);
    map.on("click", () => propsRef.current.onBackground());

    setZoomClass();
    animOn();
    draw();
    const tick = setInterval(draw, 1000);

    return () => {
      clearInterval(tick);
      clearTimeout(animTimer);
      map.remove();
      mapRef.current = null;
      dots.clear();
      stops.clear();
    };
  }, []);

  useEffect(() => {
    drawRef.current();
  }, [props.data, props.selectedId]);

  return <div ref={elRef} className="radar-map absolute inset-0" aria-label="Mapa dopravy" />;
}
