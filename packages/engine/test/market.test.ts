import { describe, expect, it } from "vitest";
import {
  ITEMS, REF_PRICE, SCHEMA_VERSION, TRADE, abandonContract, acceptContract, advance, buildingLock, cancelOrder, contractBoard, createGame,
  SHIP_CLASSES, createRoute, creditRates, deserialize, emptyBuildings, emptyMilitary, localStation, merchantTrade, placeOrder, portTrade, quote, reprocess,
  sendMission, serialize, setLinePct, setRecipe, stations, systemAt, stopRoute, taxRate, unpaid, type GameState, type ItemId, type Planet,
  MUNITION_LINE, type GoodId,
  MATERIALS_GRANT,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

/** Partida a x1 con comercio investigado y un puerto en el planeta natal. */
function trader(seed = 7): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  g.research.comercio = 3;
  g.research.refinado = 3;
  g.research.electronica = 3;
  g.research.quimica = 4;
  const p = g.planets[0]!;
  p.buildings.puerto_comercial = 1;
  p.buildings.central_termica = 20;
  p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e6 };
  p.goods = { ...p.goods, helix: 1e6 };
  return g;
}

/** Añade un asentamiento propio de prueba en otro sistema. */
function settle(g: GameState, kind: Planet["kind"], bodyType: string, system: number): Planet {
  const home = g.planets[0]!;
  const p: Planet = {
    ...home, ...emptyMilitary(), id: `x${g.nextId++}`, name: `Prueba ${bodyType}`, kind, bodyType, body: "p5",
    coords: { galaxy: home.coords.galaxy, system, position: 5 }, buildings: emptyBuildings(), queue: [], deposit: kind === "puesto" ? 1e9 : null,
    resources: { ferrita: 0, silicio: 0, helio3: 0 }, fields: 40, maxFields: 40,
  };
  g.planets.push(p);
  return p;
}

describe("bienes: extractor de raros y refinería", () => {
  it("un planeta templado no tiene raros; uno volcánico saca iridio", () => {
    const g = trader();
    g.research.mineria_profunda = 4;
    expect(buildingLock(g.planets[0]!, "extractor_raros", g.research)).toMatch(/no tiene recursos raros/);
    const v = settle(g, "planeta", "volcanico", 30);
    v.buildings.central_termica = 15;
    v.buildings.extractor_raros = 3;
    expect(buildingLock(v, "extractor_raros", g.research)).toBeNull();
    advance(g, T0 + 10 * HOUR);
    expect(v.goods.iridio!).toBeGreaterThan(30);
    expect(v.goods.cristal_plasma!).toBeGreaterThan(0);
    expect(v.goods.xenon).toBeUndefined();
  });

  it("la Fundición y la Laminadora convierten ferrita y silicio en aleaciones y paran si falta materia prima", () => {
    const g = trader();
    const p = g.planets[0]!;
    p.buildings.fundicion = 2;
    p.buildings.laminadora = 2;
    expect(setLinePct(g, "p1", "f_aleacion_bruta", 100, T0).ok).toBe(true);
    expect(setLinePct(g, "p1", "l_aleaciones", 100, T0).ok).toBe(true);
    p.resources = { ferrita: 400, silicio: 1e5, helio3: 0 };
    p.buildings.mina_ferrita = 0;
    advance(g, T0 + 24 * HOUR);
    // 400 de ferrita (más la pasiva del planeta) dan como mucho ~ (400 + 24·30) / 4 aleaciones, menos las mermas.
    expect(p.goods.aleaciones!).toBeGreaterThan(100);
    expect(p.goods.aleaciones!).toBeLessThanOrEqual((400 + 24 * 30 * 1.0) / 4 + 1);
    expect(p.resources.ferrita).toBeLessThan(5);
  });

  it("cada línea pide su tecnología y la Refinería ya solo hace hélix", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    p.buildings.refineria = 1;
    p.buildings.fabrica_componentes = 1;
    p.buildings.laminadora = 1;
    g.research.refinado = 1;
    expect(setLinePct(g, "p1", "c_componentes_basico", 100, T0).ok).toBe(false);
    expect(setLinePct(g, "p1", "l_aleaciones", 100, T0).ok).toBe(true);
    expect(setRecipe(g, "p1", "helix", T0).ok).toBe(true);
  });
});

