import { describe, expect, it } from "vitest";
import {
  GOODS_STORE, SCHEMA_VERSION, VAULT, advance, createGame, depotCapacity, depotFree, deserialize, goodsCapacity, planMission,
  portTrade, productionRates, rearmFleet, serialize, setAmmoReserve, setLinePct, setVaultShares, storageCapacity, storeCapacity,
  storeFull, storeUsed, usedFields, canBuild, energyBalance, SUPPLY_DEPOT, AMMO_RECIPES, AMMO_TYPES, AMMO_LOT, supplyOf, unitGoods, enqueueProduction, cellChargeRate, cellChargerMax, setCellPct, batteryChargeRate, vaultCapacity, vaultCatCapacity, vaultProtected, type GameState,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

function game(seed = 5): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  g.nests = [];
  const p = g.planets[0]!;
  Object.assign(p.buildings, { central_termica: 30, fabrica_robots: 4, almacen_ferrita: 10, almacen_silicio: 10, tanque_helio3: 8 });
  p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e5 };
  return g;
}
const ctxOf = (g: GameState) => ({ speed: g.speed, research: g.research, state: g });

describe("Fase 4: topes por categoría", () => {
  it("cada categoría tiene un tope para todos sus bienes juntos, que crece con su almacén", () => {
    const g = game();
    const p = g.planets[0]!;
    expect(storeCapacity(p, "menas")).toBe(GOODS_STORE.menas.base);
    expect(storeCapacity(p, "intermedios")).toBe(GOODS_STORE.intermedios.base);
    expect(storeCapacity(p, "refinados")).toBe(GOODS_STORE.refinados.base);
    p.buildings.almacen_menas = 5;
    expect(storeCapacity(p, "menas")).toBe(Math.floor(storageCapacity(5) * GOODS_STORE.menas.share));
    // El tope es de la categoría: cobre y titanita comparten el mismo.
    expect(goodsCapacity(p, "cobre")).toBe(goodsCapacity(p, "titanita"));
    p.goods = { cobre: 1000, titanita: 500, iridio: 250 };
    expect(storeUsed(p, "menas")).toBe(1750);
    // El combustible sigue en el Almacén de hélix; las baterías y la munición, en su sitio.
    expect(storeCapacity(p, "combustible")).toBe(storageCapacity(p.buildings.deposito_helix));
    expect(goodsCapacity(p, "bateria")).toBe(Infinity);
    expect(goodsCapacity(p, "municion")).toBe(Infinity);
  });

  it("el extractor de raros se para al llenarse el Almacén de menas, aunque lo llene otra mena", () => {
    const g = game();
    g.research.mineria_profunda = 4;
    const p = g.planets[0]!;
    p.bodyType = "volcanico";
    p.buildings.extractor_raros = 6;
    const cap = storeCapacity(p, "menas");
    p.goods = { cobre: cap - 100 };
    expect(productionRates(p, ctxOf(g)).industry!.rare.iridio!).toBeGreaterThan(0);
    advance(g, T0 + 50 * HOUR);
    expect(storeUsed(p, "menas")).toBeCloseTo(cap, 3);
    expect((p.goods.iridio ?? 0) + (p.goods.cristal_plasma ?? 0)).toBeCloseTo(100, 3);
    expect(productionRates(p, ctxOf(g)).industry!.rare.iridio ?? 0).toBeCloseTo(0, 9);
    expect(storeFull(p, "xenon")).toBe(true);
  });

  it("con los intermedios llenos se frenan todas las líneas que los fabrican, no solo la del bien que llenó", () => {
    const g = game();
    g.research.refinado = 2;
    const p = g.planets[0]!;
    p.buildings.fundicion = 8;
    const cap = storeCapacity(p, "intermedios");
    p.goods = { aleacion_bruta: cap, titanita: 5000 };
    setLinePct(g, p.id, "f_lingote_titanio", 100, T0);
    const f = productionRates(p, ctxOf(g)).industry!;
    expect(f.lines.f_lingote_titanio ?? 0).toBeCloseTo(0, 9);
    // Al encender la Laminadora, que gasta aleación bruta, vuelve a fundir lo que se gasta.
    p.buildings.laminadora = 8;
    setLinePct(g, p.id, "l_aleaciones", 100, T0);
    const f2 = productionRates(p, ctxOf(g)).industry!;
    expect(f2.lines.f_lingote_titanio!).toBeGreaterThan(0);
    advance(g, T0 + 3 * HOUR);
    expect(storeUsed(p, "intermedios")).toBeLessThanOrEqual(cap + 1e-6);
  });

  it("avanzar de golpe o a pasos da lo mismo aunque se llene una categoría", () => {
    const make = () => {
      const g = game(9);
      g.research.refinado = 2;
      const p = g.planets[0]!;
      Object.assign(p.buildings, { fundicion: 7, laminadora: 4 });
      p.goods = { titanita: 9000, cobre: 4000 };
      setLinePct(g, p.id, "f_lingote_titanio", 100, T0);
      setLinePct(g, p.id, "f_lingote_cobre", 100, T0);
      setLinePct(g, p.id, "f_aleacion_bruta", 100, T0);
      setLinePct(g, p.id, "l_aleaciones", 40, T0);
      return g;
    };
    const a = make();
    advance(a, T0 + 30 * HOUR);
    const b = make();
    for (let i = 1; i <= 300; i++) advance(b, T0 + i * (30 * HOUR / 300));
    const pa = a.planets[0]!;
    const pb = b.planets[0]!;
    expect(storeUsed(pa, "intermedios")).toBeCloseTo(storeCapacity(pa, "intermedios"), 3);
    for (const k of ["lingote_titanio", "lingote_cobre", "aleacion_bruta", "aleaciones", "titanita", "cobre"] as const)
      expect(pb.goods[k] ?? 0).toBeCloseTo(pa.goods[k] ?? 0, 2);
  });

  it("con el Almacén de menas lleno no salen mineros a un cúmulo", () => {
    const g = game(1);
    const p = g.planets[0]!;
    Object.assign(p.buildings, { hangar: 5, astillero_pequeno: 5 });
    Object.assign(g.research, { mineria_espacial: 4, mineria_profunda: 3, propulsion_combustion: 4 });
    p.ships = { barcaza_minera: 2 };
    p.goods = { helix: 1e5 };
    const target = { type: "cumulo" as const, coords: { ...p.coords }, slot: 0 };
    const before = planMission(g, "p1", "mineria", target, { barcaza_minera: 2 });
    expect(before.ok ? "" : before.reason).not.toMatch(/Almacén de menas/);
    p.goods.cobre = storeCapacity(p, "menas");
    const full = planMission(g, "p1", "mineria", target, { barcaza_minera: 2 });
    expect(full.ok).toBe(false);
    if (!full.ok) expect(full.reason).toMatch(/Almacén de menas/);
  });

  it("los tres almacenes de bienes comparten una casilla", () => {
    const g = game();
    const p = g.planets[0]!;
    const base = usedFields(p);
    p.buildings.almacen_menas = 1;
    expect(usedFields(p)).toBe(base + 1);
    p.buildings.almacen_intermedios = 1;
    p.buildings.almacen_refinados = 1;
    expect(usedFields(p)).toBe(base + 1);
    // Aunque no quede ninguna casilla, se puede levantar otro almacén del complejo.
    p.fields = usedFields(p);
    p.buildings.almacen_refinados = 0;
    const r = canBuild(p, "almacen_refinados", g.research);
    if (!r.ok) expect(r.reason).not.toMatch(/casillas/);
  });
});

