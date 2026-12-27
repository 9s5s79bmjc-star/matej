import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { Suspense, lazy } from "react";

const title = "Radar Kuvajt – mapa autobusů a veřejné dopravy";
const description =
  "Autobusové linky a zastávky v Kuvajtu na mapě: ověřené trasy CityBus, stav zdrojů a import jízdních řádů GTFS. Bez vymyšlených poloh.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

// Leaflet touches the browser at import time, so the whole radar loads after hydration.
const RadarApp = lazy(() => import("@/components/RadarApp"));

function Loading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
      Načítám Radar Kuvajt…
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
