import { describe, expect, it } from "vitest";
import {
  SCHEMA_VERSION, creditRates, advance, buildCost, cancelBuild, cancelProduction, cancelResearch, createGame, deserialize, enqueueBuild, enqueueCourse,
  enqueueProduction, enqueueResearch, moveBuild, moveProduction, moveResearch, recruitOfficer, researchCost, serialize,
  shortageOf, unitCost, planetOrders, moveOrder, type GameState,
} from "../src/index";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 0, 1);
const W = { wait: true };

function poor(): GameState {
  const g = createGame({ seed: 4, nowMs: T0, speed: 1 });
  g.planets[0]!.resources = { ferrita: 0, silicio: 0, helio3: 0 };
  return g;
}

describe("colas dinámicas: encolar sin recursos", () => {
  it("una obra sin recursos espera y arranca sola en cuanto se reúnen, pagando al empezar", () => {
    const g = poor();
    const p = g.planets[0]!;
    const cost = buildCost("mina_ferrita", 2);
    // Sin `wait` se sigue pidiendo tener los recursos.
    expect(enqueueBuild(g, "p1", "mina_ferrita", T0).ok).toBe(false);
    expect(enqueueBuild(g, "p1", "mina_ferrita", T0, W).ok).toBe(true);
    expect(p.queue[0]!.startedAt).toBeNull();
    const s = shortageOf(g, p, cost)!;
    expect(s.missing.ferrita).toBe(cost.ferrita);
    expect(Number.isFinite(s.etaMs)).toBe(true);
    // Sin conexión: al volver, la obra empezó en cuanto hubo recursos y ya terminó.
    advance(g, T0 + 10 * DAY);
    expect(p.buildings.mina_ferrita).toBe(2);
    const start = g.log.find((e) => e.type === "edificio_terminado")!.at;
    expect(start).toBeLessThan(T0 + 10 * DAY);
  });

  it("da lo mismo avanzar de una vez que minuto a minuto", () => {
    const a = poor();
    const b = poor();
    enqueueBuild(a, "p1", "almacen_ferrita", T0, W);
    enqueueBuild(b, "p1", "almacen_ferrita", T0, W);
    advance(a, T0 + 3 * DAY);
    for (let t = T0; t <= T0 + 3 * DAY; t += 60_000) advance(b, t);
    const done = (g: GameState) => g.log.find((e) => e.type === "edificio_terminado")?.at ?? 0;
    expect(done(a)).toBeGreaterThan(T0);
    expect(Math.abs(done(a) - done(b))).toBeLessThanOrEqual(60_000);
  });

  it("un coste que no cabe en el almacén se marca como bloqueado", () => {
    const g = poor();
    const p = g.planets[0]!;
    const s = shortageOf(g, p, { ferrita: 10_000_000, silicio: 0, helio3: 0 })!;
    expect(s.etaMs).toBe(Infinity);
    expect(s.blocked).toEqual({ resource: "ferrita", why: "almacen" });
  });
});