describe("Fase 4: Bóveda subterránea", () => {
  it("reparte su capacidad por categoría (30/25/25/20 por defecto) y se puede cambiar", () => {
    const g = game();
    const p = g.planets[0]!;
    expect(vaultCapacity(p)).toBe(0);
    p.buildings.boveda = 3;
    const cap = vaultCapacity(p);
    expect(cap).toBe(Math.floor(VAULT.factor * 3 * 1.1 ** 3));
    const c = vaultCatCapacity(p);
    expect(c.refinados).toBe(Math.floor(cap * 0.3));
    expect(c.energia).toBe(Math.floor(cap * 0.2));
    expect(setVaultShares(g, p.id, { refinados: 50, intermedios: 0, menas: 0, energia: 40 }, T0).ok).toBe(false);
    expect(setVaultShares(g, p.id, { refinados: 60, intermedios: 0, menas: 0, energia: 40 }, T0).ok).toBe(true);
    expect(vaultCatCapacity(p).refinados).toBe(Math.floor(cap * 0.6));
    expect(vaultCatCapacity(p).menas).toBe(0);
  });

  it("protege en proporción a lo guardado dentro de cada categoría", () => {
    const g = game();
    const p = g.planets[0]!;
    p.buildings.boveda = 3;
    const room = vaultCatCapacity(p).refinados;
    p.goods = { aleaciones: room, componentes: room };
    const safe = vaultProtected(p);
    expect((safe.aleaciones ?? 0) + (safe.componentes ?? 0)).toBeLessThanOrEqual(room);
    expect(safe.aleaciones).toBe(Math.floor(room / 2));
    p.goods = { aleaciones: 10 };
    expect(vaultProtected(p).aleaciones).toBe(10);
  });

  it("un saqueo no se lleva lo que está en la Bóveda, y el informe lo dice", () => {
    const g = game();
    g.nests = createGame({ seed: 5, nowMs: T0, speed: 1 }).nests.slice(0, 1);
    const p = g.planets[0]!;
    Object.assign(p.buildings, { centro_defensa: 1, boveda: 4 });
    setVaultShares(g, p.id, { refinados: 0, intermedios: 0, menas: 0, energia: 100 }, T0);
    advance(g, g.nests[0]!.nextRaidAt + 1);
    g.raids[0]!.objective = "saqueo";
    p.resources = { ferrita: 0, silicio: 0, helio3: 0 };
    const safe = vaultCatCapacity(p).energia;
    p.goods = { helix: safe };
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    expect(r.outcome).toBe("derrota");
    expect(r.stolen?.helix ?? 0).toBe(0);
    expect(p.goods.helix).toBe(safe);
    expect(r.siege?.vaulted?.helix).toBe(safe);
  });

  it("sin Bóveda, el saqueo también se lleva intermedios y menas", () => {
    const g = game();
    g.nests = createGame({ seed: 5, nowMs: T0, speed: 1 }).nests.slice(0, 1);
    const p = g.planets[0]!;
    advance(g, g.nests[0]!.nextRaidAt + 1);
    g.raids[0]!.objective = "saqueo";
    p.resources = { ferrita: 0, silicio: 0, helio3: 0 };
    p.goods = { lingote_titanio: 3000, titanita: 3000 };
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    expect(r.outcome).toBe("derrota");
    expect((r.stolen?.lingote_titanio ?? 0) + (r.stolen?.titanita ?? 0)).toBeGreaterThan(0);
  });

  it("la reserva de munición defensiva no la tocan las flotas ni el mercado", () => {
    const g = game();
    const p = g.planets[0]!;
    Object.assign(p.buildings, { fabrica_municion: 3, boveda: 1, puerto_comercial: 1 });
    g.research.comercio = 1;
    const cap = depotCapacity(p, "proyectil");
    p.depot.proyectil = cap;
    expect(setAmmoReserve(g, p.id, 30, T0).ok).toBe(true);
    expect(setAmmoReserve(g, p.id, 80, T0).ok).toBe(false);
    const reserve = Math.floor((cap * 30) / 100);
    expect(depotFree(p, "proyectil")).toBe(cap - reserve);
    const sold = portTrade(g, p.id, "municion", "venta", cap * 2, T0);
    expect(sold.ok).toBe(true);
    if (sold.ok) expect(sold.value.units).toBe(cap - reserve);
    expect(p.depot.proyectil).toBeGreaterThanOrEqual(reserve);
    // Sin Bóveda no hay reserva.
    p.buildings.boveda = 0;
    expect(depotFree(p, "proyectil")).toBe(Math.floor(p.depot.proyectil));
    p.buildings.boveda = 1;
    p.ships = { fragata: 50 };
    p.aboard = { proyectil: 0, misil: 0, celda: 0 };
    rearmFleet(g, p.id, 100);
    expect(p.depot.proyectil).toBeGreaterThanOrEqual(reserve);
  });
});

