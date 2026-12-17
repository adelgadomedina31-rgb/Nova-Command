import { describe, expect, it } from "vitest";
import {
  SCHEMA_VERSION, WORLD, advance, createGame, createRoute, deserialize, editRoute, emptyBuildings, emptyMilitary, routeLimit, routePlan, stopRoute,
  type GameState, type Planet,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

/** Partida a x1 con comercio investigado. */
function game(seed = 7): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  g.research.comercio = 3;
  const p = g.planets[0]!;
  p.buildings.central_termica = 20;
  p.resources = { ferrita: 0, silicio: 0, helio3: 0 };
  p.goods = { helix: 1e5 };
  p.buildings.almacen_ferrita = 12;
  p.buildings.almacen_silicio = 12;
  return g;
}

/** Añade un asentamiento propio de prueba en otro sistema. */
function settle(g: GameState, system: number): Planet {
  const home = g.planets[0]!;
  const p: Planet = {
    ...home, ...emptyMilitary(), id: `x${g.nextId++}`, name: `Colonia ${system}`, kind: "planeta", bodyType: "arido", body: "p5",
    coords: { galaxy: home.coords.galaxy, system, position: 5 }, buildings: emptyBuildings(), queue: [], deposit: null,
    resources: { ferrita: 0, silicio: 0, helio3: 0 }, goods: {}, fields: 40, maxFields: 40,
  };
  p.buildings.almacen_ferrita = 12;
  p.buildings.almacen_silicio = 12;
  g.planets.push(p);
  return p;
}

