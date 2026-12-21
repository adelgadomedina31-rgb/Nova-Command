/**
 * Fase 10: asistente del compositor (cisternas, cazas, munición) y cabecera (avisos y selector de mundos).
 */
import { describe, expect, it } from "vitest";
import { createGame, fuelTank, planMission, type GameState } from "@nova/engine";
import { ammoScore, bestMix, enemyProfile, hangarRoom, suggestFighters, suggestTankers } from "../src/assistant";
import { hudStatus, quickQty, stepWorld, worldGroups, worstLevel } from "../src/hud";

const T0 = Date.UTC(2026, 0, 1);

function game(): GameState {
  const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
  const p = g.planets[0]!;
  Object.assign(p.buildings, { hangar: 6, astillero_pequeno: 6, laboratorio: 4 });
  p.resources = { ferrita: 400_000, silicio: 400_000, helio3: 100_000 };
  p.goods = { ...p.goods, helix: 1e7 };
  p.ships = { caza_ligero: 400, cisterna_ligera: 50, fragata_escolta: 2 };
  return g;
}

describe("asistente: cisternas", () => {
  it("añade cisternas hasta que los tanques llevan ida, vuelta y reserva", () => {
    const g = game();
    // Un nido conocido pero lejos: la ida ya no cabe en los tanques de los cazas.
    const far = g.nests[0]!;
    far.seen = true;
    far.coords = { ...far.coords, system: g.planets[0]!.coords.system > 250 ? 1 : 499 };
    const target = { type: "nido" as const, nestId: far.id };
    const ships = { caza_ligero: 400 };
    const free = { caza_ligero: 400, cisterna_ligera: 50 };
    const r = suggestTankers(g, "p1", "ataque", target, ships, free);
    const before = planMission(g, "p1", "ataque", target, ships);
    expect(before.ok).toBe(false);
    expect(r.add.cisterna_ligera ?? 0).toBeGreaterThan(0);
    expect(r.notEnough).toBe(false);
    const after = planMission(g, "p1", "ataque", target, { ...ships, ...r.add });
    expect(after.ok).toBe(true);
    if (after.ok) expect(after.value.tank).toBeGreaterThanOrEqual(after.value.fuelNeed + after.value.combatReserve);
    expect(fuelTank({ ...ships, ...r.add })).toBeGreaterThan(fuelTank(ships));
  });

  it("si los tanques ya alcanzan, no añade nada", () => {
    const g = game();
    const r = suggestTankers(g, "p1", "ataque", { type: "nido", nestId: g.nests[0]!.id }, { fragata_escolta: 2 }, { fragata_escolta: 2, cisterna_ligera: 5 });
    if (r.fine) expect(r.add).toEqual({});
  });
});

describe("asistente: cazas a bordo", () => {
  it("llena los hangares libres con cazas libres, sin pasarse", () => {
    const room = hangarRoom({ portanaves: 1, caza_ligero: 10 });
    expect(room.bays).toBe(60);
    expect(room.room).toBe(50);
    const add = suggestFighters({ portanaves: 1, caza_ligero: 10 }, { portanaves: 1, caza_ligero: 200 });
    expect(Object.values(add).reduce((a, n) => a + n, 0)).toBe(50);
  });
  it("sin hangares no embarca nada", () => {
    expect(suggestFighters({ fragata_escolta: 3 }, { fragata_escolta: 3, caza_ligero: 50 })).toEqual({});
  });
});

describe("asistente: munición óptima", () => {
  it("contra cazas prefiere puntería; contra pesadas, penetración", () => {
    const swarm = enemyProfile({ caza_ligero: 300 });
    const heavy = enemyProfile({ acorazado: 10 }, { canon_gauss: 5 });
    expect(swarm.small).toBeGreaterThan(0.9);
    expect(heavy.heavy).toBeGreaterThan(0.5);
    expect(ammoScore("fragmentacion", swarm)).toBeGreaterThan(ammoScore("perforante", swarm));
    expect(ammoScore("perforante", heavy)).toBeGreaterThan(ammoScore("fragmentacion", heavy));
  });
  it("reparte el hueco entre la mejor para cada tipo de blanco y no pasa de lo que hay", () => {
    const p = enemyProfile({ caza_ligero: 100, acorazado: 4 });
    const mix = bestMix(["perforante", "fragmentacion", "expansiva"], p, 1000, (t) => (t === "perforante" ? 300 : 5000));
    const total = Object.values(mix).reduce((a, n) => a + n, 0);
    expect(total).toBeLessThanOrEqual(1000);
    expect(mix.perforante ?? 0).toBeLessThanOrEqual(300);
    expect(Object.keys(mix).length).toBeGreaterThan(0);
  });
});

describe("cabecera: avisos de color", () => {
  it("ámbar desde el 85 %, rojo lleno y rojo en déficit", () => {
    expect(hudStatus(50, 100, 10).level).toBe("ok");
    expect(hudStatus(86, 100, 10).level).toBe("near");
    expect(hudStatus(100, 100, 10).level).toBe("full");
    expect(hudStatus(100, 1000, -50).level).toBe("deficit");
    expect(hudStatus(0, 1000, -5).level).toBe("deficit");
    expect(hudStatus(5000, 100000, -10).level).toBe("ok");
    expect(worstLevel(["ok", "near", "full"])).toBe("full");
  });
  it("tiempos de llenado y vaciado, y lo protegido", () => {
    const s = hudStatus(50, 100, 25, 25);
    expect(s.fillMs).toBe(2 * 3_600_000);
    expect(s.safe).toBeCloseTo(0.5);
    expect(hudStatus(100, Infinity, -50).emptyMs).toBe(2 * 3_600_000);
  });
});

describe("cabecera: selector de mundos y botones rápidos", () => {
  const planets = [
    { id: "c2", kind: "planeta" as const, name: "Colonia B", coords: { galaxy: 1, system: 9, position: 3 } },
    { id: "p1", kind: "planeta" as const, name: "Natal", coords: { galaxy: 1, system: 5, position: 4 } },
    { id: "l1", kind: "luna" as const, name: "Luna", coords: { galaxy: 1, system: 5, position: 4 } },
    { id: "c1", kind: "planeta" as const, name: "Colonia A", coords: { galaxy: 1, system: 2, position: 7 } },
    { id: "o1", kind: "puesto" as const, name: "Puesto", coords: { galaxy: 1, system: 3, position: 1 } },
  ];
  const g = { homeId: "p1" };
  it("agrupa capital, colonias, lunas y puestos y ordena por coordenadas", () => {
    const groups = worldGroups(g, planets);
    expect(groups.map((x) => x.group)).toEqual(["capital", "colonia", "luna", "puesto"]);
    expect(groups[1]!.planets.map((p) => p.id)).toEqual(["c1", "c2"]);
  });
  it("las flechas recorren los mundos y dan la vuelta", () => {
    expect(stepWorld(g, planets, "p1", 1)).toBe("c1");
    expect(stepWorld(g, planets, "o1", 1)).toBe("p1");
    expect(stepWorld(g, planets, "p1", -1)).toBe("o1");
  });
  it("+1, +10, 50 % y MÁX respetan el tope", () => {
    expect(quickQty("+1", 3, 10)).toBe(4);
    expect(quickQty("+10", 3, 10)).toBe(10);
    expect(quickQty("half", 3, 11)).toBe(5);
    expect(quickQty("max", 0, 7)).toBe(7);
    expect(quickQty("half", 1, 1, 1)).toBe(1);
  });
});