describe("Fase 4: guardado v22", () => {

  it("migra una partida v21: los tres almacenes heredan el nivel del Almacén de bienes y no se pierde nada", () => {
    const g = game();
    const p = g.planets[0]!;
    p.buildings.deposito_helix = 4;
    p.buildings.fabrica_municion = 2;
    p.goods = { cobre: 9000, titanita: 8000, aleaciones: 30000, helix: 777 };
    const fieldsBefore = usedFields(p) + 1; // el Almacén de bienes ocupaba una casilla
    const raw = JSON.parse(serialize(g)) as Record<string, unknown> & { planets: Record<string, unknown>[] };
    const b = raw.planets[0]!.buildings as Record<string, number>;
    delete b.almacen_menas;
    delete b.almacen_intermedios;
    delete b.almacen_refinados;
    delete b.boveda;
    delete b.cargador_celdas;
    b.almacen_bienes = 5;
    raw.planets[0]!.queue = [{ building: "almacen_bienes", targetLevel: 6, paid: { ferrita: 10, silicio: 10, helio3: 0 }, startedAt: T0, finishAt: T0 + HOUR }];
    raw.planets[0]!.buildingDamage = { almacen_bienes: 0.5 };
    raw.schemaVersion = 21;
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    const q = m.planets[0]!;
    expect((q.buildings as Record<string, number>).almacen_bienes).toBeUndefined();
    for (const id of ["almacen_menas", "almacen_intermedios", "almacen_refinados"] as const) expect(q.buildings[id]).toBe(5);
    expect(q.buildings.deposito_helix).toBe(4);
    expect(q.buildings.boveda).toBe(0);
    expect(q.buildings.cargador_celdas).toBe(q.buildings.fabrica_municion);
    expect(q.queue[0]!.building).toBe("almacen_refinados");
    expect(q.buildingDamage?.almacen_menas).toBe(0.5);
    expect(q.goods).toEqual({ cobre: 9000, titanita: 8000, aleaciones: 30000, helix: 777 });
    // La Fase 5b pone el Alto Mando a la era de lo construido (almacenes de bienes: era 4), y ocupa su casilla.
    expect(q.buildings.alto_mando).toBe(4);
    expect(usedFields(q)).toBe(fieldsBefore + 1);
    // Se conserva aunque supere el tope nuevo; solo deja de crecer.
    advance(m, T0 + 10 * HOUR);
    expect(q.goods.aleaciones).toBe(30000);
  });
});