describe("mercados", () => {
  it("hay un mercado por región y un centro de Vanguardia por galaxia", () => {
    const g = trader();
    expect(stations(g).length).toBe(9 * 6);
    expect(stations(g).filter((s) => s.vanguard).every((s) => s.security === "alta")).toBe(true);
    expect(localStation(g, g.planets[0]!).galaxy).toBe(g.planets[0]!.coords.galaxy);
  });

  it("los precios cambian entre regiones y con el tiempo, y son deterministas", () => {
    const g = trader();
    const ids = stations(g).filter((s) => s.galaxy === 1).map((s) => s.id);
    const prices = ids.map((id) => quote(g, id, "iridio").mid);
    expect(Math.max(...prices) / Math.min(...prices)).toBeGreaterThan(1.15);
    const later = quote(g, ids[0]!, "iridio", T0 + 40 * HOUR).mid;
    expect(later).not.toBeCloseTo(prices[0]!, 2);
    expect(quote(trader(), ids[0]!, "iridio").mid).toBe(prices[0]);
    for (const it of ITEMS) {
      const q = quote(g, ids[0]!, it);
      expect(q.buy).toBeGreaterThan(q.sell);
      expect(q.mid / REF_PRICE[it]).toBeGreaterThan(0.5);
      expect(q.mid / REF_PRICE[it]).toBeLessThan(2.2);
    }
  });

  it("vender en el puerto da créditos, baja el precio, y el efecto se desvanece", () => {
    const g = trader();
    const st = localStation(g, g.planets[0]!).id;
    const before = quote(g, st, "ferrita").sell;
    const c0 = g.credits;
    const r = portTrade(g, "p1", "ferrita", "venta", 100_000, T0);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.units).toBe(100_000);
    expect(g.credits - c0).toBeCloseTo(r.value.credits, 6);
    expect(r.value.price).toBeLessThan(before);
    expect(r.value.credits).toBeCloseTo(100_000 * r.value.price * (1 - taxRate(g, st, g.planets[0]!)), 3);
    const dip = quote(g, st, "ferrita").sell;
    expect(dip).toBeLessThan(before * 0.85);
    advance(g, T0 + 96 * HOUR);
    const healed = quote(g, st, "ferrita").sell / quote({ ...g, market: { ...g.market, impact: {} } }, st, "ferrita").sell;
    expect(healed).toBeGreaterThan(0.95);
  });

  it("sin puerto no se comercia; comprar gasta créditos y trae la mercancía", () => {
    const g = trader();
    g.planets[0]!.buildings.puerto_comercial = 0;
    expect(portTrade(g, "p1", "iridio", "compra", 10, T0).ok).toBe(false);
    g.planets[0]!.buildings.puerto_comercial = 1;
    g.credits = 1000;
    const r = portTrade(g, "p1", "iridio", "compra", 1000, T0);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.units).toBeLessThan(1000);
    expect(g.planets[0]!.goods.iridio).toBe(r.value.units);
    expect(g.credits).toBeGreaterThanOrEqual(0);
    expect(g.credits).toBeLessThan(quote(g, localStation(g, g.planets[0]!).id, "iridio").buy * 1.2);
  });

  it("una orden de venta se cruza cuando el mercado llega a su precio; retirarla devuelve lo que queda", () => {
    const g = trader();
    const p = g.planets[0]!;
    p.goods.aleaciones = 50_000;
    const st = localStation(g, p).id;
    const ask = quote(g, st, "aleaciones").sell * 0.98;
    const o = placeOrder(g, "p1", "aleaciones", "venta", 50_000, ask, T0);
    expect(o.ok).toBe(true);
    expect(p.goods.aleaciones).toBeUndefined();
    const c0 = g.credits;
    advance(g, T0 + 1 * HOUR);
    expect(g.credits).toBeGreaterThan(c0);
    const left = g.market.orders[0];
    if (left) {
      expect(left.filled).toBeGreaterThan(0);
      expect(cancelOrder(g, left.id, T0 + HOUR)).toBe(true);
      expect(p.goods.aleaciones).toBe(left.qty - left.filled);
    }
    // Una orden de compra muy barata no se cruza y aparta los créditos.
    const cheap = placeOrder(g, "p1", "iridio", "compra", 10, 1, T0 + HOUR);
    expect(cheap.ok).toBe(true);
    const c1 = g.credits;
    advance(g, T0 + 20 * HOUR);
    expect(g.market.orders.length).toBe(1);
    expect(cancelOrder(g, g.market.orders[0]!.id, T0 + 20 * HOUR)).toBe(true);
    expect(g.credits).toBeGreaterThan(c1);
  });
});

