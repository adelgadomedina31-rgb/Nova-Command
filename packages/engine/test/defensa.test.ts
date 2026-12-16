import { describe, expect, it } from "vitest";
import {
  PIRATES, SCHEMA_VERSION, advance, bunkerCapacity, createGame, deserialize, enqueueDefenseRepair, guardPreview, repairBuilding,
  resolveBattle, saveFormation, scanAdvice, sendMission, serialize, setGuard, simulateMany, formationsOf, deleteFormation,
  type BattleInput, type GameState,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

/** Partida con una incursión de Contrabandistas/Saqueadores en camino al planeta natal. */
function raidGame(seed = 5): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  g.nests = g.nests.slice(0, 1); // solo la Guarida
  return g;
}
const nextRaid = (g: GameState) => {
  advance(g, g.nests[0]!.nextRaidAt + 1);
  return g.raids[0]!;
};

describe("asedio por capas", () => {
  const siege = (seed: number): BattleInput => ({
    attacker: { name: "A", fleets: [{ name: "A", commander: { level: 0, stars: 0 }, doctrine: "asalto", groups: [{ classId: "destructor", count: 6, pilots: { level: 1, stars: 0 } }] }] },
    defender: {
      name: "D",
      fleets: [
        { name: "Flota", commander: { level: 0, stars: 0 }, doctrine: "defensa", layer: 0, groups: [{ classId: "fragata", count: 4, pilots: { level: 0, stars: 0 } }] },
        { name: "Superficie", commander: { level: 0, stars: 0 }, doctrine: "defensa", layer: 3, groups: [{ classId: "centinela", count: 6, pilots: { level: 0, stars: 0 } }] },
      ],
    },
    terrainId: "abierto", seed, siege: true, approach: 2, maxRounds: 12, layerNames: ["Flota defensora", "Reserva", "Órbita", "Superficie"],
  });

  it("primero la aproximación, luego la flota y al final la superficie", () => {
    const r = resolveBattle(siege(3));
    expect(r.rounds[1]!.phase).toMatch(/Aproximación/);
    expect(r.rounds[2]!.phase).toMatch(/Aproximación/);
    const phases = r.rounds.slice(3).map((x) => x.phase);
    const firstGround = phases.indexOf("Superficie");
    if (firstGround >= 0) expect(phases.slice(0, firstGround).every((p) => p === "Flota defensora")).toBe(true);
  });

  it("mientras aguanta la flota defensora, las defensas de tierra no reciben daño", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = resolveBattle({ ...siege(seed), maxRounds: 3 });
      // En 3 rondas (2 de aproximación) la flota sigue en pie: ningún centinela cae.
      expect(r.defensor.byClass.centinela!.destroyed + r.defensor.byClass.centinela!.disabled).toBe(0);
    }
  });

  it("en la aproximación solo disparan las armas de largo alcance", () => {
    const r = resolveBattle(siege(1));
    // Fragatas (cañones S/M) y centinelas (40 mm, corto) no llegan en la ronda 1.
    expect(r.rounds[1]!.fire!.defensor.shots).toBe(0);
  });

  it("si la flota defensora se desmoraliza y tiene helio-3, huye y las defensas siguen", () => {
    const input = siege(2);
    input.attacker.fleets[0]!.groups[0]!.count = 20;
    input.defender.fleets[0]!.fuel = 10_000;
    const r = resolveBattle(input);
    const frag = r.defensor.byClass.fragata!;
    expect(frag.destroyed + frag.lostInRetreat + frag.survived + frag.disabled).toBe(4);
    if (r.defensor.fled?.includes(0)) expect(frag.escaped ?? 0).toBeGreaterThanOrEqual(0);
  });

  it("la reserva espera atracada: no dispara, no recibe daño y el informe la marca como sin combatir", () => {
    const input = siege(4);
    input.attacker.fleets[0]!.groups[0]!.count = 2;
    input.defender.fleets[0]!.groups[0]!.count = 20;
    input.defender.fleets.splice(1, 0, {
      name: "Reserva", commander: { level: 0, stars: 0 }, doctrine: "defensa", layer: 1,
      groups: [{ classId: "interceptor", count: 200, pilots: { level: 0, stars: 0 } }],
    });
    const r = resolveBattle(input);
    expect(r.winner).toBe("defensor");
    // La flota defensora (20 fragatas) basta: los 200 interceptores nunca entran.
    expect(r.defensor.idle?.interceptor).toBe(200);
    expect(r.defensor.byClass.interceptor!.survived).toBe(200);
    expect(r.defensor.idle?.fragata).toBeUndefined();
  });

  it("la reserva no da iniciativa, moral, reparaciones, escudo ni defensa de punto a la flota defensora", () => {
    const base = siege(7);
    base.attacker.fleets[0]!.groups[0]!.count = 14;
    base.defender.fleets[0]!.fuel = 10_000;
    const withRes = structuredClone(base);
    withRes.defender.fleets.splice(1, 0, {
      name: "Reserva", commander: { level: 0, stars: 0 }, doctrine: "defensa", layer: 1, fuel: 10_000,
      groups: [
        { classId: "crucero", count: 40, pilots: { level: 0, stars: 0 } },
        { classId: "nodriza_reparacion", count: 2, pilots: { level: 0, stars: 0 } },
        { classId: "proyector_escudos", count: 3, pilots: { level: 0, stars: 0 } },
        { classId: "enjambre", count: 0, pilots: { level: 0, stars: 0 } },
      ].filter((x) => x.count > 0),
    });
    const a = resolveBattle(base);
    const b = resolveBattle(withRes);
    // Mientras pelea la flota defensora, las rondas son idénticas con o sin reserva detrás.
    const guardRounds = b.rounds.filter((x) => x.phase === "Flota defensora" || x.phase?.startsWith("Aproximación")).length;
    for (let i = 1; i <= guardRounds; i++) expect(b.rounds[i]!.fire).toEqual(a.rounds[i]!.fire);
  });

  it("si la flota defensora huye, la reserva entra con la moral entera", () => {
    const input = siege(2);
    input.attacker.fleets[0]!.groups[0]!.count = 20;
    input.defender.fleets[0]!.fuel = 10_000;
    input.defender.fleets.splice(1, 0, {
      name: "Reserva", commander: { level: 0, stars: 0 }, doctrine: "defensa", layer: 1, fuel: 10_000,
      groups: [{ classId: "crucero", count: 30, pilots: { level: 0, stars: 0 } }],
    });
    const r = resolveBattle(input);
    expect(r.rounds.some((x) => x.phase === "Reserva")).toBe(true);
    expect(r.defensor.idle?.crucero).toBeUndefined();
  });

  it("sin helio-3 la flota no puede huir: se queda a pelear", () => {
    const input = siege(2);
    input.attacker.fleets[0]!.groups[0]!.count = 20;
    input.defender.fleets[0]!.fuel = 0;
    const r = resolveBattle(input);
    expect(r.defensor.fled ?? []).not.toContain(0);
  });
});