describe("Cargador de celdas: celdas y baterías separadas", () => {
  const energyGame = () => {
    const g = game(3);
    const p = g.planets[0]!;
    Object.assign(p.buildings, { central_termica: 22, fabrica_municion: 3, cargador_celdas: 3, planta_baterias: 4, banco_baterias: 4, centro_defensa: 1 });
    g.research.ingenieria_energetica = 2;
    p.depot = { proyectil: depotCapacity(p, "proyectil"), misil: depotCapacity(p, "misil"), celda: 0 };
    p.goods = {};
    return g;
  };

  it("el Cargador gasta energía de la red mientras carga, no baterías; las baterías se llevan lo que sobra", () => {
    const g = energyGame();
    const p = g.planets[0]!;
    const on = energyBalance(p, g.research);
    expect(cellChargeRate(p, on, g.speed)).toBeCloseTo(cellChargerMax(p, g.speed), 6);
    expect(batteryChargeRate(p, on, g.speed)).toBeGreaterThan(0);
    p.depot.celda = depotCapacity(p, "celda");
    const off = energyBalance(p, g.research);
    // Con el depósito lleno deja de consumir: sube lo que sobra para las baterías.
    expect(off.consumed).toBeLessThan(on.consumed);
    expect(cellChargeRate(p, off, g.speed)).toBe(0);
    p.depot.celda = 0;
    advance(g, T0 + 2 * HOUR);
    expect(p.depot.celda).toBeGreaterThan(0);
    expect(p.goods.bateria ?? 0).toBeGreaterThan(0);
  });

  it("sin Cargador solo carga la armería (unas pocas), y el ritmo del Cargador baja el consumo", () => {
    const g = energyGame();
    const p = g.planets[0]!;
    const full = energyBalance(p, g.research).consumed;
    setCellPct(g, p.id, 50, T0);
    expect(energyBalance(p, g.research).consumed).toBeLessThan(full);
    p.buildings.cargador_celdas = 0;
    setCellPct(g, p.id, 100, T0);
    advance(g, T0 + 2 * HOUR);
    expect(p.depot.celda).toBeGreaterThan(0);
    expect(p.depot.celda).toBeLessThanOrEqual(2 * SUPPLY_DEPOT.celda.refillArmory + 1e-6);
  });

  it("la carga de celdas solo usa la energía que sobra: nunca frena las minas ni gasta baterías", () => {
    const g = energyGame();
    const p = g.planets[0]!;
    p.buildings.central_termica = 9;
    p.goods.bateria = 10;
    const e = energyBalance(p, g.research);
    expect(e.consumed).toBeLessThanOrEqual(e.produced + 1e-9);
    expect(e.ratio).toBe(1);
    expect(e.fromBattery).toBeUndefined();
    p.buildings.central_termica = 1;
    const low = energyBalance(p, g.research);
    expect(low.cells ?? 0).toBe(0);
  });

  it("de golpe o a pasos da lo mismo con el Cargador llenando el depósito", () => {
    const a = energyGame();
    advance(a, T0 + 40 * HOUR);
    const b = energyGame();
    for (let i = 1; i <= 400; i++) advance(b, T0 + i * (40 * HOUR / 400));
    expect(a.planets[0]!.depot.celda).toBeCloseTo(depotCapacity(a.planets[0]!, "celda"), 3);
    expect(b.planets[0]!.depot.celda).toBeCloseTo(a.planets[0]!.depot.celda, 2);
    expect(b.planets[0]!.goods.bateria ?? 0).toBeCloseTo(a.planets[0]!.goods.bateria ?? 0, 2);
  });
});