describe("convoyes, contratos y rutas", () => {
  /** Un convoy de cargueros pesados listo en el planeta natal. */
  const convoy = (g: GameState, n = 4) => {
    g.planets[0]!.ships = { carguero_pesado: n, cisterna_pesada: 1 };
  };

  it("se gana dinero comerciando entre regiones", () => {
    const g = trader(11);
    const p = g.planets[0]!;
    const local = localStation(g, p).id;
    // El bien y el mercado con más margen entre lo que cuesta aquí y lo que pagan allí.
    let best: { item: ItemId; st: string; k: number } | null = null;
    for (const s of stations(g).filter((x) => x.galaxy === p.coords.galaxy && x.id !== local)) {
      for (const it of ["aleaciones", "componentes", "iridio", "xenon"] as ItemId[]) {
        const k = (quote(g, s.id, it).sell * (1 - taxRate(g, s.id))) / (quote(g, local, it).buy * (1 + taxRate(g, local, p)));
        if (!best || k > best.k) best = { item: it, st: s.id, k };
      }
    }
    expect(best!.k).toBeGreaterThan(1.1);
    g.credits = 200_000;
    const c0 = g.credits;
    const bought = portTrade(g, "p1", best!.item, "compra", 1500, T0);
    expect(bought.ok).toBe(true);
    convoy(g);
    const m = sendMission(g, "p1", "comercio", { type: "estacion", stationId: best!.st }, { carguero_pesado: 4 }, T0, {
      goods: { [best!.item]: p.goods[best!.item as "iridio"] } as never,
    });
    expect(m.ok).toBe(true);
    advance(g, T0 + 200 * HOUR);
    const report = g.reports.find((r) => r.kind === "comercio")!;
    expect(report).toBeDefined();
    if (report.outcome === "informe" || report.outcome === "victoria") expect(g.credits).toBeGreaterThan(c0);
    expect(g.planets[0]!.ships.carguero_pesado).toBeGreaterThan(0);
  });

  it("un convoy compra en un centro de Vanguardia y vuelve con la carga", () => {
    const g = trader();
    convoy(g, 2);
    g.credits = 100_000;
    const v = stations(g).find((s) => s.vanguard && s.galaxy === g.planets[0]!.coords.galaxy)!;
    const m = sendMission(g, "p1", "comercio", { type: "estacion", stationId: v.id }, { carguero_pesado: 2 }, T0, {
      trade: { sellAll: true, buy: { xenon: 500, helio3: 10_000 } },
    });
    expect(m.ok).toBe(true);
    const he0 = g.planets[0]!.resources.helio3;
    advance(g, T0 + 300 * HOUR);
    const r = g.reports.find((x) => x.kind === "comercio")!;
    expect(r.battle).toBeUndefined(); // zona segura
    expect(r.trade!.bought.xenon).toBe(500);
    // Una incursión pirata puede llevarse algo del planeta después de descargar.
    expect(g.planets[0]!.goods.xenon).toBeGreaterThan(450);
    // …o destruirlo en un bombardeo: se descuenta lo que dicen los informes de defensa.
    const raided = g.reports.reduce((a, x) => a + (x.loot?.helio3 ?? 0) + (x.siege?.destroyed?.helio3 ?? 0), 0);
    expect(g.planets[0]!.resources.helio3).toBeGreaterThan(he0 - 5000 - raided);
    expect(g.credits).toBeLessThan(100_000);
  });

  it("contratos: la entrega se cumple al llegar el convoy; la caza, al destruir el nido; si vence, falla", () => {
    const g = trader();
    const board = contractBoard(g);
    expect(board.length).toBeGreaterThanOrEqual(3);
    const delivery = board.find((c) => c.kind === "entrega")!;
    expect(acceptContract(g, delivery.id, T0).ok).toBe(true);
    expect(contractBoard(g).some((c) => c.id === delivery.id)).toBe(false);
    const p = g.planets[0]!;
    const item = delivery.item!;
    if (ITEMS.indexOf(item) < 3) p.resources[item as "ferrita"] += delivery.qty!;
    else if (MUNITION_LINE[item as GoodId]) {
      p.buildings.fabrica_municion = 60; // que quepa en el depósito
      p.depot[MUNITION_LINE[item as GoodId]!] = delivery.qty!;
    } else p.goods[item as "iridio"] = delivery.qty!;
    convoy(g, 6);
    const isRes = ITEMS.indexOf(item) < 3;
    const cargo = { ferrita: 0, silicio: 0, helio3: 0, ...(isRes ? { [item]: delivery.qty } : {}) };
    // El hélix solo viaja en cisternas, y el convoy necesita una para llegar lejos.
    const ships = { carguero_pesado: 6, cisterna_pesada: 1 };
    const m = sendMission(g, "p1", "comercio", { type: "estacion", stationId: delivery.stationId! }, ships, T0, {
      cargo: cargo as never, goods: isRes ? undefined : ({ [item]: delivery.qty } as never),
    });
    if (!m.ok) throw new Error(m.reason);
    const c0 = g.credits;
    advance(g, T0 + 70 * HOUR);
    const c = g.contracts.find((x) => x.id === delivery.id)!;
    const r = g.reports.find((x) => x.kind === "comercio");
    if (r && r.outcome !== "derrota") {
      expect(c.status).toBe("cumplido");
      expect(g.credits).toBeGreaterThanOrEqual(c0 + delivery.reward);
    }

    const g2 = trader(3);
    const second = contractBoard(g2).filter((x) => x.kind === "entrega")[1]!;
    acceptContract(g2, second.id, T0);
    advance(g2, T0 + 73 * HOUR);
    expect(g2.contracts[0]!.status).toBe("fallido");
    expect(g2.log.some((e) => e.type === "contrato_fallido")).toBe(true);

    const g3 = trader(5);
    const hunt = contractBoard(g3).find((x) => x.kind === "caza")!;
    acceptContract(g3, hunt.id, T0);
    const nest = g3.nests.find((n) => n.id === hunt.nestId)!;
    advance(g3, T0 + HOUR);
    nest.destroyedAt = T0 + HOUR;
    nest.respawnAt = T0 + 1000 * HOUR;
    const c3 = g3.credits;
    advance(g3, T0 + 2 * HOUR);
    expect(g3.contracts[0]!.status).toBe("cumplido");
    expect(g3.credits).toBeGreaterThan(c3 + hunt.reward - 1);
    expect(abandonContract(g3, hunt.id, T0 + 2 * HOUR)).toBe(false);
  });

  it("una ruta automática lleva una y otra vez lo que sobra de una colonia al planeta natal", () => {
    const g = trader();
    const col = settle(g, "planeta", "arido", g.planets[0]!.coords.system + 3);
    col.resources = { ferrita: 60_000, silicio: 20_000, helio3: 5000 };
    col.goods = { helix: 5000 };
    col.buildings.mina_ferrita = 15;
    col.buildings.central_termica = 15;
    col.ships = { carguero_ligero: 4 };
    const home = g.planets[0]!;
    home.resources = { ferrita: 0, silicio: 0, helio3: 0 };
    // Fase 7: la ruta no llena el destino por encima de sus almacenes.
    home.buildings.almacen_ferrita = 14;
    home.buildings.almacen_silicio = 14;
    home.buildings.tanque_helio3 = 14;
    const r = createRoute(g, {
      from: col.id, to: "p1", assign: "fijas", ships: { carguero_ligero: 4 },
      rules: [{ item: "ferrita", mode: "exportar", level: 0 }, { item: "silicio", mode: "exportar", level: 0 }, { item: "helio3", mode: "exportar", level: 2000 }, { item: "bienes", mode: "exportar", level: 0 }],
    }, T0);
    expect(r.ok).toBe(true);
    advance(g, T0 + 60 * HOUR);
    const route = g.routes[0]!;
    expect(route.trips).toBeGreaterThan(2);
    expect(home.resources.ferrita).toBeGreaterThan(50_000);
    expect(stopRoute(g, route.id, T0 + 60 * HOUR)).toBe(true);
    advance(g, T0 + 100 * HOUR);
    expect(g.routes.length).toBe(0);
    expect(col.ships.carguero_ligero).toBe(4);
  });
});

