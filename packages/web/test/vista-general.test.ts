/**
 * Vista general de sistemas (estilo EVE): qué sabes de cada sistema, pestañas y orden.
 */
import { describe, expect, it } from "vitest";
import { createGame, homePlanet, regionOf, regionSystems, sendMission, systemKey } from "@nova/engine";
import { inTab, overviewRows, sortRows } from "../src/galaxy/overview";
import { matchesFilters, ownedSystems, regionMarks } from "../src/galaxy/model";

const T0 = Date.UTC(2026, 0, 1);

function setup() {
  const g = createGame({ seed: 7, nowMs: T0, livingWorld: true });
  const home = homePlanet(g).coords;
  const systems = regionSystems(g.seed, home.galaxy, regionOf(home.system), home);
  return { g, home, systems };
}

describe("vista general de sistemas", () => {
  it("una fila por sistema; el natal sale explorado, tuyo y a distancia mínima", () => {
    const { g, home, systems } = setup();
    const rows = overviewRows(g, systems, home);
    expect(rows).toHaveLength(systems.length);
    const mine = rows.find((r) => r.system === home.system)!;
    expect(mine.state).toBe("explorado");
    expect(mine.own).toBe("natal");
    expect(mine.planets).toBeGreaterThan(0);
    expect(sortRows(rows, "dist", 1)[0]!.system).toBe(home.system);
  });

  it("de un sistema sin explorar no revela planetas, habitabilidad ni terreno", () => {
    const { g, home, systems } = setup();
    const row = overviewRows(g, systems, home).find((r) => r.state === "sin_explorar")!;
    expect(row.planets).toBeNull();
    expect(row.moons).toBeNull();
    expect(row.bestHab).toBeNull();
    expect(row.terrainId).toBeNull();
    expect(row.bonus).toBeNull();
  });

  it("al explorarlo aparecen sus planetas, los libres y la mejor habitabilidad", () => {
    const { g, home, systems } = setup();
    const target = systems.find((s) => s.system !== home.system && s.bodies.some((b) => b.kind === "planeta"))!;
    g.explored.push(systemKey(target.galaxy, target.system));
    const row = overviewRows(g, systems, home).find((r) => r.system === target.system)!;
    expect(row.state).toBe("explorado");
    expect(row.planets).toBe(target.bodies.filter((b) => b.kind === "planeta").length);
    expect(row.free).toBeGreaterThan(0);
    expect(row.bestHab).not.toBeNull();
    expect(inTab(row, "colonizables")).toBe(true);
  });

  it("marca la sonda en camino y la cuenta como pendiente de explorar", () => {
    const { g, home, systems } = setup();
    const p = homePlanet(g);
    p.ships.sonda = (p.ships.sonda ?? 0) + 1;
    const other = systems.find((s) => s.system !== home.system && !g.explored.includes(systemKey(s.galaxy, s.system)))!;
    expect(sendMission(g, p.id, "exploracion", { type: "sistema", coords: { galaxy: home.galaxy, system: other.system, position: 1 } }, { sonda: 1 }, g.now).ok).toBe(true);
    const row = overviewRows(g, systems, home).find((r) => r.system === other.system)!;
    expect(row.state).toBe("sonda");
    expect(inTab(row, "sin_explorar")).toBe(true);
    expect(inTab(row, "explorados")).toBe(false);
  });

  it("las pestañas reparten bien: explorados + sin explorar = todos", () => {
    const { g, home, systems } = setup();
    const rows = overviewRows(g, systems, home);
    const a = rows.filter((r) => inTab(r, "explorados")).length;
    const b = rows.filter((r) => inTab(r, "sin_explorar")).length;
    expect(a + b).toBe(rows.length);
    expect(rows.filter((r) => inTab(r, "mios")).every((r) => r.own !== null)).toBe(true);
  });

  it("ordena por habitabilidad con los desconocidos al final", () => {
    const { g, home, systems } = setup();
    for (const s of systems.slice(0, 10)) g.explored.push(systemKey(s.galaxy, s.system));
    const sorted = sortRows(overviewRows(g, systems, home), "hab", -1);
    const firstNull = sorted.findIndex((r) => r.bestHab === null);
    expect(firstNull).toBeGreaterThan(0);
    expect(sorted.slice(firstNull).every((r) => r.bestHab === null)).toBe(true);
    for (let i = 1; i < firstNull; i++) expect(sorted[i - 1]!.bestHab!).toBeGreaterThanOrEqual(sorted[i]!.bestHab!);
  });

  it("el filtro del mapa «Sin explorar» resalta solo lo no explorado", () => {
    const { g, home, systems } = setup();
    const owned = ownedSystems(g, home.galaxy);
    const marks = regionMarks(g, systems);
    const f = new Set(["sin_explorar"] as const);
    const homeSys = systems.find((s) => s.system === home.system)!;
    expect(matchesFilters(homeSys, f, owned, marks, true)).toBe(false);
    expect(matchesFilters(homeSys, f, owned, marks, false)).toBe(true);
  });
});
