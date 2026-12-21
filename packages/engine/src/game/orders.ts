/**
 * Prioridad de pago de un planeta. Todas sus colas (obras, investigación que
 * paga, astilleros, centro de defensa, munición, dique y academia) comparten
 * un único orden: lo de arriba se paga primero. Cada instalación hace una cosa
 * a la vez, pero los recursos van por prioridad: si lo de arriba espera
 * recursos, lo de abajo no empieza (salvo que lo de arriba no se pueda pagar
 * nunca, para no bloquear la cola para siempre).
 */
import { RESOURCES, type Resources } from "../data/buildings";
import type { FacilityId } from "../data/production";
import { FACILITIES } from "../data/production";
import {
  buildCost, buildCredits, buildGoods, buildTimeMs, canAfford, energyBalance, hoursUntilAffordable, payCost, renumberBuilds, renumberResearch, researchCost, researchGoods,
  researchTimeMs, type QueueResult,
} from "./economy";
import { dockBays, dockBaysOf, dockBaysUsed, fundedUnits, nextUnitCost, nextUnitGoods, productionStepMs } from "./fleet";
import { goodsShort, payGoods, refundGoods } from "./industry";
import type { Goods } from "../data/goods";
import { academyDurationMs } from "./army";
import { getPlanet, type AcademyItem, type GameState, type Planet, type ProductionItem, type QueueItem, type ResearchItem } from "./state";

export type OrderRef =
  | { q: "obra"; item: QueueItem }
  | { q: "investigacion"; item: ResearchItem }
  | { q: "fabrica"; facility: FacilityId; item: ProductionItem }
  | { q: "academia"; item: AcademyItem };

export type Order = OrderRef & {
  prio: number;
  /** En marcha (pagado y con su reloj corriendo). */
  running: boolean;
  /** Es el primero de su cola: si no está en marcha, es el siguiente en empezar allí. */
  head: boolean;
  /** Dique de reparaciones: naves que entran a la vez en la próxima tanda. */
  batch?: number;
};

const ZERO = (): Resources => ({ ferrita: 0, silicio: 0, helio3: 0 });

/** Número de prioridad para una orden nueva (va al final). */
export function nextPrio(state: GameState): number {
  state.prioSeq = (state.prioSeq ?? 0) + 1;
  return state.prioSeq;
}

/** Todas las órdenes de un planeta, de la más prioritaria a la menos. */
export function planetOrders(state: GameState, p: Planet): Order[] {
  const out: Order[] = [];
  p.queue.forEach((item, i) => out.push({ q: "obra", item, prio: item.prio ?? 0, running: item.startedAt !== null, head: i === 0 }));
  state.researchQueue.forEach((item, i) => {
    if (item.planetId === p.id) out.push({ q: "investigacion", item, prio: item.prio ?? 0, running: item.startedAt !== null, head: i === 0 });
  });
  for (const f of FACILITIES) {
    if (f === "dique_reparacion") {
      out.push(...dockOrders(p));
      continue;
    }
    (p.production?.[f] ?? []).forEach((item, i) =>
      out.push({ q: "fabrica", facility: f, item, prio: item.prio ?? 0, running: item.nextAt !== null, head: i === 0 }),
    );
  }
  (p.academy ?? []).forEach((item, i) => out.push({ q: "academia", item, prio: item.prio ?? 0, running: item.startedAt !== null, head: i === 0 }));
  return out.sort((a, b) => a.prio - b.prio);
}

/**
 * Órdenes del Dique de reparaciones: pueden ir varias a la vez mientras queden
 * plazas. Se reparten por orden de cola; si la siguiente no cabe, las de
 * detrás esperan (así una nave grande no se queda sin sitio para siempre).
 */
function dockOrders(p: Planet): Order[] {
  let free = dockBays(p.buildings.dique_reparacion ?? 0) - dockBaysUsed(p);
  let full = false;
  return (p.production?.dique_reparacion ?? []).map((item) => {
    const base = { q: "fabrica" as const, facility: "dique_reparacion" as const, item, prio: item.prio ?? 0 };
    if (item.nextAt !== null) return { ...base, running: true, head: true, batch: item.batch ?? 1 };
    const bays = dockBaysOf(item.unitId);
    let batch = full ? 0 : Math.min(item.count - item.done, Math.floor(free / bays));
    if (batch < 1) {
      full = true;
      return { ...base, running: false, head: false, batch: 1 };
    }
    // Si no alcanza para toda la tanda, entran las que se puedan pagar.
    while (batch > 1 && !canAfford(p, nextUnitCost(item, batch))) batch--;
    free -= batch * bays;
    return { ...base, running: false, head: true, batch };
  });
}

