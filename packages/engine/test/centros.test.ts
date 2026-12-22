import { describe, expect, it } from "vitest";
import {
  BUILDING_IDS, CENTER_EXPORTS, CENTER_IDS, CENTER_SUPPLIES, SCHEMA_VERSION, SHIP_CLASSES, activeRoutes, advance, buildCost, buildingLock, canBuild, centerFleet,
  centerPlan, centerReady, centerRequirements, centerRouteOf, centerTier, convoyRiskParts, createGame, createRoute, deserialize, diplomacyOf, enqueueBuild,
  exportNow, foundSettlement, isRouteCarrier, launchCenter, loseOutpost, placementLock, serialize, setExports, systemAt, usedFields, type GameState, type Planet,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);
const game = (seed = 5) => createGame({ seed, nowMs: T0, speed: 1 });
const moonOf = (g: GameState) => g.planets.find((p) => p.kind === "luna")!;

/** Puesto en el asteroide del sistema natal, con centro del nivel dado y recursos de sobra. */
function outpost(g: GameState, level = 1): Planet {
  const c = g.planets[0]!.coords;
  const a = systemAt(g, c).bodies.find((b) => b.kind === "asteroide")!;
  const p = foundSettlement(g, { ...c, position: a.position }, a, "puesto", g.now);
  p.buildings.centro_avanzada = level;
  p.resources = { ferrita: 9000, silicio: 9000, helio3: 3000 };
  return p;
}

describe("centro principal: lo primero que se construye", () => {
  it("en la luna natal solo se puede empezar por la Base lunar, y se paga con lo que trae", () => {
    const g = game();
    const m = moonOf(g);
    for (const b of BUILDING_IDS) {
      if (CENTER_IDS.includes(b)) continue;
      expect(canBuild(m, b, g.research, { wait: true }, g).ok, b).toBe(false);
    }
    const cost = buildCost("base_lunar", 1);
    for (const r of ["ferrita", "silicio", "helio3"] as const) expect(cost[r]).toBeLessThan(CENTER_SUPPLIES[r]);
    expect(enqueueBuild(g, m.id, "base_lunar", g.now).ok).toBe(true);
    advance(g, g.now + 10 * HOUR);
    expect(m.buildings.base_lunar).toBe(1);
    expect(m.fields).toBe(3);
    expect(usedFields(m)).toBe(0);
    expect(buildingLock(m, "mina_ferrita", g.research, g)).toBeNull();
    expect(buildingLock(m, "dique_lunar", g.research, g)).toBeNull();
    // Con lo que sobra y la energía del centro, la luna arranca sola: la primera mina produce.
    expect(enqueueBuild(g, m.id, "mina_ferrita", g.now).ok).toBe(true);
    advance(g, g.now + HOUR);
    const before = m.resources.ferrita;
    advance(g, g.now + HOUR);
    expect(m.resources.ferrita).toBeGreaterThan(before);
  });

  it("cada tipo de asentamiento tiene el suyo; la capital, ninguno", () => {
    const g = game();
    const home = g.planets[0]!;
    expect(placementLock(home, "centro_colonial", g)).not.toBeNull();
    expect(centerRequirements(home, "hangar", g)).toEqual([]);
    const p = outpost(g, 0);
    expect(placementLock(p, "centro_avanzada", g)).toBeNull();
    expect(placementLock(p, "centro_colonial", g)).not.toBeNull();
    expect(buildingLock(p, "mina_ferrita", g.research, g)).toMatch(/Centro de avanzada 1/);
  });

  it("el nivel del centro abre edificios", () => {
    const g = game();
    const p = outpost(g, 1);
    g.research.mineria_profunda = 4;
    expect(centerTier("extractor_raros")).toBe(2);
    expect(buildingLock(p, "extractor_raros", g.research, g)).toMatch(/Centro de avanzada 2/);
    p.buildings.centro_avanzada = 2;
    expect(buildingLock(p, "extractor_raros", g.research, g)).toBeNull();
  });

  it("la industria de una luna no pide Fábrica de robots, que allí no existe", () => {
    const g = game();
    const m = moonOf(g);
    m.buildings.base_lunar = 2;
    g.research.refinado = 1;
    expect(buildingLock(m, "fundicion", g.research, g)).toBeNull();
    expect(buildingLock(m, "refineria", g.research, g)).toBeNull();
  });
});

