import { describe, expect, it } from "vitest";
import {
  BIOMES, COMMAND, SCHEMA_VERSION, advance, biomeOf, buildingLock, canProduce, commandCapacity, commandPenalty, commandUsed, createGame,
  deserialize, energyBreakdown, enqueueProduction, foundSettlement, generateSystem, homePlanet, placementLock, productionLock,
  productionRates, serialize, unitCost, type Body, type BiomeId, type GameState, type Planet,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

function game(seed = 11): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  g.nests = [];
  const p = g.planets[0]!;
  Object.assign(p.buildings, { central_termica: 30, fabrica_robots: 4, laboratorio: 4, almacen_ferrita: 10, almacen_silicio: 10, tanque_helio3: 8 });
  p.resources = { ferrita: 1e8, silicio: 1e8, helio3: 1e7 };
  return g;
}
const ctxOf = (g: GameState) => ({ speed: g.speed, research: g.research, state: g });

/** Un planeta libre con ese bioma cerca del natal. */
function bodyWith(g: GameState, biome: BiomeId, skip = 0): { body: Body; coords: { galaxy: number; system: number; position: number } } {
  const h = homePlanet(g).coords;
  for (let s = 1; s <= 499; s++) {
    if (s === h.system) continue;
    const sys = generateSystem(g.seed, h.galaxy, s, h);
    for (const b of sys.bodies) {
      if (b.kind === "planeta" && b.biome === biome && skip-- <= 0) return { body: b, coords: { galaxy: h.galaxy, system: s, position: b.position } };
    }
  }
  throw new Error("sin planeta");
}

function colony(g: GameState, biome: BiomeId, skip = 0): Planet {
  const { body, coords } = bodyWith(g, biome, skip);
  const p = foundSettlement(g, coords, body, "planeta", T0);
  p.resources = { ferrita: 1e8, silicio: 1e8, helio3: 1e7 };
  return p;
}

describe("Fase 5: biomas", () => {
  it("salen de la semilla: siempre el mismo para el mismo planeta, y el natal es equilibrado", () => {
    const g = game();
    const h = homePlanet(g);
    expect(h.biome).toBe("equilibrado");
    const a = generateSystem(g.seed, h.coords.galaxy, 77, h.coords).bodies.filter((b) => b.kind === "planeta").map((b) => b.biome);
    const b = generateSystem(g.seed, h.coords.galaxy, 77).bodies.filter((b) => b.kind === "planeta").map((b) => b.biome);
    expect(a).toEqual(b);
    expect(a.every((x) => !!x)).toBe(true);
    expect(biomeOf(g.seed, 1, 77, "p3", "gaseoso")).toBe("volatil");
    expect(biomeOf(g.seed, 1, 77, "p3l1", "rocosa")).toBeUndefined();
    // Los cuatro biomas existen en el universo.
    const seen = new Set<string>();
    for (let s = 1; s <= 60; s++) for (const x of generateSystem(g.seed, 1, s).bodies) if (x.biome) seen.add(x.biome);
    expect([...seen].sort()).toEqual(["equilibrado", "ferrico", "siliceo", "volatil"]);
  });

  it("una colonia hereda el bioma de su planeta", () => {
    const g = game();
    const c = colony(g, "ferrico");
    expect(c.biome).toBe("ferrico");
  });

  it("los edificios afines van un 25 % más rápido y gastan un 20 % menos de energía", () => {
    const g = game();
    const fe = colony(g, "ferrico");
    const si = colony(g, "siliceo");
    for (const p of [fe, si]) Object.assign(p.buildings, { central_termica: 25, mina_ferrita: 10, mina_silicio: 10 });
    fe.bonus = {};
    si.bonus = {};
    // Solo lo que dan las minas (sin la producción pasiva del planeta).
    const mines = (p: Planet) => {
      const on = productionRates(p, ctxOf(g)).perHour;
      const off = productionRates({ ...p, buildings: { ...p.buildings, mina_ferrita: 0, mina_silicio: 0 } }, ctxOf(g)).perHour;
      return { ferrita: on.ferrita - off.ferrita, silicio: on.silicio - off.silicio };
    };
    const rf = mines(fe);
    const rs = mines(si);
    expect(rf.ferrita / rs.ferrita).toBeCloseTo(1.25, 5);
    expect(rs.silicio / rf.silicio).toBeCloseTo(1.25, 5);
    // Misma energía instalada; la mina afín gasta menos.
    const use = (p: Planet) => energyBreakdown(p).consumers.find((x) => x.id === "mina_ferrita")!.value;
    expect(use(fe) / use(si)).toBeCloseTo(0.8, 10);
  });
});