describe("impuestos, mantenimiento, comerciante y reprocesado", () => {
  it("los puestos avanzados cuestan créditos; sin créditos rinden la mitad", () => {
    const g = trader();
    g.planets[0]!.buildings = emptyBuildings();
    const outs = [1, 2, 3].map((i) => settle(g, "puesto", "asteroide", 40 + i));
    for (const o of outs) {
      o.buildings.mina_ferrita = 10;
      o.buildings.central_termica = 12;
    }
    const cr = creditRates(g);
    expect(cr.upkeep).toBe(3 * TRADE.outpostUpkeep);
    expect(cr.net).toBeLessThan(0);
    g.credits = 50;
    advance(g, T0 + 2 * HOUR);
    const a = outs[0]!.resources.ferrita;
    advance(g, T0 + 12 * HOUR);
    expect(g.credits).toBe(0);
    expect(unpaid(g)).toBe(true);
    expect(g.log.some((e) => e.type === "creditos_agotados")).toBe(true);
    const perHourUnpaid = (outs[0]!.resources.ferrita - a) / 10;
    const g2 = trader();
    g2.planets[0]!.buildings = emptyBuildings();
    const o2 = settle(g2, "puesto", "asteroide", 41);
    o2.buildings.mina_ferrita = 10;
    o2.buildings.central_termica = 12;
    g2.credits = 1e6;
    advance(g2, T0 + 10 * HOUR);
    const perHourPaid = o2.resources.ferrita / 10;
    expect(perHourUnpaid).toBeLessThan(perHourPaid * 0.6);
    expect(perHourUnpaid).toBeGreaterThan(perHourPaid * 0.4);
  });

  it("los planetas pagan impuestos según su población", () => {
    const g = trader();
    const c0 = g.credits;
    advance(g, T0 + 10 * HOUR);
    expect(g.credits).toBeGreaterThan(c0);
    expect(creditRates(g).taxes).toBeGreaterThan(0);
  });

  it("el comerciante cambia recursos perdiendo un 20 %", () => {
    const g = trader();
    const r = merchantTrade(g, "p1", "ferrita", "silicio", 3000, T0);
    expect(r.ok && r.value).toBe(Math.floor((3000 * 0.8) / 1.5));
  });

  it("reprocesar devuelve la mitad del coste (más con la tecnología) y pide refinería", () => {
    const g = trader();
    const p = g.planets[0]!;
    p.defenses = { bastion: 2 };
    p.ships = { fragata_escolta: 2 };
    expect(reprocess(g, "p1", "bastion", 1, T0).ok).toBe(false);
    p.buildings.refineria = 1;
    expect(reprocess(g, "p1", "fragata_escolta", 1, T0).ok).toBe(false); // las naves, en el Dique de reparaciones
    const fe0 = p.resources.ferrita;
    expect(reprocess(g, "p1", "bastion", 2, T0).ok).toBe(true);
    expect(p.resources.ferrita - fe0).toBeCloseTo(2 * SHIP_CLASSES.bastion!.cost.ferrita * 0.5, -1);
    expect(p.defenses.bastion).toBeUndefined();
  });

  it("los mineros de profundidad traen raros de un gigante gaseoso", () => {
    const g = trader();
    g.planets[0]!.ships = { minero_profundidad: 2 };
    const home = g.planets[0]!.coords;
    // Un gigante gaseoso cercano y explorado.
    let target: { system: number; body: string } | null = null;
    for (let s = home.system; s < home.system + 60 && !target; s++) {
      g.explored.push(`${home.galaxy}:${s}`);
      const a = systemAt(g, { galaxy: home.galaxy, system: s }).bodies.find((b) => b.kind === "planeta" && b.type === "gaseoso" && !(s === home.system && b.id === g.planets[0]!.body));
      if (a) target = { system: s, body: a.id };
    }
    expect(target).not.toBeNull();
    const m = sendMission(g, "p1", "mineria", { type: "cuerpo", coords: { ...home, system: target!.system }, body: target!.body }, { minero_profundidad: 2 }, T0, { stance: "huir" });
    if (!m.ok) throw new Error(m.reason);
    advance(g, T0 + 200 * HOUR);
    expect((g.planets[0]!.goods.xenon ?? 0) + (g.planets[0]!.goods.cristal_plasma ?? 0)).toBeGreaterThan(0);
  });
});