/** Lo que cuesta empezar (o seguir) una orden ahora: recursos y créditos. */
export function orderNeed(o: Order): Need {
  if (o.q === "obra") return { cost: buildCost(o.item.building, o.item.targetLevel), credits: buildCredits(o.item.building, o.item.targetLevel), goods: buildGoods(o.item.building, o.item.targetLevel) };
  if (o.q === "investigacion") return { cost: researchCost(o.item.tech, o.item.targetLevel), credits: 0, goods: researchGoods(o.item.tech, o.item.targetLevel) };
  if (o.q === "academia") return { cost: o.item.cost, credits: o.item.creditCost };
  if (fundedUnits(o.item) > o.item.done || o.item.done >= o.item.count) return { cost: ZERO(), credits: 0 };
  return { cost: nextUnitCost(o.item, o.batch), credits: 0, goods: nextUnitGoods(o.item) };
}

/** Lo que pide una orden: recursos, créditos y materiales. */
export type Need = { cost: Resources; credits: number; goods?: Goods };

const sameQueue = (a: Order, b: Order) =>
  a.q === b.q && (a.q !== "fabrica" || (b.q === "fabrica" && a.facility === b.facility));

function affordable(state: GameState, p: Planet, need: Need) {
  return state.credits + 1e-6 >= need.credits && canAfford(p, need.cost) && !goodsShort(p, need.goods);
}

/**
 * ¿Se podrá pagar algún día con lo que produce el planeta? (si no, no bloquea a las demás).
 * Si faltan materiales tampoco bloquea: esperan a que lleguen de la industria o de otro planeta.
 */
function reachable(state: GameState, p: Planet, need: Need) {
  if (state.credits + 1e-6 < need.credits) return false;
  if (goodsShort(p, need.goods)) return false;
  return Number.isFinite(hoursUntilAffordable(p, need.cost, { speed: state.speed, research: state.research }));
}

/** Empieza una orden ahora: la paga y pone en marcha su reloj (conservando el avance si estaba en pausa). */
function startOrder(state: GameState, p: Planet, o: Order, at: number) {
  const need = orderNeed(o);
  payCost(p, need.cost);
  state.credits -= need.credits;
  if (o.q === "investigacion" || o.q === "fabrica" || o.q === "obra") payGoods(p, need.goods, o.item);
  if (o.q === "obra" && need.credits > 0) o.item.paidCredits = need.credits;
  const resume = (dur: number, item: { progress?: number; startedAt: number | null; finishAt: number | null }) => {
    const done = Math.round(dur * Math.min(0.999, item.progress ?? 0));
    item.startedAt = at - done;
    item.finishAt = item.startedAt + dur;
    delete item.progress;
  };
  if (o.q === "obra") {
    o.item.paid = need.cost;
    resume(buildTimeMs(o.item.building, o.item.targetLevel, p.buildings.fabrica_robots, state.speed, state.research.automatizacion), o.item);
  } else if (o.q === "investigacion") {
    o.item.paid = need.cost;
    const ratio = energyBalance(p, state.research).ratio;
    resume(researchTimeMs(o.item.tech, o.item.targetLevel, p.buildings.laboratorio, state.speed, ratio), o.item);
  } else if (o.q === "academia") {
    o.item.paid = { ...need.cost };
    o.item.credits = need.credits;
    resume(academyDurationMs(state, p, o.item), o.item);
  } else {
    const it = o.item;
    if (o.batch) it.batch = o.batch;
    if (fundedUnits(it) <= it.done) {
      for (const r of RESOURCES) it.paid[r] += need.cost[r];
      it.funded = it.done + (o.batch ?? 1);
    }
    it.startedAt ??= at;
    it.unitMs = productionStepMs(state, p, o.facility, it);
    it.nextAt = at + Math.round(it.unitMs * (1 - Math.min(0.999, it.progress ?? 0)));
    delete it.progress;
  }
}

/**
 * Reparte los recursos del planeta por prioridad: empieza todo lo que pueda
 * empezar, de arriba abajo, y se detiene en la primera orden que espera
 * recursos (salvo las que no se podrían pagar nunca).
 */
export function allocate(state: GameState, p: Planet, at: number) {
  for (let guard = 0; guard < 64; guard++) {
    let started = false;
    let blocked = false;
    for (const o of planetOrders(state, p)) {
      if (o.running || !o.head) continue;
      if (o.q === "fabrica" && o.item.done >= o.item.count) continue;
      if (o.q === "investigacion" && state.researchQueue[0] !== o.item) continue;
      const need = orderNeed(o);
      const free = need.credits === 0 && RESOURCES.every((r) => need.cost[r] <= 0);
      if (!free && blocked) continue;
      if (free || affordable(state, p, need)) {
        startOrder(state, p, o, at);
        started = true;
        break;
      }
      if (reachable(state, p, need)) blocked = true;
    }
    if (!started) return;
  }
}

