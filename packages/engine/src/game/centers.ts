/**
 * Centros principales (guardado v36): el primer edificio de cada luna,
 * colonia y puesto avanzado (data/centers.ts).
 *
 * - Requisito de todo lo demás: sin centro no se construye nada, y cada nivel
 *   abre más edificios.
 * - Cargueros propios: el centro tiene naves de carga que no son del jugador
 *   (no están en `Planet.ships`) y las manda solas al planeta natal con lo que
 *   sobra, cada cierto tiempo o al juntar una cantidad. Es una ruta logística
 *   con `Route.center`: no pide Comercio, no cuenta para el límite de rutas y
 *   el centro pone el hélix. Los vuelos son misiones de verdad: se ven en el
 *   mapa, pueden llevar escolta tuya y los piratas o una civilización en
 *   guerra pueden asaltarlos. Los cargueros perdidos los repone el centro.
 */
import { BUILDINGS, RESOURCES, type BuildingId, type ResourceId } from "../data/buildings";
import { CENTER_EXPORTS, CENTER_OF, centerFleet, centerTier, isCenter } from "../data/centers";
import {
  ENERGY_GOODS, FUEL, INTERMEDIATE_GOODS, ITEM_VOLUME, MUNITION_GOODS, MUNITION_LINE, RARE_GOODS, REFINED_GOODS, STORE_CAT_GOODS, isGood, storeCatOf,
  type ItemId,
} from "../data/goods";
import { depotCapacity } from "./army";
import { advance, batteryCapacity, capacities, storeCapacity, type Requirement } from "./economy";
import { fuelCost, fuelTank, holdsOf, launchMission, legOf } from "./fleet";
import { addStock, freeStock } from "./industry";
import { autoCarriers, fillHolds, isRouteEscort, pauseRoute, routeBlockade, routeWants, shipsText, wantVolumes, type RoutePlan } from "./logistics";
import { blockingNeed } from "./orders";
import { SHIP_CLASSES } from "../data/ships";
import type { CargoGroup, CenterExports, GameState, Mission, Planet, Route, RouteRule } from "./state";

const HOUR = 3_600_000;

/** Nivel del centro principal (0 si no lo hay o es la capital, que no lo necesita). */
export const centerLevel = (p: Planet) => p.buildings[CENTER_OF[p.kind ?? "planeta"]] ?? 0;

/** Requisito de centro de un edificio: sin él no se construye nada en una luna, colonia o puesto. */
export function centerRequirements(p: Planet, b: BuildingId, state?: GameState): Requirement[] {
  if (!state || p.id === state.homeId || isCenter(b)) return [];
  const id = CENTER_OF[p.kind ?? "planeta"];
  const have = centerLevel(p);
  const need = centerTier(b);
  return [{ kind: "edificio", id, label: `${BUILDINGS[id].name} ${need}`, ok: have >= need, have, need }];
}

// ───────────────────────────── Qué se envía ─────────────────────────────

export const CARGO_GROUPS: Record<CargoGroup, { name: string; items: readonly ItemId[] }> = {
  basicos: { name: "Ferrita, silicio y helio-3", items: RESOURCES },
  helix: { name: "Hélix", items: [FUEL] },
  municion: { name: "Munición", items: MUNITION_GOODS },
  menas: { name: "Menas y raros", items: RARE_GOODS },
  intermedios: { name: "Intermedios", items: INTERMEDIATE_GOODS },
  refinados: { name: "Refinados", items: REFINED_GOODS.filter((g) => g !== FUEL) },
  baterias: { name: "Baterías", items: ENERGY_GOODS },
};
export const CARGO_GROUP_IDS = Object.keys(CARGO_GROUPS) as CargoGroup[];

export const defaultExports = (on: boolean, now: number): CenterExports => ({
  on, mode: "tiempo", everyH: CENTER_EXPORTS.everyH, amount: CENTER_EXPORTS.amount, keepPct: CENTER_EXPORTS.keepPct,
  groups: { basicos: true, helix: true, municion: true, menas: true, intermedios: true, refinados: true }, lost: {}, rebuildAt: null, dueAt: now,
});

