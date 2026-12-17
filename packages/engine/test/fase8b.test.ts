import { describe, expect, it } from "vitest";
import {
  PRODUCTION_BY_ID, SCHEMA_VERSION, SHIP_CLASSES, SHIP_FAMILIES, TASK_FORCE, VARIANTS, advance, createGame, deserialize, foundSettlement, generateSystem,
  homePlanet, pendingTaskForceFleets, reinforceAttack, sendMission, sendTaskForce, serialize, shareConvoyFuel,
  type GameState, type Mission, type Planet,
} from "../src/index";

const T0 = Date.UTC(2026, 0, 1);

/** Partida con astilleros, flota y recursos de sobra. */
function game(): GameState {
  const g = createGame({ seed: 3, nowMs: T0, speed: 1, livingWorld: false });
  const p = g.planets[0]!;
  Object.assign(p.buildings, { hangar: 4, astillero_pequeno: 5, astillero_mediano: 2, centro_defensa: 2, laboratorio: 4, central_termica: 14 });
  Object.assign(g.research, {
    ingenieria_estructural: 3, balistica: 4, propulsion_combustion: 4, quimica: 2, escudos: 2, sensores: 2, electronica: 3, logistica_flota: 3, estado_mayor: 2,
  });
  p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e6 };
  p.goods = { ...p.goods, helix: 1e7 };
  return g;
}

/** Una colonia a `skip` sistemas del natal, con astillero, hélix y naves. */
function colony(g: GameState, minGap: number): Planet {
  const h = homePlanet(g).coords;
  for (let s = h.system + minGap; s <= 499; s++) {
    const sys = generateSystem(g.seed, h.galaxy, s, h);
    const b = sys.bodies.find((x) => x.kind === "planeta");
    if (!b) continue;
    const p = foundSettlement(g, { galaxy: h.galaxy, system: s, position: b.position }, b, "planeta", g.now);
    Object.assign(p.buildings, { astillero_pequeno: 5, astillero_mediano: 2 });
    p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e6 };
    p.goods = { ...p.goods, helix: 1e7 };
    return p;
  }
  throw new Error("sin planeta");
}

