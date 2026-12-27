import { lazy, Suspense } from "react";
import { ClientOnly, createFileRoute } from "@tanstack/react-router";

// The map library needs the browser, so the radar loads on the client only.
const RadarApp = lazy(() => import("@/components/radar/RadarApp"));

const DESCRIPTION =
  "Živá mapa autobusů, tramvají, trolejbusů a vlaků v Rize a okolí – skutečné GPS polohy a jízdní řády z otevřených dat.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "MHD Riga Radar – živá mapa dopravy v Rize" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "MHD Riga Radar – živá mapa dopravy v Rize" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Loading() {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-muted">
      <h1 className="sr-only">MHD Riga Radar</h1>
      <p className="text-sm text-muted-foreground">Načítám mapu…</p>
    </div>
  );
}

function Index() {
  return (
    <ClientOnly fallback={<Loading />}>
      <Suspense fallback={<Loading />}>
        <RadarApp />
      </Suspense>
    </ClientOnly>
  );
}
