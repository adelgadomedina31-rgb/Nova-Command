/**
 * Fase 7: rutas logísticas v2.
 *
 * Una ruta une dos asentamientos propios y tiene reglas por recurso:
 * - «exportar excedente»: lleva todo lo que pase de un umbral en el origen;
 * - «importar stock mínimo»: lleva lo que le falte al destino para llegar a un nivel.
 *
 * Las naves de carga son fijas (siempre las mismas) o se cogen en cada viaje
 * de las libres del origen, con un tope por viaje y una reserva que nunca se
 * toca. Puede llevar escolta armada: las naves de guerra viajan con el convoy
 * y combaten si hay emboscada (y la hacen menos probable).
 *
 * Si un viaje no puede salir, la ruta queda en pausa con su motivo (sin naves,
 * destino lleno, sin hélix, bloqueo…) y lo vuelve a intentar sola cada poco.
 * Los vuelos son misiones de transporte de verdad: se ven en el mapa y gastan
 * hélix como cualquier otra.
 *
 * Todo es puro y determinista: el reloj (`advance`) llama a `launchRoute` en
 * los instantes de reintento y al volver cada convoy.
 */
import { depotRoom } from "./army";
import { blockadeOf } from "./blockade";
import { centersNextEvent, launchCenter, processCentersAt } from "./centers";
import { convoyRiskParts } from "./world";
import { RESOURCES, emptyResources, type ResourceId, type Resources } from "../data/buildings";
import { GOODS, ITEM_NAMES, ITEM_VOLUME, MUNITION_LINE, holdOf, isGood, storeCatOf, type GoodId, type Goods, type HoldId, type ItemId, type StoreCat } from "../data/goods";
import { SHIP_CLASSES } from "../data/ships";
import { advance, capacities, storeCapacity, storeUsed } from "./economy";
import { freeStock, goodsTotal, stockOf } from "./industry";
import { fuelCost, fuelStock, holdsOf, isFreighter, isLogistics, isWarship, launchMission, legOf, loadVolumes, type Holds } from "./fleet";
import { getPlanet, homePlanet, type GameState, type Mission, type Planet, type Route, type RoutePauseReason, type RouteRule } from "./state";

const HOUR = 3_600_000;

type Result<T = true> = { ok: true; value: T } | { ok: false; reason: string };
const fail = (reason: string) => ({ ok: false as const, reason });

export const LOGISTICS = {
  /** Comercio interestelar que abre las rutas. */
  tech: 3,
  /** Rutas de base (decisión 18: 3 + niveles de Comercio por encima de 3 + nivel de Alto Mando). */
  baseRoutes: 3,
  /** Horas entre intentos de una ruta en pausa. */
  retryH: 2,
  /** Lo mínimo que lleva un viaje de «exportar»: 1.000 unidades o el 10 % de la bodega. */
  minLoad: 1000,
  minLoadShare: 0.1,
  /** Tope de naves de carga por viaje en modo automático, si no se elige. */
  defaultMaxShips: 20,
  /** Hélix que se deja siempre en el origen: el de este viaje y el del siguiente. */
  fuelTrips: 2,
} as const;

/** Compatibilidad: nivel de Comercio que abre las rutas. */
export const ROUTE_TECH = LOGISTICS.tech;

export const ROUTE_PAUSE_TEXT: Record<RoutePauseReason, string> = {
  sin_naves: "Sin naves libres",
  sin_escolta: "Falta la escolta",
  destino_lleno: "Destino lleno",
  sin_helix: "Sin hélix",
  bloqueo: "Bloqueo",
  nada: "Nada que llevar",
  fallo: "No pudo salir",
};

export function routeLock(state: GameState): string | null {
  return (state.research.comercio ?? 0) < LOGISTICS.tech ? `Investiga Comercio interestelar ${LOGISTICS.tech}` : null;
}

