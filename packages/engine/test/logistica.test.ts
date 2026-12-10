import { describe, expect, it } from "vitest";
import {
  HELIX, ITEM_VOLUME, SHIP_CLASSES, SHIP_IDS, carriesCargo, isFreighter, missionAllows, SCHEMA_VERSION, advance, createGame, deserialize, fuelTank, holdsOf, planMission, productionRates, serialize, setHelixPct,
  type GameState,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

function game(): GameState {
  const g = createGame({ seed: 9, nowMs: T0, speed: 1 });
  g.nests = [];
  const p = g.planets[0]!;
  p.buildings.extractor_helio3 = 8;
  p.buildings.central_termica = 14;
  p.buildings.astillero_pequeno = 2;
  p.buildings.hangar = 3;
  p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e6 };
  return g;
}

describe("hélix: el combustible refinado del helio-3", () => {
  it("la Planta de hélix refina el helio-3 recién extraído y se puede frenar", () => {
    const g = game();
    const p = g.planets[0]!;
    const ctx = { speed: g.speed, research: g.research };
    const raw = productionRates(p, ctx);
    expect(raw.helix).toBe(0);
    p.buildings.planta_helix = 8;
    const r = productionRates(p, ctx);
    expect(r.helix).toBeGreaterThan(0);
    expect(raw.perHour.helio3 - r.perHour.helio3).toBeCloseTo(r.helix * HELIX.ratio, 3);
    const h0 = p.goods.helix ?? 0;
    advance(g, T0 + 10 * HOUR);
    expect((p.goods.helix ?? 0) - h0).toBeCloseTo(r.helix * 10, 0);
    setHelixPct(g, p.id, 0, g.now);
    expect(productionRates(p, ctx).helix).toBe(0);
    expect(productionRates(p, ctx).perHour.helio3).toBeCloseTo(raw.perHour.helio3, 6);
  });

  it("las naves queman hélix, no helio-3", () => {
    const g = game();
    const p = g.planets[0]!;
    p.ships.fragata = 2;
    p.goods = { helix: 0 };
    const target = { type: "nido" as const, nestId: createGame({ seed: 9, nowMs: T0, speed: 1 }).nests[0]!.id };
    g.nests = createGame({ seed: 9, nowMs: T0, speed: 1 }).nests;
    const none = planMission(g, "p1", "ataque", target, { fragata: 2 });
    expect(none.ok).toBe(false);
    p.goods = { helix: 50_000 };
    const ok = planMission(g, "p1", "ataque", target, { fragata: 2 });
    expect(ok.ok).toBe(true);
  });

  it("una partida v12 recibe la planta y pasa la mitad del helio-3 a hélix", () => {
    const g = createGame({ seed: 4, nowMs: T0, speed: 1 });
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 12;
    raw.planets[0].buildings.extractor_helio3 = 5;
    delete raw.planets[0].buildings.planta_helix;
    raw.planets[0].resources.helio3 = 10_000;
    raw.planets[0].goods = { combustible_salto: 40 };
    const back = deserialize(JSON.stringify(raw));
    expect(back.schemaVersion).toBe(SCHEMA_VERSION);
    const p = back.planets[0]!;
    expect(p.buildings.planta_helix).toBe(5);
    expect(p.goods.helix).toBe(40 + Math.floor(5000 / HELIX.ratio));
    expect(p.resources.helio3).toBeCloseTo(10_000 - Math.floor(5000 / HELIX.ratio) * HELIX.ratio, 6);
    expect((p.goods as Record<string, number>).combustible_salto).toBeUndefined();
  });
});