describe("Munición especial a partir de la básica", () => {
  it("cada lote especial transforma 50 cargas básicas de su línea y su coste total no cambia", () => {
    for (const r of AMMO_RECIPES) {
      expect(r.base).toBeDefined();
      const t = AMMO_TYPES[r.type]!;
      // La línea es la de la familia del arma que la dispara (láser, plasma e iónico: celdas; misiles y torpedos: misiles).
      if (t.families?.length) for (const f of t.families) expect(supplyOf(f)).toBe(r.base);
      const goods = unitGoods(r.lotId);
      const good = { proyectil: "municion", misil: "misiles", celda: "celda_energia" }[r.base!] as "municion";
      expect(goods[good]).toBe(AMMO_LOT);
      for (const k of ["ferrita", "silicio", "helio3"] as const) expect(r.cost[k]).toBeGreaterThanOrEqual(0);
    }
  });

  it("sin celdas en el depósito no se fabrica un lote láser; con ellas, sí, y se gastan", () => {
    const g = game();
    const p = g.planets[0]!;
    Object.assign(p.buildings, { centro_defensa: 1, fabrica_municion: 3 });
    Object.assign(g.research, { laseres: 2, quimica_municion: 1 });
    p.goods = { circuito_basico: 100 };
    p.depot = { proyectil: 0, misil: 0, celda: 0 };
    p.ammoAuto = false;
    expect(enqueueProduction(g, "p1", "lote_multiespectral", 1, T0).ok).toBe(false);
    p.depot.celda = 120;
    expect(enqueueProduction(g, "p1", "lote_multiespectral", 1, T0).ok).toBe(true);
    expect(p.depot.celda).toBe(120 - AMMO_LOT);
    advance(g, T0 + 24 * HOUR);
    expect(p.ammo.multiespectral).toBe(AMMO_LOT);
  });
});