describe("Fase 8B · tres tipos de fragata y de destructor", () => {
  it("solo quedan Escolta, Púlsar y Horizonte en fragatas; Escolta, Eclipse y Singularidad en destructores", () => {
    expect(SHIP_FAMILIES.fragata).toEqual(["fragata_escolta", "fragata_faro", "fragata_cerrojo"]);
    expect(SHIP_FAMILIES.destructor).toEqual(["destructor", "destructor_bruma", "destructor_red"]);
    for (const id of [...SHIP_FAMILIES.fragata, ...SHIP_FAMILIES.destructor]) expect(PRODUCTION_BY_ID[id], id).toBeDefined();
    for (const id of ["fragata", "fragata_lince", "fragata_muralla", "fragata_zorro", "destructor_lebrel", "destructor_daga", "destructor_broquel"]) {
      expect(PRODUCTION_BY_ID[id], id).toBeUndefined();
      expect(SHIP_CLASSES[id]!.retired, id).toBe(true);
    }
    expect(VARIANTS.fragata_escolta!.map((v) => v.id)).toEqual(["fragata_faro", "fragata_cerrojo"]);
    expect(VARIANTS.destructor!.map((v) => v.id)).toEqual(["destructor_bruma", "destructor_red"]);
    expect([SHIP_CLASSES.fragata_faro!.name, SHIP_CLASSES.fragata_cerrojo!.name, SHIP_CLASSES.destructor_bruma!.name, SHIP_CLASSES.destructor_red!.name])
      .toEqual(["Fragata Púlsar", "Fragata Horizonte", "Destructor Eclipse", "Destructor Singularidad"]);
    // La fragata de escolta es ahora la de entrada (astillero pequeño 1).
    expect(PRODUCTION_BY_ID.fragata_escolta!.level).toBe(1);
    // El destructor de combate: armas contra ligeras y medianas y un torpedo contra cruceros; poca antiaérea.
    const w = SHIP_CLASSES.destructor!.weapons;
    expect(w.some((x) => x.name === "Lanzatorpedos" && x.prefers?.includes("media"))).toBe(true);
  });

  it("guardado v29: tus naves retiradas se reparten a partes iguales; las de piratas pasan al tipo de combate", () => {
    const g = game();
    const p = g.planets[0]!;
    p.ships = { fragata: 10, fragata_lince: 2, fragata_escolta: 1, destructor: 7, destructor_daga: 2, caza_ligero: 5 };
    p.damaged = [{ id: "fragata_zorro", hull: 0.5 }, { id: "fragata", hull: 0.4 }, { id: "fragata", hull: 0.3 }];
    p.crews.fragata = 500;
    g.fleetGroups = [{ id: 900, planetId: p.id, name: "Alfa", flagship: "fragata", ships: { fragata: 3, destructor: 3 } }];
    g.nests[0]!.ships = { caza_ligero: 4, fragata: 5, destructor: 2 };
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 28;
    delete raw.taskForces;
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    const q = m.planets[0]!;
    // 12 fragatas retiradas → 4 de cada tipo (más la escolta que ya había); 9 destructores → 3 de cada.
    expect(q.ships).toMatchObject({ fragata_escolta: 5, fragata_faro: 4, fragata_cerrojo: 4, destructor: 3, destructor_bruma: 3, destructor_red: 3, caza_ligero: 5 });
    for (const id of ["fragata", "fragata_lince", "destructor_daga"]) expect(q.ships[id]).toBeUndefined();
    // Las dañadas, por turnos entre los tres tipos.
    expect(q.damaged.map((d) => d.id)).toEqual(["fragata_escolta", "fragata_faro", "fragata_cerrojo"]);
    // La tripulación pasa a los tipos nuevos.
    expect(q.crews.fragata_faro).toBe(500);
    expect(q.crews.fragata).toBeUndefined();
    const grp = m.fleetGroups!.find((x) => x.id === 900)!;
    expect(grp.flagship).toBe("fragata_escolta");
    expect(grp.ships).toEqual({ fragata_escolta: 1, fragata_faro: 1, fragata_cerrojo: 1, destructor: 1, destructor_bruma: 1, destructor_red: 1 });
    // Los piratas no reciben guerra electrónica.
    expect(m.nests[0]!.ships).toEqual({ caza_ligero: 4, fragata_escolta: 5, destructor: 2 });
    expect(m.taskForces).toEqual([]);
  });
});

