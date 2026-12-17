import { describe, expect, it } from "vitest";
import {
  BATTERY, SCHEMA_VERSION, SHIP_CLASSES, SIZES, advance, batteryCapacity, batteryPlantMax, productionRates, setBatteryPct, createGame, depotCapacity, deserialize, dischargeCells, dockedSupplyCapacity,
  energyBalance, fleetSupplyCapacity, fuelTank, planMission, rearmFleet, resolveBattle, sendMission, serialize, sizeOf,
  PRODUCTION_BY_ID, systemAt, fleetPositions, unitProfile, focusMix, hullClassOf,
  type BattleInput, type FleetInput, type GameState,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

const fleet = (name: string, groups: Record<string, number>, supply?: FleetInput["supply"]): FleetInput => ({
  name, commander: { level: 0, stars: 0 }, doctrine: "asalto", supply,
  groups: Object.entries(groups).map(([classId, count]) => ({ classId, count, pilots: { level: 1, stars: 0 } })),
});
const battle = (a: Record<string, number>, d: Record<string, number>, seed = 1, supply?: FleetInput["supply"]): BattleInput => ({
  attacker: { name: "A", fleets: [fleet("A", a, supply)] }, defender: { name: "D", fleets: [fleet("D", d)] }, terrainId: "abierto", seed,
});

function ready(seed = 1): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  const p = g.planets[0]!;
  Object.assign(p.buildings, { hangar: 3, astillero_pequeno: 3, laboratorio: 3, central_termica: 15, fabrica_municion: 1, centro_defensa: 1 });
  Object.assign(g.research, { ingenieria_estructural: 2, balistica: 3, propulsion_combustion: 3, quimica: 2, escudos: 1, sensores: 1, electronica: 1 });
  p.resources = { ferrita: 900_000, silicio: 900_000, helio3: 300_000 };
  p.goods = { ...p.goods, helix: 300_000 };
  return g;
}

describe("armamento por tamaño", () => {
  it("cada nave lleva armas S, M y L acordes a su tamaño", () => {
    expect(SHIP_CLASSES.caza_ligero!.weapons.reduce((a, w) => a + w.shots, 0)).toBe(4);
    const crucero = SHIP_CLASSES.crucero!.weapons;
    const by = (s: "S" | "M" | "L") => crucero.filter((w) => sizeOf(w) === s).reduce((a, w) => a + w.shots, 0);
    expect(by("L")).toBeGreaterThanOrEqual(4);
    expect(by("M")).toBeGreaterThanOrEqual(8);
    expect(by("S")).toBeGreaterThanOrEqual(20);
    // Las S disparan más ráfagas y gastan menos por ráfaga; las L, al revés.
    expect(SIZES.S.burst).toBeGreaterThan(SIZES.L.burst);
    expect(SIZES.L.charges).toBeGreaterThan(SIZES.M.charges);
  });
});

describe("superioridad", () => {
  it("50 naves contra 2 cazas no pierden ninguna", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const r = resolveBattle(battle({ fragata: 50 }, { caza_ligero: 2 }, seed));
      expect(r.winner).toBe("atacante");
      const c = r.atacante.byClass.fragata!;
      expect(c.destroyed + c.disabled + c.lostInRetreat).toBe(0);
    }
  });

  it("sin munición a bordo, las armas que la gastan apenas hacen daño", () => {
    const full = resolveBattle(battle({ fragata: 6 }, { centinela: 30 }, 3));
    const empty = resolveBattle(battle({ fragata: 6 }, { centinela: 30 }, 3, { proyectil: 0, misil: 0, celda: 0 }));
    const dmg = (r: typeof full) => Object.values(r.atacante.fire ?? {}).reduce((a, f) => a + (f?.shield ?? 0) + (f?.hull ?? 0), 0);
    expect(dmg(empty)).toBeLessThan(dmg(full) * 0.6);
  });
});