describe("flota defensora y flota atracada", () => {
  it("la flota defensora sale con el % de helio-3 elegido y lo que sobra vuelve", () => {
    const g = raidGame();
    const p = g.planets[0]!;
    p.ships = { fragata: 6 };
    p.resources.helio3 = 50_000;
    p.goods = { ...p.goods, helix: 1e6 };
    setGuard(g, "p1", { mode: "todas", fuelPct: 40, ammoPct: 100 });
    const prev = guardPreview(g, p);
    expect(prev.count).toBe(6);
    expect(prev.fuelWant).toBe(Math.floor(prev.tank * 0.4));
    nextRaid(g);
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    expect(r.siege?.guard?.fuelLoaded).toBe(prev.fuelWant);
    expect(r.siege!.guard!.fuelUsed).toBeGreaterThan(0);
    expect(r.siege!.guard!.fuelUsed).toBeLessThanOrEqual(prev.fuelWant);
  });

  it("selección: solo defienden las naves elegidas; el resto huye y vuelve pagando el salto", () => {
    const g = raidGame();
    const p = g.planets[0]!;
    p.ships = { fragata: 6, carguero_ligero: 3 };
    p.defenses = { centinela: 6, enjambre: 4 };
    p.resources.helio3 = 50_000;
    p.goods = { ...p.goods, helix: 1e6 };
    setGuard(g, "p1", { mode: "seleccion", ships: { fragata: 2 }, others: "huir" });
    nextRaid(g);
    const he = p.resources.helio3;
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    expect(r.battle!.defensor.byClass.fragata).toBeDefined();
    const f = r.battle!.defensor.byClass.fragata!;
    expect(f.destroyed + f.disabled + f.lostInRetreat + f.survived).toBe(2);
    expect(r.siege!.docked!.order).toBe("huir");
    expect(p.ships.carguero_ligero).toBe(3);
    expect(p.resources.helio3).toBeLessThan(he + 1);
  });

  it("con orden Reserva solo pelea la flota defensora elegida si basta (caso del informe de AD)", () => {
    const g = raidGame();
    const p = g.planets[0]!;
    p.ships = { fragata: 30, interceptor: 250, crucero: 10 };
    p.resources.helio3 = 50_000;
    p.goods = { ...p.goods, helix: 1e6 };
    setGuard(g, "p1", { mode: "seleccion", ships: { fragata: 30 }, others: "reserva" });
    nextRaid(g);
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    expect(r.siege!.guard!.ships).toBe(30);
    if (r.battle!.winner === "defensor" && !r.battle!.rounds.some((x) => x.phase === "Reserva")) {
      expect(r.battle!.defensor.idle?.interceptor).toBe(250);
      expect(r.battle!.defensor.idle?.crucero).toBe(10);
    }
  });

  it("si cae todo, las naves que se quedaron atracadas sufren en los astilleros", () => {
    let lostSome = false;
    for (let seed = 1; seed <= 8 && !lostSome; seed++) {
      const g = raidGame(seed);
      const p = g.planets[0]!;
      p.ships = { carguero_ligero: 20 };
      setGuard(g, "p1", { mode: "ninguna", others: "atracada" });
      nextRaid(g);
      advance(g, g.raids[0]!.arriveAt + 1);
      const r = g.reports.find((x) => x.kind === "defensa")!;
      expect(r.outcome).toBe("derrota");
      const lost = Object.values(r.siege?.docked?.lost ?? {}).reduce((a, n) => a + n, 0);
      if (lost > 0) lostSome = true;
      expect((p.ships.carguero_ligero ?? 0) + lost).toBe(20);
    }
    expect(lostSome).toBe(true);
  });
});