describe("Fase 7: rutas logísticas v2", () => {
  it("exportar excedente: lleva lo que pasa del umbral y el origen se queda con el umbral", () => {
    const g = game();
    const col = settle(g, g.planets[0]!.coords.system + 3);
    col.resources = { ferrita: 60_000, silicio: 0, helio3: 0 };
    col.goods = { helix: 20_000 };
    col.ships = { carguero_ligero: 10 };
    const home = g.planets[0]!;
    const r = createRoute(g, { from: col.id, to: home.id, rules: [{ item: "ferrita", mode: "exportar", level: 10_000 }], assign: "fijas", ships: { carguero_ligero: 10 } }, T0);
    expect(r.ok).toBe(true);
    advance(g, T0 + 80 * HOUR);
    expect(home.resources.ferrita).toBeGreaterThan(45_000);
    expect(col.resources.ferrita).toBeGreaterThanOrEqual(10_000);
    expect(g.routes[0]!.trips).toBeGreaterThanOrEqual(1);
    expect(g.routes[0]!.sent).toBeGreaterThan(45_000);
  });

  it("importar stock mínimo: rellena el destino hasta el nivel y no más", () => {
    const g = game();
    const home = g.planets[0]!;
    home.resources.silicio = 100_000;
    home.ships = { carguero_mediano: 5 };
    const col = settle(g, home.coords.system + 2);
    const r = createRoute(g, { from: home.id, to: col.id, rules: [{ item: "silicio", mode: "importar", level: 8000 }], assign: "auto", maxShips: 5, reserve: 0 }, T0);
    expect(r.ok).toBe(true);
    advance(g, T0 + 30 * HOUR);
    expect(col.resources.silicio).toBe(8000);
    // Ya tiene su mínimo: la ruta espera con el motivo a la vista.
    expect(g.routes[0]!.pause?.reason).toBe("nada");
    // Se gasta en la colonia: la ruta repone sola.
    col.resources.silicio = 1000;
    advance(g, T0 + 60 * HOUR);
    expect(col.resources.silicio).toBe(8000);
  });

  it("asignación automática: respeta la reserva y el tope por viaje", () => {
    const g = game();
    const home = g.planets[0]!;
    home.resources.ferrita = 1e6;
    home.ships = { carguero_ligero: 12 };
    const col = settle(g, home.coords.system + 2);
    col.buildings.almacen_ferrita = 20;
    const r = createRoute(g, { from: home.id, to: col.id, rules: [{ item: "ferrita", mode: "exportar", level: 0 }], assign: "auto", maxShips: 5, reserve: 4 }, T0);
    expect(r.ok).toBe(true);
    const m = g.missions.find((x) => r.ok && x.routeId === r.value.id)!;
    expect(m.ships.carguero_ligero).toBe(5);
    expect(home.ships.carguero_ligero).toBe(7);
    // Con 6 en casa y reserva 4 solo hay 2 libres.
    home.ships.carguero_ligero = 6;
    const r2 = createRoute(g, { from: home.id, to: col.id, rules: [{ item: "silicio", mode: "exportar", level: 0 }, { item: "ferrita", mode: "exportar", level: 0 }], assign: "auto", maxShips: 5, reserve: 4 }, T0);
    expect(r2.ok).toBe(true);
    const m2 = g.missions.find((x) => r2.ok && x.routeId === r2.value.id)!;
    expect(m2.ships.carguero_ligero).toBe(2);
    expect(home.ships.carguero_ligero).toBe(4);
  });

  it("pausa sin naves con su motivo y se reanuda sola cuando llegan", () => {
    const g = game();
    const home = g.planets[0]!;
    home.resources.ferrita = 50_000;
    home.ships = {};
    const col = settle(g, home.coords.system + 2);
    const r = createRoute(g, { from: home.id, to: col.id, rules: [{ item: "ferrita", mode: "exportar", level: 0 }], assign: "auto", maxShips: 10 }, T0);
    expect(r.ok).toBe(true);
    const route = g.routes[0]!;
    expect(route.missionId).toBeNull();
    expect(route.pause?.reason).toBe("sin_naves");
    expect(route.nextTryAt).toBeGreaterThan(T0);
    advance(g, T0 + HOUR);
    home.ships = { carguero_mediano: 3 };
    advance(g, T0 + 3 * HOUR);
    expect(route.missionId).not.toBeNull();
    expect(route.pause).toBeNull();
    expect(route.trips).toBe(1);
  });

  it("pausa por destino lleno y por falta de hélix", () => {
    const g = game();
    const home = g.planets[0]!;
    home.ships = { carguero_mediano: 3 };
    home.resources.ferrita = 50_000;
    const col = settle(g, home.coords.system + 2);
    col.resources.ferrita = 1e9;
    createRoute(g, { from: home.id, to: col.id, rules: [{ item: "ferrita", mode: "exportar", level: 0 }], assign: "fijas", ships: { carguero_mediano: 3 } }, T0);
    expect(g.routes[0]!.pause?.reason).toBe("destino_lleno");
    col.resources.ferrita = 0;
    home.goods = {};
    advance(g, T0 + 2 * HOUR + 1);
    expect(g.routes[0]!.pause?.reason).toBe("sin_helix");
    home.goods = { helix: 1e5 };
    advance(g, T0 + 4 * HOUR + 2);
    expect(g.routes[0]!.pause).toBeNull();
    expect(g.routes[0]!.missionId).not.toBeNull();
  });

  it("bloqueo: con una incursión detectada hacia el destino, el convoy espera", () => {
    const g = game();
    const home = g.planets[0]!;
    home.ships = { carguero_mediano: 3 };
    home.resources.ferrita = 50_000;
    const col = settle(g, home.coords.system + 2);
    g.raids.push({ id: 999, nestId: g.nests[0]!.id, planetId: col.id, ships: { caza_ligero: 3 }, launchAt: T0 - HOUR, arriveAt: T0 + 5 * HOUR, detectedAt: T0 - HOUR, intelLevel: 0 });
    const route = { id: 1, owner: home.owner, from: home.id, to: col.id, rules: [{ item: "ferrita" as const, mode: "exportar" as const, level: 0 }], assign: "fijas" as const, ships: { carguero_mediano: 3 }, active: true, missionId: null, nextTryAt: null, trips: 0 };
    const plan = routePlan(g, route, T0);
    expect(plan.ok).toBe(false);
    expect(!plan.ok && plan.reason).toBe("bloqueo");
  });

  it("límite de rutas: 3 + Comercio por encima de 3 + Alto Mando", () => {
    const g = game();
    g.planets[0]!.buildings.alto_mando = 2;
    g.research.comercio = 5;
    expect(routeLimit(g)).toBe(3 + 2 + 2);
    g.research.comercio = 3;
    g.planets[0]!.buildings.alto_mando = 0;
    expect(routeLimit(g)).toBe(3);
    const home = g.planets[0]!;
    home.ships = { carguero_ligero: 10 };
    const col = settle(g, home.coords.system + 2);
    for (let i = 0; i < 3; i++) expect(createRoute(g, { from: home.id, to: col.id, rules: [{ item: "ferrita", mode: "exportar", level: 0 }], assign: "auto" }, T0).ok).toBe(true);
    const r = createRoute(g, { from: home.id, to: col.id, rules: [{ item: "ferrita", mode: "exportar", level: 0 }], assign: "auto" }, T0);
    expect(r.ok).toBe(false);
  });

  it("la escolta armada viaja con el convoy y combate en la emboscada", () => {
    const g = game();
    const home = g.planets[0]!;
    home.resources.ferrita = 200_000;
    home.ships = { carguero_mediano: 4, fragata: 6 };
    const col = settle(g, home.coords.system + 2);
    const chances = WORLD.convoyAmbush as Record<string, number>;
    const saved = { ...chances };
    for (const k of Object.keys(chances)) chances[k] = 1;
    try {
      const r = createRoute(g, { from: home.id, to: col.id, rules: [{ item: "ferrita", mode: "exportar", level: 0 }], assign: "fijas", ships: { carguero_mediano: 4 }, escort: { fragata: 6 } }, T0);
      expect(r.ok).toBe(true);
      const m = g.missions.find((x) => r.ok && x.routeId === r.value.id)!;
      expect(m.ships.fragata).toBe(6);
      advance(g, m.arriveAt + 1);
    } finally {
      Object.assign(chances, saved);
    }
    const rep = g.reports.find((x) => x.kind === "transporte");
    expect(rep).toBeTruthy();
    expect(JSON.stringify(rep?.battle)).toContain("fragata");
  });

  it("sin escolta en el origen, la ruta se pausa con el motivo", () => {
    const g = game();
    const home = g.planets[0]!;
    home.resources.ferrita = 50_000;
    home.ships = { carguero_mediano: 3, fragata: 1 };
    const col = settle(g, home.coords.system + 2);
    createRoute(g, { from: home.id, to: col.id, rules: [{ item: "ferrita", mode: "exportar", level: 0 }], assign: "fijas", ships: { carguero_mediano: 3 }, escort: { fragata: 4 } }, T0);
    expect(g.routes[0]!.pause?.reason).toBe("sin_escolta");
    expect(editRoute(g, g.routes[0]!.id, { rules: g.routes[0]!.rules, assign: "fijas", ships: { carguero_mediano: 3 } }, T0).ok).toBe(true);
    expect(g.routes[0]!.missionId).not.toBeNull();
  });

  it("reglas no válidas: duplicadas, sin reglas o «bienes» importados", () => {
    const g = game();
    const home = g.planets[0]!;
    home.ships = { carguero_ligero: 3 };
    const col = settle(g, home.coords.system + 2);
    const base = { from: home.id, to: col.id, assign: "auto" as const };
    expect(createRoute(g, { ...base, rules: [] }, T0).ok).toBe(false);
    expect(createRoute(g, { ...base, rules: [{ item: "ferrita", mode: "exportar", level: 0 }, { item: "ferrita", mode: "importar", level: 10 }] }, T0).ok).toBe(false);
    expect(createRoute(g, { ...base, rules: [{ item: "bienes", mode: "importar", level: 10 }] }, T0).ok).toBe(false);
  });

  it("migración v25→v26: cada ruta es una regla de exportar con su umbral y las mismas naves", () => {
    const g = game();
    const raw = JSON.parse(JSON.stringify(g));
    raw.schemaVersion = 25;
    raw.routes = [
      { id: 50, owner: g.player.id, from: "p1", to: "x9", ships: { carguero_ligero: 4 }, keep: { ferrita: 1000, silicio: 0, helio3: 2000 }, goods: true, active: true, missionId: null, nextTryAt: null, trips: 7 },
    ];
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    const r = m.routes[0]!;
    expect(r.assign).toBe("fijas");
    expect(r.ships).toEqual({ carguero_ligero: 4 });
    expect(r.trips).toBe(7);
    expect(r.rules).toEqual([
      { item: "ferrita", mode: "exportar", level: 1000 },
      { item: "silicio", mode: "exportar", level: 0 },
      { item: "helio3", mode: "exportar", level: 2000 },
      { item: "bienes", mode: "exportar", level: 0 },
    ]);
    expect("keep" in r).toBe(false);
  });

  it("parar una ruta: el convoy termina y las naves vuelven al origen", () => {
    const g = game();
    const home = g.planets[0]!;
    home.resources.ferrita = 50_000;
    home.ships = { carguero_mediano: 3 };
    const col = settle(g, home.coords.system + 2);
    createRoute(g, { from: home.id, to: col.id, rules: [{ item: "ferrita", mode: "exportar", level: 0 }], assign: "fijas", ships: { carguero_mediano: 3 } }, T0);
    expect(stopRoute(g, g.routes[0]!.id, T0 + HOUR)).toBe(true);
    advance(g, T0 + 50 * HOUR);
    expect(g.routes.length).toBe(0);
    expect(home.ships.carguero_mediano).toBe(3);
  });

  it("avanzar de golpe o a pasos da lo mismo con rutas en marcha", () => {
    const make = () => {
      const g = game(11);
      const home = g.planets[0]!;
      home.resources.ferrita = 300_000;
      home.ships = { carguero_mediano: 6 };
      const col = settle(g, home.coords.system + 4);
      col.goods = { helix: 5000 };
      createRoute(g, { from: home.id, to: col.id, rules: [{ item: "ferrita", mode: "exportar", level: 50_000 }, { item: "helix", mode: "importar", level: 20_000 }], assign: "auto", maxShips: 4, reserve: 1 }, T0);
      return g;
    };
    const a = make();
    const b = make();
    advance(a, T0 + 72 * HOUR);
    for (let t = T0; t <= T0 + 72 * HOUR; t += 37 * 60_000) advance(b, t);
    advance(b, T0 + 72 * HOUR);
    const snap = (g: GameState) => g.planets.map((p) => [Math.round(p.resources.ferrita), Math.round(p.goods?.helix ?? 0)]);
    expect(snap(b)).toEqual(snap(a));
    expect(b.routes[0]!.trips).toBe(a.routes[0]!.trips);
    expect(a.routes[0]!.trips).toBeGreaterThan(1);
  });
});
