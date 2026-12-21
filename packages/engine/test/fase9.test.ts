import { describe, expect, it } from "vitest";
import {
  ADAPT, BLOCKADE, POWER, SCHEMA_VERSION, adaptFleet, adaptSummary, advance, blockadeOf, breakBlockade, civPower, convoyRiskParts, counterShips,
  createGame, createRoute, deserialize, diplomacyOf, emptyBuildings, emptyMilitary, mixOf, observe, planMission, routePlan, routeRisk, sendMission,
  serialize, shipsValue, type Blockade, type GameState, type Planet, type Raid,
  systemRole,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

function game(seed = 7): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  g.research.comercio = 3;
  const p = g.planets[0]!;
  p.buildings.central_termica = 20;
  p.goods = { helix: 1e5 };
  p.buildings.almacen_ferrita = 12;
  p.buildings.almacen_silicio = 12;
  return g;
}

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

/** Un bloqueo de prueba sobre un mundo. */
function blockade(g: GameState, p: Planet, ships: Record<string, number>, hours = 24): Blockade {
  const nest = g.nests[0]!;
  const b: Blockade = {
    id: g.nextId++, owner: p.owner, by: `nest:${nest.id}`, name: nest.name, nestId: nest.id, planetId: p.id, ships, pilots: 1,
    since: g.now, until: g.now + hours * HOUR, stopped: 0, fights: 0,
  };
  g.blockades.push(b);
  return b;
}

