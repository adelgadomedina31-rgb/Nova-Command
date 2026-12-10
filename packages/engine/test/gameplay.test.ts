import { describe, expect, it } from "vitest";
import {
  BASIC_AMMO, SCHEMA_VERSION, basicRefillPerHour, storeBasicAmmo, depotCapacity, depotRefillPerHour, rearmFleet, fleetSupplyCapacity, SHIP_CLASSES, advance, basicStockCapacity, buildingRequirements, canBuild, createGame, deleteReport, deleteReports,
  deserialize, enqueueRepair, fleetAmmoCapacity, fleetPositions, fuelCost, legOf, maxLevelOn, miningCapacity, planMission, playerBonus,
  productionRequirements, recallMission, sendMission, serialize, shieldBonusFor, systemAt, techRequirements, travelDistance,
  ORE_INFO, clusterAt, clusterKey, markScanned, type GameState, type Mission,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

/** Partida con astillero, minería y recursos de sobra (velocidad x1 para que los tiempos se lean fácil). */
function ready(seed = 1): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  const p = g.planets[0]!;
  Object.assign(p.buildings, { hangar: 3, astillero_pequeno: 3, laboratorio: 3, central_termica: 15, fabrica_municion: 1, centro_defensa: 1 });
  Object.assign(g.research, {
    ingenieria_estructural: 2, balistica: 3, propulsion_combustion: 3, quimica: 2, escudos: 1, sensores: 1, electronica: 1,
    mineria_profunda: 2, mineria_espacial: 1, quimica_municion: 1,
  });
  p.resources = { ferrita: 900_000, silicio: 900_000, helio3: 300_000 };
  p.goods = { ...p.goods, helix: 1e6 };
  return g;
}

const asteroid = (g: GameState) => systemAt(g, g.planets[0]!.coords).bodies.find((b) => b.kind === "asteroide")!;
/** El primer cúmulo del sistema natal, ya escaneado (sin espera al llegar). */
const mineTarget = (g: GameState) => {
  markScanned(g, clusterKey(g.planets[0]!.coords, 0), g.now);
  return { type: "cumulo" as const, coords: { ...g.planets[0]!.coords }, slot: 0 };
};
/** Orden con solo mena blanda (sin dureza), para que los tiempos se lean fácil. */
const soft = (g: GameState) => clusterAt(g, g.planets[0]!.coords, 0).asteroids.filter((a) => ORE_INFO[a.ore].hardness === 1).map((a) => a.index);

