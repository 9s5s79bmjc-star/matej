import { createFileRoute } from "@tanstack/react-router";

import { RadarApp, type RadarSearch } from "@/components/radar/RadarApp";

const KEYS = ["t", "q", "typy", "oasa"] as const;

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): RadarSearch => {
    const out: RadarSearch = {};
    for (const k of KEYS) {
      const v = search[k];
      if (typeof v === "string" && v !== "") out[k] = v;
    }
    return out;
  },
  head: () => ({
    meta: [
      { title: "Radar Řecko – veřejná doprava na mapě" },
      {
        name: "description",
        content:
          "Světlá mapa Řecka s vlaky, autobusy, metrem, tramvajemi a loděmi podle veřejných jízdních řádů; u vlaků a vybraných athénských autobusů skutečná poloha.",
      },
      { property: "og:title", content: "Radar Řecko – veřejná doprava na mapě" },
      {
        property: "og:description",
        content: "Vlaky, autobusy, MHD a lodě v Řecku na mapě podle veřejných dat.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const setSearch = (patch: Partial<Record<(typeof KEYS)[number], string | null>>) => {
    void navigate({
      to: ".",
      replace: true,
      search: (prev) => {
        const next: RadarSearch = { ...prev };
        for (const k of KEYS) {
          const v = patch[k];
          if (v === null || v === "") delete next[k];
          else if (v !== undefined) next[k] = v;
        }
        return next;
      },
    });
  };
  return <RadarApp search={search} setSearch={setSearch} />;
}