describe("bodegas por tipo", () => {
  const moon = (g: GameState) => ({ type: "orbita" as const, planetId: g.planets[1]!.id });
  const ready = () => {
    const g = game();
    const m = g.planets[1]!;
    m.buildings.dique_lunar = 1;
    g.planets[0]!.goods = { helix: 100_000, aleaciones: 5000 };
    return g;
  };

  it("los cargueros llevan mena y materiales, pero no hélix ni munición", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.carguero_ligero = 2;
    const ok = planMission(g, "p1", "transporte", moon(g), { carguero_ligero: 2 }, { cargo: { ferrita: 4000, silicio: 0, helio3: 2000 }, goods: { aleaciones: 3000 } });
    expect(ok.ok).toBe(true);
    const fuel = planMission(g, "p1", "transporte", moon(g), { carguero_ligero: 2 }, { goods: { helix: 100 } });
    expect(fuel.ok).toBe(false);
    const ammo = planMission(g, "p1", "transporte", moon(g), { carguero_ligero: 2 }, { goods: { misiles: 10 } });
    expect(ammo.ok).toBe(false);
  });

  it("las cisternas llevan solo hélix y las naves de munición solo munición, que abultan más", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.cisterna_ligera = 1;
    p.ships.nave_suministro = 1;
    const h = holdsOf({ cisterna_ligera: 1 });
    expect(h.general).toBe(0);
    expect(h.municion).toBe(0);
    expect(h.combustible).toBeGreaterThan(0);
    const m = holdsOf({ nave_suministro: 1 });
    expect(m.combustible).toBe(0);
    expect(m.municion).toBeGreaterThan(0);
    expect(planMission(g, "p1", "transporte", moon(g), { nave_suministro: 1 }, { goods: { helix: 100 } }).ok).toBe(false);
    const plan = planMission(g, "p1", "transporte", moon(g), { cisterna_ligera: 1 }, { goods: { helix: 500 } });
    if (!plan.ok) throw new Error(plan.reason);
    expect(planMission(g, "p1", "transporte", moon(g), { cisterna_ligera: 1 }, { cargo: { ferrita: 10, silicio: 0, helio3: 0 } }).ok).toBe(false);
    // Lo que cabe en los tanques de carga menos el hélix del viaje que no cabe en los tanques propios.
    const room = Math.floor(plan.value.free.combustible / ITEM_VOLUME.helix);
    expect(planMission(g, "p1", "transporte", moon(g), { cisterna_ligera: 1 }, { goods: { helix: room + 1 } }).ok).toBe(false);
  });

  it("las baterías viajan en la bodega de los transportes, no en la logística", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.carguero_ligero = 1;
    p.ships.cisterna_ligera = 1;
    p.goods.bateria = 100;
    expect(planMission(g, "p1", "transporte", moon(g), { carguero_ligero: 1 }, { goods: { bateria: 50 } }).ok).toBe(true);
    expect(planMission(g, "p1", "transporte", moon(g), { cisterna_ligera: 1 }, { goods: { bateria: 50 } }).ok).toBe(false);
  });

  it("los transportes grandes llevan mena y munición a la vez; el hélix, solo las cisternas", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.carguero_pesado = 1;
    p.ships.cisterna_ligera = 1;
    const h = holdsOf({ carguero_pesado: 1 });
    expect(h.general).toBeGreaterThan(0);
    expect(h.combustible).toBe(0);
    expect(h.municion).toBeGreaterThan(0);
    const all = planMission(g, "p1", "transporte", moon(g), { carguero_pesado: 1 }, {
      cargo: { ferrita: 10_000, silicio: 5000, helio3: 0 }, goods: { aleaciones: 2000, municion: 500 },
    });
    if (!all.ok) throw new Error(all.reason);
    expect(planMission(g, "p1", "transporte", moon(g), { carguero_pesado: 1 }, { goods: { helix: 1000 } }).ok).toBe(false);
    expect(planMission(g, "p1", "transporte", moon(g), { carguero_pesado: 1, cisterna_ligera: 1 }, { goods: { helix: 1000 } }).ok).toBe(true);
  });

  it("las naves de guerra no llevan carga: solo un pañol para la munición que recogen", () => {
    const h = holdsOf({ crucero: 1 });
    expect(h.general).toBe(0);
    expect(h.combustible).toBe(0);
    expect(h.municion).toBeGreaterThan(0);
  });
});