describe("requisitos completos", () => {
  it("un edificio bloqueado lista todos sus requisitos, cumplidos o no", () => {
    const g = createGame({ seed: 3, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    const reqs = buildingRequirements(p, "astillero_mediano", g.research);
    expect(reqs.map((r) => r.label)).toEqual(["Astillero pequeño 4", "Ingeniería estructural 3"]);
    expect(reqs.every((r) => !r.ok)).toBe(true);
    p.buildings.astillero_pequeno = 4;
    const after = buildingRequirements(p, "astillero_mediano", g.research);
    expect(after[0]).toMatchObject({ ok: true, have: 4, need: 4 });
    expect(after[1]).toMatchObject({ ok: false, have: 0, need: 3 });
  });

  it("también las tecnologías y las naves", () => {
    const g = ready();
    const t = techRequirements(g, "p1", "navegacion_warp");
    expect(t.map((r) => r.label)).toEqual(["Laboratorio 5", "Motor de fusión 2", "Sensores 3"]);
    expect(t.filter((r) => r.ok)).toHaveLength(0);
    const u = productionRequirements(g.planets[0]!, "nave_minera", g.research);
    expect(u.every((r) => r.ok)).toBe(true);
    const big = productionRequirements(g.planets[0]!, "barcaza_minera", g.research);
    expect(big.filter((r) => !r.ok).length).toBeGreaterThan(1);
  });
});

describe("tecnologías nuevas", () => {
  it("la navegación warp acelera los viajes entre sistemas y no dentro del sistema", () => {
    const g = ready();
    const a = { galaxy: 1, system: 10, position: 4 };
    const b = { galaxy: 1, system: 40, position: 4 };
    const near = { galaxy: 1, system: 10, position: 9 };
    const ships = { fragata: 1 };
    const slow = legOf(g, ships, a, b).ms;
    const inside = legOf(g, ships, a, near).ms;
    g.research.navegacion_warp = 5;
    expect(legOf(g, ships, a, b).ms).toBeLessThan(slow);
    expect(legOf(g, ships, a, near).ms).toBe(inside);
  });

  it("el salto hiperespacial acorta la distancia entre galaxias (hasta un 60 %)", () => {
    const a = { galaxy: 1, system: 10, position: 4 };
    const b = { galaxy: 4, system: 10, position: 4 };
    expect(travelDistance(a, b, {} as never)).toBe(60_000);
    expect(travelDistance(a, b, { salto_hiperespacial: 3 } as never)).toBe(42_000);
    expect(travelDistance(a, b, { salto_hiperespacial: 20 } as never)).toBe(24_000);
  });

  it("la eficiencia de combustible rebaja el helio-3", () => {
    expect(fuelCost({ fragata: 10 }, 10_000, { eficiencia_combustible: 5 } as never)).toBe(Math.ceil(2000 * 0.8));
  });

  it("cada escudo nuevo refuerza su tipo y los planetarios a las defensas", () => {
    const b = playerBonus({ escudos_reactivos: 4, escudos_planetarios: 2 } as never);
    expect(shieldBonusFor(b, SHIP_CLASSES.fragata_escolta!)).toBeCloseTo(0.2); // reactivo
    expect(shieldBonusFor(b, SHIP_CLASSES.fragata!)).toBeCloseTo(0); // deflector
    expect(shieldBonusFor(b, SHIP_CLASSES.centinela!)).toBeCloseTo(0.1); // defensa
  });
});

describe("minería espacial", () => {
  it("las mineras cuentan como apoyo y no sirven para atacar", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.nave_minera = 2;
    expect(fleetPositions(p, { nave_minera: 2 })).toMatchObject({ military: 0, support: 2 });
    expect(planMission(g, "p1", "ataque", { type: "nido", nestId: g.nests[0]!.id }, { nave_minera: 2 }).ok).toBe(false);
  });

  it("extrae hasta llenar la bodega y vuelve con la mena; los cargueros alargan la extracción", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.nave_minera = 1;
    p.ships.carguero_ligero = 1;
    p.ammoAuto = false;
    const solo = miningCapacity(g, { nave_minera: 1 });
    expect(solo).toEqual({ perHour: 1500, hold: 5000 });
    expect(miningCapacity(g, { nave_minera: 1, carguero_ligero: 1 }).hold).toBe(10_000);
    const sent = sendMission(g, "p1", "mineria", mineTarget(g), { nave_minera: 1, carguero_ligero: 1 }, T0, { stance: "huir", miningOrder: soft(g) });
    if (!sent.ok) throw new Error(sent.reason);
    const m = sent.value;
    advance(g, m.arriveAt + 1);
    expect(m.phase).toBe("orbita");
    m.mining!.pirateAt = null; // sin piratas en esta prueba
    m.tickAt = m.mining!.fullAt;
    expect(m.mining!.fullAt - m.arriveAt).toBe(Math.round((10_000 / 1500) * HOUR));
    const before = p.resources.ferrita + p.resources.silicio + p.resources.helio3;
    advance(g, m.mining!.fullAt + 10 * HOUR);
    expect(g.missions).toHaveLength(0);
    const after = p.resources.ferrita + p.resources.silicio + p.resources.helio3;
    expect(after - before).toBeGreaterThan(9_900);
    expect(g.reports.some((r) => r.kind === "mineria" && r.mined)).toBe(true);
  });

  it("si aparecen piratas y la orden es huir, corta la extracción y vuelve sin combatir", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.nave_minera = 2;
    const sent = sendMission(g, "p1", "mineria", mineTarget(g), { nave_minera: 2 }, T0, { stance: "huir", miningOrder: soft(g) });
    if (!sent.ok) throw new Error(sent.reason);
    const m = sent.value;
    advance(g, m.arriveAt + 1);
    m.mining!.pirateAt = m.arriveAt + HOUR;
    m.tickAt = m.mining!.pirateAt;
    advance(g, m.arriveAt + HOUR + 1);
    const r = g.reports.at(-1)!;
    expect(r.title).toContain("huyó");
    expect(r.battle).toBeUndefined();
    expect(m.phase).toBe("vuelta");
    expect(m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3).toBeGreaterThan(2_900);
    advance(g, m.returnAt + 1);
    expect(p.ships.nave_minera).toBe(2);
  });

  it("si la orden es combatir, se pelea con la escolta (y sin ella las mineras sufren)", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.nave_minera = 1;
    const sent = sendMission(g, "p1", "mineria", mineTarget(g), { nave_minera: 1 }, T0, { stance: "combatir" });
    if (!sent.ok) throw new Error(sent.reason);
    expect(planMission(g, "p1", "mineria", mineTarget(g), { nave_minera: 0 }).ok).toBe(false);
    const m = sent.value as Mission;
    advance(g, m.arriveAt + 1);
    m.mining!.pirateAt = m.arriveAt + HOUR;
    m.tickAt = m.mining!.pirateAt;
    advance(g, m.arriveAt + HOUR + 1);
    const r = g.reports.at(-1)!;
    expect(r.kind).toBe("mineria");
    expect(r.battle).toBeDefined();
    expect(r.playerSide).toBe("defensor");
  });

  it("recogerla a mitad guarda lo extraído", () => {
    const g = ready();
    g.planets[0]!.ships.nave_minera = 1;
    const sent = sendMission(g, "p1", "mineria", mineTarget(g), { nave_minera: 1 }, T0, { miningOrder: soft(g) });
    if (!sent.ok) throw new Error(sent.reason);
    const m = sent.value;
    advance(g, m.arriveAt + 1);
    m.mining!.pirateAt = null;
    m.tickAt = m.mining!.fullAt;
    recallMission(g, m.id, m.arriveAt + 2 * HOUR);
    expect(m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3).toBeGreaterThan(2_900);
  });
});