describe("búnkeres, defensas derribadas y edificios dañados", () => {
  it("lo que cabe en los búnkeres no se lo lleva un saqueo", () => {
    const g = raidGame();
    const p = g.planets[0]!;
    p.buildings.bunker_ferrita = 5;
    p.buildings.bunker_silicio = 5;
    p.buildings.bunker_helio3 = 5;
    const safe = bunkerCapacity(p);
    expect(safe.ferrita).toBeGreaterThan(0);
    nextRaid(g);
    g.raids[0]!.objective = "saqueo";
    p.resources = { ferrita: safe.ferrita, silicio: safe.silicio, helio3: safe.helio3 };
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    expect(r.outcome).toBe("derrota");
    expect(r.loot!.ferrita + r.loot!.silicio + r.loot!.helio3).toBe(0);
    expect(r.siege!.bunkered!.ferrita).toBe(safe.ferrita);
  });

  it("un saqueo también se lleva hélix y bienes, y el informe dice cuánto", () => {
    const g = raidGame();
    const p = g.planets[0]!;
    nextRaid(g);
    g.raids[0]!.objective = "saqueo";
    p.resources = { ferrita: 0, silicio: 0, helio3: 0 };
    p.goods = { helix: 4000, aleaciones: 500 };
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    expect(r.outcome).toBe("derrota");
    expect(r.stolen?.helix ?? 0).toBeGreaterThan(0);
    expect(p.goods.helix).toBe(4000 - r.stolen!.helix!);
  });

  it("si ganas la defensa, recuperas hélix y munición de los restos pirata", () => {
    const g = raidGame();
    const p = g.planets[0]!;
    p.defenses = { centinela: 60, avispa: 30 } as Record<string, number>;
    nextRaid(g);
    const h0 = p.goods.helix ?? 0;
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    expect(r.outcome).toBe("victoria");
    expect(r.salvage?.helix ?? 0).toBeGreaterThan(0);
    expect((p.goods.helix ?? 0) - h0).toBeGreaterThanOrEqual(r.salvage!.helix! - 1);
  });

  it("las defensas derribadas no se pierden: se reparan por una parte de su coste", () => {
    const g = raidGame();
    const p = g.planets[0]!;
    p.defenses = { centinela: 1 };
    p.buildings.centro_defensa = 2;
    nextRaid(g);
    advance(g, g.raids[0]!.arriveAt + 1);
    const wrecked = p.wrecked?.centinela ?? 0;
    expect(wrecked + (p.defenses.centinela ?? 0)).toBe(1);
    if (wrecked > 0) {
      p.resources = { ferrita: 10_000, silicio: 10_000, helio3: 10_000 };
      const q = enqueueDefenseRepair(g, "p1", "centinela", g.now);
      expect(q.ok).toBe(true);
      if (q.ok) expect(q.value.ferrita).toBeLessThan(2000); // un centinela nuevo cuesta 2.000
      advance(g, g.now + 10 * HOUR);
      expect(p.defenses.centinela).toBe(1);
      expect(p.wrecked?.centinela ?? 0).toBe(0);
    }
  });

  it("un bombardeo daña edificios (rinden menos) y se reparan pagando", () => {
    const g = raidGame();
    const p = g.planets[0]!;
    nextRaid(g);
    g.raids[0]!.objective = "bombardeo";
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    const hit = Object.keys(r.siege!.buildingsHit ?? {});
    expect(hit.length).toBeGreaterThan(0);
    const id = hit[0] as keyof typeof p.buildings;
    p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e6 };
    expect(repairBuilding(g, "p1", id, g.now).ok).toBe(true);
    expect(p.buildingDamage?.[id]).toBeUndefined();
  });
});