/** Rutas activas a la vez: 3 + niveles de Comercio por encima de 3 + nivel del Alto Mando. */
export function routeLimit(state: GameState): number {
  const trade = Math.max(0, (state.research.comercio ?? 0) - LOGISTICS.tech);
  const command = homePlanet(state).buildings.alto_mando ?? 0;
  return LOGISTICS.baseRoutes + trade + command;
}

/** Rutas del jugador en marcha (los envíos de los centros principales no cuentan). */
export const activeRoutes = (state: GameState) => state.routes.filter((r) => r.active && !r.center).length;

/** Nombre corto de lo que mueve una regla. */
export const routeItemName = (item: RouteRule["item"]) => (item === "bienes" ? "Todos los bienes" : ITEM_NAMES[item]);

/** Naves que pueden ir de carga en una ruta: transportes (bodega general) y logísticas (tanques y pañoles). */
export const isRouteCarrier = (id: string) => isFreighter(id) || isLogistics(id);

/** Escolta válida: naves de guerra. */
export const isRouteEscort = (id: string) => isWarship(id) && !SHIP_CLASSES[id]?.immobile;

// ───────────────────────────── Sitio en el destino ─────────────────────────────

/** Sitio libre en el destino, con las categorías de almacén compartidas entre bienes. */
function roomTracker(p: Planet) {
  const caps = capacities(p);
  const res: Record<ResourceId, number> = { ferrita: 0, silicio: 0, helio3: 0 };
  for (const r of RESOURCES) res[r] = Math.max(0, caps[r] - p.resources[r]);
  const cats: Partial<Record<StoreCat, number>> = {};
  const catRoom = (c: StoreCat) => (cats[c] ??= Math.max(0, storeCapacity(p, c) - storeUsed(p, c)));
  const ammo: Record<string, number> = {};
  return {
    room(item: ItemId): number {
      if (!isGood(item)) return res[item as ResourceId];
      const line = MUNITION_LINE[item];
      if (line) return (ammo[line] ??= depotRoom(p, line));
      const c = storeCatOf(item);
      return c ? catRoom(c) : Infinity;
    },
    take(item: ItemId, n: number) {
      if (!isGood(item)) res[item as ResourceId] -= n;
      else if (MUNITION_LINE[item]) ammo[MUNITION_LINE[item]!] = (ammo[MUNITION_LINE[item]!] ?? 0) - n;
      else {
        const c = storeCatOf(item);
        if (c) cats[c] = catRoom(c) - n;
      }
    },
  };
}

// ───────────────────────────── Qué lleva un viaje ─────────────────────────────

export interface RouteWants {
  /** Lo que se llevaría por regla, ya limitado por lo que hay y por el sitio del destino. */
  items: Partial<Record<ItemId, number>>;
  /** Algo se quería llevar pero el destino no tiene sitio. */
  blockedByRoom: boolean;
  /** Alguna regla de importar pide algo (sale aunque sea poco). */
  urgent: boolean;
}

/** Lo que pide cada regla, sin contar la bodega (`fuelReserve`: hélix que no se toca en el origen). */
export function routeWants(state: GameState, r: Pick<Route, "from" | "to" | "rules">, fuelReserve: number): RouteWants {
  const from = getPlanet(state, r.from);
  const to = getPlanet(state, r.to);
  const rooms = roomTracker(to);
  const items: Partial<Record<ItemId, number>> = {};
  let blockedByRoom = false;
  let urgent = false;
  const avail = (item: ItemId) => Math.floor(Math.max(0, freeStock(from, item) - (item === "helix" ? fuelReserve : 0) - (items[item] ?? 0)));
  const put = (item: ItemId, want: number, imp: boolean) => {
    const n0 = Math.floor(Math.min(want, avail(item)));
    if (n0 <= 0) return;
    const n = Math.floor(Math.min(n0, rooms.room(item)));
    if (n <= 0) {
      blockedByRoom = true;
      return;
    }
    rooms.take(item, n);
    items[item] = (items[item] ?? 0) + n;
    if (imp) urgent = true;
  };
  const named = new Set(r.rules.map((x) => x.item));
  // Primero las de importar (son las que piden algo concreto), luego las de exportar.
  for (const rule of r.rules) {
    if (rule.mode !== "importar" || rule.item === "bienes") continue;
    put(rule.item, Math.max(0, rule.level) - stockOf(to, rule.item), true);
  }
  for (const rule of r.rules) {
    if (rule.mode !== "exportar") continue;
    if (rule.item === "bienes") {
      for (const g of GOODS) if (!named.has(g)) put(g, freeStock(from, g) - (g === "helix" ? fuelReserve : 0) - Math.max(0, rule.level), false);
    } else put(rule.item, freeStock(from, rule.item) - (rule.item === "helix" ? fuelReserve : 0) - Math.max(0, rule.level), false);
  }
  return { items, blockedByRoom, urgent };
}