/** Lo que se queda en el asentamiento de cada cosa: su parte del almacén y lo que espera la próxima obra. */
export function centerKeep(state: GameState, p: Planet, item: ItemId, keepPct: number, need = blockingNeed(state, p)?.cost): number {
  const k = keepPct / 100;
  if (!isGood(item)) return Math.ceil(Math.max(k * capacities(p)[item as ResourceId], need?.[item as ResourceId] ?? 0));
  const line = MUNITION_LINE[item];
  if (line) return Math.ceil(k * depotCapacity(p, line));
  const cat = storeCatOf(item);
  return Math.ceil(cat ? (k * storeCapacity(p, cat)) / STORE_CAT_GOODS[cat].length : k * batteryCapacity(p));
}

export const centerRouteOf = (state: GameState, planetId: string) => state.routes.find((r) => r.center && r.from === planetId);

/** Cargueros del centro que están en casa listos para salir. */
export function centerReady(state: GameState, r: Route): Record<string, number> {
  const p = state.planets.find((x) => x.id === r.from);
  if (!p || !r.center) return {};
  const away = r.missionId != null ? state.missions.find((m) => m.id === r.missionId)?.center ?? {} : {};
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(centerFleet(centerLevel(p)))) {
    const k = n - (r.center.lost[id] ?? 0) - (away[id] ?? 0);
    if (k > 0) out[id] = k;
  }
  return out;
}

/** Plan del próximo envío de un centro, o por qué no puede salir. */
export function centerPlan(state: GameState, r: Route, t = state.now): RoutePlan {
  const from = state.planets.find((x) => x.id === r.from);
  const to = state.planets.find((x) => x.id === r.to);
  const c = r.center;
  if (!from || !to || !c) return { ok: false, reason: "fallo", detail: "El origen o el destino ya no es tuyo" };
  const blockade = routeBlockade(state, r, t);
  if (blockade) return { ok: false, reason: "bloqueo", detail: blockade };
  const escort = r.escort ?? {};
  const missing = Object.entries(escort).filter(([id, n]) => (from.ships[id] ?? 0) < n);
  if (missing.length) return { ok: false, reason: "sin_escolta", detail: `Faltan en ${from.name} para la escolta: ${shipsText(Object.fromEntries(missing))}` };

  const need = blockingNeed(state, from)?.cost;
  const rules: RouteRule[] = CARGO_GROUP_IDS.filter((g) => c.groups[g]).flatMap((g) =>
    CARGO_GROUPS[g].items.map((item) => ({ item, mode: "exportar" as const, level: centerKeep(state, from, item, c.keepPct, need) })),
  );
  const want = routeWants(state, { from: r.from, to: r.to, rules }, 0);
  const ready = Object.values(want.items).reduce((a, n) => a + (n ?? 0), 0);
  // Lo juntado cuenta aunque ahora mismo no quepa todo en el destino: sale con lo que quepa.
  const gathered = c.mode === "cantidad" ? rules.reduce((a, x) => a + Math.max(0, Math.floor(freeStock(from, x.item as ItemId) - x.level)), 0) : Infinity;
  if (ready < CENTER_EXPORTS.minLoad || gathered < c.amount) {
    if (want.blockedByRoom && gathered >= c.amount) return { ok: false, reason: "destino_lleno", detail: `Los almacenes de ${to.name} están llenos` };
    return {
      ok: false, reason: "nada",
      detail: c.mode === "cantidad" ? `Juntando carga: ${gathered.toLocaleString("es")} de ${c.amount.toLocaleString("es")}` : `Nada que enviar por encima de la reserva del ${c.keepPct} %`,
    };
  }

  const fleet = centerReady(state, r);
  const carriers = autoCarriers({ ships: fleet }, wantVolumes(want.items), Infinity, 0);
  if (Object.keys(carriers).length === 0) return { ok: false, reason: "sin_naves", detail: "El centro está reponiendo los cargueros que perdió" };
  const ships = { ...carriers };
  for (const [id, n] of Object.entries(escort)) ships[id] = (ships[id] ?? 0) + n;
  const fuel = Math.ceil(fuelCost(ships, legOf(state, ships, from.coords, to.coords).distance, state.research));
  // El hélix del viaje que no cabe en los tanques propios va en las cisternas y les quita sitio.
  const holds = holdsOf(carriers);
  const spare = Math.max(0, fuel - Math.ceil(fuelTank(ships, [], false)));
  holds.combustible = Math.max(0, holds.combustible - spare * ITEM_VOLUME[FUEL]);
  const load = fillHolds(want.items, holds);
  if (load.total <= 0) return { ok: false, reason: "sin_naves", detail: "Los cargueros del centro no tienen bodega para esto" };
  return { ok: true, ships, carriers, ...load, fuel, capacity: holds.general + holds.combustible + holds.municion };
}

