import { describe, expect, it } from "vitest";
import {
  BUILDINGS, OUTPOSTS, SCHEMA_VERSION, advance, buildingRequirements, canHostFleet, createGame, deserialize, loseOutpost, outpostCheck,
  placementLock, planMission, radarCover, sendMission, serialize, settleCapLock, settleCaps, settleUsed, stampDetection, systemAt,
  type GameState, type Planet, type Raid,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

function ready(seed = 1): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  const p = g.planets[0]!;
  Object.assign(g.research, { terraformacion: 1, quimica: 3, sensores: 2, refinado: 1, electronica: 2 });
  Object.assign(p.ships, { sonda: 3, colonizadora: 1, nave_avanzada: 3, caza_ligero: 10 });
  p.resources = { ferrita: 500_000, silicio: 500_000, helio3: 200_000 };
  p.goods = { ...p.goods, helix: 1e6 };
  return g;
}

const home = (g: GameState) => g.planets[0]!.coords;
const asteroid = (g: GameState) => systemAt(g, home(g)).bodies.find((b) => b.kind === "asteroide")!;

/** Monta un puesto en el asteroide del sistema natal y lo devuelve. */
function foundOutpost(g: GameState): Planet {
  const a = asteroid(g);
  const target = { type: "cuerpo" as const, coords: { ...home(g), position: a.position }, body: a.id };
  const m = sendMission(g, "p1", "puesto", target, { nave_avanzada: 1 }, g.now);
  expect(m.ok).toBe(true);
  if (!m.ok) throw new Error(m.reason);
  advance(g, m.value.arriveAt + 1);
  return g.planets.find((p) => p.body === a.id)!;
}

describe("puestos avanzados: nave de avanzada", () => {
  it("los monta la nave de avanzada (la colonizadora sola no basta)", () => {
    const g = ready();
    const a = asteroid(g);
    const target = { type: "cuerpo" as const, coords: { ...home(g), position: a.position }, body: a.id };
    const sin = planMission(g, "p1", "puesto", target, { colonizadora: 1 });
    expect(sin.ok).toBe(false);
    if (!sin.ok) expect(sin.reason).toMatch(/nave de avanzada/);
    const post = foundOutpost(g);
    expect(post.kind).toBe("puesto");
    expect(g.planets[0]!.ships.nave_avanzada).toBe(2);
  });

  it("cuesta bastante menos que la colonizadora", async () => {
    const { SHIP_CLASSES } = await import("../src/index");
    const c = (id: string) => Object.values(SHIP_CLASSES[id]!.cost).reduce((x, y) => x + y, 0);
    expect(c("nave_avanzada")).toBeLessThan(c("colonizadora") / 3);
  });
});

describe("puestos avanzados: industria según el bioma", () => {
  it("en un planeta férrico admite Fundición sin Fábrica de robots; en un asteroide, no", () => {
    const g = ready();
    const post = foundOutpost(g);
    expect(placementLock(post, "fundicion", g)).not.toBeNull();
    const fake = { ...post, biome: "ferrico" as const, buildings: { ...post.buildings } };
    expect(placementLock(fake, "fundicion", g)).toBeNull();
    expect(placementLock(fake, "planta_electromagnetica", g)).not.toBeNull();
    const reqs = buildingRequirements(fake, "fundicion", g.research, g);
    expect(reqs.some((r) => r.id === "fabrica_robots")).toBe(false);
    expect(placementLock({ ...fake, biome: "volatil" as const }, "refineria", g)).toBeNull();
  });

  it("la antena y el muelle solo van en puestos", () => {
    const g = ready();
    expect(placementLock(g.planets[0]!, "antena_espacio", g)).not.toBeNull();
    expect(placementLock(g.planets[0]!, "muelle_atraque", g)).not.toBeNull();
    const post = foundOutpost(g);
    expect(placementLock(post, "antena_espacio", g)).toBeNull();
    expect(placementLock(post, "muelle_atraque", g)).toBeNull();
    expect(BUILDINGS.antena_espacio.requiresTech).toEqual({ sensores: 1 });
  });
});

describe("puestos avanzados: muelle de atraque", () => {
  it("sin muelle no recibe flotas; con muelle, también naves de guerra", () => {
    const g = ready();
    const post = foundOutpost(g);
    const target = { type: "orbita" as const, planetId: post.id };
    expect(canHostFleet(post)).toBe(false);
    expect(planMission(g, "p1", "despliegue", target, { caza_ligero: 5 }).ok).toBe(false);
    post.buildings.muelle_atraque = 1;
    expect(canHostFleet(post)).toBe(true);
    const m = sendMission(g, "p1", "despliegue", target, { caza_ligero: 5 }, g.now);
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    advance(g, m.value.arriveAt + 1);
    expect(post.ships.caza_ligero).toBe(5);
  });
});

