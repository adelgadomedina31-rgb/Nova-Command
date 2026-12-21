import { describe, expect, it } from "vitest";
import {
  BUILDINGS, REPAIR_DOCK, SCHEMA_VERSION, SHIP_CLASSES, advance, allocate, cancelProduction, createGame, deserialize, dockBays, dockBaysUsed, dockLevelFor, dockWorkMs, enqueueRepair,
  enqueueScrap, repairCost, repairFacility, repairTimeMs, reprocessYield, scrapQuote, serialize, unitTimeMs, type GameState,
} from "../src/index";

const T0 = 1_760_000_000_000;
const HOUR = 3_600_000;
function game(level: number): GameState {
  const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
  const p = g.planets[0]!;
  Object.assign(p.buildings, { dique_reparacion: level, hangar: 5, astillero_pequeno: 5, astillero_mediano: 5, central_termica: 30, almacen_ferrita: 15, almacen_silicio: 15, tanque_helio3: 15 });
  p.resources = { ferrita: 5e6, silicio: 5e6, helio3: 5e6 };
  p.ships = {};
  return g;
}
const hurt = (g: GameState, id: string, n: number, hull = 0.5) => { for (let i = 0; i < n; i++) g.planets[0]!.damaged.push({ id, hull }); };
const dock = (g: GameState) => g.planets[0]!.production.dique_reparacion;

describe("Dique de reparaciones", () => {
  it("a más nivel, más naves a la vez", () => {
    expect([0, 1, 5, 10].map(dockBays)).toEqual([0, 4, 8, 13]);
    for (const [lvl, n] of [[1, 1], [3, 2], [9, 4]] as const) {
      const g = game(lvl);
      hurt(g, "crucero", 10);
      expect(enqueueRepair(g, "p1", "crucero", T0).ok).toBe(true);
      expect(dock(g)[0]!.batch).toBe(n);
      expect(dockBaysUsed(g.planets[0]!)).toBe(n * 3);
    }
  });

  it("repara por tandas, cobra solo la tanda y no ocupa el astillero", () => {
    const g = game(1); // 4 plazas: 4 cazas
    const p = g.planets[0]!;
    hurt(g, "caza_ligero", 6);
    const fe = p.resources.ferrita;
    enqueueRepair(g, "p1", "caza_ligero", T0);
    expect(p.production.hangar).toHaveLength(0);
    expect(fe - p.resources.ferrita).toBe(4 * repairCost("caza_ligero", 0.5).ferrita);
    const ms = dock(g)[0]!.unitMs!;
    advance(g, T0 + ms + 1);
    expect(p.ships.caza_ligero).toBe(4);
    expect(dock(g)[0]!.batch).toBe(2);
    advance(g, T0 + 3 * ms);
    expect(p.ships.caza_ligero).toBe(6);
    expect(dock(g)).toHaveLength(0);
  });

  it("lleva varias órdenes a la vez si quedan plazas y no pasa nunca del tope", () => {
    const g = game(5); // 8 plazas
    hurt(g, "crucero", 1);
    hurt(g, "fragata_escolta", 2);
    hurt(g, "caza_ligero", 5);
    for (const id of ["crucero", "fragata_escolta", "caza_ligero"]) enqueueRepair(g, "p1", id, T0);
    expect(dock(g).map((q) => q.batch)).toEqual([1, 2, 1]);
    expect(dockBaysUsed(g.planets[0]!)).toBe(8);
    for (let h = 0; h < 40; h++) {
      advance(g, T0 + (h * HOUR) / 4);
      expect(dockBaysUsed(g.planets[0]!)).toBeLessThanOrEqual(8);
    }
    advance(g, T0 + 100 * HOUR);
    expect(g.planets[0]!.ships).toMatchObject({ crucero: 1, fragata_escolta: 2, caza_ligero: 5 });
  });

  it("da lo mismo avanzar de golpe que a pasos", () => {
    const run = (steps: number) => {
      const g = game(4);
      hurt(g, "fragata_escolta", 7, 0.3);
      hurt(g, "caza_ligero", 9, 0.6);
      enqueueRepair(g, "p1", "fragata_escolta", T0);
      enqueueRepair(g, "p1", "caza_ligero", T0);
      for (let i = 1; i <= steps; i++) advance(g, T0 + (5 * HOUR * i) / steps);
      return { ships: g.planets[0]!.ships, queue: dock(g).map((q) => [q.done, q.nextAt]) };
    };
    expect(run(1)).toEqual(run(50));
  });

  it("si no alcanza para toda la tanda, entran las que se pueden pagar", () => {
    const g = game(5);
    const c = repairCost("crucero", 0.5);
    g.planets[0]!.resources = { ...c };
    hurt(g, "crucero", 2);
    enqueueRepair(g, "p1", "crucero", T0, { wait: true });
    expect(dock(g)[0]!.batch).toBe(1);
    expect(g.planets[0]!.resources.ferrita).toBeGreaterThanOrEqual(0);
  });

  it("lo que no cabe en el dique sigue yendo a su astillero", () => {
    const p = game(1).planets[0]!;
    expect(repairFacility(p, "crucero")).toBe("dique_reparacion");
    expect(repairFacility(p, "acorazado")).toBe("astillero_orbital");
    p.buildings.dique_reparacion = 0;
    expect(repairFacility(p, "crucero")).toBe("astillero_mediano");
    expect([dockLevelFor("caza_ligero"), dockLevelFor("acorazado"), dockLevelFor("dreadnought")]).toEqual([1, 3, 9]);
  });

  it("equilibrio: cada nave tarda más que en el astillero y cuesta lo mismo", () => {
    for (const id of ["caza_ligero", "crucero", "acorazado"]) expect(dockWorkMs("reparacion", id, 0.2, 5, 1)).toBeGreaterThan(repairTimeMs(id, 0.2, 5, 1));
    // A nivel 10, naves grandes y capitales: como mucho el doble que un astillero del mismo nivel dedicado solo a reparar.
    for (const id of ["acorazado", "dreadnought"]) {
      const bays = id === "acorazado" ? REPAIR_DOCK.bays.L : REPAIR_DOCK.bays.XL;
      expect((Math.floor(dockBays(10) / bays) * repairTimeMs(id, 0, 10, 1)) / dockWorkMs("reparacion", id, 0, 10, 1)).toBeLessThanOrEqual(2);
    }
  });
});

