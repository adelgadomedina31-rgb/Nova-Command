import { describe, expect, it } from "vitest";
import {
  advance, createGame, energyBalance, enqueueProduction, productionMinCount, requirementTree, setProductionCount, unitTimeMs,
  type GameState,
} from "../src/index";

const T0 = Date.UTC(2026, 0, 1);

function armed(): GameState {
  const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
  const p = g.planets[0]!;
  Object.assign(p.buildings, { hangar: 2, astillero_pequeno: 1, centro_defensa: 2, laboratorio: 2, central_termica: 12 });
  Object.assign(g.research, { ingenieria_estructural: 2, balistica: 3, propulsion_combustion: 3, quimica: 1, escudos: 1, sensores: 1, electronica: 1 });
  p.resources = { ferrita: 400_000, silicio: 400_000, helio3: 100_000 };
  return g;
}

describe("cola: cambiar la cantidad de una orden", () => {
  it("sube y baja sin pasar de lo hecho más la unidad en marcha", () => {
    const g = armed();
    const p = g.planets[0]!;
    expect(enqueueProduction(g, "p1", "caza_ligero", 10, T0).ok).toBe(true);
    const item = p.production.hangar[0]!;
    expect(productionMinCount(item)).toBe(1);
    expect(setProductionCount(g, "p1", "hangar", 0, 30, T0).ok).toBe(true);
    expect(item.count).toBe(30);
    const step = unitTimeMs("caza_ligero", 2, 1, energyBalance(p, g.research).ratio);
    advance(g, T0 + 2 * step + 5);
    expect(item.done).toBe(2);
    const r = setProductionCount(g, "p1", "hangar", 0, 1, T0 + 2 * step + 5);
    expect(r.ok && r.value).toBe(3); // 2 hechas + 1 en marcha
    expect(item.count).toBe(3);
  });

  it("bajar una orden antigua ya pagada devuelve lo sobrante", () => {
    const g = armed();
    const p = g.planets[0]!;
    enqueueProduction(g, "p1", "caza_ligero", 10, T0);
    const item = p.production.hangar[0]!;
    // Como las partidas antiguas: todo pagado al encargar.
    const unit = { ...item.paid };
    item.funded = 10;
    item.paid = { ferrita: unit.ferrita * 10, silicio: unit.silicio * 10, helio3: unit.helio3 * 10 };
    const before = p.resources.ferrita;
    setProductionCount(g, "p1", "hangar", 0, 4, T0);
    expect(item.count).toBe(4);
    expect(p.resources.ferrita).toBeCloseTo(before + unit.ferrita * 6, -1);
  });

  it("también vale para defensas", () => {
    const g = armed();
    const p = g.planets[0]!;
    p.buildings.centro_defensa = 10;
    Object.assign(g.research, { escudos: 6, electronica: 8, energia: 8 });
    enqueueProduction(g, "p1", "centinela", 2, T0);
    expect(setProductionCount(g, "p1", "centro_defensa", 0, 5, T0).ok).toBe(true);
    expect(p.production.centro_defensa[0]!.count).toBe(5);
  });
});

describe("árbol de requisitos", () => {
  it("lleva hasta la base y cada flecha va hacia la derecha", () => {
    const t = requirementTree("unidad", "acorazado");
    const col = new Map(t.nodes.map((n) => [n.key, n.col]));
    expect(col.get(t.root)).toBe(t.cols - 1);
    expect(t.nodes.some((n) => n.key === "edificio:laboratorio")).toBe(true);
    for (const e of t.edges) expect(col.get(e.from)!).toBeLessThan(col.get(e.to)!);
    for (const n of t.nodes) if (n.col === 0) expect(t.edges.some((e) => e.to === n.key)).toBe(false);
  });

  it("dice qué desbloquea", () => {
    const t = requirementTree("tecnologia", "balistica");
    expect(t.unlocks.some((u) => u.kind === "unidad" && u.id === "caza_ligero")).toBe(true);
    expect(t.nodes.find((n) => n.key === "edificio:laboratorio")?.need).toBeGreaterThan(0);
  });
});