describe("depósito de munición", () => {
  it("la fábrica repone cada línea del depósito pagando cada carga y para al llenarlo", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.depot.proyectil = 0;
    const fe = p.resources.ferrita;
    advance(g, T0 + HOUR);
    const made = p.depot.proyectil;
    expect(made).toBeCloseTo(depotRefillPerHour(p, "proyectil", g.speed), 0);
    expect(fe - p.resources.ferrita).toBeGreaterThan(made * BASIC_AMMO.cost.ferrita - 1 - 10_000);
    advance(g, T0 + 100 * HOUR);
    expect(p.depot.proyectil).toBe(depotCapacity(p, "proyectil"));
  });

  it("la flota sale con la munición de a bordo y gasta en la batalla lo que dispara", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.fragata = 3;
    p.ammoAuto = false;
    expect(rearmFleet(g, "p1", 100).ok).toBe(true);
    const target = { type: "nido" as const, nestId: g.nests[0]!.id };
    const cap = fleetSupplyCapacity({ fragata: 3 });
    const sent = sendMission(g, "p1", "ataque", target, { fragata: 3 }, T0);
    if (!sent.ok) throw new Error(sent.reason);
    expect(sent.value.loaded).toEqual(cap);
    advance(g, sent.value.arriveAt + 1);
    const r = g.reports.at(-1)!;
    expect(r.ammoUsed?.shots).toBeGreaterThan(0);
    expect(r.ammoUsed?.lines?.proyectil).toBeGreaterThan(0);
    expect(r.ammoUsed!.lines!.proyectil).toBeLessThanOrEqual(cap.proyectil);
    expect(sent.value.loaded!.proyectil).toBe(cap.proyectil - r.ammoUsed!.lines!.proyectil);
    // El planeta recuerda lo que gastó su flota en su último combate.
    expect(p.lastSupply?.reportId).toBe(r.id);
  });

  it("sin repostar, la flota sale vacía avisando", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.fragata = 2;
    p.aboard = { proyectil: 0, misil: 0, celda: 0 };
    const plan = planMission(g, "p1", "ataque", { type: "nido", nestId: g.nests[0]!.id }, { fragata: 2 });
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.value.supplyLow).toBe(true);
    expect(plan.value.supply.proyectil).toBe(0);
  });
});

