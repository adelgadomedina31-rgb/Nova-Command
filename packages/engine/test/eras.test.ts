import { describe, expect, it } from "vitest";
import {
  SCHEMA_VERSION,
  BUILDINGS, ERAS, ERA_CAPS, HULL_COST_FACTOR, POWER, POWER_TIERS, PVP, SHIP_CLASSES,
  buildCost, buildCredits, buildGoods, buildTimeMs, canAttackPlayer, canBuild, canProduce, canResearch, capFleet,
  createGame, deserialize, enqueueBuild, eraBuildingCap, eraMilestones, eraTechCap, fleetPower, gloryAfter, homePlanet,
  powerNow, powerTier, rememberedPower, serialize, unitEra, updatePower, type Contender,
} from "../src/index";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 0, 1);

/** Partida real (con eras), como la que empieza un jugador. */
const real = () => createGame({ seed: 5, nowMs: T0 });

describe("Fase 5b: eras del Alto Mando", () => {
  it("las partidas reales tienen eras; las de prueba (con velocidad) no", () => {
    expect(real().noEras).toBeUndefined();
    expect(createGame({ seed: 5, nowMs: T0, speed: 1 }).noEras).toBe(true);
    expect(real().glory).toBe(1000);
  });

  it("hay 10 eras, cada una más cara y más larga que la anterior", () => {
    expect(ERAS).toHaveLength(10);
    for (let i = 1; i < ERAS.length; i++) {
      expect(ERAS[i]!.cost.ferrita).toBeGreaterThan(ERAS[i - 1]!.cost.ferrita);
      expect(ERAS[i]!.hours).toBeGreaterThan(ERAS[i - 1]!.hours);
    }
    // Los primeros niveles ya tardan horas reales (el 2, tres horas).
    expect(ERAS[1]!.hours).toBeGreaterThanOrEqual(3);
  });

  it("el Alto Mando 1 es lo primero: se paga con los recursos iniciales y abre el laboratorio", () => {
    const g = real();
    const h = homePlanet(g);
    expect(h.buildings.alto_mando ?? 0).toBe(0);
    expect(canBuild(h, "laboratorio", g.research, {}, g).ok).toBe(false);
    expect(canBuild(h, "alto_mando", g.research, {}, g).ok).toBe(true);
    expect(buildCost("alto_mando", 1).ferrita).toBeLessThanOrEqual(h.resources.ferrita);
    h.buildings.alto_mando = 1;
    h.buildings.mina_silicio = Math.max(h.buildings.mina_silicio, 2);
    expect(canBuild(h, "laboratorio", g.research, { wait: true }, g).ok).toBe(true);
  });

  it("subir de era tarda horas reales: ni robots ni la velocidad del universo lo acortan", () => {
    const t = buildTimeMs("alto_mando", 3, 0, 8);
    expect(t).toBe(ERAS[2]!.hours * HOUR);
    expect(buildTimeMs("alto_mando", 3, 10, 1, 5)).toBe(t);
  });

  it("cada era pide hitos; las altas, además, materiales y créditos", () => {
    const g = real();
    const h = homePlanet(g);
    h.buildings.alto_mando = 1;
    const m2 = eraMilestones(g, 2);
    expect(m2.length).toBeGreaterThan(0);
    expect(m2.every((r) => r.ok)).toBe(false);
    h.resources = { ferrita: 1e7, silicio: 1e7, helio3: 1e7 };
    expect(canBuild(h, "alto_mando", g.research, {}, g).ok).toBe(false);
    h.buildings.mina_ferrita = 5;
    h.buildings.mina_silicio = 5;
    h.buildings.laboratorio = 2;
    expect(eraMilestones(g, 2).every((r) => r.ok)).toBe(true);
    expect(canBuild(h, "alto_mando", g.research, {}, g).ok).toBe(true);
    expect(enqueueBuild(g, h.id, "alto_mando", T0).ok).toBe(true);
    // La era 4 pide lingotes; la 5, créditos.
    expect(Object.keys(buildGoods("alto_mando", 4)).length).toBeGreaterThan(0);
    expect(buildCredits("alto_mando", 5)).toBeGreaterThan(0);
    expect(buildGoods("mina_ferrita", 4)).toEqual({});
  });

  it("la era fija el tope de los edificios (5 + 3 por nivel) y los robots (Alto Mando + 2)", () => {
    const g = real();
    const h = homePlanet(g);
    h.buildings.alto_mando = 2;
    expect(eraBuildingCap(g, "mina_ferrita")).toBe(ERA_CAPS.buildingBase + 2 * ERA_CAPS.buildingPerLevel);
    expect(eraBuildingCap(g, "fabrica_robots")).toBe(4);
    h.resources = { ferrita: 1e8, silicio: 1e8, helio3: 1e8 };
    h.buildings.mina_ferrita = 11;
    const r = canBuild(h, "mina_ferrita", g.research, {}, g);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/Alto Mando|era/i);
    h.buildings.fabrica_robots = 4;
    expect(canBuild(h, "fabrica_robots", g.research, {}, g).ok).toBe(false);
    // Sin eras (partidas de prueba) no hay tope.
    expect(eraBuildingCap(createGame({ seed: 5, nowMs: T0, speed: 1 }), "mina_ferrita")).toBe(Infinity);
  });

  it("Estado mayor (flotas de combate a la vez) no pasa del nivel del Alto Mando", () => {
    const g = real();
    const h = homePlanet(g);
    h.buildings.alto_mando = 3;
    h.buildings.laboratorio = 10;
    h.resources = { ferrita: 1e8, silicio: 1e8, helio3: 1e8 };
    Object.assign(g.research, { logistica_flota: 2, electronica: 3, ingenieria_estructural: 2 });
    expect(eraTechCap(g, "estado_mayor")).toBe(3);
    g.research.estado_mayor = 3;
    const r = canResearch(g, h.id, "estado_mayor");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("Alto Mando");
    h.buildings.alto_mando = 4;
    expect(canResearch(g, h.id, "estado_mayor").ok).toBe(true);
  });

  it("la era fija el tope de las tecnologías (2 + 2 por nivel)", () => {
    const g = real();
    const h = homePlanet(g);
    h.buildings.alto_mando = 1;
    h.buildings.laboratorio = 10;
    h.resources = { ferrita: 1e8, silicio: 1e8, helio3: 1e8 };
    expect(eraTechCap(g)).toBe(4);
    g.research.ingenieria_energetica = 4;
    expect(canResearch(g, h.id, "ingenieria_energetica").ok).toBe(false);
    h.buildings.alto_mando = 2;
    expect(canResearch(g, h.id, "ingenieria_energetica").ok).toBe(true);
  });

  it("las naves grandes piden era: medianas 3, grandes 6, capitales 7, titán 9; colonizadora 2", () => {
    expect(unitEra("caza_ligero")).toBe(0);
    expect(unitEra("destructor")).toBe(3);
    expect(unitEra("acorazado")).toBe(6);
    expect(unitEra("dreadnought")).toBe(7);
    expect(unitEra("titan")).toBe(9);
    expect(unitEra("colonizadora")).toBe(2);
    expect(unitEra("acorazado_heraldo")).toBe(6);
    const g = real();
    const h = homePlanet(g);
    h.buildings.alto_mando = 2;
    Object.assign(h.buildings, { astillero_pequeno: 8, astillero_mediano: 8, hangar: 8, laboratorio: 8 });
    for (const t of Object.keys(g.research)) (g.research as Record<string, number>)[t] = 10;
    h.resources = { ferrita: 1e8, silicio: 1e8, helio3: 1e8 };
    const r = canProduce(g, h.id, "destructor", 1);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/Alto Mando/);
  });

  it("naves de guerra más caras por casco (OGame): titán ×4, grandes ×2,5, medianas ×1,5; cazas y civiles igual", () => {
    expect(HULL_COST_FACTOR).toEqual({ S: 1, M: 1.5, L: 2.5, XL: 4 });
    expect(SHIP_CLASSES.titan!.cost.ferrita).toBe(4_800_000);
    expect(SHIP_CLASSES.caza_ligero!.cost.ferrita).toBe(3000);
    expect(SHIP_CLASSES.colonizadora!.cost.ferrita).toBe(10000);
    expect(SHIP_CLASSES.carguero_pesado!.cost.ferrita).toBe(6000);
  });

  it("el Alto Mando ya no pide laboratorio ni robots (lo marcan sus hitos)", () => {
    expect(BUILDINGS.alto_mando.requires).toBeUndefined();
  });
});

