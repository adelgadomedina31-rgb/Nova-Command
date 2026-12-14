import { describe, expect, it } from "vitest";
import {
  SHIP_CLASSES, SIEGE, SIEGE_LAYERS, AMMO_TYPES, addStock, advance, armorOf, armorThrough, createGame, fixedHitChance, resolveBattle, saveFleetGroup,
  sendMission, setGuard, splitDocked, type BattleInput,
} from "../src/index";
import { newEvent } from "../src/game/world";
import { adSide, ciudadelaSide } from "../../../tools/sim/asedio-ad";

const T0 = Date.UTC(2026, 0, 1);
const std = AMMO_TYPES.estandar!;
const weapon = (cls: string, i = 0) => SHIP_CLASSES[cls]!.weapons[i]!;

describe("blindaje y penetración", () => {
  it("cien cañones de 20 mm no le hacen cosquillas a un crucero pesado; un riel pesado sí", () => {
    const cp = armorOf(SHIP_CLASSES.crucero_pesado!);
    expect(armorThrough(weapon("caza_ligero"), std, cp)).toBeLessThan(0.08);
    expect(armorThrough(weapon("crucero_batalla"), std, cp)).toBe(1);
    // A un caza o una fragata, un 20 mm sí les hace daño.
    expect(armorThrough(weapon("caza_ligero"), std, armorOf(SHIP_CLASSES.caza_ligero!))).toBe(1);
  });

  it("la munición perforante sube la penetración y la de fragmentación la baja", () => {
    const w = weapon("fragata"); // 120 mm
    const armor = armorOf(SHIP_CLASSES.acorazado!);
    const base = armorThrough(w, std, armor);
    expect(armorThrough(w, AMMO_TYPES.perforante!, armor)).toBeGreaterThan(base);
    expect(armorThrough(w, AMMO_TYPES.fragmentacion!, armor)).toBeLessThan(base);
  });

  it("las defensas fijas casi nunca se fallan", () => {
    expect(fixedHitChance(0)).toBeGreaterThanOrEqual(0.85);
    expect(fixedHitChance(-0.3)).toBeGreaterThanOrEqual(0.85);
  });
});

describe("asedio a una Ciudadela con una flota muy superior", () => {
  const input = (seed: number, terrainId = "abierto"): BattleInput => ({
    attacker: adSide(), defender: ciudadelaSide(), terrainId, seed, siege: true, approach: SIEGE.approach, maxRounds: SIEGE.maxRounds, layerNames: SIEGE_LAYERS,
  });

  it("la arrasa dentro de las rondas del asedio, sin necesidad de ¡a muerte!", () => {
    for (let seed = 1; seed <= 4; seed++) {
      const r = resolveBattle(input(seed));
      expect(r.winner).toBe("atacante");
      expect(r.roundsFought).toBeLessThanOrEqual(SIEGE.maxRounds);
      // Los cruceros pesados no caen ante defensas S.
      expect(r.atacante.byClass.crucero_pesado!.destroyed).toBe(0);
    }
  });

  it("en un campo de asteroides también gana con ¡a muerte!, y nunca se queda 52 rondas sin munición", () => {
    const r = resolveBattle({ ...input(1, "asteroides"), noQuarter: true });
    expect(r.winner).toBe("atacante");
    expect(r.roundsFought).toBeLessThan(SIEGE.maxRounds + 20);
  });

  it("sin munición, la flota se retira en pocas rondas en vez de quedarse disparando al aire", () => {
    const a = adSide();
    a.fleets[0]!.supply = { proyectil: 0, misil: 0, celda: 0 };
    a.fleets[0]!.specialCharges = {};
    const r = resolveBattle({ ...input(1), attacker: a, noQuarter: true });
    expect(r.roundsFought).toBeLessThan(SIEGE.maxRounds + 5);
    if (r.winner === "empate") expect(r.reason).toMatch(/se retira/);
  });
});

describe("bombarderos", () => {
  it("sus bombas solo caen sobre defensas: contra una flota sola no tiran ninguna", () => {
    const r = resolveBattle({
      attacker: { name: "A", fleets: [{ name: "A", commander: { level: 0, stars: 0 }, doctrine: "asalto", groups: [{ classId: "bombardero_linea", count: 4, pilots: { level: 1, stars: 0 } }] }] },
      defender: { name: "D", fleets: [{ name: "D", commander: { level: 0, stars: 0 }, doctrine: "defensa", groups: [{ classId: "fragata", count: 6, pilots: { level: 0, stars: 0 } }] }] },
      terrainId: "abierto", seed: 3,
    });
    expect(r.atacante.fire?.bomba?.shots ?? 0).toBe(0);
  });

  it("contra una base bombardean las defensas de tierra aunque la flota defensora siga en pie", () => {
    const r = resolveBattle({
      attacker: { name: "A", fleets: [{ name: "A", commander: { level: 0, stars: 0 }, doctrine: "asalto", groups: [{ classId: "bombardero_linea", count: 3, pilots: { level: 1, stars: 0 } }] }] },
      defender: {
        name: "D", fleets: [
          { name: "Flota", commander: { level: 0, stars: 0 }, doctrine: "defensa", layer: 0, groups: [{ classId: "fragata", count: 3, pilots: { level: 0, stars: 0 } }] },
          { name: "Tierra", commander: { level: 0, stars: 0 }, doctrine: "defensa", layer: 3, groups: [{ classId: "bastion", count: 10, pilots: { level: 0, stars: 0 } }] },
        ],
      },
      terrainId: "abierto", seed: 2, siege: true, approach: 2, maxRounds: 4,
    });
    expect(r.atacante.fire?.bomba?.hits ?? 0).toBeGreaterThan(0);
    expect(r.defensor.byClass.bastion!.destroyed + r.defensor.byClass.bastion!.disabled).toBeGreaterThan(0);
  });
});