// ───────────────────────────── Vuelos ─────────────────────────────

const retryMs = (state: GameState) => (CENTER_EXPORTS.retryH * HOUR) / state.speed;

/** Intenta sacar el próximo envío del centro en el instante `t`. */
export function launchCenter(state: GameState, r: Route, t: number) {
  r.nextTryAt = null;
  const c = r.center!;
  if (!c.on || r.missionId != null) return;
  if (!state.planets.some((x) => x.id === r.to)) r.to = state.homeId;
  const pause = (reason: Parameters<typeof pauseRoute>[3], detail: string) => {
    pauseRoute(state, r, t, reason, detail);
    r.nextTryAt = t + retryMs(state);
  };
  const plan = centerPlan(state, r, t);
  if (!plan.ok) return pause(plan.reason, plan.detail);
  const from = state.planets.find((x) => x.id === r.from)!;
  // Los cargueros y el hélix los pone el centro: se prestan al asentamiento solo para el despegue.
  for (const [id, n] of Object.entries(plan.carriers)) from.ships[id] = (from.ships[id] ?? 0) + n;
  addStock(from, FUEL, plan.fuel);
  const res = launchMission(state, r.from, "transporte", { type: "orbita", planetId: r.to }, plan.ships, {
    cargo: plan.cargo, goods: plan.goods, fuel: plan.fuel, fleetName: `Cargueros de ${from.name}`,
  });
  if (!res.ok) {
    for (const [id, n] of Object.entries(plan.carriers)) {
      from.ships[id]! -= n;
      if (from.ships[id]! <= 0) delete from.ships[id];
    }
    addStock(from, FUEL, -plan.fuel);
    return pause("fallo", res.reason);
  }
  res.value.routeId = r.id;
  res.value.center = { ...plan.carriers };
  r.missionId = res.value.id;
  r.trips++;
  r.sent = (r.sent ?? 0) + plan.total;
  r.pause = null;
  c.dueAt = t + c.everyH * HOUR;
}

/**
 * Los cargueros de un centro terminan su viaje (vuelven o caen todos): salen
 * de la misión, los perdidos se apuntan para reponerlos y se programa el
 * siguiente envío. Lo que quede en la misión (la escolta) es del jugador.
 */
export function settleCenterShips(state: GameState, m: Mission, at: number) {
  const sent = m.center;
  if (!sent) return;
  delete m.center;
  const r = state.routes.find((x) => x.id === m.routeId);
  for (const [id, n] of Object.entries(sent)) {
    const back = (m.ships[id] ?? 0) + m.damaged.filter((d) => d.id === id).length;
    delete m.ships[id];
    if (r?.center && back < n) r.center.lost[id] = (r.center.lost[id] ?? 0) + n - back;
  }
  m.damaged = m.damaged.filter((d) => !sent[d.id]);
  if (!r?.center || r.missionId !== m.id) return;
  r.missionId = null;
  if (Object.keys(r.center.lost).length > 0) r.center.rebuildAt ??= at + rebuildMs(state);
  if (r.center.on) r.nextTryAt = r.center.mode === "tiempo" ? Math.max(at, r.center.dueAt) : at;
}

const rebuildMs = (state: GameState) => (CENTER_EXPORTS.rebuildH * HOUR) / state.speed;

/** Próximo suceso de los centros: un carguero repuesto (los envíos van con las rutas). */
export function centersNextEvent(state: GameState): number {
  let next = Infinity;
  for (const r of state.routes) if (r.center?.rebuildAt != null && r.center.rebuildAt < next) next = r.center.rebuildAt;
  return next;
}

/** Repone cargueros y da de alta o de baja los envíos según los centros que hay. */
export function processCentersAt(state: GameState, t: number): boolean {
  let changed = false;
  for (const r of [...state.routes]) {
    if (!r.center) continue;
    if (!state.planets.some((p) => p.id === r.from)) {
      state.routes.splice(state.routes.indexOf(r), 1);
      changed = true;
      continue;
    }
    if (r.center.rebuildAt != null && r.center.rebuildAt <= t) {
      const id = Object.keys(r.center.lost)[0];
      if (id) {
        r.center.lost[id]!--;
        if (r.center.lost[id]! <= 0) delete r.center.lost[id];
      }
      r.center.rebuildAt = Object.keys(r.center.lost).length > 0 ? r.center.rebuildAt + rebuildMs(state) : null;
      changed = true;
    }
  }
  for (const p of state.planets) {
    if (p.id === state.homeId || centerLevel(p) <= 0 || centerRouteOf(state, p.id)) continue;
    // Si ya había una ruta tuya de aquí al natal, el centro empieza parado para no mandar lo mismo dos veces.
    const own = state.routes.some((r) => r.active && !r.center && r.from === p.id && r.to === state.homeId);
    state.routes.push({
      id: state.nextId++, owner: p.owner, from: p.id, to: state.homeId, rules: [], assign: "auto", ships: {}, active: true,
      missionId: null, nextTryAt: own ? null : t, pause: null, trips: 0, sent: 0, center: defaultExports(!own, t),
    });
    changed = true;
  }
  return changed;
}

