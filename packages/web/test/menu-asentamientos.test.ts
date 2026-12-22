import { describe, expect, it } from "vitest";
import { createGame } from "@nova/engine";
import { tabAllowed, tabLock } from "../src/nav";

const setup = () => {
  const g = createGame({ seed: 5, nowMs: Date.UTC(2026, 0, 1), speed: 1 });
  return { g, moon: g.planets.find((p) => p.kind === "luna")! };
};

describe("el menú se abre según lo construido", () => {
  it("la capital lo tiene todo a la vista", () => {
    const { g } = setup();
    for (const t of ["energia", "industria", "astillero", "flotas", "defensa"] as const) expect(tabLock(g.planets[0]!, t, g.homeId), t).toBeNull();
  });
  it("una luna sin Base lunar pide la Base lunar en todas sus secciones, pero no cierra las del imperio", () => {
    const { g, moon } = setup();
    for (const t of ["energia", "industria", "dique", "defensa", "municion", "flotas"] as const) expect(tabLock(moon, t, g.homeId), t).toBe("base_lunar");
    for (const t of ["planeta", "movimientos", "galaxia", "logistica", "informes"] as const) expect(tabAllowed(moon, t, g.homeId), t).toBe(true);
  });
  it("con la Base lunar, cada sección pide su propio edificio y se abre al tenerlo", () => {
    const { g, moon } = setup();
    moon.buildings.base_lunar = 1;
    expect(tabLock(moon, "flotas", g.homeId)).toBe("dique_lunar");
    expect(tabLock(moon, "dique", g.homeId)).toBe("dique_lunar");
    expect(tabLock(moon, "defensa", g.homeId)).toBe("centro_defensa");
    moon.buildings.dique_lunar = 1;
    expect(tabLock(moon, "flotas", g.homeId)).toBeNull();
    expect(tabLock(moon, "dique", g.homeId)).toBeNull();
  });
  it("si ya hay naves o defensas, se pueden manejar siempre", () => {
    const { g, moon } = setup();
    moon.ships.caza_interceptor = 3;
    moon.defenses.torreta_cinetica = 1;
    expect(tabLock(moon, "flotas", g.homeId)).toBeNull();
    expect(tabLock(moon, "defensa", g.homeId)).toBeNull();
  });
});