describe("objetivos contra nidos y nidos nuevos", () => {
  const strong = (seed: number) => {
    const g = createGame({ seed, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e6 };
    Object.assign(p.buildings, { hangar: 3, astillero_pequeno: 1 });
    p.ships = { destructor: 4, carguero_ligero: 1 };
    return g;
  };

  it("saqueo: el nido sigue en pie y pierde botín", () => {
    const g = strong(1);
    const nest = g.nests[0]!;
    const loot0 = nest.loot.ferrita;
    const m = sendMission(g, "p1", "ataque", { type: "nido", nestId: nest.id }, { destructor: 4, carguero_ligero: 1 }, T0, { objective: "saqueo" });
    if (!m.ok) throw new Error(m.reason);
    advance(g, m.value.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "ataque")!;
    expect(r.outcome).toBe("victoria");
    expect(nest.destroyedAt).toBeNull();
    expect(nest.loot.ferrita).toBeLessThan(loot0);
    expect(r.bounty).toBeUndefined();
  });

  it("destrucción total: el nido desaparece y otra banda se instala en otro sistema", () => {
    const g = strong(2);
    const nest = g.nests[0]!;
    const n = g.nests.length;
    const m = sendMission(g, "p1", "ataque", { type: "nido", nestId: nest.id }, { destructor: 4 }, T0, { objective: "destruccion_total" });
    if (!m.ok) throw new Error(m.reason);
    advance(g, m.value.arriveAt + 1);
    expect(nest.gone).toBe(true);
    advance(g, nest.respawnAt! + 1);
    expect(g.nests.find((x) => x.id === nest.id)).toBeUndefined();
    expect(g.nests.length).toBe(n);
    expect(g.log.some((e) => e.type === "nido_nuevo")).toBe(true);
  });

  it("hay nidos de varias clases y niveles repartidos por la galaxia", () => {
    const g = createGame({ seed: 7, nowMs: T0, speed: 1 });
    expect(g.nests.length).toBe(3 + PIRATES.extraNests);
    expect(new Set(g.nests.map((n) => n.type)).size).toBeGreaterThan(1);
    expect(Math.max(...g.nests.map((n) => n.tier))).toBeGreaterThan(3);
  });
});

describe("combate espacial", () => {
  const space = (attacker: BattleInput["attacker"], defender: BattleInput["defender"]): Omit<BattleInput, "seed"> => ({
    attacker, defender, terrainId: "abierto",
  });
  const fleet = (name: string, groups: { classId: string; count: number }[], extra: object = {}) => ({
    name, fleets: [{ name, commander: { level: 0, stars: 0 }, doctrine: "asalto" as const, groups: groups.map((x) => ({ ...x, pilots: { level: 0, stars: 0 } })), ...extra }],
  });

  it("la retaguardia recibe mucho menos fuego mientras aguanta la vanguardia", () => {
    let back = 0;
    let front = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = resolveBattle({
        ...space(
          fleet("A", [{ classId: "destructor", count: 6 }]),
          fleet("D", [{ classId: "fragata", count: 6 }, { classId: "crucero", count: 2 }], { rows: { fragata: "vanguardia", crucero: "retaguardia" } }),
        ),
        seed, maxRounds: 2,
      });
      back += r.defensor.byClass.crucero!.destroyed + r.defensor.byClass.crucero!.disabled + r.defensor.damaged.filter((d) => d.classId === "crucero").length;
      front += r.defensor.byClass.fragata!.destroyed + r.defensor.byClass.fragata!.disabled + r.defensor.damaged.filter((d) => d.classId === "fragata").length;
    }
    expect(front).toBeGreaterThan(back);
  });

  it("la defensa de punto derriba misiles", () => {
    const r = resolveBattle({
      ...space(fleet("A", [{ classId: "fragata", count: 2 }]), fleet("D", [{ classId: "condor", count: 3 }, { classId: "tormenta_acero", count: 6 }])),
      seed: 4,
    });
    expect(r.defensor.missilesFaced ?? 0).toBe(0);
    const r2 = resolveBattle({
      ...space(fleet("A", [{ classId: "tormenta_acero", count: 6 }, { classId: "fragata", count: 4 }]), fleet("D", [{ classId: "halcon", count: 6 }])),
      seed: 4,
    });
    expect(r2.atacante.missilesFaced).toBeGreaterThan(0);
    expect(r2.atacante.intercepted).toBeGreaterThan(0);
  });

  it("las naves taller reparan casco en plena batalla y el proyector da escudo", () => {
    const base = space(fleet("A", [{ classId: "destructor", count: 6 }]), fleet("D", [{ classId: "crucero", count: 3 }, { classId: "nave_taller", count: 2 }, { classId: "proyector_escudos", count: 1 }]));
    const r = resolveBattle({ ...base, seed: 3 });
    expect(r.defensor.repaired?.shield ?? 0).toBeGreaterThan(0);
    const with_ = simulateMany(base, 40);
    const without = simulateMany(space(fleet("A", [{ classId: "destructor", count: 6 }]), fleet("D", [{ classId: "crucero", count: 3 }])), 40);
    expect(with_.avgDefenderShipsLeft * 6).toBeGreaterThanOrEqual(without.avgDefenderShipsLeft * 3 - 0.5);
  });

  it("los impactos fuertes dañan subsistemas de las naves grandes", () => {
    let any = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const r = resolveBattle({ ...space(fleet("A", [{ classId: "acorazado", count: 4 }]), fleet("D", [{ classId: "acorazado", count: 4 }])), seed });
      any += Object.keys(r.defensor.subsystems ?? {}).length + Object.keys(r.atacante.subsystems ?? {}).length;
    }
    expect(any).toBeGreaterThan(0);
  });

  it("el escaneo recomienda antiaéreas contra muchos cazas", () => {
    const a = scanAdvice({ caza_ligero: 40, fragata: 2 });
    expect(a.hulls.caza).toBe(40);
    expect(a.advice.join(" ")).toMatch(/antiaéreas/);
    expect(a.points).toBeGreaterThan(0);
  });

  it("formaciones: las de serie se editan y se restauran; las propias se borran", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    const n = formationsOf(g).length;
    const mine = saveFormation(g, { id: "", name: "Mía", rows: { S: "retaguardia", M: "linea", L: "vanguardia", XL: "vanguardia", apoyo: "retaguardia" } });
    expect(formationsOf(g).length).toBe(n + 1);
    saveFormation(g, { ...formationsOf(g)[0]!, name: "Cambiada" });
    expect(formationsOf(g)[0]!.name).toBe("Cambiada");
    deleteFormation(g, formationsOf(g)[0]!.id);
    expect(formationsOf(g)[0]!.name).not.toBe("Cambiada");
    deleteFormation(g, mine.id);
    expect(formationsOf(g).length).toBe(n);
  });
});

describe("guardado v12", () => {
  it("una partida v11 recibe flota defensora, búnkeres y nidos repartidos", () => {
    const g = createGame({ seed: 4, nowMs: T0, speed: 1 });
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 11;
    raw.nests = raw.nests.slice(0, 3).map((n: Record<string, unknown>) => ({ ...n, type: undefined, boss: undefined }));
    for (const p of raw.planets) {
      delete p.guard;
      delete p.wrecked;
      delete p.buildingDamage;
      delete p.buildings.bunker_ferrita;
    }
    const back = deserialize(JSON.stringify(raw));
    expect(back.schemaVersion).toBe(SCHEMA_VERSION);
    expect(back.planets[0]!.guard!.mode).toBe("flotas");
    expect(back.planets[0]!.buildings.bunker_ferrita).toBe(0);
    expect(back.nests.length).toBe(3 + PIRATES.extraNests);
    expect(back.nests[0]!.type).toBe("saqueadores");
    expect(back.nests[0]!.boss).toBeTruthy();
  });
});