/** Volumen por bodega de lo que se quiere llevar. */
export function wantVolumes(items: Partial<Record<ItemId, number>>): Holds {
  const out: Holds = { general: 0, combustible: 0, municion: 0 };
  for (const [item, n] of Object.entries(items) as [ItemId, number][]) out[holdOf(item)] += n * ITEM_VOLUME[item];
  return out;
}

/**
 * Asignación automática: coge naves de carga libres del origen (respetando la
 * reserva y el tope por viaje), primero las que más llenan lo que falta.
 */
export function autoCarriers(p: Pick<Planet, "ships">, need: Holds, maxShips: number, reserve: number): Record<string, number> {
  const free: Record<string, number> = {};
  let total = 0;
  for (const [id, n] of Object.entries(p.ships)) {
    if (n > 0 && isRouteCarrier(id)) {
      free[id] = n;
      total += n;
    }
  }
  let budget = Math.max(0, Math.min(Math.floor(maxShips), total - Math.max(0, Math.floor(reserve))));
  const rem: Holds = { ...need };
  const out: Record<string, number> = {};
  const ids = Object.keys(free).sort();
  while (budget > 0) {
    let best: string | null = null;
    let bestGain = 0;
    for (const id of ids) {
      if ((free[id] ?? 0) <= 0) continue;
      const h = holdsOf({ [id]: 1 });
      const gain = (["general", "combustible", "municion"] as HoldId[]).reduce((a, k) => a + Math.min(Math.max(0, rem[k]), h[k]), 0);
      if (gain > bestGain) {
        best = id;
        bestGain = gain;
      }
    }
    if (!best) break;
    // Coge de golpe las que hacen falta de ese tipo para la bodega que más llena.
    const h = holdsOf({ [best]: 1 });
    const k = (["general", "combustible", "municion"] as HoldId[]).reduce((a, x) => (h[x] > 0 && rem[x] > 0 ? Math.max(a, Math.ceil(rem[x] / h[x])) : a), 1);
    const take = Math.max(1, Math.min(k, free[best]!, budget));
    out[best] = (out[best] ?? 0) + take;
    free[best]! -= take;
    budget -= take;
    for (const x of ["general", "combustible", "municion"] as HoldId[]) rem[x] -= take * h[x];
    if ((["general", "combustible", "municion"] as HoldId[]).every((x) => rem[x] <= 0)) break;
  }
  return out;
}

/** Reparte lo que se quiere llevar en las bodegas: cada una se llena por separado y, si no cabe todo, en proporción. */
export function fillHolds(items: Partial<Record<ItemId, number>>, holds: Holds): { cargo: Resources; goods: Goods; total: number } {
  const cargo = emptyResources();
  const goods: Goods = {};
  for (const [item, n] of Object.entries(items) as [ItemId, number][]) {
    if (isGood(item)) goods[item as GoodId] = n;
    else cargo[item as ResourceId] = n;
  }
  const vol = loadVolumes(cargo, goods);
  const k = (h: HoldId) => (vol[h] > holds[h] ? (vol[h] > 0 ? holds[h] / vol[h] : 0) : 1);
  for (const res of RESOURCES) cargo[res] = Math.floor(cargo[res] * k("general"));
  for (const g of GOODS) {
    if (goods[g] == null) continue;
    const n = Math.floor(goods[g]! * k(holdOf(g)));
    if (n > 0) goods[g] = n;
    else delete goods[g];
  }
  return { cargo, goods, total: RESOURCES.reduce((a, x) => a + cargo[x], 0) + goodsTotal(goods) };
}

