import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type * as Leaflet from "leaflet";

import { CATEGORIES, positionAt, type Category, type Trip } from "@/lib/radar/core";

interface Props {
  trips: Trip[];
  selected: Trip | null;
  /** changes whenever the map should centre on the selected trip */
  focusNonce: number;
  /** the radar clock (real time or the chosen time, running) */
  getNow: () => number;
  onSelect: (id: string) => void;
  /** reports the settled view: zoom and [south, west, north, east] */
  onView: (view: { zoom: number; bbox: [number, number, number, number] }) => void;
  /** optional start view [lat, lon, zoom] instead of the whole country */
  start?: [number, number, number] | null;
}

interface Dot {
  id: string;
  x: number;
  y: number;
  kind: string;
}

/** A tap selects the nearest dot within this many CSS pixels. */
const HIT_PX = 18;

export function RadarMap({ trips, selected, focusNonce, getNow, onSelect, onView, start }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const live = useRef({ trips, selected, onSelect, getNow, onView });
  const draw = useRef<() => void>(() => {});

  useEffect(() => {
    live.current = { trips, selected, onSelect, getNow, onView };
    draw.current();
  }, [trips, selected, onSelect, getNow, onView]);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let viewTimer: number | undefined;
    let observer: ResizeObserver | undefined;
    void import("leaflet").then((mod) => {
      const host = el.current;
      if (cancelled || !host) return;
      const L = ((mod as unknown as { default?: typeof Leaflet }).default ?? mod) as typeof Leaflet;
      // Fractional zoom so the whole country fills a narrow phone screen.
      const map = L.map(host, { zoomControl: false, minZoom: 4, maxZoom: 15, zoomSnap: 0.25 });
      // Whole country, European and Asian part.
      if (start) map.setView([start[0], start[1]], start[2]);
      else map.fitBounds([[35.8, 25.9], [42.2, 44.9]], { padding: [4, 4] });
      mapRef.current = map;
      const emitView = () => {
        const b = map.getBounds();
        live.current.onView({ zoom: map.getZoom(), bbox: [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()] });
      };
      // Report the view only once it has settled, so panning does not trigger a request per step.
      map.on("moveend", () => {
        window.clearTimeout(viewTimer);
        viewTimer = window.setTimeout(emitView, 700);
      });
      emitView();
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · data: <a href="https://transitous.org/sources/">Transitous</a>',
      }).addTo(map);

      // One canvas for every dot and the selected route.
      const canvas = document.createElement("canvas");
      canvas.style.cssText = "position:absolute;inset:0;z-index:450;pointer-events:none";
      host.appendChild(canvas);
      const ctx = canvas.getContext("2d");
      const css = getComputedStyle(document.documentElement);
      const colors = Object.fromEntries(
        CATEGORIES.map((c) => [c, css.getPropertyValue(`--cat-${c}`).trim() || "#333"]),
      ) as Record<Category, string>;
      let dots: Dot[] = [];

      const size = () => {
        const dpr = window.devicePixelRatio || 1;
        const w = host.clientWidth;
        const h = host.clientHeight;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      };

      draw.current = () => {
        if (!ctx) return;
        const { trips: list, selected: sel, getNow: clock } = live.current;
        const now = clock();
        const w = host.clientWidth;
        const h = host.clientHeight;
        ctx.clearRect(0, 0, w, h);
        if (sel) {
          ctx.lineWidth = 4;
          ctx.globalAlpha = 0.6;
          ctx.strokeStyle = colors[sel.category];
          for (const seg of sel.segs) {
            ctx.setLineDash(seg.straight ? [6, 8] : []);
            ctx.beginPath();
            seg.pts.forEach((p, i) => {
              const c = map.latLngToContainerPoint(p);
              if (i === 0) ctx.moveTo(c.x, c.y);
              else ctx.lineTo(c.x, c.y);
            });
            ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
        }
        const next: Dot[] = [];
        let selDot: { dot: Dot; trip: Trip } | null = null;
        for (const t of list) {
          const p = positionAt(t, now);
          if (!p) continue;
          const c = map.latLngToContainerPoint([p.lat, p.lon]);
          const dot = { id: t.id, x: c.x, y: c.y, kind: t.kind };
          next.push(dot);
          if (sel?.id === t.id) {
            selDot = { dot, trip: t };
            continue;
          }
          if (c.x < -10 || c.y < -10 || c.x > w + 10 || c.y > h + 10) continue;
          const r = map.getZoom() < 6 || t.kind === "city" ? 4 : t.kind === "train" || t.kind === "bus" ? 6 : 5;
          paint(ctx, c.x, c.y, r, colors[t.category], t.realTime, false);
        }
        if (selDot) {
          paint(ctx, selDot.dot.x, selDot.dot.y, 9, colors[selDot.trip.category], selDot.trip.realTime, true);
        }
        dots = next;
        host.dataset["dots"] = String(next.length);
        host.dataset["zoom"] = String(map.getZoom());
        (host as HTMLDivElement & { radarDots?: Dot[] }).radarDots = next;
      };

      map.on("click", (e) => {
        const { x, y } = e.containerPoint;
        let best: Dot | null = null;
        let bestD = HIT_PX * HIT_PX;
        for (const d of dots) {
          const dd = (d.x - x) ** 2 + (d.y - y) ** 2;
          if (dd <= bestD) {
            bestD = dd;
            best = d;
          }
        }
        if (best) live.current.onSelect(best.id);
      });
      map.on("move zoomend viewreset", () => draw.current());
      map.on("zoomstart", () => {
        canvas.style.visibility = "hidden";
      });
      map.on("zoomend", () => {
        canvas.style.visibility = "visible";
      });
      map.on("resize", () => {
        size();
        draw.current();
      });
      observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(host);
      size();
      draw.current();
      timer = window.setInterval(() => draw.current(), 1000);
    });
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      window.clearTimeout(viewTimer);
      observer?.disconnect();
      draw.current = () => {};
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const { selected: sel, getNow: clock } = live.current;
    if (!map || !sel || focusNonce === 0) return;
    const p = positionAt(sel, clock());
    if (p) map.setView([p.lat, p.lon], Math.max(map.getZoom(), 9), { animate: true });
  }, [focusNonce]);

  // On a phone the detail sheet covers the lower part of the map: lift a hidden dot above it.
  const selectedId = selected?.id;
  useEffect(() => {
    const map = mapRef.current;
    const host = el.current;
    const { selected: sel, getNow: clock } = live.current;
    if (!map || !host || !sel || window.innerWidth >= 768) return;
    const p = positionAt(sel, clock());
    if (!p) return;
    const y = map.latLngToContainerPoint([p.lat, p.lon]).y;
    const h = host.clientHeight;
    if (y > h * 0.45) map.panBy([0, y - h * 0.25], { animate: true });
  }, [selectedId]);

  return <div ref={el} data-testid="radar-map" className="absolute inset-0 z-0 bg-muted" />;
}

function paint(
  ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, realTime: boolean, selected: boolean,
) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = selected ? 3 : 1.5;
  ctx.strokeStyle = selected ? "#111" : "#fff";
  ctx.stroke();
  if (realTime) {
    // Outer ring: the carrier also publishes live delay for this service.
    ctx.beginPath();
    ctx.arc(x, y, r + 3, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
}