describe("desguace", () => {
  it("tarda, devuelve una parte al terminar y saca antes las dañadas", () => {
    const g = game(2);
    const p = g.planets[0]!;
    p.ships = { fragata_escolta: 3 };
    hurt(g, "fragata_escolta", 1, 0);
    const quote = scrapQuote(g, p, "fragata_escolta", 2).gain;
    const fe = SHIP_CLASSES.fragata_escolta!.cost.ferrita;
    expect(quote.ferrita).toBe(Math.floor(fe * 0.5) + Math.floor(fe * 0.25));
    // Sin producción ni tope de almacén de por medio.
    p.buildings.mina_ferrita = 0;
    const before = p.resources.ferrita;
    expect(enqueueScrap(g, "p1", "fragata_escolta", 2, T0).ok).toBe(true);
    expect(p.ships.fragata_escolta).toBe(2);
    expect(p.damaged).toHaveLength(0);
    expect(p.resources.ferrita).toBe(before);
    const ms = dock(g)[0]!.unitMs!;
    expect(ms).toBe(Math.round(unitTimeMs("fragata_escolta", 2, 1) * REPAIR_DOCK.scrapTime));
    advance(g, T0 + ms + 1);
    expect(p.resources.ferrita - before).toBeGreaterThanOrEqual(quote.ferrita);
    expect(p.resources.ferrita - before).toBeLessThan(quote.ferrita + 200);
    expect(g.log.some((e) => e.type === "produccion_terminada" && e.scrap && !e.repair)).toBe(true);
  });

  it("nunca se gana fabricando o reparando para desguazar", () => {
    const g = game(1);
    g.research.reprocesado = 20;
    expect(reprocessYield(g)).toBeLessThanOrEqual(0.8);
    const c = SHIP_CLASSES.crucero!.cost.ferrita;
    for (const hull of [0, 0.3, 0.7, 1]) {
      g.planets[0]!.damaged = [{ id: "crucero", hull }];
      expect(scrapQuote(g, g.planets[0]!, "crucero", 1).gain.ferrita).toBeLessThan(c);
    }
  });

  it("al cancelar, las naves vuelven como estaban", () => {
    const g = game(1);
    const p = g.planets[0]!;
    p.ships = { caza_ligero: 6 };
    hurt(g, "caza_ligero", 2, 0.4);
    enqueueScrap(g, "p1", "caza_ligero", 5, T0);
    expect(p.ships.caza_ligero).toBe(3);
    expect(cancelProduction(g, "p1", "dique_reparacion", 0, T0)).toBe(true);
    expect(p.ships.caza_ligero).toBe(6);
    expect(p.damaged.map((d) => d.hull)).toEqual([0.4, 0.4]);
  });

  it("pide el dique, que quepa y que haya naves", () => {
    const g = game(0);
    g.planets[0]!.ships = { caza_ligero: 1, acorazado: 1 };
    expect(enqueueScrap(g, "p1", "caza_ligero", 1, T0).ok).toBe(false);
    g.planets[0]!.buildings.dique_reparacion = 1;
    expect(enqueueScrap(g, "p1", "caza_ligero", 2, T0).ok).toBe(false);
    expect(enqueueScrap(g, "p1", "acorazado", 1, T0).ok).toBe(false);
    expect(enqueueScrap(g, "p1", "centinela", 1, T0).ok).toBe(false);
    expect(enqueueScrap(g, "p1", "caza_ligero", 1, T0).ok).toBe(true);
  });
});

describe("guardado v34", () => {
  it("una partida v33 gana la cola del dique, el edificio a 0 y conserva las reparaciones en curso", () => {
    const g = game(0);
    hurt(g, "caza_ligero", 2);
    enqueueRepair(g, "p1", "caza_ligero", T0);
    const old = JSON.parse(serialize(g));
    old.schemaVersion = 33;
    for (const p of old.planets) { delete p.production.dique_reparacion; delete p.buildings.dique_reparacion; }
    const m = deserialize(JSON.stringify(old));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(m.planets[0]!.production.dique_reparacion).toEqual([]);
    expect(m.planets[0]!.buildings.dique_reparacion).toBe(0);
    expect(m.planets[0]!.production.hangar).toHaveLength(1);
    allocate(m, m.planets[0]!, T0);
    advance(m, T0 + 50 * HOUR);
    expect(m.planets[0]!.ships.caza_ligero).toBe(2);
    expect(BUILDINGS.dique_reparacion.onlyOn).toBeUndefined();
  });
});