export type RoutePlan =
  | { ok: true; ships: Record<string, number>; carriers: Record<string, number>; cargo: Resources; goods: Goods; fuel: number; capacity: number; total: number }
  | { ok: false; reason: RoutePauseReason; detail: string };

export const shipsText = (ships: Record<string, number>) =>
  Object.entries(ships).filter(([, n]) => n > 0).map(([id, n]) => `${n} ${(SHIP_CLASSES[id]?.name ?? id).toLowerCase()}`).join(", ");

/** Bloqueo: un bloqueo orbital en el origen o el destino, o una incursión ya detectada que va hacia ellos (el convoy espera). */
export function routeBlockade(state: GameState, r: Route, t: number): string | null {
  for (const id of [r.from, r.to]) {
    const b = blockadeOf(state, id);
    if (!b) continue;
    const p = state.planets.find((x) => x.id === id);
    return `${b.name} bloquea la órbita de ${p?.name ?? "un asentamiento de la ruta"}: rompe el bloqueo para reanudar la ruta`;
  }
  for (const raid of state.raids) {
    if (raid.planetId !== r.from && raid.planetId !== r.to) continue;
    if (raid.detectedAt > t || raid.arriveAt <= t) continue;
    const p = state.planets.find((x) => x.id === raid.planetId);
    return `Incursión de camino a ${p?.name ?? "un asentamiento de la ruta"}: el convoy espera`;
  }
  return null;
}

/** Plan del próximo viaje: naves, carga y hélix, o por qué no puede salir. */
export function routePlan(state: GameState, r: Route, t = state.now): RoutePlan {
  const from = state.planets.find((x) => x.id === r.from);
  const to = state.planets.find((x) => x.id === r.to);
  if (!from || !to) return { ok: false, reason: "fallo", detail: "El origen o el destino ya no es tuyo" };
  const blockade = routeBlockade(state, r, t);
  if (blockade) return { ok: false, reason: "bloqueo", detail: blockade };
  const escort: Record<string, number> = {};
  for (const [id, n] of Object.entries(r.escort ?? {})) if (n > 0) escort[id] = n;
  const missing = Object.entries(escort).filter(([id, n]) => (from.ships[id] ?? 0) < n);
  if (missing.length) return { ok: false, reason: "sin_escolta", detail: `Faltan en ${from.name}: ${shipsText(Object.fromEntries(missing))}` };
  const leg = legOf(state, { ...r.ships, ...escort }, from.coords, to.coords);

  let carriers: Record<string, number>;
  if (r.assign === "fijas") {
    const lack = Object.entries(r.ships).filter(([id, n]) => n > 0 && (from.ships[id] ?? 0) < n);
    if (lack.length) return { ok: false, reason: "sin_naves", detail: `Faltan en ${from.name}: ${shipsText(Object.fromEntries(lack))}` };
    carriers = { ...r.ships };
  } else {
    // Primero se mira lo que hay que llevar con el hélix de la flota más grande posible (conservador).
    const all = autoCarriers(from, { general: Infinity, combustible: Infinity, municion: Infinity }, r.maxShips ?? LOGISTICS.defaultMaxShips, r.reserve ?? 0);
    if (Object.keys(all).length === 0) {
      const reserve = r.reserve ?? 0;
      return { ok: false, reason: "sin_naves", detail: reserve > 0 ? `No hay naves de carga libres en ${from.name} por encima de la reserva (${reserve})` : `No hay naves de carga libres en ${from.name}` };
    }
    const fuelAll = fuelCost({ ...all, ...escort }, leg.distance, state.research);
    const want = routeWants(state, r, fuelAll * LOGISTICS.fuelTrips);
    if (Object.keys(want.items).length === 0) return nothing(want.blockedByRoom, to);
    carriers = autoCarriers(from, wantVolumes(want.items), r.maxShips ?? LOGISTICS.defaultMaxShips, r.reserve ?? 0);
    if (Object.keys(carriers).length === 0) return { ok: false, reason: "sin_naves", detail: `Ninguna nave libre de ${from.name} tiene bodega para esto` };
  }

  const ships = { ...carriers };
  for (const [id, n] of Object.entries(escort)) ships[id] = (ships[id] ?? 0) + n;
  const fuel = Math.ceil(fuelCost(ships, leg.distance, state.research));
  if (fuelStock(from) < fuel) return { ok: false, reason: "sin_helix", detail: `El viaje gasta ${fuel.toLocaleString("es")} de hélix y en ${from.name} hay ${Math.floor(fuelStock(from)).toLocaleString("es")}` };
  const want = routeWants(state, r, fuel * LOGISTICS.fuelTrips);
  if (Object.keys(want.items).length === 0) return nothing(want.blockedByRoom, to);

  const holds = holdsOf(carriers);
  const { cargo, goods, total } = fillHolds(want.items, holds);
  const capacity = holds.general + holds.combustible + holds.municion;
  if (total <= 0) return { ok: false, reason: "sin_naves", detail: "Las naves de la ruta no tienen bodega para lo que hay que llevar" };
  if (!want.urgent && total < Math.min(LOGISTICS.minLoad, capacity * LOGISTICS.minLoadShare)) return nothing(false, to);
  return { ok: true, ships, carriers, cargo, goods, fuel, capacity, total };
}