describe("colas dinámicas: prioridad y cancelar cualquiera", () => {
  it("reordenar renumera los niveles y lo que está en marcha no se mueve", () => {
    const g = createGame({ seed: 4, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e6 };
    enqueueBuild(g, "p1", "mina_ferrita", T0, W); // en marcha → 2
    enqueueBuild(g, "p1", "mina_silicio", T0, W); // → 2
    enqueueBuild(g, "p1", "mina_ferrita", T0, W); // → 3
    expect(p.queue[0]!.startedAt).not.toBeNull();
    expect(moveBuild(g, "p1", 0, 1, T0).ok).toBe(false);
    expect(moveBuild(g, "p1", 2, 0, T0).ok).toBe(false);
    expect(moveBuild(g, "p1", 2, 1, T0).ok).toBe(true);
    expect(p.queue.map((q) => `${q.building}${q.targetLevel}`)).toEqual(["mina_ferrita2", "mina_ferrita3", "mina_silicio2"]);
    // Quitar la que está en marcha devuelve lo pagado; la siguiente pasa a nivel 2 y empieza.
    const before = p.resources.ferrita;
    expect(cancelBuild(g, "p1", 0, T0)).toBe(true);
    expect(p.queue[0]!.targetLevel).toBe(2);
    expect(p.queue[0]!.startedAt).toBe(T0);
    expect(p.resources.ferrita).toBeCloseTo(before + buildCost("mina_ferrita", 2).ferrita - buildCost("mina_ferrita", 2).ferrita, 6);
    // Quitar una del medio que no ha empezado no devuelve nada (no se había pagado).
    const f2 = p.resources.ferrita;
    enqueueBuild(g, "p1", "almacen_ferrita", T0, W);
    expect(cancelBuild(g, "p1", 1, T0)).toBe(true);
    expect(p.resources.ferrita).toBe(f2);
    expect(p.queue.map((q) => q.building)).toEqual(["mina_ferrita", "almacen_ferrita"]);
  });

  it("la cabeza en espera bloquea la cola por prioridad hasta que se reordena", () => {
    const g = poor();
    const p = g.planets[0]!;
    expect(enqueueBuild(g, "p1", "almacen_ferrita", T0, W).ok).toBe(true);
    expect(enqueueBuild(g, "p1", "mina_ferrita", T0, W).ok).toBe(true);
    p.resources = { ...buildCost("mina_ferrita", 2), helio3: 0 };
    advance(g, T0 + 1000);
    expect(p.queue[0]!.startedAt).toBeNull();
    expect(p.queue[1]!.startedAt).toBeNull();
    expect(moveBuild(g, "p1", 1, 0, T0 + 1000).ok).toBe(true);
    expect(p.queue[0]!.building).toBe("mina_ferrita");
    expect(p.queue[0]!.startedAt).toBe(T0 + 1000);
  });

  it("investigación: encolar sin recursos, mover y quitar", () => {
    const g = createGame({ seed: 4, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    p.buildings.laboratorio = 3;
    p.resources = { ferrita: 0, silicio: 0, helio3: 0 };
    expect(enqueueResearch(g, "p1", "quimica", T0, W).ok).toBe(true);
    expect(enqueueResearch(g, "p1", "quimica", T0, W).ok).toBe(true);
    expect(enqueueResearch(g, "p1", "mineria_profunda", T0, W).ok).toBe(true);
    expect(g.researchQueue.map((q) => q.targetLevel)).toEqual([1, 2, 1]);
    expect(moveResearch(g, 1, 0, T0).ok).toBe(true);
    expect(g.researchQueue.map((q) => `${q.tech}${q.targetLevel}`)).toEqual(["quimica1", "quimica2", "mineria_profunda1"]);
    expect(cancelResearch(g, 0, T0)).toBe(true);
    expect(g.researchQueue.map((q) => `${q.tech}${q.targetLevel}`)).toEqual(["quimica1", "mineria_profunda1"]);
    p.resources = { ...researchCost("quimica", 1) };
    advance(g, T0 + 1000);
    expect(g.researchQueue[0]!.startedAt).toBe(T0);
    expect(p.resources.ferrita).toBeLessThan(1);
  });
});

describe("colas dinámicas: astilleros", () => {
  function yard(): GameState {
    const g = createGame({ seed: 4, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    Object.assign(p.buildings, { hangar: 2, astillero_pequeno: 1, centro_defensa: 2, central_termica: 12 });
    Object.assign(g.research, { ingenieria_estructural: 2, balistica: 3, propulsion_combustion: 3, escudos: 1 });
    return g;
  }

  it("una orden grande fabrica lo que se puede pagar y sigue cuando llegan recursos", () => {
    const g = yard();
    const p = g.planets[0]!;
    const one = unitCost("caza_ligero");
    p.resources = { ferrita: one.ferrita * 2, silicio: one.silicio * 2, helio3: one.helio3 * 2 };
    expect(enqueueProduction(g, "p1", "caza_ligero", 5, T0).ok).toBe(false);
    expect(enqueueProduction(g, "p1", "caza_ligero", 5, T0, W).ok).toBe(true);
    const item = p.production.hangar[0]!;
    expect(item.funded).toBe(1);
    advance(g, T0 + 2 * item.unitMs! + 10);
    expect(p.ships.caza_ligero).toBe(2);
    // Sin recursos para la tercera: espera.
    p.resources = { ferrita: 0, silicio: 0, helio3: 0 };
    advance(g, T0 + 3 * item.unitMs! + 10);
    expect(p.production.hangar[0]!.nextAt).toBeNull();
    // Cancelar devuelve solo lo pagado y no terminado (nada).
    expect(cancelProduction(g, "p1", "hangar", 0, g.now)).toBe(true);
    expect(p.resources.ferrita).toBeGreaterThanOrEqual(0);
    expect(p.ships.caza_ligero).toBe(2);
  });

  it("reordenar las órdenes en espera de una instalación", () => {
    const g = yard();
    const p = g.planets[0]!;
    p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e6 };
    enqueueProduction(g, "p1", "centinela", 2, T0, W);
    enqueueProduction(g, "p1", "centinela", 3, T0, W);
    enqueueProduction(g, "p1", "centinela", 4, T0, W);
    expect(moveProduction(g, "p1", "centro_defensa", 0, 2, T0).ok).toBe(false);
    expect(moveProduction(g, "p1", "centro_defensa", 2, 1, T0).ok).toBe(true);
    expect(p.production.centro_defensa.map((q) => q.count)).toEqual([2, 4, 3]);
  });
});

describe("colas dinámicas: academia y guardado", () => {
  it("un curso sin créditos espera a tenerlos", () => {
    const g = createGame({ seed: 4, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    p.buildings.academia = 6;
    p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e6 };
    expect(recruitOfficer(g, "p1", T0, advance).ok).toBe(true);
    const o = g.officers[0]!;
    o.xp = 0;
    g.credits = 0;
    expect(enqueueCourse(g, "p1", o.id, T0, advance).ok).toBe(false);
    expect(enqueueCourse(g, "p1", o.id, T0, advance, W).ok).toBe(true);
    advance(g, T0 + HOUR);
    expect(p.academy[0]!.startedAt).toBeNull();
    g.credits = 100_000;
    advance(g, T0 + 2 * HOUR);
    // Arranca en cuanto el reloj ve los créditos (el instante en que llegaron).
    expect(p.academy[0]!.startedAt).toBe(T0 + HOUR);
    // Más los impuestos del planeta de esa hora (fase 5).
    expect(g.credits).toBeCloseTo(100_000 - p.academy[0]!.creditCost + creditRates(g).net, 3);
  });

  it("una partida v7 se migra: lo que esperaba ya pagado se devuelve", () => {
    const g = createGame({ seed: 4, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    p.resources = { ferrita: 1e5, silicio: 1e5, helio3: 1e5 };
    enqueueBuild(g, "p1", "mina_ferrita", T0);
    enqueueBuild(g, "p1", "mina_silicio", T0);
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 7;
    // En la v7 la segunda obra ya estaba pagada al encolarla.
    const paid = buildCost("mina_silicio", 2);
    raw.planets[0].queue[1].paid = paid;
    raw.planets[0].resources.ferrita -= paid.ferrita;
    const back = deserialize(JSON.stringify(raw));
    expect(back.schemaVersion).toBe(SCHEMA_VERSION);
    expect(back.planets[0]!.queue[1]!.paid).toEqual({ ferrita: 0, silicio: 0, helio3: 0 });
    expect(back.planets[0]!.resources.ferrita).toBeCloseTo(p.resources.ferrita, 6);
    expect(back.planets[0]!.queue[0]!.paid).toEqual(g.planets[0]!.queue[0]!.paid);
  });
});

describe("prioridad de pago entre colas", () => {
  function base(): GameState {
    const g = createGame({ seed: 4, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    Object.assign(p.buildings, {
      hangar: 3, astillero_pequeno: 3, centro_defensa: 2, central_termica: 12, extractor_helio3: 5, almacen_ferrita: 4, almacen_silicio: 4, tanque_helio3: 3,
    });
    Object.assign(g.research, { ingenieria_estructural: 3, balistica: 3, propulsion_combustion: 3, escudos: 1, mineria_espacial: 1 });
    return g;
  }

  it("subir la nave minera por encima del caza en marcha pausa el caza y le cede lo pagado", () => {
    const g = base();
    const p = g.planets[0]!;
    const caza = unitCost("caza_ligero");
    const minera = unitCost("nave_minera");
    // Alcanza para el caza, no para la minera.
    p.resources = { ferrita: caza.ferrita + 500, silicio: caza.silicio + minera.silicio, helio3: caza.helio3 + minera.helio3 };
    expect(enqueueProduction(g, "p1", "caza_ligero", 1, T0, W).ok).toBe(true);
    expect(enqueueProduction(g, "p1", "nave_minera", 1, T0, W).ok).toBe(true);
    const caza0 = p.production.hangar[0]!;
    expect(caza0.nextAt).not.toBeNull();
    expect(p.production.astillero_pequeno[0]!.nextAt).toBeNull();
    // Avanza a mitad del caza.
    advance(g, T0 + caza0.unitMs! / 2);
    const orders = planetOrders(g, p);
    expect(orders.map((o) => (o.q === "fabrica" ? o.item.unitId : o.q))).toEqual(["caza_ligero", "nave_minera"]);
    expect(moveOrder(g, "p1", 1, -1, g.now, advance).ok).toBe(true);
    // El caza se pausa (devuelve lo pagado, guarda el avance) y la minera va primero.
    expect(planetOrders(g, p).map((o) => (o.q === "fabrica" ? o.item.unitId : o.q))).toEqual(["nave_minera", "caza_ligero"]);
    expect(caza0.nextAt).toBeNull();
    expect(caza0.progress).toBeCloseTo(0.5, 2);
    // La minera aún no alcanza, y el caza tampoco empieza: espera detrás.
    expect(p.production.hangar[0]!.nextAt).toBeNull();
    // El caza no empieza mientras la minera no esté pagada; luego sigue donde iba.
    advance(g, g.now + 10 * DAY);
    const made = g.log.filter((e) => e.type === "produccion_terminada").map((e) => (e.type === "produccion_terminada" ? e.unitId : ""));
    expect(made).toEqual(["nave_minera", "caza_ligero"]);
  });

  it("lo de arriba sin recursos frena lo de abajo, aunque eso sí se pueda pagar", () => {
    const g = base();
    const p = g.planets[0]!;
    p.resources = { ferrita: 3000, silicio: 1000, helio3: 0 };
    enqueueProduction(g, "p1", "fragata_escolta", 1, T0, W); // no alcanza
    enqueueProduction(g, "p1", "caza_ligero", 1, T0, W); // alcanzaría
    expect(p.production.astillero_pequeno[0]!.nextAt).toBeNull();
    expect(p.production.hangar[0]!.nextAt).toBeNull();
    expect(moveOrder(g, "p1", 1, -1, T0, advance).ok).toBe(true);
    expect(p.production.hangar[0]!.nextAt).not.toBeNull();
  });

  it("lo que no se puede pagar nunca (no cabe en el almacén) no frena al resto", () => {
    const g = base();
    const p = g.planets[0]!;
    p.buildings.almacen_ferrita = 0;
    p.resources = { ferrita: 3000, silicio: 1000, helio3: 0 };
    enqueueBuild(g, "p1", "mina_ferrita", T0, W);
    p.queue[0]!.startedAt = null; // sin empezar
    p.queue[0]!.paid = { ferrita: 0, silicio: 0, helio3: 0 };
    p.queue[0]!.targetLevel = 30; // carísima: no cabe
    p.resources = { ferrita: 3000, silicio: 1000, helio3: 0 };
    expect(enqueueProduction(g, "p1", "caza_ligero", 1, T0, W).ok).toBe(true);
    expect(p.production.hangar[0]!.nextAt).not.toBeNull();
  });

  it("una obra pausada sigue donde iba", () => {
    const g = base();
    const p = g.planets[0]!;
    p.resources = { ferrita: 1e5, silicio: 1e5, helio3: 1e5 };
    enqueueBuild(g, "p1", "mina_ferrita", T0, W);
    const q = p.queue[0]!;
    const dur = q.finishAt! - q.startedAt!;
    enqueueBuild(g, "p1", "mina_silicio", T0, W);
    advance(g, T0 + dur / 4);
    // Bajar la obra en marcha detrás de otra de la misma cola la pausa.
    expect(moveOrder(g, "p1", 0, 1, T0 + dur / 4, advance).ok).toBe(true);
    expect(p.queue[0]!.building).toBe("mina_silicio");
    expect(p.queue[1]!.progress).toBeCloseTo(0.25, 2);
    expect(p.queue[1]!.paid).toEqual({ ferrita: 0, silicio: 0, helio3: 0 });
    const t1 = p.queue[0]!.finishAt!;
    advance(g, t1);
    // Al seguir, le queda el 75 %.
    expect(p.queue[0]!.building).toBe("mina_ferrita");
    expect(p.queue[0]!.finishAt! - t1).toBeCloseTo(dur * 0.75, -3);
  });

  it("una partida v8 recibe la prioridad en el orden de antes", () => {
    const g = base();
    const p = g.planets[0]!;
    p.resources = { ferrita: 1e5, silicio: 1e5, helio3: 1e5 };
    enqueueProduction(g, "p1", "caza_ligero", 2, T0, W);
    enqueueBuild(g, "p1", "mina_ferrita", T0, W);
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 8;
    delete raw.prioSeq;
    for (const q of raw.planets[0].queue) delete q.prio;
    for (const q of raw.planets[0].production.hangar) delete q.prio;
    const back = deserialize(JSON.stringify(raw));
    const o = planetOrders(back, back.planets[0]!);
    expect(o.map((x) => x.q)).toEqual(["obra", "fabrica"]);
    expect(back.prioSeq).toBe(2);
  });
});