describe("munición básica: el depósito no se desborda", () => {
  it("lo que vuelve en la flota se queda a bordo y no se suma al depósito", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.fragata = 4;
    const cap = depotCapacity(p, "proyectil");
    rearmFleet(g, "p1", 100);
    p.depot.proyectil = cap;
    const sent = sendMission(g, "p1", "ataque", { type: "nido", nestId: g.nests[0]!.id }, { fragata: 4 }, T0);
    if (!sent.ok) throw new Error(sent.reason);
    expect(sent.value.loaded!.proyectil).toBeGreaterThan(0);
    recallMission(g, sent.value.id, sent.value.arriveAt - 1);
    advance(g, sent.value.returnAt + 10 * HOUR);
    expect(p.depot.proyectil).toBeLessThanOrEqual(cap + 1e-6);
    expect(p.aboard).toEqual(fleetSupplyCapacity({ fragata: 4 }));
  });

  it("lo que no cabe se desmonta y devuelve sus recursos", () => {
    const g = ready();
    const p = g.planets[0]!;
    const cap = basicStockCapacity(p);
    p.depot.proyectil = cap - 100;
    const fe = p.resources.ferrita;
    expect(storeBasicAmmo(p, 300)).toBe(200);
    expect(p.depot.proyectil).toBe(cap);
    expect(p.resources.ferrita - fe).toBe(200 * BASIC_AMMO.cost.ferrita);
  });

  it("una partida v8 con el depósito desbordado se recorta al cargarla", () => {
    const g = ready();
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 8;
    raw.planets[0].ammoStock = 9000;
    delete raw.planets[0].depot;
    const back = deserialize(JSON.stringify(raw));
    expect(back.planets[0]!.depot.proyectil).toBeLessThanOrEqual(basicStockCapacity(back.planets[0]!));
  });

  it("la reposición es lenta: un nivel de fábrica no llena el depósito en una hora de x8", () => {
    const g = createGame({ seed: 2, nowMs: T0 });
    const p = g.planets[0]!;
    p.buildings.fabrica_municion = 1;
    expect(basicRefillPerHour(p, g.speed)).toBeLessThan(basicStockCapacity(p) / 2);
  });
});

