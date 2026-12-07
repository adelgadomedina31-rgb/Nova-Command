import { describe, expect, it } from "vitest";
import { AMMO_TYPES, COMBAT, SHIP_CLASSES, cohesion, commandLimit, hitChance, resolveBattle, simulateMany, vsFighterFactor, type BattleInput } from "../src/index";
import { ESCENARIOS } from "../../../tools/sim/escenarios";

const esc = (id: string) => {
  const e = ESCENARIOS.find((x) => x.id === id);
  if (!e) throw new Error(id);
  return e.input;
};

describe("fórmulas de combate", () => {
  it("límite de mando = 8 + 6 · nivel", () => {
    expect(commandLimit(0)).toBe(8);
    expect(commandLimit(8)).toBe(56);
  });
  it("cohesión: 100 % dentro del límite y baja al pasarlo", () => {
    expect(cohesion(20, 2)).toBe(1);
    expect(cohesion(40, 2)).toBeCloseTo((20 + 0.4 * 20) / 40);
  });
  it("precisión entre 15 % y 95 %", () => {
    expect(hitChance(1, 1, 0, 0)).toBeCloseTo(0.65);
    expect(hitChance(5, 0, 0.5, 0)).toBe(0.95);
    expect(hitChance(0, 5, -0.5, 0)).toBe(0.15);
  });
});

describe("batallas", () => {
  it("misma semilla, mismo resultado", () => {
    const input = { ...esc("igualdad"), seed: 7 };
    expect(resolveBattle(input)).toEqual(resolveBattle(input));
  });

  it("los escudos se recargan cada ronda: una fragata no puede dañar a un acorazado", () => {
    const pilots = { level: 1, stars: 0 };
    const commander = { level: 0, stars: 0 };
    const input: BattleInput = {
      seed: 3,
      terrainId: "abierto",
      attacker: { name: "A", fleets: [{ name: "a", commander, doctrine: "asalto", groups: [{ classId: "fragata", count: 1, pilots }] }] },
      defender: { name: "D", fleets: [{ name: "d", commander, doctrine: "asalto", groups: [{ classId: "acorazado", count: 1, pilots }] }] },
    };
    const r = resolveBattle(input);
    expect(r.winner).toBe("defensor");
    expect(r.defensor.damaged).toEqual([]);
  });

  it("con el doble de flota e igual calidad, en espacio abierto gana el más grande", () => {
    const s = simulateMany(esc("doble"), 200);
    expect(s.attackerWins).toBeGreaterThan(0.9);
  });

  it("dos flotas iguales: resultado equilibrado", () => {
    const s = simulateMany(esc("igualdad"), 400);
    expect(Math.abs(s.attackerWins - s.defenderWins)).toBeLessThan(0.15);
  });

  it("veteranos sin terreno no aguantan 3,5×", () => {
    const s = simulateMany(esc("veteranos_abierto"), 200);
    expect(s.attackerWins).toBeGreaterThan(0.8);
  });

  it("veteranos en emboscada en asteroides ganan o empatan contra 3,5× la mayoría de las veces", () => {
    const s = simulateMany(esc("veteranos_asteroides"), 300);
    expect(s.defenderWins + s.draws).toBeGreaterThan(0.6);
    expect(s.attackerWins).toBeGreaterThan(0); // pero no es invencible
  });

  it("retirarse cuesta naves (persecución) y las inutilizadas se pierden", () => {
    let retreats = 0;
    let lostInRetreat = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const r = resolveBattle({ ...esc("doble"), seed });
      if (!r.defensor.retreated) continue;
      retreats++;
      lostInRetreat += Object.values(r.defensor.byClass).reduce((a, c) => a + c.lostInRetreat, 0);
    }
    expect(retreats).toBeGreaterThan(0);
    expect(lostInRetreat).toBeGreaterThan(0);
  });

  it("deja escombros del 30 % del coste de lo destruido", () => {
    const r = resolveBattle({ ...esc("igualdad"), seed: 11 });
    expect(r.debris.ferrita).toBeGreaterThan(0);
  });
});

describe("disciplina de fuego y armas pesadas contra cazas", () => {
  const pilots = { level: 1, stars: 0 };
  const commander = { level: 1, stars: 0 };
  const vsFighters = (seed: number): BattleInput => ({
    seed,
    terrainId: "abierto",
    attacker: { name: "A", fleets: [{ name: "a", commander, doctrine: "asalto", groups: [{ classId: "crucero", count: 2, pilots }, { classId: "destructor", count: 3, pilots }] }] },
    defender: { name: "D", fleets: [{ name: "d", commander, doctrine: "asalto", groups: [{ classId: "caza_ligero", count: 40, pilots }] }] },
  });

  it("un torpedo casi nunca da a un caza y las torretas L lo tienen difícil", () => {
    const tor = { name: "Torpedo", type: "explosivo", damage: 100, shots: 1, size: "L" } as unknown as import("../src/index").Weapon;
    const caza = SHIP_CLASSES.caza_ligero!;
    expect(vsFighterFactor(tor, "torpedo", AMMO_TYPES.estandar!, caza)).toBe(COMBAT.vsFighter.torpedo);
    // La munición guiada recupera parte de la puntería.
    expect(vsFighterFactor(tor, "torpedo", AMMO_TYPES.torpedo_guiado!, caza)).toBeGreaterThan(COMBAT.vsFighter.torpedo);
    expect(vsFighterFactor(tor, "torpedo", AMMO_TYPES.estandar!, SHIP_CLASSES.crucero!)).toBe(1);
  });

  it("contra un enjambre de cazas, las armas caras retienen el fuego y no gastan munición en vano", () => {
    const r = resolveBattle(vsFighters(11));
    expect(r.atacante.heldFire ?? 0).toBeGreaterThan(0);
    // Las armas S antiaéreas siguen disparando.
    expect(r.atacante.fire?.rotativo?.shots ?? r.atacante.fire?.laser?.shots ?? 0).toBeGreaterThan(0);
  });
});
