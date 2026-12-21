import { describe, expect, it } from "vitest";
import { BUILDING_IDS } from "@nova/engine";
import { BUILDING_TABS, tabOfBuilding } from "../src/building-tabs";

describe("pestañas de edificios", () => {
  it("cada edificio está en una pestaña y solo en una", () => {
    const all = BUILDING_TABS.flatMap((t) => t.groups.flatMap((g) => g.buildings));
    expect([...all].sort()).toEqual([...BUILDING_IDS].sort());
  });
  it("astilleros y munición van aparte de la industria", () => {
    for (const b of ["hangar", "astillero_pequeno", "astillero_mediano", "astillero_orbital", "astillero_capital", "dique_reparacion"] as const) expect(tabOfBuilding(b)?.id).toBe("astilleros");
    for (const b of ["fabrica_municion", "cargador_celdas"] as const) expect(tabOfBuilding(b)?.id).toBe("municion");
  });
});