describe("repostar munición", () => {
  it("no es automático: se elige hasta qué porcentaje y sale del depósito", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.fragata = 5;
    p.aboard = { proyectil: 0, misil: 0, celda: 0 };
    const cap = dockedSupplyCapacity(p);
    const before = { ...p.depot };
    const r = rearmFleet(g, "p1", 50);
    if (!r.ok) throw new Error(r.reason);
    expect(p.aboard.proyectil).toBe(Math.floor(cap.proyectil / 2));
    expect(p.depot.proyectil).toBe(before.proyectil - p.aboard.proyectil);
    // Volver al 50 % no hace nada.
    expect(rearmFleet(g, "p1", 50).ok).toBe(false);
  });

  it("al volver de una batalla las naves atracan con lo que les quedó (sin reponer)", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.fragata = 4;
    p.ammoAuto = false;
    rearmFleet(g, "p1", 100);
    const sent = sendMission(g, "p1", "ataque", { type: "nido", nestId: g.nests[0]!.id }, { fragata: 4 }, T0);
    if (!sent.ok) throw new Error(sent.reason);
    advance(g, sent.value.returnAt + 1);
    const used = g.reports.find((r) => r.kind === "ataque")!.ammoUsed!;
    const survivors = p.ships.fragata ?? 0;
    if (survivors === 4 && p.damaged.length === 0) {
      expect(p.aboard.proyectil).toBe(fleetSupplyCapacity({ fragata: 4 }).proyectil - used.lines!.proyectil);
    }
    expect(p.aboard.proyectil).toBeLessThan(dockedSupplyCapacity(p).proyectil);
  });
});

describe("combustible", () => {
  it("se elige cuánto cargar: menos de la ida no sale; menos de ida y vuelta, va a la deriva", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.fragata = 4;
    const target = { type: "nido" as const, nestId: g.nests[2]!.id };
    const base = planMission(g, "p1", "ataque", target, { fragata: 4 });
    if (!base.ok) throw new Error(base.reason);
    const v = base.value;
    // Ida y vuelta más la reserva de combate (maniobras y un salto para huir), si hay hélix.
    expect(v.combatReserve).toBeGreaterThan(0);
    expect(v.fuel).toBe(Math.min(v.tank, Math.max(v.fuelNeed, Math.min(v.fuelNeed + v.combatReserve, Math.floor(p.goods.helix ?? 0)))));
    expect(v.drift).toBe(false);
    expect(v.tank).toBe(fuelTank({ fragata: 4 }));
    expect(planMission(g, "p1", "ataque", target, { fragata: 4 }, { fuel: v.fuelOneWay - 1 }).ok).toBe(false);
    expect(planMission(g, "p1", "ataque", target, { fragata: 4 }, { fuel: v.tank + 1 }).ok).toBe(false);
    const short = planMission(g, "p1", "ataque", target, { fragata: 4 }, { fuel: v.fuelOneWay });
    if (!short.ok) throw new Error(short.reason);
    expect(short.value.drift).toBe(true);
    expect(short.value.backMs).toBeGreaterThan(v.backMs * 3);
  });

  it("lo que sobra en los tanques se descarga al volver", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.sonda = 1;
    p.ammoAuto = false; // que la fábrica no gaste nada
    const target = { type: "nido" as const, nestId: g.nests[0]!.id };
    const plan = planMission(g, "p1", "espionaje", target, { sonda: 1 });
    if (!plan.ok) throw new Error(plan.reason);
    const he = (p.goods.helix ?? 0);
    const load = Math.min(plan.value.tank, plan.value.fuelNeed + 3);
    const sent = sendMission(g, "p1", "espionaje", target, { sonda: 1 }, T0, { fuel: load });
    if (!sent.ok) throw new Error(sent.reason);
    expect(he - (p.goods.helix ?? 0)).toBeCloseTo(load, 0);
    const mid = (p.goods.helix ?? 0);
    advance(g, sent.value.returnAt + 1);
    expect((p.goods.helix ?? 0) - mid).toBeGreaterThanOrEqual(load - plan.value.fuelNeed);
  });
});