describe("cargueros propios del centro", () => {
  it("la flota crece con el nivel y son naves de carga de verdad", () => {
    const cap = (l: number) => Object.entries(centerFleet(l)).reduce((a, [id, n]) => a + n * (SHIP_CLASSES[id]!.cargo ?? 0), 0);
    for (let l = 1; l < 15; l++) {
      expect(cap(l + 1)).toBeGreaterThan(cap(l));
      for (const id of Object.keys(centerFleet(l))) expect(isRouteCarrier(id), id).toBe(true);
    }
    expect(centerFleet(0)).toEqual({});
  });

  it("envían solos al natal lo que pasa de la reserva, sin Comercio, sin hélix del puesto y sin tocar tus naves", () => {
    const g = game();
    g.nests = []; // sin piratas cerca: con esta semilla el viaje llega entero
    const p = outpost(g);
    const home = g.planets[0]!;
    const ships = { ...home.ships };
    const before = home.resources.ferrita;
    expect(p.goods.helix ?? 0).toBe(0);
    advance(g, g.now + 1);
    const r = centerRouteOf(g, p.id)!;
    expect(r.to).toBe(g.homeId);
    expect(activeRoutes(g)).toBe(0);
    const m = g.missions.find((x) => x.id === r.missionId)!;
    expect(m.kind).toBe("transporte");
    expect(m.cargo.ferrita).toBe(6000); // 9.000 menos la reserva del 30 % de 10.000
    expect(p.resources.ferrita).toBeCloseTo(3000, 0);
    expect(p.ships).toEqual({});
    advance(g, m.returnAt + 1);
    expect(home.resources.ferrita).toBeGreaterThanOrEqual(before + 6000);
    expect(home.ships).toEqual(ships);
    expect(p.ships).toEqual({});
    expect(p.goods.helix ?? 0).toBeLessThan(1);
    expect(r.missionId).toBeNull();
    expect(r.nextTryAt).toBe(Math.max(m.returnAt, T0 + CENTER_EXPORTS.everyH * HOUR));
  });

  it("llevan también hélix y munición en sus bodegas", () => {
    const g = game();
    const p = outpost(g);
    p.buildings.fabrica_municion = 3;
    p.goods.helix = 9000;
    p.depot.proyectil = 5000;
    g.planets[0]!.goods.helix = 0;
    g.planets[0]!.depot.proyectil = 0;
    advance(g, g.now + 1);
    const m = g.missions.find((x) => x.center)!;
    expect(m.goods?.helix).toBeGreaterThan(0);
    expect(m.goods?.municion).toBeGreaterThan(0);
  });

  it("por cantidad: espera a juntarla", () => {
    const g = game();
    const p = outpost(g);
    p.resources = { ferrita: 0, silicio: 0, helio3: 0 };
    advance(g, g.now + 1);
    const r = centerRouteOf(g, p.id)!;
    expect(setExports(g, p.id, { mode: "cantidad", amount: 20_000 }, g.now).ok).toBe(true);
    p.resources = { ferrita: 9000, silicio: 9000, helio3: 0 }; // 12.000 por encima de la reserva
    advance(g, g.now + 5 * HOUR);
    expect(r.missionId).toBeNull();
    expect(r.pause?.reason).toBe("nada");
    p.resources = { ferrita: 15_000, silicio: 12_000, helio3: 0 };
    advance(g, g.now + 5 * HOUR);
    expect(r.trips).toBe(1);
  });

  it("se pueden parar, enviar a mano y elegir qué va", () => {
    const g = game();
    const p = outpost(g);
    p.resources = { ferrita: 0, silicio: 0, helio3: 0 };
    advance(g, g.now + 1);
    const r = centerRouteOf(g, p.id)!;
    expect(setExports(g, p.id, { on: false }, g.now).ok).toBe(true);
    p.resources = { ferrita: 9000, silicio: 9000, helio3: 0 };
    advance(g, g.now + 24 * HOUR);
    expect(r.trips).toBe(0);
    expect(setExports(g, p.id, { groups: { basicos: false } }, g.now).ok).toBe(true);
    expect(exportNow(g, p.id, g.now).ok).toBe(false);
    expect(setExports(g, p.id, { groups: { basicos: true } }, g.now).ok).toBe(true);
    expect(exportNow(g, p.id, g.now).ok).toBe(true);
    expect(r.center!.on).toBe(false);
    expect(setExports(g, p.id, { keepPct: 140 }, g.now).ok).toBe(false);
    expect(setExports(g, p.id, { escort: { carguero_ligero: 1 } }, g.now).ok).toBe(false);
  });

  it("no vacía lo que espera la próxima obra", () => {
    const g = game();
    const p = outpost(g);
    p.resources = { ferrita: 9000, silicio: 100, helio3: 0 };
    p.buildings.mina_silicio = 5;
    p.buildings.central_termica = 8;
    p.buildings.almacen_ferrita = 3;
    expect(enqueueBuild(g, p.id, "almacen_ferrita", g.now, { wait: true }).ok).toBe(true);
    p.queue[0]!.startedAt = null;
    p.queue[0]!.finishAt = null;
    const cost = buildCost("almacen_ferrita", 4).ferrita;
    p.resources.ferrita = cost - 10; // aún no llega: se guarda todo
    advance(g, g.now + 1);
    expect(g.missions.some((m) => m.center && m.cargo.ferrita > 0)).toBe(false);
  });

  it("si ya había una ruta tuya al natal, el centro empieza parado", () => {
    const g = game();
    g.research.comercio = 5;
    const p = outpost(g, 0);
    expect(createRoute(g, { from: p.id, to: g.homeId, rules: [{ item: "ferrita", mode: "exportar", level: 0 }], assign: "auto" }, g.now).ok).toBe(true);
    p.buildings.centro_avanzada = 1;
    advance(g, g.now + HOUR);
    expect(centerRouteOf(g, p.id)!.center!.on).toBe(false);
  });

  it("el resultado no depende de cada cuánto se avance el reloj", () => {
    const run = (steps: number) => {
      const g = game();
      const p = outpost(g, 3);
      Object.assign(p.buildings, { mina_ferrita: 6, mina_silicio: 5, central_termica: 9 });
      for (let i = 1; i <= steps; i++) advance(g, T0 + (30 * HOUR * i) / steps);
      return { trips: centerRouteOf(g, p.id)!.trips, sent: centerRouteOf(g, p.id)!.sent };
    };
    const a = run(1);
    const b = run(97);
    expect(a.trips).toBeGreaterThan(2);
    expect(b.trips).toBe(a.trips);
    expect(Math.abs(b.sent! - a.sent!)).toBeLessThan(10);
  });
});

