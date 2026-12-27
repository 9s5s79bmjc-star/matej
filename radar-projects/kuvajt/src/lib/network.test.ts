import { describe, expect, it } from "vitest";
import { staticRoutes } from "./network";

describe("officially published operating hours", () => {
  it("gives KPTC airport lines 13, 99 and 501 the airport-published window 04:30–23:45", () => {
    for (const ref of ["13", "99", "501"]) {
      const r = staticRoutes.find((x) => x.ref === ref);
      expect(r?.operator).toContain("KPTC");
      expect(r?.hours).toBe("04:30–23:45");
    }
  });

  it("shows no operating hours for lines without a published window, such as CityBus X1", () => {
    expect(staticRoutes.filter((r) => r.hours).map((r) => r.ref).sort()).toEqual(["13", "501", "99"]);
  });
});