describe("baterías", () => {
  it("la planta las fabrica con la energía que sobra, hasta el tope del banco, y cubren un déficit hasta vaciarse", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.buildings.banco_baterias = 1;
    p.ammoAuto = false; // las celdas también tiran de las baterías
    p.goods.bateria = 0;
    const cap = batteryCapacity(p);
    expect(cap).toBeGreaterThan(150);
    // Sin planta no se carga nada.
    advance(g, T0 + 10 * HOUR);
    expect(p.goods.bateria ?? 0).toBe(0);
    p.buildings.planta_baterias = 2;
    advance(g, T0 + 200 * HOUR);
    expect(p.goods.bateria).toBeCloseTo(cap, 0);
    // Caen las centrales: la reserva mantiene todo funcionando.
    p.buildings.central_termica = 1;
    p.buildings.mina_ferrita = 12;
    const e = energyBalance(p, g.research);
    expect(e.consumed).toBeGreaterThan(e.produced);
    expect(e.ratio).toBe(1);
    const hours = ((p.goods.bateria ?? 0) * BATTERY.energy) / ((e.consumed - e.produced) * g.speed);
    advance(g, g.now + (hours / 2) * HOUR);
    expect(energyBalance(p, g.research).ratio).toBe(1);
    advance(g, g.now + hours * HOUR);
    expect(p.goods.bateria ?? 0).toBe(0);
    expect(energyBalance(p, g.research).ratio).toBeLessThan(1);
  });

  it("el ritmo de la planta se elige de 0 a 100 %", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.buildings.banco_baterias = 3;
    p.buildings.planta_baterias = 1;
    p.goods.bateria = 0;
    p.ammoAuto = false;
    setBatteryPct(g, "p1", 0, T0);
    advance(g, T0 + 5 * HOUR);
    expect(p.goods.bateria ?? 0).toBe(0);
    setBatteryPct(g, "p1", 50, g.now);
    const r = productionRates(p, { speed: g.speed, research: g.research });
    expect(r.batteries).toBeGreaterThan(0);
    expect(r.batteries).toBeLessThanOrEqual(batteryPlantMax(p, g.speed) + 1e-9);
  });

  it("las celdas de energía se descargan en baterías", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.goods.bateria = 0;
    const cells = p.depot.celda;
    const r = dischargeCells(g, "p1", 50);
    if (!r.ok) throw new Error(r.reason);
    expect(r.value).toBe(50);
    expect(p.depot.celda).toBe(cells - 50);
    expect(p.goods.bateria ?? 0).toBeGreaterThan(0);
  });
});

describe("guardado v10 → v11", () => {
  it("el depósito pasa a tres líneas y las naves atracadas quedan cargadas", () => {
    const g = ready();
    g.planets[0]!.ships.fragata_escolta = 3;
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 10;
    const p0 = raw.planets[0];
    p0.ammoStock = 700;
    delete p0.depot;
    delete p0.aboard;
    delete p0.battery;
    const back = deserialize(JSON.stringify(raw));
    expect(back.schemaVersion).toBe(SCHEMA_VERSION);
    const p = back.planets[0]!;
    expect(p.depot.proyectil).toBe(700);
    expect(p.depot.misil).toBe(depotCapacity(p, "misil"));
    expect(p.aboard).toEqual(dockedSupplyCapacity(p));
    expect(p.goods.bateria ?? 0).toBe(0);
  });
});