describe("Fase 5: capacidad de mando y Alto Mando", () => {
  it("al empezar gastas 1 punto (la luna) de 10; colonia 3, luna 1, puesto 0,5", () => {
    const g = game();
    expect(commandUsed(g)).toBe(1);
    expect(commandCapacity(g)).toBe(COMMAND.base);
    colony(g, "ferrico");
    expect(commandUsed(g)).toBe(4);
    g.research.administracion_imperial = 2;
    expect(commandCapacity(g)).toBe(COMMAND.base + 2 * COMMAND.perAdminLevel);
  });

  it("pasarse resta un 4 % por punto a todo menos la capital, con tope del 60 %, y el Alto Mando lo quita", () => {
    const g = game();
    const cols = [0, 1, 2, 3].map((i) => colony(g, "ferrico", i));
    // 1 (luna) + 4 × 3 = 13 de 10: 3 de más.
    expect(commandUsed(g)).toBe(13);
    expect(commandPenalty(g, cols[0]!)).toBeCloseTo(1 - 3 * 0.04, 10);
    expect(commandPenalty(g, homePlanet(g))).toBe(1);
    const c = cols[0]!;
    Object.assign(c.buildings, { central_termica: 20, mina_ferrita: 10 });
    const before = productionRates(c, ctxOf(g)).perHour.ferrita;
    homePlanet(g).buildings.alto_mando = 1;
    const after = productionRates(c, ctxOf(g)).perHour.ferrita;
    expect(commandPenalty(g, c)).toBe(1);
    expect(before / after).toBeCloseTo(0.88, 5);
    // Tope del 60 %.
    homePlanet(g).buildings.alto_mando = 0;
    for (let i = 4; i < 20; i++) colony(g, "volatil", i);
    expect(commandPenalty(g, c)).toBeCloseTo(0.4, 10);
  });

  it("el Alto Mando y el Astillero Capital solo se construyen en la capital", () => {
    const g = game();
    const c = colony(g, "equilibrado");
    expect(placementLock(c, "alto_mando", g)).toMatch(/capital/);
    expect(placementLock(homePlanet(g), "alto_mando", g)).toBeNull();
    expect(buildingLock(c, "astillero_capital", g.research, g)).toMatch(/capital/);
  });
});

describe("Fase 5: Astillero Capital", () => {
  function shipyardReady(g: GameState, p: Planet) {
    Object.assign(p.buildings, { hangar: 5, astillero_pequeno: 6, astillero_mediano: 8, astillero_orbital: 10, central_termica: 30 });
    for (const t of Object.keys(g.research)) g.research[t as keyof typeof g.research] = 12;
    p.goods = { placas_titanio: 1e6, componentes: 1e6, imanes: 1e6, aleaciones: 1e6 };
  }

  it("las naves capitales piden Astillero Capital en la capital; las grandes (L) no", () => {
    const g = game();
    const h = homePlanet(g);
    shipyardReady(g, h);
    expect(productionLock(h, "dreadnought", g.research, g)).toMatch(/Astillero Capital/);
    expect(canProduce(g, h.id, "dreadnought", 1).ok).toBe(false);
    expect(productionLock(h, "acorazado", g.research, g)).toBeNull();
    // Las defensas capitales (Kraken, Supernova) no lo piden.
    h.buildings.centro_defensa = 21;
    expect(productionLock(h, "kraken", g.research, g)).toBeNull();
    h.buildings.astillero_capital = 1;
    expect(productionLock(h, "dreadnought", g.research, g)).toBeNull();
    const ok = canProduce(g, h.id, "titan", 1);
    expect(ok).toMatchObject({ ok: true });
  });

  it("en una colonia: Astillero orbital 8 y Alto Mando 8 en la capital, a coste ×4", () => {
    const g = game();
    const c = colony(g, "ferrico");
    shipyardReady(g, c);
    homePlanet(g).buildings.alto_mando = 7;
    expect(canProduce(g, c.id, "dreadnought", 1).ok).toBe(false);
    homePlanet(g).buildings.alto_mando = 8;
    const r = canProduce(g, c.id, "dreadnought", 1);
    expect(r).toMatchObject({ ok: true });
    const base = unitCost("dreadnought", 1);
    if (r.ok) expect(r.value).toEqual({ ferrita: 4 * base.ferrita, silicio: 4 * base.silicio, helio3: 4 * base.helio3 });
    // La capital, sin Astillero Capital, no puede.
    expect(canProduce(g, homePlanet(g).id, "dreadnought", 1).ok).toBe(false);
    const fe0 = c.resources.ferrita;
    expect(enqueueProduction(g, c.id, "dreadnought", 1, T0).ok).toBe(true);
    const item = c.production.astillero_orbital.find((x) => x.unitId === "dreadnought")!;
    expect(item.costFactor).toBe(4);
    // Se paga ×4 al empezar.
    expect(item.paid.ferrita).toBe(4 * base.ferrita);
    expect(fe0 - c.resources.ferrita).toBe(4 * base.ferrita);
  });

  it("el Astillero Capital acelera las naves XL de la capital", () => {
    const g = game();
    const h = homePlanet(g);
    shipyardReady(g, h);
    h.goods = { placas_titanio: 1e6, componentes: 1e6, imanes: 1e6, aleaciones: 1e6 };
    h.buildings.astillero_capital = 1;
    enqueueProduction(g, h.id, "dreadnought", 1, T0);
    const slow = h.production.astillero_orbital[0]!.unitMs!;
    const g2 = game();
    const h2 = homePlanet(g2);
    shipyardReady(g2, h2);
    h2.goods = { ...h.goods };
    h2.buildings.astillero_capital = 6;
    enqueueProduction(g2, h2.id, "dreadnought", 1, T0);
    expect(h2.production.astillero_orbital[0]!.unitMs!).toBeLessThan(slow);
  });
});

