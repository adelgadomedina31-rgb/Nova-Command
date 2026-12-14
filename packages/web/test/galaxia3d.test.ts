/**
 * U2 · Galaxia 3D: los datos que dibuja la escena salen del motor y son puros.
 */
import { describe, expect, it } from "vitest";
import { createGame, homePlanet, regionOf, regionSystems, sendMission } from "@nova/engine";
import {
  initialQuality, matchesFilters, ownedSystems, regionCenter, regionFlights, regionMarks, scenePos, searchSystems,
} from "../src/galaxy/model";

const T0 = Date.UTC(2026, 0, 1);

function setup() {
  const g = createGame({ seed: 7, nowMs: T0, livingWorld: true });
  const home = homePlanet(g).coords;
  const systems = regionSystems(g.seed, home.galaxy, regionOf(home.system), home);
  return { g, home, systems };
}

describe("galaxia 3D: modelo", () => {
  it("centra la región en el origen", () => {
    const { systems } = setup();
    const c = regionCenter(systems);
    const sum = [0, 0, 0];
    for (const s of systems) scenePos(s, c).forEach((v, i) => (sum[i]! += v));
    for (const v of sum) expect(Math.abs(v)).toBeLessThan(1e-6);
  });

  it("marca tu sistema natal como propio", () => {
    const { g, home } = setup();
    expect(ownedSystems(g, home.galaxy).has(home.system)).toBe(true);
  });

  it("dibuja tu sonda como arco propio hacia otro sistema de la región", () => {
    const { g, home, systems } = setup();
    const p = homePlanet(g);
    p.ships.sonda = (p.ships.sonda ?? 0) + 1;
    const other = systems.find((s) => s.system !== home.system)!;
    const r = sendMission(g, p.id, "exploracion", { type: "sistema", coords: { galaxy: home.galaxy, system: other.system, position: 8 } }, { sonda: 1 }, g.now);
    expect(r.ok).toBe(true);
    const f = regionFlights(g, systems).find((x) => x.kind === "propia");
    expect(f).toBeDefined();
    expect(f!.from).toBe(home.system);
    expect(f!.to).toBe(other.system);
    expect(f!.progress).toBeGreaterThanOrEqual(0);
    expect(f!.progress).toBeLessThanOrEqual(1);
  });

  it("los filtros: sin filtros todo cumple; «Mis colonias» solo tus sistemas", () => {
    const { g, home, systems } = setup();
    const owned = ownedSystems(g, home.galaxy);
    const marks = regionMarks(g, systems);
    expect(systems.every((s) => matchesFilters(s, new Set(), owned, marks))).toBe(true);
    const mine = systems.filter((s) => matchesFilters(s, new Set(["colonias"]), owned, marks));
    expect(mine.map((s) => s.system)).toEqual([home.system]);
    const rocks = systems.filter((s) => matchesFilters(s, new Set(["asteroides"]), owned, marks));
    expect(rocks.every((s) => s.bodies.some((b) => b.kind === "asteroide"))).toBe(true);
  });

  it("busca por coordenadas y por nombre", () => {
    const { g, home, systems } = setup();
    expect(searchSystems(g, home.galaxy, `${home.galaxy}:${home.system}`)[0]).toMatchObject({ galaxy: home.galaxy, system: home.system });
    expect(searchSystems(g, home.galaxy, `[${home.galaxy}:${home.system}:8]`)[0]?.system).toBe(home.system);
    expect(searchSystems(g, home.galaxy, "999:1")).toEqual([]);
    const name = systems[3]!.name;
    const hits = searchSystems(g, home.galaxy, name.slice(0, 4).toUpperCase());
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThanOrEqual(8);
    expect(hits.some((h) => h.name === name)).toBe(true);
  });

  it("calidad automática: ligera en móvil, la elegida si la hay", () => {
    expect(initialQuality({ stored: null, coarse: true, width: 1400, cores: 8 })).toBe("ligera");
    expect(initialQuality({ stored: null, coarse: false, width: 390, cores: 8 })).toBe("ligera");
    expect(initialQuality({ stored: null, coarse: false, width: 1440, cores: 8 })).toBe("alta");
    expect(initialQuality({ stored: "alta", coarse: true, width: 390, cores: 2 })).toBe("alta");
  });
});