describe("guardado", () => {
  it("una partida v8 se migra a v9 con bienes, mercado, contratos y rutas vacíos", () => {
    const g = createGame({ seed: 2, nowMs: T0, speed: 1 });
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 8;
    delete raw.market;
    delete raw.contracts;
    delete raw.routes;
    for (const p of raw.planets) {
      delete p.goods;
      delete p.refinery;
      delete p.buildings.refineria;
    }
    delete raw.research.comercio;
    const back = deserialize(JSON.stringify(raw));
    expect(back.schemaVersion).toBe(SCHEMA_VERSION);
    // Solo la reserva de materiales de la v16.
    expect(back.planets[0]!.goods).toEqual(MATERIALS_GRANT);
    expect(back.planets[0]!.refinery).toBeNull();
    expect(back.planets[0]!.buildings.refineria).toBe(0);
    expect(back.research.comercio).toBe(0);
    expect(back.market.orders).toEqual([]);
    expect(back.contracts).toEqual([]);
    expect(back.routes).toEqual([]);
    advance(back, T0 + 5 * HOUR);
  });
});

describe("munición en el mercado", () => {
  it("se vende del depósito y se compra solo hasta llenarlo", () => {
    const g = trader();
    g.credits = 1e6;
    const p = g.planets[0]!;
    const cap = p.depot.proyectil; // la armería empieza llena
    const sold = portTrade(g, "p1", "municion", "venta", 500, T0);
    if (!sold.ok) throw new Error(sold.reason);
    expect(p.depot.proyectil).toBe(cap - 500);
    expect(sold.value.credits).toBeGreaterThan(0);
    const bought = portTrade(g, "p1", "municion", "compra", 5000, T0);
    if (!bought.ok) throw new Error(bought.reason);
    expect(bought.value.units).toBeLessThanOrEqual(500);
    expect(p.depot.proyectil).toBeLessThanOrEqual(cap);
    expect(portTrade(g, "p1", "municion", "compra", 10, T0).ok).toBe(false);
  });
});