describe("puestos avanzados: antena de espacio profundo", () => {
  it("vigila su zona y adelanta el aviso de los ataques que salen de allí", () => {
    const g = ready();
    const post = foundOutpost(g);
    const far = { galaxy: post.coords.galaxy, system: post.coords.system + 3 };
    expect(radarCover(g, far)).toBeNull();
    post.buildings.antena_espacio = 3;
    const cover = radarCover(g, far);
    expect(cover?.level).toBe(3);
    expect(cover?.bonus).toBeCloseTo(3 * OUTPOSTS.radarPerLevel);
    // Un nido justo en esa zona lanza un ataque contra la capital.
    const nest = g.nests[0]!;
    const saved = { ...nest.coords };
    const raid = (): Raid => ({ id: 999, nestId: nest.id, planetId: "p1", ships: { caza_ligero: 5 }, launchAt: g.now, arriveAt: g.now + 10 * HOUR, detectedAt: g.now, intelLevel: 0 });
    nest.coords = { ...nest.coords, ...far };
    const withRadar = raid();
    stampDetection(g, withRadar, nest.name);
    post.buildings.antena_espacio = 0;
    const without = raid();
    stampDetection(g, without, nest.name);
    nest.coords = saved;
    expect(withRadar.detectedAt!).toBeLessThan(without.detectedAt!);
  });
});

describe("puestos avanzados: se pueden perder", () => {
  it("al perderse desaparece y lo que salió de allí vuelve a la capital", () => {
    const g = ready();
    const post = foundOutpost(g);
    post.buildings.muelle_atraque = 1;
    post.ships = { caza_ligero: 2 };
    loseOutpost(g, post, g.now);
    expect(g.planets.some((p) => p.id === post.id)).toBe(false);
    expect(g.log.some((e) => e.type === "puesto_perdido")).toBe(true);
    // Se puede volver a montar otro.
    expect(outpostCheck(g, home(g), asteroid(g).id).ok).toBe(true);
  });
});

describe("cupo de colonias y puestos por era", () => {
  it("en partidas sin eras no hay cupo", () => {
    const g = ready();
    expect(settleCaps(g)).toBeNull();
    expect(settleCapLock(g, "puestos", 99)).toBeNull();
  });

  it("con eras, el cupo crece con el Alto Mando y la luna natal no cuenta", () => {
    const g = createGame({ seed: 3, nowMs: T0 });
    const caps = settleCaps(g)!;
    expect(caps.colonias).toBe(2);
    expect(caps.puestos).toBe(3);
    expect(settleUsed(g)).toEqual({ colonias: 0, puestos: 0 });
    expect(settleCapLock(g, "puestos", 2)).toBeNull();
    expect(settleCapLock(g, "puestos", 3)).toMatch(/Cupo de puestos/);
    g.planets[0]!.buildings.alto_mando = 10;
    expect(settleCaps(g)).toEqual({ colonias: 10, puestos: 12 });
  });

  it("no deja fundar por encima del cupo, contando las naves de camino", () => {
    const g = ready();
    delete g.noEras;
    g.planets[0]!.buildings.alto_mando = 2;
    expect(settleCaps(g)!.puestos).toBe(3);
    const a = asteroid(g);
    const target = { type: "cuerpo" as const, coords: { ...home(g), position: a.position }, body: a.id };
    // Dos puestos ya fundados (lejos) y uno de camino llenan el cupo.
    const fake = (i: number): Planet => ({ ...structuredClone(g.planets[0]!), id: `x${i}`, kind: "puesto", body: `zz${i}`, coords: { galaxy: 9, system: i, position: 1 } });
    g.planets.push(fake(1), fake(2));
    expect(planMission(g, "p1", "puesto", target, { nave_avanzada: 1 }).ok).toBe(true);
    const m = sendMission(g, "p1", "puesto", target, { nave_avanzada: 1 }, g.now);
    expect(m.ok).toBe(true);
    const other = systemAt(g, home(g)).bodies.find((b) => b.kind === "asteroide" && b.id !== a.id);
    const t2 = other ? { type: "cuerpo" as const, coords: { ...home(g), position: other.position }, body: other.id } : target;
    const r = planMission(g, "p1", "puesto", t2, { nave_avanzada: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/Cupo|camino/);
    // Lo que ya tienes por encima del cupo no se pierde.
    g.planets.push(fake(3), fake(4));
    expect(settleUsed(g).puestos).toBe(4);
    expect(g.planets.filter((p) => p.kind === "puesto")).toHaveLength(4);
  });
});

describe("guardado v27", () => {
  it("migra una partida v26: antena y muelle a 0", () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(27);
    const g = ready();
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 26;
    for (const p of raw.planets) {
      delete p.buildings.antena_espacio;
      delete p.buildings.muelle_atraque;
    }
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    for (const p of m.planets) {
      expect(p.buildings.antena_espacio).toBe(0);
      expect(p.buildings.muelle_atraque).toBe(0);
    }
  });
});