function nothing(full: boolean, to: Planet): RoutePlan {
  return full
    ? { ok: false, reason: "destino_lleno", detail: `Los almacenes de ${to.name} están llenos` }
    : { ok: false, reason: "nada", detail: "No hay suficiente que llevar: espera a que se acumule" };
}

/** Compatibilidad con la v1: la carga del próximo viaje. */
export function routeLoad(state: GameState, r: Route): { cargo: Resources; goods: Goods; fuel: number; capacity: number } {
  const plan = routePlan(state, r);
  return plan.ok ? plan : { cargo: emptyResources(), goods: {}, fuel: 0, capacity: holdsOf(r.ships).general };
}

// ───────────────────────────── Viajes ─────────────────────────────

export function pauseRoute(state: GameState, r: Route, t: number, reason: RoutePauseReason, detail: string) {
  r.nextTryAt = t + (LOGISTICS.retryH * HOUR) / state.speed;
  if (r.pause?.reason === reason) r.pause.detail = detail;
  else r.pause = { reason, detail, since: t };
}

/** Intenta sacar el próximo viaje de la ruta en el instante `t`. */
export function launchRoute(state: GameState, r: Route, t: number) {
  if (r.center) return launchCenter(state, r, t);
  r.nextTryAt = null;
  if (!r.active || r.missionId != null) return;
  if (!state.planets.some((x) => x.id === r.from) || !state.planets.some((x) => x.id === r.to)) {
    r.active = false;
    r.pause = { reason: "fallo", detail: "El origen o el destino ya no es tuyo", since: t };
    return;
  }
  const plan = routePlan(state, r, t);
  if (!plan.ok) return pauseRoute(state, r, t, plan.reason, plan.detail);
  const res = launchMission(state, r.from, "transporte", { type: "orbita", planetId: r.to }, plan.ships, { cargo: plan.cargo, goods: plan.goods });
  if (!res.ok) return pauseRoute(state, r, t, /hélix/.test(res.reason) ? "sin_helix" : "fallo", res.reason);
  res.value.routeId = r.id;
  r.missionId = res.value.id;
  r.trips++;
  r.sent = (r.sent ?? 0) + plan.total;
  r.pause = null;
}

export interface RouteSpec {
  from: string;
  to: string;
  rules: RouteRule[];
  assign?: Route["assign"];
  ships?: Record<string, number>;
  maxShips?: number;
  reserve?: number;
  escort?: Record<string, number>;
}