describe("lunas", () => {
  it("la luna necesita dique para recibir flotas y su tamaño limita el dique", () => {
    const g = ready();
    const moon = g.planets.find((x) => x.kind === "luna")!;
    g.planets[0]!.ships.fragata = 2;
    const target = { type: "orbita" as const, planetId: moon.id };
    expect(planMission(g, "p1", "despliegue", target, { fragata: 2 }).ok).toBe(false);
    moon.buildings.base_lunar = 1;
    moon.buildings.dique_lunar = 1;
    const sent = sendMission(g, "p1", "despliegue", target, { fragata: 2 }, T0);
    if (!sent.ok) throw new Error(sent.reason);
    advance(g, sent.value.arriveAt + 1);
    expect(moon.ships.fragata).toBe(2);
    expect(g.missions).toHaveLength(0);
    expect(["mediana", "grande"]).toContain(moon.size);
    expect(maxLevelOn(moon, "dique_lunar")).toBeGreaterThanOrEqual(6);
    moon.buildings.dique_lunar = maxLevelOn(moon, "dique_lunar");
    moon.fields = 99;
    expect(canBuild(moon, "dique_lunar", g.research).ok).toBe(false);
  });

  it("el dique lunar repara cazas y fragatas desde el nivel 2", () => {
    const g = ready();
    const moon = g.planets.find((x) => x.kind === "luna")!;
    moon.resources = { ferrita: 100_000, silicio: 100_000, helio3: 100_000 };
    moon.damaged.push({ id: "fragata", hull: 0.5 });
    moon.buildings.dique_lunar = 1;
    expect(enqueueRepair(g, moon.id, "fragata", T0).ok).toBe(false);
    moon.buildings.dique_lunar = 2;
    expect(enqueueRepair(g, moon.id, "fragata", T0).ok).toBe(true);
    expect(moon.production.dique_lunar).toHaveLength(1);
  });

  it("una misión puede volver a la luna en vez de al planeta", () => {
    const g = ready();
    const moon = g.planets.find((x) => x.kind === "luna")!;
    moon.buildings.dique_lunar = 1;
    g.planets[0]!.ships.sonda = 1;
    const sent = sendMission(g, "p1", "espionaje", { type: "nido", nestId: g.nests[1]!.id }, { sonda: 1 }, T0, { returnTo: moon.id });
    if (!sent.ok) throw new Error(sent.reason);
    advance(g, sent.value.returnAt + 1);
    expect(moon.ships.sonda).toBe(1);
  });

  it("el transporte descarga en el destino y vuelve", () => {
    const g = ready();
    const moon = g.planets.find((x) => x.kind === "luna")!;
    g.planets[0]!.ships.carguero_ligero = 1;
    const cargo = { ferrita: 0, silicio: 0, helio3: 3000 };
    const sent = sendMission(g, "p1", "transporte", { type: "orbita", planetId: moon.id }, { carguero_ligero: 1 }, T0, { cargo });
    if (!sent.ok) throw new Error(sent.reason);
    const he = moon.resources.helio3;
    advance(g, sent.value.arriveAt + 1);
    expect(moon.resources.helio3).toBeGreaterThanOrEqual(he + 3000);
    advance(g, sent.value.returnAt + 1);
    expect(g.planets[0]!.ships.carguero_ligero).toBe(1);
  });
});

describe("informes", () => {
  it("se pueden borrar uno a uno o los leídos", () => {
    const g = ready();
    for (let i = 0; i < 3; i++) g.reports.push({ id: 100 + i, at: T0, kind: "espionaje", title: `x${i}`, outcome: "informe", read: i < 2 });
    expect(deleteReport(g, 100)).toBe(true);
    expect(deleteReports(g, "leidos")).toBe(1);
    expect(g.reports.map((r) => r.id)).toEqual([102]);
  });
});

describe("guardado v7", () => {
  it("una partida v6 se migra con depósito de munición, dique lunar y tamaño de luna", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 6;
    for (const p of raw.planets) {
      delete p.ammoStock;
      delete p.ammoAuto;
      delete p.size;
      delete p.production.dique_lunar;
      delete p.buildings.dique_lunar;
    }
    delete raw.research.navegacion_warp;
    const back = deserialize(JSON.stringify(raw));
    expect(back.schemaVersion).toBe(SCHEMA_VERSION);
    const p = back.planets[0]!;
    expect(p.depot.proyectil).toBe(basicStockCapacity(p));
    expect(p.ammoAuto).toBe(true);
    expect(p.production.dique_lunar).toEqual([]);
    expect(back.research.navegacion_warp).toBe(0);
    expect(back.planets.find((x) => x.kind === "luna")!.size).toBeDefined();
  });
});