describe("Fase 5: Extractor de menas", () => {
  it("solo en biomas con mena; saca las menas de su bioma a ritmo bajo", () => {
    const g = game();
    g.research.mineria_espacial = 2;
    const v = colony(g, "volatil");
    v.buildings.mina_ferrita = 6;
    expect(buildingLock(v, "extractor_menas", g.research, g)).toMatch(/bioma/);
    const f = colony(g, "ferrico");
    Object.assign(f.buildings, { centro_colonial: 2, mina_ferrita: 6, central_termica: 20 });
    expect(buildingLock(f, "extractor_menas", g.research, g)).toBeNull();
    f.buildings.extractor_menas = 5;
    f.buildings.almacen_menas = 5;
    advance(g, T0 + 10 * HOUR);
    const ti = f.goods.titanita ?? 0;
    const cu = f.goods.cobre ?? 0;
    expect(ti).toBeGreaterThan(0);
    expect(cu / ti).toBeCloseTo(BIOMES.ferrico.ore.cobre!, 5);
    expect(f.goods.neodimio ?? 0).toBe(0);
    // Ritmo bajo: menos de 100 por hora a nivel 5.
    expect(ti / 10).toBeLessThan(100);
  });
});

describe("Fase 5: guardado v23", () => {
  it("la versión del guardado es la 27 (puestos avanzados)", () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(27);
  });

  it("migra una v22 sin penalización: Alto Mando que cubre las colonias, Astillero Capital al nivel del orbital y biomas", () => {
    const g = game();
    const cols = [0, 1, 2, 3, 4].map((i) => colony(g, i % 2 ? "siliceo" : "ferrico", i));
    const h = homePlanet(g);
    h.buildings.astillero_orbital = 7;
    h.ships = { dreadnought: 2 };
    const raw = JSON.parse(serialize(g)) as Record<string, unknown> & { planets: Record<string, unknown>[] };
    for (const p of raw.planets) {
      delete p.biome;
      const b = p.buildings as Record<string, number>;
      delete b.alto_mando;
      delete b.astillero_capital;
      delete b.extractor_menas;
    }
    raw.schemaVersion = 22;
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    const mh = homePlanet(m);
    // 5 colonias × 3 + luna = 16 de 10 pedirían Alto Mando 2 (18), pero la Fase 5b
    // lo sube hasta la era de lo que ya tienes: los dreadnought son de la era 7.
    expect(mh.buildings.alto_mando).toBe(7);
    expect(mh.buildings.astillero_capital).toBe(7);
    expect(mh.biome).toBe("equilibrado");
    expect(mh.ships.dreadnought).toBe(2);
    for (const c of cols) expect(m.planets.find((p) => p.id === c.id)!.biome).toBe(c.biome);
    expect(m.planets.find((p) => p.kind === "luna")!.biome).toBeUndefined();
    for (const p of m.planets) expect(commandPenalty(m, p)).toBe(1);
  });
});