describe("asaltos a los cargueros", () => {
  /** Lanza envíos hasta que uno sufre una emboscada. */
  function ambushed(escort?: Record<string, number>, losses = false) {
    for (let seed = 1; seed < 60; seed++) {
      const g = game(seed);
      const p = outpost(g, 4);
      p.buildings.muelle_atraque = 1;
      p.buildings.almacen_ferrita = 5;
      g.planets[0]!.buildings.almacen_ferrita = 12;
      if (escort) p.ships = { ...escort };
      // Nidos por todo el tramo: el riesgo sube al máximo de los nidos.
      g.nests.forEach((n) => { n.coords = { ...p.coords, position: 9 }; n.nextRaidAt = Infinity; n.destroyedAt = null; });
      g.raids = [];
      p.resources = { ferrita: 1e6, silicio: 0, helio3: 0 };
      if (escort) g.routes = [];
      advance(g, g.now + 1);
      const r = centerRouteOf(g, p.id)!;
      if (escort) r.escort = escort;
      for (let i = 0; i < 40; i++) {
        p.resources.ferrita = 1e6;
        g.planets[0]!.resources.ferrita = 0;
        if (r.missionId == null) launchCenter(g, r, g.now);
        const m = g.missions.find((x) => x.id === r.missionId);
        if (!m) break;
        advance(g, m.arriveAt + 1);
        if ((r.ambushes ?? 0) > 0 && !losses) return { g, p, r, m };
        advance(g, m.returnAt + 1);
        if (Object.keys(r.center!.lost).length > 0) return { g, p, r, m };
      }
    }
    throw new Error("ninguna emboscada");
  }

  it("los piratas pueden asaltarlos: hay informe, se pierden cargueros y el centro los repone", () => {
    const { g, p, r } = ambushed(undefined, true);
    const rep = g.reports.find((x) => /Emboscada/.test(x.title))!;
    expect(rep.kind).toBe("transporte");
    expect(rep.battle).toBeDefined();
    expect(rep.stolen?.ferrita).toBeGreaterThan(0);
    expect(rep.note).toMatch(/Capturaron/);
    const lost = Object.values(r.center!.lost).reduce((a, n) => a + n, 0);
    expect(lost).toBeGreaterThan(0);
    expect(r.active).toBe(true);
    setExports(g, p.id, { on: false }, g.now);
    advance(g, g.now + 80 * HOUR);
    expect(r.center!.lost).toEqual({});
    expect(centerReady(g, r)).toEqual(centerFleet(4));
  });

  it("la escolta es tuya: viaja con ellos, combate y vuelve al puesto", () => {
    const { g, p, r, m } = ambushed({ destructor: 8 });
    expect(g.reports.find((x) => /Emboscada/.test(x.title))!.outcome).toBe("victoria");
    setExports(g, p.id, { on: false }, g.now);
    advance(g, m.returnAt + 1);
    expect(r.missionId).toBeNull();
    expect((p.ships.destructor ?? 0) + p.damaged.length).toBeGreaterThan(0);
    expect(Object.keys(p.ships).every((id) => !isRouteCarrier(id))).toBe(true);
    expect(p.damaged.every((d) => d.id === "destructor")).toBe(true);
  });

  it("sin la escolta elegida no salen, y dice cuál falta", () => {
    const g = game();
    const p = outpost(g);
    p.resources = { ferrita: 0, silicio: 0, helio3: 0 };
    advance(g, g.now + 1);
    const r = centerRouteOf(g, p.id)!;
    r.escort = { destructor: 2 };
    const plan = centerPlan(g, r);
    expect(!plan.ok && plan.reason).toBe("sin_escolta");
  });

  it("una civilización en guerra contigo sube el riesgo", () => {
    const g = game();
    const c = g.planets[0]!.coords;
    const calm = convoyRiskParts(g, c, c, 0);
    const w = g.world.worlds.find((x) => x.coords.galaxy === c.galaxy)!;
    diplomacyOf(g).civs.find((x) => x.name === w.group)!.war = { since: g.now, by: "ellos", nextAttackAt: Infinity, attacks: 0, weariness: 0 };
    g.nests = [];
    const war = convoyRiskParts(g, c, c, 0);
    expect(war.enemies).toEqual([w.group]);
    expect(war.chance).toBeGreaterThan(calm.base * 1.4);
  });

  it("si el puesto se pierde, sus envíos desaparecen y nadie regala los cargueros", () => {
    const g = game();
    const p = outpost(g);
    advance(g, g.now + 1);
    const m = g.missions.find((x) => x.center)!;
    const ships = { ...g.planets[0]!.ships };
    loseOutpost(g, p, g.now);
    advance(g, m.returnAt + 1);
    expect(g.routes.some((r) => r.center)).toBe(false);
    expect(g.planets[0]!.ships).toEqual(ships);
  });
});

