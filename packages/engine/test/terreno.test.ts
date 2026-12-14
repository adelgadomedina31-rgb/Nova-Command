/**
 * Fase 2 · El terreno cuenta en todas las batallas: asedios con postura
 * orbital, intercepciones y emboscadas según la seguridad, y las tres
 * interacciones de terreno y armas.
 */
import { describe, expect, it } from "vitest";
import {
  INTERCEPT_TERRAIN, SCHEMA_VERSION, TERRAINS, canAmbush, createGame, createRng, deserialize, garrisonOfficer, homePlanet,
  interceptTerrain, postureAvailable, raidTerrain, resolveBattle, serialize, setGuard, siegeTerrain, siegeTerrainAt, siegeTerrainFor,
  systemAt, terrainAccuracy, terrainHitFactor, xlCap, advance,
  type BattleInput, type GameState, type Weapon,
} from "../src/index";

const T0 = Date.UTC(2026, 0, 1);
const pilots = { level: 2, stars: 0 };
const commander = { level: 1, stars: 0 };

function game(seed = 3): GameState {
  return createGame({ seed, nowMs: T0, speed: 1 });
}

describe("terreno del asedio", () => {
  it("es siempre el mismo para el mismo planeta", () => {
    const a = game(11);
    const b = game(11);
    expect(siegeTerrain(a, homePlanet(a))).toBe(siegeTerrain(b, homePlanet(b)));
    const p = homePlanet(a);
    for (let i = 0; i < 5; i++) expect(siegeTerrainAt(a, p.coords, p.body)).toBe(siegeTerrain(a, p));
  });

  it("sigue las reglas: estrella azul o blanca → estrella; cinturón → asteroides", () => {
    const g = game(4);
    let seenStar = false;
    let seenBelt = false;
    for (let s = 1; s <= 200 && !(seenStar && seenBelt); s++) {
      const c = { galaxy: 1, system: s };
      const sys = systemAt(g, c);
      const t = siegeTerrainAt(g, c, sys.bodies[0]!.id);
      if (sys.star.id === "azul" || sys.star.id === "blanca") {
        expect(t).toBe("estrella");
        seenStar = true;
      } else if (sys.bodies.some((b) => b.kind === "asteroide")) {
        expect(t).toBe("asteroides");
        seenBelt = true;
      } else {
        expect(["nebulosa", "abierto", "asteroides"]).toContain(t);
      }
    }
    expect(seenStar && seenBelt).toBe(true);
  });

  it("los terrenos de asedio existen todos en la tabla de terrenos", () => {
    const g = game(9);
    for (let s = 1; s <= 120; s++) {
      const sys = systemAt(g, { galaxy: 2, system: s });
      for (const b of sys.bodies.slice(0, 3)) expect(TERRAINS[siegeTerrainAt(g, { galaxy: 2, system: s }, b.id)]).toBeDefined();
    }
  });
});

describe("postura orbital", () => {
  it("sin Sensores ni oficial no se puede elegir: manda la media", () => {
    const g = game();
    const p = homePlanet(g);
    g.research.sensores = 0;
    expect(garrisonOfficer(g, p.id)).toBeUndefined();
    expect(postureAvailable(g, p)).toBe(false);
    expect(setGuard(g, p.id, { orbitalPosture: "alta" })).toBe(false);
    expect(siegeTerrainFor(g, p).posture).toBe("media");
    expect(siegeTerrainFor(g, p).terrainId).toBe(siegeTerrain(g, p));
  });

  it("alta fuerza espacio abierto; baja busca cobertura", () => {
    const g = game();
    const p = homePlanet(g);
    g.research.sensores = 1;
    expect(setGuard(g, p.id, { orbitalPosture: "alta" })).toBe(true);
    expect(siegeTerrainFor(g, p)).toMatchObject({ terrainId: "abierto", posture: "alta" });
    setGuard(g, p.id, { orbitalPosture: "baja" });
    expect(["asteroides", "nebulosa"]).toContain(siegeTerrainFor(g, p).terrainId);
    setGuard(g, p.id, { orbitalPosture: "media" });
    expect(siegeTerrainFor(g, p).terrainId).toBe(siegeTerrain(g, p));
  });

  it("la incursión se defiende en el terreno de la postura y el informe lo guarda", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    g.research.sensores = 1;
    const p = homePlanet(g);
    p.defenses = { centinela: 6 };
    setGuard(g, p.id, { orbitalPosture: "alta" });
    const first = Math.min(...g.nests.map((n) => n.nextRaidAt));
    advance(g, first + 1);
    const r = g.raids[0]!;
    advance(g, r.arriveAt + 1);
    const rep = g.reports.find((x) => x.kind === "defensa" && x.battle);
    expect(rep).toBeDefined();
    expect(rep!.battle!.terrainId).toBe("abierto");
    expect(rep!.siege?.posture).toBe("alta");
  });
});