describe("Fase 5b: nivel de poder", () => {
  it("empieza cerca de 100 y crece con la era, la tecnología y la flota", () => {
    const g = real();
    const p0 = powerNow(g);
    expect(p0.total).toBeGreaterThanOrEqual(POWER.start);
    expect(p0.total).toBeLessThan(150);
    homePlanet(g).buildings.alto_mando = 3;
    const p1 = powerNow(g);
    expect(p1.base).toBeGreaterThan(p0.base);
    homePlanet(g).ships = { ...homePlanet(g).ships, fragata: 50 };
    const p2 = powerNow(g);
    expect(p2.force).toBeGreaterThan(p1.force);
    expect(p2.base).toBeCloseTo(p1.base);
    // Los satélites y las naves civiles no cuentan como fuerza.
    homePlanet(g).ships.carguero_ligero = 500;
    expect(powerNow(g).force).toBeCloseTo(p2.force);
  });

  it("si pierdes la flota, el poder baja despacio (−3 % al día)", () => {
    const g = real();
    homePlanet(g).ships = { fragata: 200 };
    updatePower(g, T0);
    const high = rememberedPower(g, T0);
    homePlanet(g).ships = {};
    expect(rememberedPower(g, T0 + DAY)).toBeCloseTo(Math.max(powerNow(g).total, Math.round(high * 10) / 10 * 0.97), 1);
    expect(rememberedPower(g, T0 + 60 * DAY)).toBeCloseTo(powerNow(g).total, 1);
  });

  it("10 rangos con nombre, de Cadete a Gran Almirante", () => {
    expect(POWER_TIERS).toHaveLength(10);
    expect(powerTier(100)).toBe("Cadete");
    expect(powerTier(5000)).toBe("Gran Almirante");
  });

  it("el guardado conserva el poder recordado y la Gloria", () => {
    const g = real();
    updatePower(g, T0);
    g.glory = 1234.5;
    const m = deserialize(serialize(g));
    expect(m.power).toEqual(g.power);
    expect(m.glory).toBe(1234.5);
  });
});