export interface ExportsPatch {
  on?: boolean;
  mode?: CenterExports["mode"];
  everyH?: number;
  amount?: number;
  keepPct?: number;
  groups?: Partial<Record<CargoGroup, boolean>>;
  to?: string;
  escort?: Record<string, number>;
}

/** Cambia los envíos de un centro. Vale desde el próximo viaje: el que está en el aire termina el suyo. */
export function setExports(state: GameState, planetId: string, patch: ExportsPatch, nowMs: number): { ok: true } | { ok: false; reason: string } {
  advance(state, nowMs);
  const r = centerRouteOf(state, planetId);
  if (!r?.center) return { ok: false, reason: "Construye antes el centro principal" };
  const c = r.center;
  const bad = (x: number | undefined, lo: number, hi: number) => x !== undefined && !(x >= lo && x <= hi);
  if (bad(patch.everyH, 0.25, 168)) return { ok: false, reason: "Elige entre un cuarto de hora y 7 días" };
  if (bad(patch.amount, CENTER_EXPORTS.minLoad, 1e9)) return { ok: false, reason: `La cantidad tiene que ser ${CENTER_EXPORTS.minLoad} o más` };
  if (bad(patch.keepPct, 0, 100)) return { ok: false, reason: "La reserva va de 0 a 100 %" };
  if (patch.to !== undefined && (patch.to === planetId || !state.planets.some((p) => p.id === patch.to))) return { ok: false, reason: "Elige otro asentamiento tuyo" };
  const escort: Record<string, number> = {};
  for (const [id, n] of Object.entries(patch.escort ?? {})) {
    if (!(n > 0)) continue;
    if (!isRouteEscort(id)) return { ok: false, reason: `${SHIP_CLASSES[id]?.name ?? id} no sirve de escolta` };
    escort[id] = Math.floor(n);
  }
  if (patch.on !== undefined) c.on = patch.on;
  if (patch.mode) c.mode = patch.mode;
  if (patch.everyH !== undefined) {
    // La próxima salida se recalcula desde la última.
    c.dueAt += (patch.everyH - c.everyH) * HOUR;
    c.everyH = patch.everyH;
  }
  if (patch.amount !== undefined) c.amount = Math.floor(patch.amount);
  if (patch.keepPct !== undefined) c.keepPct = Math.round(patch.keepPct);
  if (patch.groups) c.groups = { ...c.groups, ...patch.groups };
  if (patch.to !== undefined) r.to = patch.to;
  if (patch.escort) {
    if (Object.keys(escort).length > 0) r.escort = escort;
    else delete r.escort;
  }
  if (!c.on) {
    r.nextTryAt = null;
    r.pause = null;
  } else if (r.missionId == null) {
    r.nextTryAt = c.mode === "tiempo" ? Math.max(state.now, c.dueAt) : state.now;
    advance(state, state.now);
  }
  return { ok: true };
}

/** Manda ya lo que haya por encima de la reserva, sin esperar a la hora ni a la cantidad. */
export function exportNow(state: GameState, planetId: string, nowMs: number): { ok: true } | { ok: false; reason: string } {
  advance(state, nowMs);
  const r = centerRouteOf(state, planetId);
  if (!r?.center) return { ok: false, reason: "Construye antes el centro principal" };
  if (r.missionId != null) return { ok: false, reason: "Los cargueros aún están de viaje" };
  const { on, mode } = r.center;
  r.center.on = true;
  r.center.mode = "tiempo";
  launchCenter(state, r, state.now);
  r.center.on = on;
  r.center.mode = mode;
  if (!on) r.nextTryAt = null;
  return r.missionId != null ? { ok: true } : { ok: false, reason: r.pause?.detail ?? "No hay nada que enviar" };
}