describe("defensa planetaria por flotas", () => {
  it("las flotas elegidas defienden con sus naves de reparación y logística; las demás no", () => {
    const g = createGame({ seed: 3, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    p.ships = { fragata: 6, nave_taller: 1, nave_suministro: 1, carguero_ligero: 2, destructor: 2 };
    const a = saveFleetGroup(g, { planetId: p.id, name: "Alfa", ships: { fragata: 4, nave_taller: 1, nave_suministro: 1, carguero_ligero: 2 } });
    const b = saveFleetGroup(g, { planetId: p.id, name: "Beta", ships: { destructor: 2 } });
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    setGuard(g, p.id, { groups: [a.value.id], unassigned: false });
    const s = splitDocked(p, g);
    expect(s.guard).toEqual({ fragata: 4, nave_taller: 1, nave_suministro: 1 });
    expect(s.rest.destructor).toBe(2);
    expect(s.rest.carguero_ligero).toBe(2);
    // Con las naves sin flota: también las 2 fragatas sueltas.
    setGuard(g, p.id, { unassigned: true });
    expect(splitDocked(p, g).guard.fragata).toBe(6);
  });
});

describe("interceptar una incursión", () => {
  it("una flota fuerte sale a su encuentro y la incursión no llega al planeta", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    g.nests = g.nests.slice(0, 1);
    const p = g.planets[0]!;
    g.research.sensores = 7;
    advance(g, g.nests[0]!.nextRaidAt + 1);
    const raid = g.raids[0]!;
    expect(raid).toBeTruthy();
    // Solo se puede salir a interceptarla cuando los sensores la ven.
    advance(g, raid.detectedAt + 1);
    p.ships = { ...p.ships, destructor: 1 };
    addStock(p, "helix", 50_000);
    const sent = sendMission(g, p.id, "ataque", { type: "incursion", raidId: raid.id, planetId: p.id }, { destructor: 1 }, g.now);
    expect(sent.ok).toBe(true);
    if (!sent.ok) return;
    expect(sent.value.arriveAt).toBeLessThan(raid.arriveAt);
    advance(g, raid.arriveAt + 1);
    expect(g.raids.some((r) => r.id === raid.id)).toBe(false);
    expect(g.reports.some((r) => r.title.startsWith("Intercepción"))).toBe(true);
    expect(g.reports.some((r) => r.kind === "defensa" && r.at === raid.arriveAt)).toBe(false);
  });

  it("si la Vanguardia corta una incursión, no llega al planeta y tu intercepción explica qué pasó", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    g.nests = g.nests.slice(0, 1);
    const p = g.planets[0]!;
    g.research.sensores = 7;
    advance(g, g.nests[0]!.nextRaidAt + 1);
    const raid = g.raids[0]!;
    expect(raid).toBeTruthy();
    // Solo se puede salir a interceptarla cuando los sensores la ven.
    advance(g, raid.detectedAt + 1);
    expect(g.world).toBeTruthy();
    const wayAt = Math.round(g.now + (raid.arriveAt - g.now) * 0.3);
    g.world!.events.push(newEvent(g, "patrulla", g.now, p.coords, "La Vanguardia sale al paso", "", wayAt, {
      ships: { acorazado: 6, crucero: 10 }, pilots: 3, commander: 3, raidId: raid.id, nestId: raid.nestId, planetId: p.id, nextAt: wayAt,
    }));
    p.ships = { ...p.ships, destructor: 1 };
    addStock(p, "helix", 50_000);
    const sent = sendMission(g, p.id, "ataque", { type: "incursion", raidId: raid.id, planetId: p.id }, { destructor: 1 }, g.now);
    expect(sent.ok).toBe(true);
    advance(g, raid.arriveAt + 1);
    expect(g.raids.some((r) => r.id === raid.id)).toBe(false);
    expect(g.reports.some((r) => r.kind === "defensa" && r.at === raid.arriveAt)).toBe(false);
    const miss = g.reports.find((r) => r.title === "Intercepción: la incursión ya no estaba");
    if (miss) expect(miss.note).toContain("Vanguardia");
  });
});