/** Revisa reglas, naves y escolta de una ruta (sin tocar la partida). */
function checkSpec(state: GameState, spec: RouteSpec, flying = false): Result<Omit<Route, "id" | "owner" | "active" | "missionId" | "nextTryAt" | "trips">> {
  const a = state.planets.find((x) => x.id === spec.from);
  const b = state.planets.find((x) => x.id === spec.to);
  if (!a || !b) return fail("Elige dos asentamientos tuyos");
  if (a.id === b.id) return fail("El origen y el destino son el mismo");
  const rules: RouteRule[] = [];
  const seen = new Set<string>();
  for (const x of spec.rules ?? []) {
    if (x.item !== "bienes" && !(RESOURCES as readonly string[]).includes(x.item) && !(GOODS as readonly string[]).includes(x.item)) return fail("Recurso desconocido");
    if (x.mode !== "exportar" && x.mode !== "importar") return fail("Regla no válida");
    if (x.item === "bienes" && x.mode !== "exportar") return fail("«Todos los bienes» solo se exporta");
    if (seen.has(x.item)) return fail(`${routeItemName(x.item)} tiene dos reglas: deja una`);
    seen.add(x.item);
    const level = Math.floor(Number(x.level) || 0);
    if (level < 0) return fail("Los niveles no pueden ser negativos");
    rules.push({ item: x.item, mode: x.mode, level });
  }
  if (rules.length === 0) return fail("Añade al menos una regla (qué exportar o importar)");
  const assign = spec.assign ?? "fijas";
  const ships: Record<string, number> = {};
  if (assign === "fijas") {
    for (const [id, n] of Object.entries(spec.ships ?? {})) if (n > 0) ships[id] = Math.floor(n);
    if (Object.keys(ships).length === 0) return fail("Elige las naves de carga de la ruta");
    for (const [id, n] of Object.entries(ships)) {
      if (!isRouteCarrier(id)) return fail(`${SHIP_CLASSES[id]?.name ?? id} no sirve para llevar carga`);
      if (!flying && (a.ships[id] ?? 0) < n) return fail(`No hay ${n} ${SHIP_CLASSES[id]!.name.toLowerCase()} en ${a.name}`);
    }
  }
  const maxShips = Math.floor(spec.maxShips ?? LOGISTICS.defaultMaxShips);
  const reserve = Math.floor(spec.reserve ?? 0);
  if (assign === "auto" && !(maxShips >= 1)) return fail("El tope de naves por viaje tiene que ser 1 o más");
  if (assign === "auto" && !(reserve >= 0)) return fail("La reserva no puede ser negativa");
  const escort: Record<string, number> = {};
  for (const [id, n] of Object.entries(spec.escort ?? {})) if (n > 0) escort[id] = Math.floor(n);
  for (const id of Object.keys(escort)) if (!isRouteEscort(id)) return fail(`${SHIP_CLASSES[id]?.name ?? id} no sirve de escolta`);
  const out: Omit<Route, "id" | "owner" | "active" | "missionId" | "nextTryAt" | "trips"> = { from: a.id, to: b.id, rules, assign, ships };
  if (assign === "auto") {
    out.maxShips = maxShips;
    out.reserve = reserve;
  }
  if (Object.keys(escort).length) out.escort = escort;
  return { ok: true, value: out };
}

/** Crea una ruta logística entre dos asentamientos propios e intenta el primer viaje. */
export function createRoute(state: GameState, spec: RouteSpec, nowMs: number): Result<Route> {
  advance(state, nowMs);
  const lock = routeLock(state);
  if (lock) return fail(lock);
  const check = checkSpec(state, spec);
  if (!check.ok) return check;
  const limit = routeLimit(state);
  if (activeRoutes(state) >= limit) return fail(`Como mucho ${limit} rutas activas (sube Comercio interestelar o el Alto Mando)`);
  const owner = getPlanet(state, spec.from).owner;
  const r: Route = { id: state.nextId++, owner, ...check.value, active: true, missionId: null, nextTryAt: null, pause: null, trips: 0, sent: 0 };
  state.routes.push(r);
  launchRoute(state, r, state.now);
  return { ok: true, value: r };
}

