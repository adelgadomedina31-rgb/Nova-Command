/**
 * Fase 10: «Simular combate» antes de atacar y desglose de daño por ronda en el visor.
 */
import { describe, expect, it } from "vitest";
import { createGame, resolveBattle, serialize, simulateAttack, type GameState } from "../src/index";

const T0 = Date.UTC(2026, 0, 1);

function armed(): GameState {
  const g = createGame({ seed: 3, nowMs: T0, speed: 1 });
  const p = g.planets[0]!;
  Object.assign(p.buildings, { hangar: 6, astillero_pequeno: 4, laboratorio: 4 });
  p.resources = { ferrita: 400_000, silicio: 400_000, helio3: 100_000 };
  p.goods = { ...p.goods, helix: 1e6 };
  return g;
}

describe("Simular combate", () => {
  it("no cambia la partida y da siempre lo mismo para el mismo plan", () => {
    const g = armed();
    g.planets[0]!.ships = { caza_ligero: 60, fragata_escolta: 10 };
    const nest = g.nests[0]!;
    const before = serialize(g);
    const a = simulateAttack(g, [{ planetId: "p1", ships: { caza_ligero: 60, fragata_escolta: 10 } }], { type: "nido", nestId: nest.id }, { ships: nest.ships, defenses: nest.defenses }, 40);
    const b = simulateAttack(g, [{ planetId: "p1", ships: { caza_ligero: 60, fragata_escolta: 10 } }], { type: "nido", nestId: nest.id }, { ships: nest.ships, defenses: nest.defenses }, 40);
    expect(serialize(g)).toBe(before);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.value.win + a.value.loss + a.value.draw).toBeCloseTo(1);
    expect(a.value).toMatchObject({ runs: 40, siege: true });
    expect(b.value.win).toBe(a.value.win);
    expect(b.value.myLoss).toBe(a.value.myLoss);
    expect(a.value.sample.rounds.length).toBeGreaterThan(1);
  });

  it("una flota enorme contra un nido de nivel 1 gana casi siempre", () => {
    const g = armed();
    g.planets[0]!.ships = { caza_ligero: 200, fragata_escolta: 30 };
    const nest = g.nests.find((n) => n.tier === 1) ?? g.nests[0]!;
    const r = simulateAttack(g, [{ planetId: "p1", ships: { caza_ligero: 200, fragata_escolta: 30 } }], { type: "nido", nestId: nest.id }, { ships: nest.ships, defenses: nest.defenses }, 30);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.win).toBeGreaterThan(0.9);
  });

  it("sin naves o sin saber nada del enemigo explica por qué no simula", () => {
    const g = armed();
    g.planets[0]!.ships = { caza_ligero: 10 };
    const nest = g.nests[0]!;
    const none = simulateAttack(g, [{ planetId: "p1", ships: { caza_ligero: 10 } }], { type: "nido", nestId: nest.id }, { ships: {} }, 10);
    expect(none.ok).toBe(false);
    const empty = simulateAttack(g, [{ planetId: "p1", ships: {} }], { type: "nido", nestId: nest.id }, { ships: nest.ships }, 10);
    expect(empty.ok).toBe(false);
  });
});

describe("Visor: desglose de daño por ronda", () => {
  it("el daño de cada ronda se reparte entre escudo y casco y por familia de armas", () => {
    const g = armed();
    g.planets[0]!.ships = { caza_ligero: 80, fragata_escolta: 12 };
    const nest = g.nests[0]!;
    const r = simulateAttack(g, [{ planetId: "p1", ships: { caza_ligero: 80, fragata_escolta: 12 } }], { type: "nido", nestId: nest.id }, { ships: nest.ships, defenses: nest.defenses }, 5);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    let any = false;
    for (const round of r.value.sample.rounds) {
      for (const k of ["atacante", "defensor"] as const) {
        const f = round.fire?.[k];
        if (!f || f.damage <= 0) continue;
        any = true;
        expect((f.shield ?? 0) + (f.hull ?? 0)).toBeCloseTo(f.damage, 0);
        const fam = Object.values(f.byFamily ?? {}).reduce((a, n) => a + n, 0);
        expect(fam).toBeCloseTo(f.damage, 0);
      }
    }
    expect(any).toBe(true);
  });

  it("el desglose no cambia el resultado de una batalla (mismo azar)", () => {
    const input = {
      attacker: { name: "A", fleets: [{ name: "A", commander: { level: 1, stars: 0 }, doctrine: "asalto" as const, groups: [{ classId: "caza_ligero", count: 30, pilots: { level: 1, stars: 0 } }] }] },
      defender: { name: "B", fleets: [{ name: "B", commander: { level: 1, stars: 0 }, doctrine: "defensa" as const, groups: [{ classId: "fragata_escolta", count: 6, pilots: { level: 1, stars: 0 } }] }] },
      terrainId: "abierto", seed: 99,
    };
    const a = resolveBattle(input);
    const b = resolveBattle(input);
    expect(a.winner).toBe(b.winner);
    expect(a.rounds.map((x) => x.fire?.atacante.damage)).toEqual(b.rounds.map((x) => x.fire?.atacante.damage));
  });
});