describe("Fase 9: bloqueo orbital", () => {
  it("guardado v31 → v32: se carga sin bloqueos", () => {
    const g = game();
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 31;
    delete raw.blockades;
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(m.blockades).toEqual([]);
  });

  it("una incursión que vence puede quedarse a bloquear; las demás vuelven a su nido", () => {
    let stayed = 0;
    let went = 0;
    for (let k = 0; k < 16; k++) {
      const g = game(100 + k);
      const p = g.planets[0]!;
      p.ships = {};
      p.defenses = {};
      const nest = g.nests[0]!;
      nest.type = "corsarios";
      const before = nest.ships.fragata_escolta ?? 0;
      const raid: Raid = {
        id: g.nextId++, nestId: nest.id, planetId: p.id, ships: { fragata_escolta: 12 }, launchAt: T0, arriveAt: T0 + HOUR, detectedAt: T0, intelLevel: 0, objective: "saqueo",
      };
      g.raids.push(raid);
      advance(g, T0 + 2 * HOUR);
      const b = blockadeOf(g, p.id);
      if (b) {
        stayed++;
        expect(b.ships.fragata_escolta).toBe(12);
        expect(nest.ships.fragata_escolta ?? 0).toBe(before);
        expect(b.until - b.since).toBeGreaterThanOrEqual(BLOCKADE.hours * (1 - BLOCKADE.spread) * HOUR - 1);
        expect(g.reports.at(-1)!.siege!.notes!.some((n) => n.includes("bloqueo"))).toBe(true);
        // Se levanta solo y las naves vuelven a su nido.
        advance(g, b.until + 1);
        expect(blockadeOf(g, p.id)).toBeUndefined();
        expect(nest.ships.fragata_escolta).toBe(before + 12);
        expect(g.log.some((e) => e.type === "bloqueo" && e.phase === "levantado")).toBe(true);
      } else {
        went++;
        expect(nest.ships.fragata_escolta).toBe(before + 12);
      }
    }
    expect(stayed).toBeGreaterThan(0);
    expect(went).toBeGreaterThan(0);
  });

  it("un bloqueo para las rutas del mundo y sus vuelos civiles (las naves de guerra y las sondas sí salen)", () => {
    const g = game();
    const home = g.planets[0]!;
    const col = settle(g, home.coords.system + 3);
    col.resources = { ferrita: 60_000, silicio: 0, helio3: 0 };
    col.goods = { helix: 20_000 };
    col.ships = { carguero_ligero: 10, fragata_escolta: 2, sonda: 1 };
    blockade(g, col, { fragata_escolta: 5 });
    const r = createRoute(g, { from: col.id, to: home.id, rules: [{ item: "ferrita", mode: "exportar", level: 10_000 }], assign: "fijas", ships: { carguero_ligero: 10 } }, T0);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.missionId).toBeNull();
    expect(r.value.pause?.reason).toBe("bloqueo");
    expect(routePlan(g, r.value).ok).toBe(false);
    const civil = planMission(g, col.id, "transporte", { type: "orbita", planetId: home.id }, { carguero_ligero: 2 });
    expect(civil.ok).toBe(false);
    if (!civil.ok) expect(civil.reason).toMatch(/bloqueada/);
    expect(planMission(g, col.id, "espionaje", { type: "nido", nestId: g.nests[0]!.id }, { sonda: 1 }).ok).toBe(true);
  });

  it("romper el bloqueo con las naves atracadas: si ganas se va y la ruta sale sola", () => {
    const g = game();
    const home = g.planets[0]!;
    const col = settle(g, home.coords.system + 3);
    col.resources = { ferrita: 60_000, silicio: 0, helio3: 0 };
    col.goods = { helix: 20_000 };
    col.ships = { carguero_ligero: 10 };
    blockade(g, col, { caza_ligero: 6 });
    const r = createRoute(g, { from: col.id, to: home.id, rules: [{ item: "ferrita", mode: "exportar", level: 10_000 }], assign: "fijas", ships: { carguero_ligero: 10 } }, T0);
    expect(r.ok && r.value.pause?.reason).toBe("bloqueo");
    // Sin naves de guerra ni defensas orbitales no se puede.
    const none = breakBlockade(g, col.id, T0);
    expect(none.ok).toBe(false);
    col.ships.fragata_escolta = 10;
    col.ships.destructor = 4;
    const won = breakBlockade(g, col.id, T0 + 60_000);
    expect(won.ok).toBe(true);
    if (!won.ok || !r.ok) return;
    expect(won.value.outcome).toBe("victoria");
    expect(blockadeOf(g, col.id)).toBeUndefined();
    expect(won.value.title).toMatch(/roto/);
    // La ruta parada por el bloqueo lo vuelve a intentar ya.
    advance(g, T0 + 2 * 60_000);
    expect(r.value.missionId).not.toBeNull();
  });

  it("un convoy que llega a un mundo bloqueado choca con el bloqueo: si pierde, no descarga", () => {
    const g = game();
    const home = g.planets[0]!;
    const col = settle(g, home.coords.system + 2);
    home.ships = { carguero_ligero: 4 };
    home.resources = { ferrita: 50_000, silicio: 0, helio3: 0 };
    const b = blockade(g, col, { fragata_escolta: 8, destructor: 2 }, 200);
    const m = sendMission(g, home.id, "transporte", { type: "orbita", planetId: col.id }, { carguero_ligero: 4 }, T0, { cargo: { ferrita: 20_000, silicio: 0, helio3: 0 } });
    expect(m.ok).toBe(true);
    advance(g, T0 + 20 * HOUR);
    expect(col.resources.ferrita).toBe(0);
    expect(blockadeOf(g, col.id)).toBe(b);
    expect(b.fights).toBe(1);
    const rep = g.reports.find((x) => x.title.startsWith("Bloqueo de"))!;
    expect(rep).toBeDefined();
    expect(rep.outcome).not.toBe("victoria");
  });

  it("un despliegue de naves de guerra rompe el bloqueo al llegar", () => {
    const g = game();
    const home = g.planets[0]!;
    const col = settle(g, home.coords.system + 2);
    home.ships = { fragata_escolta: 20, destructor: 8 };
    blockade(g, col, { caza_ligero: 5 }, 200);
    const m = sendMission(g, home.id, "despliegue", { type: "orbita", planetId: col.id }, { fragata_escolta: 20, destructor: 8 }, T0);
    expect(m.ok).toBe(true);
    advance(g, T0 + 20 * HOUR);
    expect(blockadeOf(g, col.id)).toBeUndefined();
    expect(col.ships.fragata_escolta ?? 0).toBeGreaterThan(0);
  });
});