/** Cambia las reglas, las naves o la escolta de una ruta (vale desde el próximo viaje). */
export function editRoute(state: GameState, routeId: number, spec: Omit<RouteSpec, "from" | "to">, nowMs: number): Result<Route> {
  advance(state, nowMs);
  const r = state.routes.find((x) => x.id === routeId && !x.center);
  if (!r || !r.active) return fail("Esa ruta ya no existe");
  // Con el convoy fuera, sus naves no están en el origen: no se cuentan al revisar.
  const check = checkSpec(state, { ...spec, from: r.from, to: r.to }, r.missionId != null);
  if (!check.ok) return check;
  delete r.maxShips;
  delete r.reserve;
  delete r.escort;
  Object.assign(r, check.value);
  if (r.missionId == null) launchRoute(state, r, state.now);
  return { ok: true, value: r };
}

/** Para una ruta: el viaje en curso termina y las naves se quedan en el origen. */
export function stopRoute(state: GameState, routeId: number, nowMs: number): boolean {
  advance(state, nowMs);
  const r = state.routes.find((x) => x.id === routeId && !x.center);
  if (!r) return false;
  r.active = false;
  r.nextTryAt = null;
  if (r.missionId == null) state.routes.splice(state.routes.indexOf(r), 1);
  return true;
}

/** Una misión de ruta aterriza: si la ruta sigue activa y volvió al origen, sale otra vez. */
export function routeLanded(state: GameState, m: Mission, at: number) {
  if (m.routeId == null) return;
  const r = state.routes.find((x) => x.id === m.routeId);
  if (!r || r.missionId !== m.id) return;
  r.missionId = null;
  if (!r.active) {
    state.routes.splice(state.routes.indexOf(r), 1);
    return;
  }
  launchRoute(state, r, at);
}

/** Próximo reintento de una ruta en pausa. */
export function routesNextEvent(state: GameState): number {
  let next = centersNextEvent(state);
  for (const r of state.routes) if (r.active && r.missionId == null && r.nextTryAt != null && r.nextTryAt < next) next = r.nextTryAt;
  return next;
}

/** Reintenta las rutas en pausa cuya hora ya llegó. */
export function processRoutesAt(state: GameState, t: number): boolean {
  let changed = processCentersAt(state, t);
  for (const r of state.routes) {
    if (r.active && r.missionId == null && r.nextTryAt != null && r.nextTryAt <= t) {
      launchRoute(state, r, r.nextTryAt);
      changed = true;
    }
  }
  return changed;
}

/**
 * Fase 9: riesgo de emboscada pirata por viaje de una ruta (con su escolta),
 * con sus partes para explicarlo: seguridad del tramo, nidos cerca y escolta.
 */
export function routeRisk(state: GameState, r: Pick<Route, "from" | "to" | "escort">) {
  const a = state.planets.find((x) => x.id === r.from);
  const b = state.planets.find((x) => x.id === r.to);
  if (!a || !b) return null;
  const escort = Object.entries(r.escort ?? {}).filter(([id]) => isWarship(id)).reduce((s, [id, n]) => s + n * Math.max(0.1, SHIP_CLASSES[id]!.sizePoints), 0);
  return { ...convoyRiskParts(state, a.coords, b.coords, escort), escortPoints: escort, blockade: blockadeOf(state, a.id) ?? blockadeOf(state, b.id) ?? null };
}

/** Convoyes de las rutas en vuelo (para la pantalla de Logística). */
export function routeConvoys(state: GameState): { route: Route; mission: Mission }[] {
  const out: { route: Route; mission: Mission }[] = [];
  for (const r of state.routes) {
    const m = r.missionId != null ? state.missions.find((x) => x.id === r.missionId) : undefined;
    if (m) out.push({ route: r, mission: m });
  }
  return out;
}