describe("partidas guardadas (v35 → v36)", () => {
  /** La partida vuelve a la v35: sin centros y con la luna de 1 casilla. */
  const old = (g: GameState) => {
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 35;
    for (const p of raw.planets) {
      delete p.buildings.centro_colonial;
      delete p.buildings.centro_avanzada;
      if (p.kind === "luna") p.fields = 1 + 3 * p.buildings.base_lunar;
    }
    return deserialize(JSON.stringify(raw));
  };

  it("la luna bloqueada con una mina en su única casilla se desbloquea", () => {
    const g = game();
    const m = moonOf(g);
    m.buildings.mina_ferrita = 1;
    m.resources = { ferrita: 0, silicio: 0, helio3: 0 };
    const n = old(g);
    expect(n.schemaVersion).toBe(SCHEMA_VERSION);
    const l = moonOf(n);
    expect(l.buildings.base_lunar).toBe(1);
    expect(l.buildings.mina_ferrita).toBe(1);
    expect(l.fields - usedFields(l)).toBe(2);
    expect(canBuild(l, "dique_lunar", n.research, { wait: true }, n).ok).toBe(true);
  });

  it("una luna vacía recibe con qué pagar la Base lunar; la capital no cambia", () => {
    const g = game();
    moonOf(g).resources = { ferrita: 0, silicio: 0, helio3: 0 };
    const n = old(g);
    expect(moonOf(n).resources).toEqual(CENTER_SUPPLIES);
    expect(moonOf(n).buildings.base_lunar).toBe(0);
    expect(n.planets[0]!.resources).toEqual(g.planets[0]!.resources);
    expect(n.planets[0]!.buildings.centro_colonial).toBe(0);
  });

  it("los asentamientos con edificios avanzados reciben el centro al nivel que piden", () => {
    const g = game();
    const p = outpost(g, 0);
    p.buildings.mina_ferrita = 4;
    p.buildings.boveda = 1;
    const n = old(g);
    expect(n.planets.find((x) => x.id === p.id)!.buildings.centro_avanzada).toBe(3);
  });
});