describe("Fase 9: piratas contra rutas", () => {
  it("el riesgo del tramo: peor seguridad, nidos cerca y escolta", () => {
    const g = game();
    const home = g.planets[0]!.coords;
    const near = convoyRiskParts(g, home, { ...home, system: home.system + 1 }, 0);
    const escorted = convoyRiskParts(g, home, { ...home, system: home.system + 1 }, 2);
    const strong = convoyRiskParts(g, home, { ...home, system: home.system + 1 }, 6);
    expect(escorted.chance).toBeCloseTo(near.chance / 2, 6);
    expect(strong.chance).toBeCloseTo(near.chance / 4, 6);
    // Un tramo que acaba en un sistema de frontera es sin ley: manda el peor punto.
    const frontier = Array.from({ length: 499 }, (_, i) => i + 1).find((system) => systemRole({ galaxy: home.galaxy, system }) === "frontera")!;
    const far = convoyRiskParts(g, home, { ...home, system: frontier }, 0);
    expect(far.security).toBe("sin_ley");
    expect(far.base).toBeGreaterThan(convoyRiskParts(g, home, home, 0).base);
    // Un nido junto al tramo lo hace más peligroso.
    const clear = { ...g, nests: [] } as GameState;
    expect(convoyRiskParts(clear, home, { ...home, system: home.system + 1 }, 0).nests).toBe(0);
    const g2 = { ...clear, nests: [{ ...g.nests[0]!, coords: { ...home, system: home.system + 1 } }] } as GameState;
    const withNest = convoyRiskParts(g2, home, { ...home, system: home.system + 1 }, 0);
    expect(withNest.nests).toBe(1);
    expect(withNest.chance).toBeGreaterThan(convoyRiskParts(clear, home, { ...home, system: home.system + 1 }, 0).chance);
  });

  it("la ruta enseña su riesgo y cuenta sus emboscadas", () => {
    const g = game();
    const home = g.planets[0]!;
    const col = settle(g, home.coords.system + 3);
    const bare = routeRisk(g, { from: col.id, to: home.id })!;
    const guarded = routeRisk(g, { from: col.id, to: home.id, escort: { fragata_escolta: 4 } })!;
    expect(bare.chance).toBeGreaterThan(0);
    expect(guarded.chance).toBeLessThan(bare.chance);
    expect(guarded.escortPoints).toBe(4);
    expect(bare.blockade).toBeNull();
  });
});

describe("Fase 9: IA adaptativa", () => {
  it("recuerda lo que ve (la última batalla pesa la mitad)", () => {
    const m1 = observe(undefined, { caza_ligero: 100 }, 1)!;
    expect(m1.mix.caza).toBe(1);
    const m2 = observe(m1, { acorazado: 3 }, 2)!;
    expect(m2.mix.caza).toBeCloseTo(0.5);
    expect(m2.mix.pesada).toBeCloseTo(0.5);
    expect(m2.battles).toBe(2);
    // Las naves de apoyo no cuentan.
    expect(observe(m2, { carguero_ligero: 50 }, 3)).toBe(m2);
    expect(mixOf({ sonda: 3 })).toBeNull();
  });

  it("contra muchos cazas, fragatas de escolta; contra capitales, cazas-bombarderos", () => {
    const cazas = observe(undefined, { interceptor: 500 }, 1);
    expect(Object.keys(counterShips(cazas, 1e6, 3))).toEqual(["fragata_escolta"]);
    const capitals = observe(undefined, { dreadnought: 4 }, 1);
    expect(Object.keys(counterShips(capitals, 1e6, 3))).toEqual(["caza_bombardero"]);
    expect(adaptSummary(capitals, 3)[0]).toMatchObject({ cat: "pesada", counter: "caza_bombardero" });
  });

  it("adaptar una flota no cambia mucho su valor: lo que va a contramedidas sale de lo de siempre", () => {
    const mem = observe(undefined, { caza_ligero: 300, crucero: 5 }, 1);
    const base = { caza_ligero: 60, fragata_escolta: 20, destructor: 5, crucero: 2 };
    const out = adaptFleet(base, mem, 5);
    const v0 = shipsValue(base);
    expect(Math.abs(shipsValue(out) - v0) / v0).toBeLessThan(0.15);
    expect(out.fragata_escolta!).toBeGreaterThan(base.fragata_escolta);
    expect(out.caza_ligero!).toBeLessThan(base.caza_ligero);
    expect(adaptFleet(base, undefined, 5)).toEqual(base);
  });

  it("un nido que te vio con muchos cazas crece con más fragatas de escolta", () => {
    const plain = game(11);
    const smart = game(11);
    // Un nido grande (en los pequeños, el 30 % de 5 cazas no llega a una fragata).
    const i = plain.nests.findIndex((n) => n.tier >= 3);
    const n0 = plain.nests[i]!;
    const n1 = smart.nests[i]!;
    // Que crezca ya, y que no te supere (si no, se queda quieto).
    for (const n of [n0, n1]) n.lastGrowthAt = T0 - 72 * HOUR + 1000;
    for (const g of [plain, smart]) g.planets[0]!.ships = { acorazado: 40 };
    n1.adapt = { mix: { caza: 1, ligera: 0, media: 0, pesada: 0 }, at: T0, battles: 3 };
    advance(plain, T0 + 2000);
    advance(smart, T0 + 2000);
    expect(n1.ships.fragata_escolta ?? 0).toBeGreaterThan(n0.ships.fragata_escolta ?? 0);
    expect(ADAPT.share).toBeGreaterThan(0);
  });

  it("el poder de una civilización está en la misma escala que el tuyo", () => {
    const g = game();
    const d = diplomacyOf(g);
    const c = d.civs.find((x) => !x.gone)!;
    expect(civPower(g, c)).toBeGreaterThanOrEqual(POWER.start);
  });
});