describe("intercepciones y emboscadas", () => {
  it("el reparto por seguridad cuadra con 10.000 tiradas (±2 %)", () => {
    for (const sec of ["alta", "baja", "sin_ley"] as const) {
      const rng = createRng(77);
      const n = { abierto: 0, nebulosa: 0, asteroides: 0 } as Record<string, number>;
      for (let i = 0; i < 10_000; i++) n[interceptTerrain(sec, rng.next())]!++;
      const [a, b, c] = INTERCEPT_TERRAIN[sec];
      expect(Math.abs(n.abierto! / 10_000 - a)).toBeLessThan(0.02);
      expect(Math.abs(n.nebulosa! / 10_000 - b)).toBeLessThan(0.02);
      expect(Math.abs(n.asteroides! / 10_000 - c)).toBeLessThan(0.02);
    }
  });

  it("con Sensores 4 ya sabes el terreno de la incursión; antes, no", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    const first = Math.min(...g.nests.map((n) => n.nextRaidAt));
    advance(g, first + 1);
    const r = g.raids[0]!;
    r.intelLevel = 3;
    expect(raidTerrain(g, r)).toBeNull();
    r.intelLevel = 4;
    expect(raidTerrain(g, r)?.terrainId).toBe(siegeTerrainFor(g, homePlanet(g)).terrainId);
  });

  it("la emboscada de tus defensores necesita Sensores 4", () => {
    const g = game();
    g.research.sensores = 3;
    expect(canAmbush(g)).toBe(false);
    g.research.sensores = 4;
    expect(canAmbush(g)).toBe(true);
  });
});