describe("Fase 5b: Gloria y reglas de ataque", () => {
  it("ganar a alguien más fuerte da más Gloria", () => {
    const easy = gloryAfter({ glory: 1000, power: 400 }, { glory: 1000, power: 200 });
    const hard = gloryAfter({ glory: 1000, power: 400 }, { glory: 1000, power: 800 });
    expect(hard.winner - 1000).toBeGreaterThan(easy.winner - 1000);
    expect(easy.loser).toBeLessThan(1000);
  });

  const c = (id: string, power: number, extra: Partial<Contender> = {}): Contender => ({ id, power, startedAt: T0 - 30 * DAY, lastActiveAt: T0, ...extra });

  it("solo atacas a quien tenga al menos la mitad de tu poder", () => {
    expect(canAttackPlayer(c("a", 1000), c("b", 600), T0).ok).toBe(true);
    expect(canAttackPlayer(c("a", 1000), c("b", 400), T0).ok).toBe(false);
    expect(canAttackPlayer(c("a", 300), c("b", 2000), T0).ok).toBe(true);
    expect(canAttackPlayer(c("a", 300), c("a", 300), T0).ok).toBe(false);
  });

  it("protección de novato, venganza e inactivos", () => {
    // Novato por poder o por días.
    expect(canAttackPlayer(c("a", 300), c("b", PVP.noviceBelow - 1), T0).ok).toBe(false);
    expect(canAttackPlayer(c("a", 300), c("b", 300, { startedAt: T0 - DAY }), T0).ok).toBe(false);
    expect(canAttackPlayer(c("a", 300, { startedAt: T0 - DAY }), c("b", 300), T0).ok).toBe(false);
    // Venganza: b me atacó hace 2 h; puedo responder aunque sea débil.
    expect(canAttackPlayer(c("a", 2000), c("b", 300, { attackedAt: { a: T0 - 2 * HOUR } }), T0).ok).toBe(true);
    // Inactivo 20 días con el 30 % de mi poder.
    expect(canAttackPlayer(c("a", 1000), c("b", 300, { lastActiveAt: T0 - 20 * DAY }), T0).ok).toBe(true);
    expect(canAttackPlayer(c("a", 1000), c("b", 200, { lastActiveAt: T0 - 20 * DAY }), T0).ok).toBe(false);
  });

  it("una incursión pirata se recorta a la medida del jugador", () => {
    const ships = { fragata: 500, caza_ligero: 2000 };
    const capped = capFleet(ships, 200);
    expect(fleetPower(capped)).toBeLessThanOrEqual(200);
    expect(capFleet({ caza_ligero: 2 }, 1000)).toEqual({ caza_ligero: 2 });
  });
});

describe("Fase 5b: guardado v24", () => {
  it("migra una v23: el Alto Mando sube hasta la era de lo que ya tienes y nada se pierde", () => {
    const g = real();
    const h = homePlanet(g);
    Object.assign(h.buildings, { astillero_mediano: 2, mina_ferrita: 20, laboratorio: 8 });
    h.ships = { destructor: 3, caza_ligero: 10 };
    g.research.ingenieria_energetica = 12;
    const raw = JSON.parse(serialize(g)) as Record<string, unknown> & { planets: Record<string, unknown>[] };
    (raw.planets[0]!.buildings as Record<string, number>).alto_mando = 1;
    delete raw.glory;
    delete raw.power;
    raw.schemaVersion = 23;
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    const mh = homePlanet(m);
    // El astillero mediano y los destructores son de la era 3.
    expect(mh.buildings.alto_mando).toBe(3);
    // Lo que pasa del tope se conserva (solo deja de subir).
    expect(mh.buildings.mina_ferrita).toBe(20);
    expect(m.research.ingenieria_energetica).toBe(12);
    // v29: los destructores de antes se reparten entre los tres tipos.
    expect(mh.ships).toMatchObject({ destructor: 1, destructor_bruma: 1, destructor_red: 1, caza_ligero: 10 });
    expect(m.glory).toBe(1000);
  });
});
