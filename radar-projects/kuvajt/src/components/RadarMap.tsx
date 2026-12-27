import { useEffect, useRef } from "react";
import L from "leaflet";
import { KUWAIT_BOUNDS, kuwaitRings } from "@/lib/geo";

export interface MapLine {
  id: string;
  color: string;
  dashed: boolean;
  pts: [number, number][];
}
export interface MapPoint {
  id: string;
  lat: number;
  lon: number;
  color: string;
  /** true = position estimated from the timetable (dashed ring); false/absent = measured. */
  est?: boolean;
}
export interface MapFocus {
  pts: [number, number][];
  nonce: number;
}

interface Props {
  lines: MapLine[];
  stops: MapPoint[];
  vehicles: MapPoint[];
  selectedId: string | null;
  focus: MapFocus | null;
  onSelect: (id: string) => void;
}

const css = (c: string) =>
  c.startsWith("--") ? getComputedStyle(document.documentElement).getPropertyValue(c).trim() : c;

const stopRadius = (z: number) => (z < 11 ? 3.5 : z < 13 ? 5 : 7);

export default function RadarMap({ lines, stops, vehicles, selectedId, focus, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const renderer = useRef<L.Canvas | null>(null);
  const staticLayer = useRef<L.LayerGroup | null>(null);
  const vehicleLayer = useRef<L.LayerGroup | null>(null);
  const stopMarkers = useRef<L.CircleMarker[]>([]);
  const vehicleMarkers = useRef(new Map<string, L.CircleMarker>());
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    if (!el.current) return;
    // No tile fade: a loaded tile shows at once instead of waiting on animation frames, which phones throttle.
    const m = L.map(el.current, { zoomControl: false, minZoom: 4, maxZoom: 18, zoomSnap: 0.5, fadeAnimation: false });
    // One canvas for every layer: a large tap tolerance keeps taps reliable on iPhone.
    renderer.current = L.canvas({ tolerance: 12, padding: 0.4 });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "© OpenStreetMap contributors",
    }).addTo(m);
    L.polygon(kuwaitRings, {
      renderer: renderer.current,
      color: css("--boundary"),
      weight: 1.5,
      dashArray: "6 5",
      fill: false,
      interactive: false,
    }).addTo(m);
    staticLayer.current = L.layerGroup().addTo(m);
    vehicleLayer.current = L.layerGroup().addTo(m);
    m.fitBounds(KUWAIT_BOUNDS);
    m.on("zoomend", () => {
      const r = stopRadius(m.getZoom());
      stopMarkers.current.forEach((s) => s.setRadius(r));
    });
    m.attributionControl.setPrefix(false);
    map.current = m;
    // Dev-only handle so browser checks can find a dot on the canvas; not in the published build.
    if (import.meta.env.DEV) (window as unknown as { __radarMap?: L.Map }).__radarMap = m;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      m.remove();
      map.current = null;
      // Markers belong to the removed map; forget them so the next map draws its own.
      vehicleMarkers.current.clear();
      stopMarkers.current = [];
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    const layer = staticLayer.current;
    const r = renderer.current;
    if (!m || !layer || !r) return;
    layer.clearLayers();
    const anySelectedLine = lines.some((l) => l.id === selectedId);
    const ordered = [...lines].sort((a, b) => Number(a.id === selectedId) - Number(b.id === selectedId));
    for (const l of ordered) {
      const on = l.id === selectedId;
      L.polyline(l.pts, {
        renderer: r,
        color: css(l.color),
        weight: on ? 6 : 3,
        opacity: on ? 1 : anySelectedLine ? 0.25 : 0.7,
        ...(l.dashed ? { dashArray: "2 7" } : {}),
        bubblingMouseEvents: false,
      })
        .on("click", () => select.current(l.id))
        .addTo(layer);
    }
    const radius = stopRadius(m.getZoom());
    stopMarkers.current = stops.map((s) => {
      const on = s.id === selectedId;
      return L.circleMarker([s.lat, s.lon], {
        renderer: r,
        radius,
        color: css(on ? "--foreground" : s.color),
        weight: on ? 3 : 1.5,
        fillColor: css("--card"),
        fillOpacity: 1,
        bubblingMouseEvents: false,
      })
        .on("click", () => select.current(s.id))
        .addTo(layer);
    });
    vehicleMarkers.current.forEach((v) => v.bringToFront());
  }, [lines, stops, selectedId]);

  useEffect(() => {
    const layer = vehicleLayer.current;
    const r = renderer.current;
    if (!layer || !r) return;
    const seen = new Set<string>();
    for (const v of vehicles) {
      seen.add(v.id);
      const on = v.id === selectedId;
      let mk = vehicleMarkers.current.get(v.id);
      if (!mk) {
        mk = L.circleMarker([v.lat, v.lon], { renderer: r, bubblingMouseEvents: false })
          .on("click", () => select.current(v.id))
          .addTo(layer);
        vehicleMarkers.current.set(v.id, mk);
      } else mk.setLatLng([v.lat, v.lon]);
      mk.setStyle({
        radius: on ? 10 : 7,
        color: css(on || v.est ? "--foreground" : "--card"),
        weight: on ? 3 : 2,
        fillColor: css(v.color),
        fillOpacity: v.est ? 0.8 : 1,
        ...(v.est ? { dashArray: "3 3" } : {}),
      });
    }
    vehicleMarkers.current.forEach((mk, id) => {
      if (seen.has(id)) return;
      mk.remove();
      vehicleMarkers.current.delete(id);
    });
  }, [vehicles, selectedId]);

  useEffect(() => {
    const m = map.current;
    if (!m || !focus) return;
    if (!focus.pts.length) m.fitBounds(KUWAIT_BOUNDS);
    else m.fitBounds(L.latLngBounds(focus.pts), { maxZoom: 15, paddingTopLeft: [30, 40], paddingBottomRight: [30, 260] });
  }, [focus]);

  return (
    <div className="absolute inset-0">
      <div ref={el} className="h-full w-full" aria-label="Mapa Kuvajtu" />
    </div>
  );
}