describe("terreno y armas", () => {
  const L: Weapon = { name: "Riel pesado", size: "L", damage: 100, shots: 1, type: "cinetico" };
  const S: Weapon = { name: "Cañón 20 mm", size: "S", damage: 10, shots: 1, type: "cinetico" };
  const torpedo: Weapon = { name: "Torpedo", size: "M", damage: 300, shots: 1, type: "explosivo" };
  const misil: Weapon = { name: "Misil", size: "M", damage: 50, shots: 1, type: "explosivo" };

  it("asteroides: −15 % a armas L y torpedos; las S no pierden", () => {
    const t = TERRAINS.asteroides!;
    expect(terrainHitFactor(t, L, "riel")).toBeCloseTo(0.85);
    expect(terrainHitFactor(t, torpedo, "torpedo")).toBeCloseTo(0.85);
    expect(terrainHitFactor(t, S, "proyectil")).toBe(1);
    expect(terrainHitFactor(TERRAINS.abierto!, L, "riel")).toBe(1);
  });

  it("asteroides: como mucho 1 nave XL por cada 15 puntos de frente", () => {
    expect(xlCap(45, 15)).toBe(3);
    expect(xlCap(10, 15)).toBe(1);
    expect(xlCap(Infinity, 15)).toBe(Infinity);
    expect(xlCap(45, undefined)).toBe(Infinity);
  });

  it("nebulosa: misiles y torpedos recuperan la mitad de la penalización", () => {
    const t = TERRAINS.nebulosa!;
    expect(terrainAccuracy(t, S, "proyectil")).toBeCloseTo(-0.1);
    expect(terrainAccuracy(t, misil, "misil")).toBeCloseTo(-0.05);
  });

  it("estrella: las celdas de energía se gastan un 20 % más", () => {
    const base: Omit<BattleInput, "terrainId"> = {
      seed: 21,
      attacker: { name: "A", fleets: [{ name: "a", commander, doctrine: "asalto", groups: [{ classId: "crucero", count: 3, pilots }] }] },
      defender: { name: "D", fleets: [{ name: "d", commander, doctrine: "asalto", groups: [{ classId: "destructor", count: 6, pilots }] }] },
    };
    // Mismo terreno salvo el gasto de celdas: la batalla es idéntica y solo cambia lo gastado.
    TERRAINS.prueba_celdas = { ...TERRAINS.abierto!, id: "prueba_celdas", cellCost: 1.2 };
    try {
      const a = resolveBattle({ ...base, terrainId: "abierto" });
      const b = resolveBattle({ ...base, terrainId: "prueba_celdas" });
      expect(b.roundsFought).toBe(a.roundsFought);
      const ca = a.atacante.supplyUsed?.celda ?? 0;
      expect(ca).toBeGreaterThan(0);
      expect(b.atacante.supplyUsed?.celda ?? 0).toBeCloseTo(ca * 1.2, 5);
      expect(b.atacante.supplyUsed?.proyectil ?? 0).toBeCloseTo(a.atacante.supplyUsed?.proyectil ?? 0, 5);
    } finally {
      delete TERRAINS.prueba_celdas;
    }
    expect(TERRAINS.estrella!.cellCost).toBe(1.2);
  });

  it("la batalla guarda su terreno", () => {
    const r = resolveBattle({
      seed: 1, terrainId: "nebulosa",
      attacker: { name: "A", fleets: [{ name: "a", commander, doctrine: "asalto", groups: [{ classId: "fragata", count: 2, pilots }] }] },
      defender: { name: "D", fleets: [{ name: "d", commander, doctrine: "asalto", groups: [{ classId: "fragata", count: 2, pilots }] }] },
    });
    expect(r.terrainId).toBe("nebulosa");
  });
});

describe("guardado v19", () => {
  it("una partida v18 carga con la postura orbital media", () => {
    const g = game();
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 18;
    for (const p of raw.planets) if (p.guard) delete p.guard.orbitalPosture;
    const back = deserialize(JSON.stringify(raw));
    expect(back.schemaVersion).toBe(SCHEMA_VERSION);
    for (const p of back.planets) if (p.guard) expect(p.guard.orbitalPosture).toBe("media");
  });
});

describe("guardado v20: escombros de una defensa", () => {
  it("el informe de defensa guarda el planeta atacado (donde quedan los escombros)", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    const p = homePlanet(g);
    p.defenses = { centinela: 6 };
    const first = Math.min(...g.nests.map((n) => n.nextRaidAt));
    advance(g, first + 1);
    advance(g, g.raids[0]!.arriveAt + 1);
    const rep = g.reports.find((x) => x.kind === "defensa" && x.battle);
    expect(rep?.planetId).toBe(p.id);
  });

  it("una partida v19 recupera el planeta de sus informes de defensa", () => {
    const g = game();
    const p = homePlanet(g);
    g.reports.push({ id: 999, at: T0, kind: "defensa", title: "x", outcome: "victoria", ammoUsed: { shots: 0, basic: 0, special: 0, planetId: p.id }, read: false });
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 19;
    const back = deserialize(JSON.stringify(raw));
    expect(back.schemaVersion).toBe(SCHEMA_VERSION);
    expect(back.reports.find((r) => r.id === 999)?.planetId).toBe(p.id);
  });
});
