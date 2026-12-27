import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { positionAt, type PosKind } from "@/lib/position";
import type { Snapshot, StopLite, Veh } from "@/lib/radar-types";
import { CAT_LABEL, escapeHtml } from "./format";

interface Props {
  snapshot: Snapshot | undefined;
  stops: StopLite[];
  offsetMs: number;
  selectedVehicleId: string | null;
  selectedStopId: string | null;
  onVehicle: (v: Veh) => void;
  onStop: (s: StopLite) => void;
  onBackground: () => void;
}

interface Entry {
  m: L.Marker;
  v: Veh;
  key: string;
  shown: boolean;
  lat: number;
  lon: number;
}

const STOPS_MIN_ZOOM = 15;
const MAX_STOPS_SHOWN = 400;

function vehicleIcon(v: Veh, kind: PosKind, selected: boolean): L.DivIcon {
  return L.divIcon({
    className: "veh-wrap",
    html: `<div class="veh cat-${v.cat} k-${kind}${selected ? " is-selected" : ""}"><span>${escapeHtml(v.line)}</span></div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

export function MapView(props: Props) {
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const vehLayerRef = useRef<L.LayerGroup | null>(null);
  const stopLayerRef = useRef<L.LayerGroup | null>(null);
  const entriesRef = useRef(new Map<string, Entry>());
  const propsRef = useRef(props);
  propsRef.current = props;

  const updateRef = useRef<() => void>(() => {});
  const renderStopsRef = useRef<() => void>(() => {});

  updateRef.current = () => {
    const layer = vehLayerRef.current;
    const map = mapRef.current;
    const p = propsRef.current;
    if (!layer || !map || !p.snapshot) return;
    const t = (Date.now() + p.offsetMs) / 1000;
    const places = p.snapshot.places;
    // Only vehicles in (and just around) the visible area get a marker: at rush hour
    // there are several hundred in the region and a phone shows a fraction of them.
    const view = map.getBounds().pad(0.25);
    for (const e of entriesRef.current.values()) {
      const pos = positionAt(e.v, places, t);
      if (!pos || !view.contains([pos.lat, pos.lon])) {
        if (e.shown) {
          layer.removeLayer(e.m);
          e.shown = false;
        }
        continue;
      }
      const selected = e.v.id === p.selectedVehicleId;
      const key = `${e.v.cat}|${e.v.line}|${pos.kind}|${selected ? 1 : 0}`;
      if (key !== e.key) {
        e.m.setIcon(vehicleIcon(e.v, pos.kind, selected));
        e.m.setZIndexOffset(selected ? 1000 : pos.kind === "gps" ? 100 : 0);
        e.key = key;
      }
      if (Math.abs(pos.lat - e.lat) > 2e-6 || Math.abs(pos.lon - e.lon) > 2e-6) {
        e.m.setLatLng([pos.lat, pos.lon]);
        e.lat = pos.lat;
        e.lon = pos.lon;
      }
      if (!e.shown) {
        layer.addLayer(e.m);
        e.shown = true;
      }
    }
  };

  renderStopsRef.current = () => {
    const map = mapRef.current;
    const layer = stopLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (map.getZoom() < STOPS_MIN_ZOOM) return;
    const b = map.getBounds().pad(0.15);
    const p = propsRef.current;
    let n = 0;
    for (const s of p.stops) {
      if (!b.contains([s[2], s[3]])) continue;
      if (++n > MAX_STOPS_SHOWN) break;
      const selected = s[0] === p.selectedStopId;
      const marker = L.marker([s[2], s[3]], {
        icon: L.divIcon({
          className: "stop-wrap",
          html: `<div class="stop-dot${selected ? " is-selected" : ""}"></div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
        title: `Zastávka ${s[1]}`,
        zIndexOffset: -1000,
      });
      marker.on("click", () => propsRef.current.onStop(s));
      layer.addLayer(marker);
    }
  };

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const map = L.map(el, {
      center: [56.9496, 24.1052],
      zoom: 13,
      minZoom: 9,
      maxZoom: 18,
      zoomControl: false,
      touchZoom: true,
      bounceAtZoomLimits: false,
      maxBounds: L.latLngBounds([56.2, 22.4], [57.8, 25.9]),
      maxBoundsViscosity: 0.8,
    });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);
    map.attributionControl.setPrefix(false);
    mapRef.current = map;
    stopLayerRef.current = L.layerGroup().addTo(map);
    vehLayerRef.current = L.layerGroup().addTo(map);

    const setZoomClass = () => {
      const z = map.getZoom();
      el.dataset["zoom"] = z < 12 ? "far" : z < 14 ? "mid" : "near";
      el.dataset["z"] = String(z);
    };
    setZoomClass();
    map.on("zoomend", setZoomClass);
    map.on("moveend", () => {
      renderStopsRef.current();
      updateRef.current();
    });
    map.on("click", () => propsRef.current.onBackground());

    const timer = window.setInterval(() => updateRef.current(), 500);
    const entries = entriesRef.current;
    return () => {
      window.clearInterval(timer);
      map.remove();
      mapRef.current = null;
      vehLayerRef.current = null;
      stopLayerRef.current = null;
      entries.clear();
    };
  }, []);

  // Reconcile markers with the newest snapshot.
  useEffect(() => {
    const layer = vehLayerRef.current;
    const snapshot = props.snapshot;
    if (!layer || !snapshot) return;
    const entries = entriesRef.current;
    const seen = new Set<string>();
    for (const v of snapshot.vehicles) {
      seen.add(v.id);
      const existing = entries.get(v.id);
      if (existing) {
        existing.v = v;
        continue;
      }
      const title = `${CAT_LABEL[v.cat]} ${v.line}`.trim();
      const m = L.marker([0, 0], { title, icon: vehicleIcon(v, "schedule", false) });
      const entry: Entry = { m, v, key: "", shown: false, lat: 0, lon: 0 };
      m.on("click", () => propsRef.current.onVehicle(entry.v));
      entries.set(v.id, entry);
    }
    for (const [id, e] of entries) {
      if (seen.has(id)) continue;
      if (e.shown) layer.removeLayer(e.m);
      entries.delete(id);
    }
    updateRef.current();
  }, [props.snapshot]);

  useEffect(() => {
    updateRef.current();
  }, [props.selectedVehicleId, props.offsetMs]);

  useEffect(() => {
    renderStopsRef.current();
  }, [props.stops, props.selectedStopId]);

  return <div ref={elRef} className="radar-map absolute inset-0" data-testid="radar-map" />;
}