/** Reparte en todos los planetas. */
export function allocateAll(state: GameState, at: number) {
  for (const p of state.planets) allocate(state, p, at);
}

/** La orden que frena la cola de un planeta por falta de recursos (la primera por prioridad), si la hay. */
export function blockingNeed(state: GameState, p: Planet): { cost: Resources } | null {
  for (const o of planetOrders(state, p)) {
    if (o.running || !o.head) continue;
    if (o.q === "investigacion" && state.researchQueue[0] !== o.item) continue;
    if (o.q === "fabrica" && o.item.done >= o.item.count) continue;
    const need = orderNeed(o);
    if (affordable(state, p, need)) continue;
    if (reachable(state, p, need)) return { cost: need.cost };
  }
  return null;
}

/** Pausa una orden en marcha: devuelve lo pagado y guarda el avance para seguir donde iba. */
export function pauseOrder(state: GameState, p: Planet, o: Order, now: number) {
  if (!o.running) return;
  const frac = (start: number, end: number) => Math.max(0, Math.min(0.999, (now - start) / Math.max(1, end - start)));
  if (o.q === "obra" || o.q === "investigacion" || o.q === "academia") {
    const it = o.item;
    it.progress = frac(it.startedAt!, it.finishAt!);
    const payer = o.q === "investigacion" ? getPlanet(state, o.item.planetId) : p;
    for (const r of RESOURCES) payer.resources[r] += it.paid[r];
    if (o.q === "investigacion") refundGoods(payer, o.item);
    it.paid = ZERO();
    if (o.q === "academia") {
      state.credits += o.item.credits;
      o.item.credits = 0;
    }
    it.startedAt = null;
    it.finishAt = null;
    return;
  }
  const it = o.item;
  it.progress = frac(it.nextAt! - (it.unitMs ?? 0), it.nextAt!);
  it.nextAt = null;
  delete it.batch;
  const funded = fundedUnits(it);
  if (funded > it.done) {
    const back = funded > 0 ? (funded - it.done) / funded : 0;
    for (const r of RESOURCES) {
      const x = Math.floor(it.paid[r] * back);
      p.resources[r] += x;
      it.paid[r] -= x;
    }
    refundGoods(p, it, back);
    it.funded = it.done;
  }
}

/** Ordena cada cola según la prioridad (la investigación, en toda la partida). */
function sortQueues(state: GameState, p: Planet) {
  const by = <T extends { prio?: number }>(a: T, b: T) => (a.prio ?? 0) - (b.prio ?? 0);
  p.queue.sort(by);
  state.researchQueue.sort(by);
  for (const f of FACILITIES) p.production[f]?.sort(by);
  p.academy?.sort(by);
  renumberBuilds(p);
  renumberResearch(state);
}

/**
 * Sube (dir = −1) o baja (dir = +1) una orden en la prioridad del planeta.
 * Si algo sin recursos (o de la misma cola) pasa por encima de algo en marcha,
 * lo que estaba en marcha se pausa: devuelve lo pagado y conserva su avance.
 */
export function moveOrder(state: GameState, planetId: string, index: number, dir: -1 | 1, nowMs: number, advanceFn: (s: GameState, t: number) => void): QueueResult {
  advanceFn(state, nowMs);
  const p = getPlanet(state, planetId);
  const list = planetOrders(state, p);
  const a = list[index];
  const b = list[index + dir];
  if (!a || !b) return { ok: false, reason: "Posición no válida" };
  const pa = a.prio;
  a.item.prio = b.prio;
  b.item.prio = pa;
  const hi = dir < 0 ? a : b;
  const lo = dir < 0 ? b : a;
  if (lo.running && !hi.running && (sameQueue(hi, lo) || !affordable(state, p, orderNeed(hi)))) pauseOrder(state, p, lo, state.now);
  sortQueues(state, p);
  allocate(state, p, state.now);
  return { ok: true };
}

/** Reparte los números de prioridad de una cola según su nuevo orden (tras moverla dentro de sí misma). */
export function reprioritize(list: { prio?: number }[]) {
  const prios = list.map((x) => x.prio ?? 0).sort((x, y) => x - y);
  list.forEach((x, i) => (x.prio = prios[i]));
}