describe("naves nuevas: capitales, mineras, transportes y logística", () => {
  it("cada nave tiene clase S, M, L o XL y hay de todas en combate, minería, transporte y logística", () => {
    const cls = (id: string) => hullClassOf(SHIP_CLASSES[id]!);
    expect(["dreadnought", "portanaves", "titan"].map(cls)).toEqual(["XL", "XL", "XL"]);
    expect(["nave_minera", "barcaza_minera", "minero_pesado", "nodriza_minera"].map(cls)).toEqual(["S", "M", "L", "XL"]);
    expect(["carguero_ligero", "carguero_mediano", "carguero_pesado", "carguero_colosal"].map(cls)).toEqual(["S", "M", "L", "XL"]);
    expect(["nave_suministro", "nave_suministro_media", "nodriza_logistica"].map(cls)).toEqual(["S", "M", "L"]);
    for (const id of ["dreadnought", "titan", "minero_pesado", "nave_suministro", "cisterna", "carguero_colosal"]) expect(PRODUCTION_BY_ID[id]).toBeDefined();
  });

  it("un dreadnought no pierde contra dos acorazados y suele ganar; un titán aguanta a cinco", () => {
    let wins = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const r = resolveBattle(battle({ dreadnought: 1 }, { acorazado: 2 }, seed));
      expect(r.winner).not.toBe("defensor");
      if (r.winner === "atacante") wins++;
      expect(resolveBattle(battle({ titan: 1 }, { acorazado: 5 }, seed)).winner).not.toBe("defensor");
    }
    expect(wins).toBeGreaterThanOrEqual(3);
  });

  it("las naves de munición suben la munición de la flota y las cisternas su hélix; las mixtas, ambas", () => {
    const base = { fragata: 10 };
    const ammo = { fragata: 10, nave_suministro_media: 1 };
    expect(fleetSupplyCapacity(ammo).proyectil).toBe(fleetSupplyCapacity(base).proyectil + 10000);
    expect(fuelTank(ammo)).toBeLessThan(fuelTank(base) + 8000); // solo su propio tanque
    const tank = { fragata: 10, cisterna_ligera: 1 };
    expect(fuelTank(tank)).toBeGreaterThan(fuelTank(base) + 7000);
    expect(fleetSupplyCapacity(tank).proyectil).toBe(fleetSupplyCapacity(base).proyectil);
    const mixed = { fragata: 10, nodriza_flota: 1 };
    expect(fleetSupplyCapacity(mixed).proyectil).toBeGreaterThan(fleetSupplyCapacity(base).proyectil);
    expect(fuelTank(mixed)).toBeGreaterThan(fuelTank(base));
  });

  it("hay logística de munición y de hélix en S, M y L, y mixta en L y XL; ninguna lleva víveres ni mena", () => {
    const cls = (id: string) => hullClassOf(SHIP_CLASSES[id]!);
    const kind = (id: string) => {
      const l = SHIP_CLASSES[id]!.logistics!;
      return `${l.ammo ? "m" : ""}${l.fuel ? "h" : ""}`;
    };
    const ids = ["nave_suministro", "cisterna_ligera", "nave_suministro_media", "cisterna", "nave_arsenal", "cisterna_pesada", "nodriza_logistica", "nodriza_flota"];
    expect(ids.map((id) => `${cls(id)}${kind(id)}`)).toEqual(["Sm", "Sh", "Mm", "Mh", "Lm", "Lh", "Lmh", "XLmh"]);
    for (const id of ids) {
      expect(SHIP_CLASSES[id]!.cargo ?? 0).toBe(0);
      expect(PRODUCTION_BY_ID[id]).toBeDefined();
      expect(PRODUCTION_BY_ID[id]!.role).not.toMatch(/helio|víveres/i);
    }
  });

  it("cada variante lleva su propio armamento y no hay ningún arma llamada antiaérea", () => {
    const sig = (id: string) => SHIP_CLASSES[id]!.weapons.map((w) => `${w.name}×${w.shots}`).join(",");
    for (const [id, c] of Object.entries(SHIP_CLASSES)) {
      if (c.variantOf) expect(sig(id), id).not.toBe(sig(c.variantOf));
      for (const w of c.weapons) expect(w.name.toLowerCase()).not.toContain("antiaérea");
    }
    // El Lebrel caza cazas: más armas S que el destructor base.
    const s = (id: string) => SHIP_CLASSES[id]!.weapons.filter((w) => sizeOf(w) === "S").reduce((a, w) => a + w.shots, 0);
    expect(s("destructor_lebrel")).toBeGreaterThan(s("destructor") * 1.5);
    expect(unitProfile("destructor_lebrel").vs.caza).toBe(1);
  });

  it("el mercante armado cuenta como apoyo, no como puesto de combate", () => {
    const g = ready();
    const p = g.planets[0]!;
    expect(fleetPositions(p, { mercante_armado: 2 })).toMatchObject({ military: 0, support: 2 });
  });

  it("la draga de gas saca sobre todo helio-3", () => {
    const mix = { ferrita: 0.5, silicio: 0.4, helio3: 0.1 };
    const m = focusMix(mix, { draga_gas: 2 });
    expect(m.helio3).toBeGreaterThan(0.7);
    expect(m.ferrita + m.silicio + m.helio3).toBeCloseTo(1, 6);
  });

});
