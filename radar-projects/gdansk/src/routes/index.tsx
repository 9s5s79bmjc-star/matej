import { Suspense, lazy } from "react";
import { ClientOnly, createFileRoute } from "@tanstack/react-router";

const RadarApp = lazy(() => import("@/components/radar/RadarApp"));

const TITLE = "MHD Gdaňsk Radar – živá mapa dopravy v Trojměstí";
const DESCRIPTION =
  "Živá mapa tramvají, autobusů a vlaků v Gdaňsku, Sopotech a Gdyni: skutečné GPS polohy ZTM Gdańsk, jízdní řády a predikce SKM, PKM a POLREGIO.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Loading() {
  return (
    <div className="absolute inset-0 grid place-items-center bg-muted text-sm text-muted-foreground">Načítám mapu…</div>
  );
}

function Index() {
  return (
    <main className="fixed inset-0 overflow-hidden bg-muted">
      <h1 className="sr-only">MHD Gdaňsk Radar – živá mapa veřejné dopravy</h1>
      <ClientOnly fallback={<Loading />}>
        <Suspense fallback={<Loading />}>
          <RadarApp />
        </Suspense>
      </ClientOnly>
    </main>
  );
}