describe("Fase 8B · fuerzas de tarea", () => {
  const nestTarget = (g: GameState) => {
    const nest = g.nests[0]!;
    nest.seen = true;
    return { type: "nido" as const, nestId: nest.id };
  };

  it("convoy desde dos planetas: llegan a la vez, combaten juntas y cada una vuelve a su planeta", () => {
    const g = game();
    const home = g.planets[0]!;
    const col = colony(g, 3);
    home.ships.fragata_escolta = 8;
    home.ships.destructor = 3;
    col.ships.fragata_escolta = 6;
    col.ships.destructor = 2;
    const target = nestTarget(g);
    const sent = sendTaskForce(g, "ataque", target, [
      { planetId: home.id, ships: { fragata_escolta: 8, destructor: 3 }, orders: { fleetName: "Alfa", objective: "saqueo" } },
      { planetId: col.id, ships: { fragata_escolta: 6, destructor: 2 }, orders: { fleetName: "Beta", objective: "saqueo" } },
    ], T0, "convoy");
    if (!sent.ok) throw new Error(sent.reason);
    const [a, b] = sent.value;
    expect(a!.arriveAt).toBe(b!.arriveAt);
    expect(a!.jointId).toBe(b!.jointId);
    expect(a!.convoy && b!.convoy).toBe(true);
    advance(g, a!.arriveAt + 1);
    const reps = g.reports.filter((r) => r.kind === "ataque" && r.battle);
    expect(reps).toHaveLength(1);
    expect(reps[0]!.fleetNames).toEqual(["Alfa", "Beta"]);
    const back = g.missions.filter((m) => m.jointId === a!.jointId);
    for (const m of back) expect(m.phase).toBe("vuelta");
    expect(new Set(back.map((m) => m.planetId))).toEqual(new Set([home.id, col.id]));
  });

  it("llegada sincronizada: la que está más cerca espera atracada y sale a su hora", () => {
    const g = game();
    const home = g.planets[0]!;
    const col = colony(g, 40);
    home.ships.fragata_escolta = 6;
    col.ships.fragata_escolta = 6;
    const target = nestTarget(g);
    const sent = sendTaskForce(g, "ataque", target, [
      { planetId: home.id, ships: { fragata_escolta: 6 }, orders: { fleetName: "Cerca" } },
      { planetId: col.id, ships: { fragata_escolta: 6 }, orders: { fleetName: "Lejos" } },
    ], T0, "sincronizada");
    if (!sent.ok) throw new Error(sent.reason);
    // Solo salió una: la otra espera en su planeta.
    expect(sent.value).toHaveLength(1);
    const waiting = pendingTaskForceFleets(g);
    expect(waiting).toHaveLength(1);
    const first = sent.value[0]!;
    const near = waiting[0]!.fleet;
    expect(near.launchAt).toBeGreaterThan(g.now);
    const nearPlanet = g.planets.find((x) => x.id === near.planetId)!;
    expect(nearPlanet.ships.fragata_escolta).toBe(6); // sigue atracada
    advance(g, near.launchAt + 1);
    expect(nearPlanet.ships.fragata_escolta ?? 0).toBe(0);
    const both = g.missions.filter((m) => m.jointId === first.jointId);
    expect(both).toHaveLength(2);
    expect(both[0]!.arriveAt).toBe(both[1]!.arriveAt);
    expect(pendingTaskForceFleets(g)).toHaveLength(0);
    advance(g, first.arriveAt + 1);
    const reps = g.reports.filter((r) => r.kind === "ataque" && r.battle);
    expect(reps).toHaveLength(1);
    expect(reps[0]!.fleetNames?.length).toBe(2);
  });

  it("si al llegar su hora ya no están sus naves, la flota no sale y avisa", () => {
    const g = game();
    const home = g.planets[0]!;
    const col = colony(g, 40);
    home.ships.fragata_escolta = 6;
    col.ships.fragata_escolta = 6;
    const target = nestTarget(g);
    const sent = sendTaskForce(g, "ataque", target, [
      { planetId: home.id, ships: { fragata_escolta: 6 }, orders: { fleetName: "Cerca" } },
      { planetId: col.id, ships: { fragata_escolta: 6 }, orders: { fleetName: "Lejos" } },
    ], T0, "sincronizada");
    if (!sent.ok) throw new Error(sent.reason);
    const near = pendingTaskForceFleets(g)[0]!.fleet;
    g.planets.find((x) => x.id === near.planetId)!.ships.fragata_escolta = 0;
    advance(g, near.launchAt + 1);
    expect(g.reports.some((r) => /no salió con la fuerza de tarea/.test(r.title))).toBe(true);
    expect(pendingTaskForceFleets(g)).toHaveLength(0);
  });

  it("refuerzo: se suma a un ataque en vuelo y combate en la misma batalla aunque llegue un poco después", () => {
    const g = game();
    const home = g.planets[0]!;
    home.ships.fragata_escolta = 16;
    const target = nestTarget(g);
    const a = sendMission(g, home.id, "ataque", target, { fragata_escolta: 8 }, T0, { fleetName: "Alfa" });
    if (!a.ok) throw new Error(a.reason);
    // Sale un minuto después: llega dentro de la ventana de 2 minutos.
    const r = reinforceAttack(g, a.value.id, [{ planetId: home.id, ships: { fragata_escolta: 8 }, orders: { fleetName: "Refuerzo", fleetStance: "proteger" } }], T0 + 60_000);
    if (!r.ok) throw new Error(r.reason);
    expect(r.value[0]!.jointId).toBe(a.value.jointId);
    expect(r.value[0]!.escortOf).toBe(a.value.id);
    expect(r.value[0]!.arriveAt).toBeGreaterThan(a.value.arriveAt);
    expect(r.value[0]!.arriveAt).toBeLessThanOrEqual(a.value.arriveAt + TASK_FORCE.windowMs);
    advance(g, r.value[0]!.arriveAt + 1);
    const reps = g.reports.filter((x) => x.kind === "ataque" && x.battle);
    expect(reps).toHaveLength(1);
    expect(reps[0]!.fleetNames).toEqual(["Alfa", "Refuerzo"]);
  });

  it("reloj: avanzar de golpe o a pasos da lo mismo con una fuerza sincronizada", () => {
    const run = (steps: boolean) => {
      const g = game();
      const home = g.planets[0]!;
      const col = colony(g, 40);
      home.ships.fragata_escolta = 6;
      col.ships.fragata_escolta = 6;
      const target = nestTarget(g);
      const sent = sendTaskForce(g, "ataque", target, [
        { planetId: home.id, ships: { fragata_escolta: 6 }, orders: { fleetName: "Cerca" } },
        { planetId: col.id, ships: { fragata_escolta: 6 }, orders: { fleetName: "Lejos" } },
      ], T0, "sincronizada");
      if (!sent.ok) throw new Error(sent.reason);
      const end = sent.value[0]!.arriveAt + 60_000;
      if (steps) for (let t = T0; t < end; t += 7 * 60_000) advance(g, t);
      advance(g, end);
      const r = g.reports.find((x) => x.kind === "ataque" && x.battle)!;
      return JSON.stringify({ o: r.outcome, n: r.fleetNames, m: g.missions.map((m) => [m.id, m.phase, m.ships, m.returnAt]) });
    };
    expect(run(true)).toBe(run(false));
  });

  it("un refuerzo que llegaría mucho después de la batalla no sale", () => {
    const g = game();
    const home = g.planets[0]!;
    const far = colony(g, 120);
    home.ships.fragata_escolta = 8;
    far.ships.fragata_escolta = 8;
    const target = nestTarget(g);
    const a = sendMission(g, home.id, "ataque", target, { fragata_escolta: 8 }, T0, { fleetName: "Alfa" });
    if (!a.ok) throw new Error(a.reason);
    const r = reinforceAttack(g, a.value.id, [{ planetId: far.id, ships: { fragata_escolta: 8 }, orders: { fleetName: "Tarde" } }], T0);
    expect(r.ok).toBe(false);
    expect(far.ships.fragata_escolta).toBe(8);
  });

  it("en convoy, tras la batalla, las cisternas de una flota llenan los tanques de las demás", () => {
    const g = game();
    const mk = (id: number, fuelLoaded: number, fuelNeed: number): Mission => ({
      id, owner: "p", kind: "ataque", planetId: "p1", target: { type: "nido", nestId: g.nests[0]!.id }, ships: { fragata_escolta: 4 }, damaged: [], cargo: { ferrita: 0, silicio: 0, helio3: 0 },
      departAt: 0, arriveAt: 100, returnAt: 200, phase: "ida", fuelLoaded, fuelNeed, fuelOneWay: fuelNeed / 2, convoy: true, jointId: 1,
    } as Mission);
    const rich = mk(1, 120, 40);
    const poor = mk(2, 20, 40);
    poor.drift = 2;
    g.missions.push(rich, poor);
    shareConvoyFuel(g, [rich, poor], 100);
    expect(poor.fuelLoaded).toBeCloseTo(40);
    expect(rich.fuelLoaded).toBeCloseTo(100);
    expect(poor.drift).toBeUndefined();
  });
});
