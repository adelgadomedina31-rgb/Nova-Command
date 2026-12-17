import { describe, expect, it } from "vitest";
import {
  BATTERY, HELIX, MOONS, SCHEMA_VERSION, SENSORS, advance, batteryInputs, createGame, deserialize, dockCanRepair, eventShipsKnown, helixRatioOn,
  outpostCheck, phalanxCover, placementLock, productionRates, reachedOrbit, serialize, setGuard, systemAt, underPhalanx, type GameState, type Planet,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

const game = (seed = 5) => createGame({ seed, nowMs: T0, speed: 1 });
const moonOf = (g: GameState) => g.planets.find((p) => p.kind === "luna")!;

/** Un gigante gaseoso con lunas, libre de mundos NPC, en la galaxia natal. */
function freeGasGiant(g: GameState) {
  const home = g.planets[0]!.coords;
  for (let s = 1; s < 400; s++) {
    const c = { galaxy: home.galaxy, system: s, position: 1 };
    if (s === home.system) continue;
    const sys = systemAt(g, c);
    for (const b of sys.bodies) {
      if (b.kind !== "planeta" || b.type !== "gaseoso") continue;
      const moon = sys.bodies.find((m) => m.kind === "luna" && m.parent === b.id);
      if (!moon) continue;
      const npc = g.world?.worlds.some((w) => w.coords.galaxy === c.galaxy && w.coords.system === s && w.coords.position === b.position);
      if (!npc) return { coords: { ...c, position: moon.position }, moon, giant: b };
    }
  }
  throw new Error("no hay gigante gaseoso libre");
}

/** Partida hasta que sale la primera incursión, con un Phalanx de ese nivel en la luna natal. */
function launched(phalanx: number): GameState {
  const g = game();
  g.planets[0]!.defenses = { centinela: 6 };
  moonOf(g).buildings.phalanx_lunar = phalanx;
  const first = Math.min(...g.nests.map((n) => n.nextRaidAt));
  advance(g, first + 1);
  expect(g.raids.length).toBeGreaterThan(0);
  return g;
}

describe("Fase 6 · bases lunares estratégicas", () => {
  it("las lunas de un gigante gaseoso libre se ocupan como base lunar, no como puesto", () => {
    const g = game();
    const { coords, moon } = freeGasGiant(g);
    const check = outpostCheck(g, coords, moon.id);
    expect(check.ok && check.kind).toBe("luna");
  });

  it("la Red Phalanx solo se construye en lunas", () => {
    const g = game();
    expect(placementLock(moonOf(g), "phalanx_lunar")).toBeNull();
    expect(placementLock(g.planets[0]!, "phalanx_lunar")).toBe("Solo en lunas");
  });

  it("el Phalanx vigila tantos sistemas como su nivel, en su galaxia", () => {
    const g = game();
    const m = moonOf(g);
    const c = m.coords;
    expect(phalanxCover(g, c)).toBeNull();
    m.buildings.phalanx_lunar = 3;
    expect(phalanxCover(g, c)!.bonus).toBeCloseTo(0.15);
    expect(underPhalanx(g, { galaxy: c.galaxy, system: c.system + 3 })).toBe(true);
    expect(underPhalanx(g, { galaxy: c.galaxy, system: c.system + 4 })).toBe(false);
    expect(underPhalanx(g, { galaxy: c.galaxy + 1, system: c.system })).toBe(false);
  });

  it("con Phalanx las incursiones se ven venir antes (+5 % del vuelo por nivel)", () => {
    const low = launched(0).raids[0]!;
    const high = launched(4).raids[0]!;
    const flight = low.arriveAt - low.launchAt;
    const lead = (r: typeof low) => r.arriveAt - r.detectedAt;
    expect(lead(high)).toBeGreaterThan(lead(low));
    expect(lead(high) - lead(low)).toBeCloseTo(flight * 4 * MOONS.phalanxPerLevel, -2);
    // Nunca pasa del tope de los Sensores.
    const max = launched(10).raids[0]!;
    expect(lead(max)).toBeLessThanOrEqual(flight * SENSORS.maxFraction + 1);
  });

  it("las naves de un suceso hostil al alcance del Phalanx se ven sin sonda", () => {
    const g = game();
    advance(g, T0 + 48 * HOUR);
    const m = moonOf(g);
    const e = (g.world?.events ?? []).find((x) => x.ships && !x.intel && eventShipsKnown(x) === undefined);
    if (!e) return; // sin sucesos hostiles en esta semilla
    expect(eventShipsKnown(e, g)).toBeUndefined();
    m.coords = { ...m.coords, galaxy: e.coords.galaxy, system: e.coords.system };
    m.buildings.phalanx_lunar = 1;
    expect(eventShipsKnown(e, g)).toEqual(e.ships);
  });

  it("refinado lunar: más hélix por helio-3 y baterías más baratas en una luna", () => {
    const g = game();
    const m = moonOf(g);
    expect(helixRatioOn(m)).toBeCloseTo(HELIX.ratio / MOONS.refineYield);
    expect(helixRatioOn(g.planets[0]!)).toBeCloseTo(HELIX.ratio);
    expect(batteryInputs(m).celdas).toBeCloseTo(BATTERY.celdas * MOONS.batteryInput);
    expect(batteryInputs(g.planets[0]!).silicio).toBe(BATTERY.silicio);
    // La misma Planta de hélix rinde un 25 % más de hélix en la luna.
    const moon: Planet = { ...m, buildings: { ...m.buildings, extractor_helio3: 8, planta_helix: 4, central_termica: 10 }, helixFromStock: true, resources: { ferrita: 0, silicio: 0, helio3: 1e6 } };
    const planet: Planet = { ...moon, kind: "planeta" };
    const a = productionRates(moon, 1).helix;
    const b = productionRates(planet, 1).helix;
    expect(b).toBeGreaterThan(0);
    expect(a / b).toBeCloseTo(MOONS.refineYield);
  });

  it("muelle avanzado: el Dique lunar a nivel 6 repara naves grandes, nunca capitales", () => {
    const g = game();
    const m = moonOf(g);
    m.size = "mediana";
    m.buildings.dique_lunar = 5;
    expect(dockCanRepair(m, "acorazado")).toBe(false);
    m.buildings.dique_lunar = 6;
    expect(dockCanRepair(m, "acorazado")).toBe(true);
    expect(dockCanRepair(m, "dreadnought")).toBe(false);
    m.size = "pequena";
    expect(dockCanRepair(m, "acorazado")).toBe(false);
  });

  it("migra una partida v24: la Red Phalanx empieza a 0", () => {
    const g = game();
    const raw = JSON.parse(serialize(g)) as Record<string, unknown> & { planets: Record<string, unknown>[] };
    for (const p of raw.planets) delete (p.buildings as Record<string, number>).phalanx_lunar;
    raw.schemaVersion = 24;
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(27);
    for (const p of m.planets) expect(p.buildings.phalanx_lunar).toBe(0);
  });
});

describe("satélites solares y postura orbital", () => {
  /** Defensa con una flota de sobra y 40 satélites, en la postura dada. */
  function defend(posture: "alta" | "media" | "baja") {
    const g = game();
    g.research.sensores = 1;
    const p = g.planets[0]!;
    p.ships = { ...p.ships, destructor: 25, fragata: 20, satelite_solar: 40 };
    p.goods = { ...p.goods, helix: 50_000 };
    setGuard(g, p.id, { orbitalPosture: posture });
    advance(g, Math.min(...g.nests.map((n) => n.nextRaidAt)) + 1);
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    return { r, p };
  }

  it("en órbita alta o media, si tu flota gana antes de que lleguen a la órbita, no cae ningún satélite", () => {
    for (const posture of ["alta", "media"] as const) {
      const { r, p } = defend(posture);
      expect(r.outcome).toBe("victoria");
      expect(reachedOrbit(r.battle)).toBe(false);
      expect(r.satellitesLost).toBeUndefined();
      expect(p.ships.satelite_solar).toBe(40);
    }
  });

  it("en órbita baja se pelea entre los satélites: caen aunque ganes", () => {
    const { r, p } = defend("baja");
    expect(r.outcome).toBe("victoria");
    expect(r.satellitesLost).toBeGreaterThan(0);
    expect(p.ships.satelite_solar).toBe(40 - r.satellitesLost!);
  });
});