describe("naves elegibles por misión", () => {
  it("todos los cargueros, de cualquier clase, pueden ir a minar, atacar y reciclar", () => {
    for (const id of ["carguero_ligero", "carguero_mediano", "carguero_pesado", "carguero_colosal", "granelero", "transporte_rapido", "transporte_blindado"]) {
      expect(isFreighter(id), id).toBe(true);
      expect(missionAllows("mineria", id), id).toBe(true);
      expect(missionAllows("ataque", id), id).toBe(true);
      expect(missionAllows("reciclaje", id), id).toBe(true);
      expect(missionAllows("transporte", id), id).toBe(true);
    }
    expect(missionAllows("mineria", "mercante_armado")).toBe(true);
    for (const id of ["reciclador", "sonda", "colonizadora", "nave_minera", "cisterna"]) expect(isFreighter(id), id).toBe(false);
  });

  it("los cargueros y la logística pueden acompañar cualquier misión", () => {
    const kinds = ["ataque", "espionaje", "reciclaje", "exploracion", "colonizacion", "puesto", "terraformacion", "mineria", "transporte", "despliegue", "comercio"] as const;
    for (const id of ["carguero_ligero", "carguero_mediano", "carguero_colosal", "granelero", "mercante_armado", "nave_suministro", "cisterna", "nodriza_flota"]) {
      for (const k of kinds) expect(missionAllows(k, id), `${id} en ${k}`).toBe(true);
    }
  });

  it("los cargueros que van con la colonizadora dejan su carga en la nueva colonia", () => {
    expect(carriesCargo("colonizacion")).toBe(true);
    expect(carriesCargo("puesto")).toBe(true);
    expect(carriesCargo("espionaje")).toBe(false);
  });

  it("cada nave que se puede tener sirve al menos para una misión además de desplegarse", () => {
    const kinds = ["ataque", "espionaje", "reciclaje", "exploracion", "colonizacion", "puesto", "terraformacion", "mineria", "transporte", "comercio"] as const;
    for (const id of SHIP_IDS) {
      if (SHIP_CLASSES[id]!.immobile) continue;
      expect(kinds.some((k) => missionAllows(k, id)), id).toBe(true);
    }
  });
});

describe("hélix: tanques y consumo", () => {
  it("ir a 20 sistemas y pelear usa más o menos la mitad del tanque; a 100 sistemas o a otra galaxia hacen falta cisternas", async () => {
    const { fuelCost, fuelTank, combatFuelReserve } = await import("../src/index");
    const fleet = { crucero: 10, destructor: 10, fragata: 10 };
    const tank = fuelTank(fleet, [], false);
    const trip = (d: number) => fuelCost(fleet, d) + combatFuelReserve(fleet);
    expect(trip(2700 + 95 * 20) / tank).toBeGreaterThan(0.4);
    expect(trip(2700 + 95 * 20) / tank).toBeLessThan(0.7);
    expect(trip(2700 + 95 * 100)).toBeGreaterThan(tank);
    expect(trip(20_000)).toBeGreaterThan(1.5 * tank);
    // Tres cisternas ligeras cubren los 100 sistemas.
    expect(trip(2700 + 95 * 100)).toBeLessThan(fuelTank({ ...fleet, cisterna_ligera: 3 }));
  });
});

describe("hélix en combate", () => {
  it("las naves grandes gastan en pelear menos que en el viaje; los cazas, más", async () => {
    const { fuelCost, combatFuelReserve } = await import("../src/index");
    const d = 2700 + 95 * 20;
    for (const id of ["crucero", "crucero_pesado", "acorazado"]) expect(combatFuelReserve({ [id]: 1 })).toBeLessThan(fuelCost({ [id]: 1 }, d));
    expect(combatFuelReserve({ caza_ligero: 10 })).toBeGreaterThan(fuelCost({ caza_ligero: 10 }, d));
  });

  it("los cazas que caben en los hangares viajan sin gastar hélix", async () => {
    const { fuelCost, hangarOf } = await import("../src/index");
    const d = 2700 + 95 * 20;
    expect(hangarOf("portanaves")).toBeGreaterThan(hangarOf("crucero"));
    expect(hangarOf("fragata")).toBe(0);
    const solo = fuelCost({ acorazado: 1 }, d);
    expect(fuelCost({ acorazado: 1, caza_ligero: hangarOf("acorazado") }, d)).toBe(solo);
    expect(fuelCost({ acorazado: 1, caza_ligero: hangarOf("acorazado") + 5 }, d)).toBeGreaterThan(solo);
    expect(fuelCost({ fragata: 1, caza_ligero: 4 }, d)).toBeGreaterThan(fuelCost({ fragata: 1 }, d));
  });
});
