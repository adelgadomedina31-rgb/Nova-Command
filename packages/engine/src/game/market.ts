/**
 * Fase 5: mercados regionales y centros de comercio de Vanguardia, órdenes de
 * compra y venta, contratos, rutas automáticas de cargueros, comerciante de
 * recursos y reprocesado (documento: "Mercado y comercio", "Centros de
 * comercio de Vanguardia").
 *
 * Los precios no se guardan: salen de la semilla y de la hora (vaivenes
 * suaves de varios días), más el efecto de tus propias compras y ventas, que
 * se desvanece con el tiempo. Así el mercado se mueve aunque no juegues.
 */
import { depotRoom } from "./army";
import { RESOURCES, emptyResources, type ResourceId, type Resources } from "../data/buildings";
import { GOODS, ITEMS, ITEM_NAMES, ITEM_VOLUME, MUNITION_LINE, REF_PRICE, TRADE, holdOf, isGood, type GoodId, type Goods, type HoldId, type ItemId } from "../data/goods";
import { PRODUCTION_BY_ID } from "../data/production";
import { SHIP_CLASSES } from "../data/ships";
import { GALAXIES, SYSTEMS_PER_GALAXY, region, regionOf, type Security } from "../data/universe";
import { createRng } from "../rng";
import { advance } from "./economy";
import { addStock, freeStock, goodsTotal } from "./industry";
import { cargoCapacity, distance, fuelCost, holdsOf, launchMission, legOf, loadVolumes, missionAllows, type FleetCheck } from "./fleet";
import { getPlanet, homePlanet, pushLog, type Contract, type GameState, type MarketOrder, type Mission, type Planet, type Route } from "./state";

const HOUR = 3_600_000;
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];

type Result<T = true> = { ok: true; value: T } | { ok: false; reason: string };
const fail = (reason: string) => ({ ok: false as const, reason });

// ───────────────────────────── Estaciones ─────────────────────────────

export interface Station {
  id: string;
  name: string;
  galaxy: number;
  system: number;
  position: number;
  region: number;
  regionName: string;
  security: Security;
  /** Centro de comercio de Vanguardia: zona segura, impuesto bajo y más volumen. */
  vanguard: boolean;
}

const stationCache = new Map<string, Station[]>();

/** Todas las estaciones de mercado: una por región y un centro de Vanguardia por galaxia. */
export function stations(state: GameState): Station[] {
  const home = homePlanet(state).coords;
  const key = `${state.seed}:${home.galaxy}:${home.system}`;
  const hit = stationCache.get(key);
  if (hit) return hit;
  const out: Station[] = [];
  for (let g = 1; g <= GALAXIES; g++) {
    for (let r = 1; r <= 5; r++) {
      const reg = region(state.seed, g, r, home);
      const rng = createRng(state.seed ^ (g * 977 + r * 131 + 0x3a7));
      const span = reg.lastSystem - reg.firstSystem;
      const system = Math.min(reg.lastSystem, reg.firstSystem + 5 + rng.int(Math.max(1, span - 10)));
      out.push({
        id: `m${g}-${r}`, name: `Mercado de ${reg.name}`, galaxy: g, system, position: 8, region: r, regionName: reg.name,
        security: reg.security, vanguard: false,
      });
    }
    const vs = Math.ceil(SYSTEMS_PER_GALAXY / 2);
    const vr = regionOf(vs);
    const vreg = region(state.seed, g, vr, home);
    out.push({
      id: `v${g}`, name: `Centro Vanguardia ${ROMAN[g - 1]}`, galaxy: g, system: vs, position: 8, region: vr, regionName: vreg.name,
      security: "alta", vanguard: true,
    });
  }
  stationCache.set(key, out);
  return out;
}

export function stationById(state: GameState, id: string): Station | undefined {
  return stations(state).find((s) => s.id === id);
}

/** El mercado regional al que se conecta el puerto de un asentamiento. */
export function localStation(state: GameState, p: Planet): Station {
  return stationById(state, `m${p.coords.galaxy}-${regionOf(p.coords.system)}`)!;
}

export const stationCoords = (s: Station) => ({ galaxy: s.galaxy, system: s.system, position: s.position });

// ───────────────────────────── Precios ─────────────────────────────

const hashStr = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const rngFor = (state: GameState, ...parts: (string | number)[]) => createRng((state.seed ^ hashStr(parts.join("|"))) >>> 0);

/** Horas de partida transcurridas (velocidad del universo incluida). */
const gameHours = (state: GameState, t: number) => ((t - state.createdAt) * state.speed) / HOUR;

/** Cuánto más caro o barato es un bien en una región (excedente o escasez), fijo para toda la partida. */
function regionalFactor(state: GameState, st: Station, item: ItemId): number {
  if (st.vanguard) return 1;
  const r = rngFor(state, "factor", st.id, item);
  return 0.72 + 0.66 * r.next();
}

/** Vaivén del precio: una onda de 2 a 5 días de partida y un ruido suave cada 12 horas. */
function drift(state: GameState, st: Station, item: ItemId, gh: number): number {
  const r = rngFor(state, "onda", st.id, item);
  const period = 48 + 72 * r.next();
  const phase = 2 * Math.PI * r.next();
  const noise = (b: number) => rngFor(state, "ruido", st.id, item, b).next() * 2 - 1;
  const b = Math.floor(gh / 12);
  const f = gh / 12 - b;
  const n = noise(b) * (1 - f) + noise(b + 1) * f;
  const amp = st.vanguard ? 0.5 : 1;
  return 1 + amp * (0.1 * Math.sin((2 * Math.PI * gh) / period + phase) + 0.05 * n);
}

const impactKey = (stationId: string, item: ItemId) => `${stationId}:${item}`;

/** Efecto de tus compras y ventas en el precio (en escala logarítmica), ya desvanecido hasta `t`. */
function impactAt(state: GameState, stationId: string, item: ItemId, t: number): number {
  const i = state.market?.impact?.[impactKey(stationId, item)];
  if (!i) return 0;
  const h = ((t - i.at) * state.speed) / HOUR;
  return i.v * 0.5 ** (Math.max(0, h) / TRADE.impactHalfLifeH);
}

function setImpact(state: GameState, stationId: string, item: ItemId, v: number, t: number) {
  const k = impactKey(stationId, item);
  if (Math.abs(v) < 1e-4) delete state.market.impact[k];
  else state.market.impact[k] = { v: Math.max(-1.2, Math.min(1.2, v)), at: t };
}

/** Unidades que hacen falta para mover el precio de un bien en una estación. */
const depthUnits = (st: Station, item: ItemId) => (TRADE.depthCredits * (st.vanguard ? TRADE.vanguardDepth : 1)) / REF_PRICE[item];

export interface Quote {
  /** Precio medio, de compra (pagas) y de venta (cobras), por unidad y antes de impuestos. */
  mid: number;
  buy: number;
  sell: number;
}

export function quote(state: GameState, stationId: string, item: ItemId, t = state.now): Quote {
  const st = stationById(state, stationId)!;
  const mid =
    REF_PRICE[item] * regionalFactor(state, st, item) * TRADE.securityPremium[st.security] * drift(state, st, item, gameHours(state, t)) *
    Math.exp(impactAt(state, stationId, item, t));
  return { mid, buy: mid * (1 + TRADE.spread), sell: mid * (1 - TRADE.spread) };
}

/** Impuesto de una estación (el puerto propio lo rebaja un poco en su mercado regional). */
export function taxRate(state: GameState, stationId: string, port?: Planet): number {
  const st = stationById(state, stationId)!;
  if (st.vanguard) return TRADE.vanguardTax;
  const portLvl = port ? port.buildings.puerto_comercial ?? 0 : 0;
  return Math.max(TRADE.minTax, TRADE.regionalTax - TRADE.taxPerCommerce * (state.research.comercio ?? 0) - 0.003 * portLvl);
}

/**
 * Ejecuta una compra (q > 0) o venta (q < 0) al precio de mercado con su
 * deslizamiento: el precio se mueve mientras operas. Devuelve el precio medio
 * por unidad, antes de impuestos.
 */
function fill(state: GameState, stationId: string, item: ItemId, q: number, t: number): number {
  const st = stationById(state, stationId)!;
  const base = quote(state, stationId, item, t);
  const v0 = impactAt(state, stationId, item, t);
  const d = (0.5 * q) / depthUnits(st, item);
  const slip = Math.abs(d) < 1e-9 ? 1 : (Math.exp(d) - 1) / d;
  setImpact(state, stationId, item, v0 + d, t);
  return (q > 0 ? base.buy : base.sell) * slip;
}

/** Precio medio estimado de una operación (sin hacerla), para la interfaz. */
export function estimate(state: GameState, stationId: string, item: ItemId, q: number, t = state.now): number {
  const st = stationById(state, stationId)!;
  const base = quote(state, stationId, item, t);
  const d = (0.5 * q) / depthUnits(st, item);
  const slip = Math.abs(d) < 1e-9 ? 1 : (Math.exp(d) - 1) / d;
  return (q > 0 ? base.buy : base.sell) * slip;
}

/** Cuántas unidades se pueden comprar con unos créditos (con impuesto y deslizamiento). */
function affordableUnits(state: GameState, stationId: string, item: ItemId, want: number, credits: number, tax: number, t: number): number {
  const cost = (n: number) => n * estimate(state, stationId, item, n, t) * (1 + tax);
  let lo = 0;
  let hi = Math.floor(want);
  if (hi <= 0) return 0;
  if (cost(hi) <= credits + 1e-6) return hi;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (cost(mid) <= credits + 1e-6) lo = mid;
    else hi = mid;
  }
  return lo;
}

// ───────────────────────────── Puerto: compra y venta al momento ─────────────────────────────

export function portLock(state: GameState, p: Planet): string | null {
  if ((state.research.comercio ?? 0) < 1) return "Investiga Comercio interestelar 1";
  if ((p.buildings.puerto_comercial ?? 0) < 1) return "Construye un Puerto comercial en este asentamiento";
  return null;
}

export interface TradeDone {
  units: number;
  /** Precio medio por unidad antes de impuestos, y créditos que entraron (+) o salieron (−). */
  price: number;
  credits: number;
}

/**
 * Compra o vende al momento en el mercado regional desde el puerto de un
 * asentamiento. Lo comprado llega al asentamiento (aunque supere sus almacenes).
 */
export function portTrade(state: GameState, planetId: string, item: ItemId, side: "compra" | "venta", qty: number, nowMs: number): Result<TradeDone> {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const lock = portLock(state, p);
  if (lock) return fail(lock);
  if (!ITEMS.includes(item)) return fail("Bien desconocido");
  let n = Math.floor(qty);
  if (!(n > 0)) return fail("Elige una cantidad");
  const st = localStation(state, p);
  const tax = taxRate(state, st.id, p);
  if (side === "venta") {
    n = Math.min(n, Math.floor(freeStock(p, item)));
    if (n <= 0) return fail(`No hay ${ITEM_NAMES[item].toLowerCase()} para vender`);
    const price = fill(state, st.id, item, -n, state.now);
    const credits = n * price * (1 - tax);
    addStock(p, item, -n);
    state.credits += credits;
    return { ok: true, value: { units: n, price, credits } };
  }
  const line = MUNITION_LINE[item as GoodId];
  if (line) {
    n = Math.min(n, Math.floor(depotRoom(p, line)));
    if (n <= 0) return fail("El depósito de munición está lleno");
  }
  n = affordableUnits(state, st.id, item, n, state.credits, tax, state.now);
  if (n <= 0) return fail("No tienes créditos suficientes");
  const price = fill(state, st.id, item, n, state.now);
  const cost = n * price * (1 + tax);
  state.credits = Math.max(0, state.credits - cost);
  addStock(p, item, n);
  return { ok: true, value: { units: n, price, credits: -cost } };
}

// ───────────────────────────── Órdenes ─────────────────────────────

/**
 * Deja una orden a precio fijo en el mercado regional del puerto. La venta
 * aparta la mercancía; la compra aparta los créditos. Se cruzan cada hora de
 * partida si el mercado llega a tu precio, poco a poco.
 */
export function placeOrder(
  state: GameState, planetId: string, item: ItemId, side: "compra" | "venta", qty: number, price: number, nowMs: number,
): Result<MarketOrder> {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const lock = portLock(state, p);
  if (lock) return fail(lock);
  if (!ITEMS.includes(item)) return fail("Bien desconocido");
  const n = Math.floor(qty);
  if (!(n > 0)) return fail("Elige una cantidad");
  if (!(price > 0)) return fail("Elige un precio");
  if (state.market.orders.length >= TRADE.maxOrders) return fail(`Como mucho ${TRADE.maxOrders} órdenes a la vez`);
  const st = localStation(state, p);
  const tax = taxRate(state, st.id, p);
  let reserved = 0;
  if (side === "venta") {
    if (freeStock(p, item) + 1e-9 < n) return fail(`No hay ${n.toLocaleString("es")} de ${ITEM_NAMES[item].toLowerCase()}`);
    addStock(p, item, -n);
  } else {
    reserved = n * price * (1 + tax);
    if (state.credits + 1e-6 < reserved) return fail(`Faltan ${Math.ceil(reserved - state.credits).toLocaleString("es")} créditos`);
    state.credits -= reserved;
  }
  const o: MarketOrder = { id: state.nextId++, planetId, stationId: st.id, item, side, qty: n, filled: 0, price, tax, reserved, createdAt: state.now };
  state.market.orders.push(o);
  return { ok: true, value: o };
}

/** Retira una orden: vuelve lo que no se cruzó (mercancía o créditos). */
export function cancelOrder(state: GameState, orderId: number, nowMs: number): boolean {
  advance(state, nowMs);
  const i = state.market.orders.findIndex((o) => o.id === orderId);
  if (i < 0) return false;
  const o = state.market.orders[i]!;
  const p = state.planets.find((x) => x.id === o.planetId);
  if (o.side === "venta" && p) addStock(p, o.item, o.qty - o.filled);
  else state.credits += o.reserved;
  state.market.orders.splice(i, 1);
  return true;
}

const tickMs = (state: GameState) => HOUR / state.speed;

function orderTick(state: GameState, t: number) {
  for (const o of [...state.market.orders]) {
    const p = state.planets.find((x) => x.id === o.planetId);
    const st = stationById(state, o.stationId);
    if (!st) continue;
    const q = quote(state, o.stationId, o.item, t);
    const crosses = o.side === "venta" ? q.sell >= o.price : q.buy <= o.price;
    if (!crosses) continue;
    const step = Math.max(1, Math.ceil(depthUnits(st, o.item) * TRADE.orderFillShare));
    const n = Math.min(o.qty - o.filled, step);
    if (n <= 0) continue;
    fill(state, o.stationId, o.item, o.side === "venta" ? -n : n, t);
    o.filled += n;
    if (o.side === "venta") state.credits += n * o.price * (1 - o.tax);
    else {
      const cost = n * o.price * (1 + o.tax);
      o.reserved = Math.max(0, o.reserved - cost);
      if (p) addStock(p, o.item, n);
    }
    if (o.filled >= o.qty) {
      if (o.side === "compra") state.credits += o.reserved;
      state.market.orders.splice(state.market.orders.indexOf(o), 1);
      pushLog(state, { at: t, type: "orden_completada", orderId: o.id, item: o.item, side: o.side, qty: o.qty });
    }
  }
}

// ───────────────────────────── Contratos ─────────────────────────────

const CONTRACT_WINDOW_H = 24;

/** Día de partida del tablón de contratos. */
export const contractWindow = (state: GameState, t = state.now) => Math.floor(gameHours(state, t) / CONTRACT_WINDOW_H);

const roundTo = (n: number, step: number) => Math.max(step, Math.round(n / step) * step);

/** Contratos que ofrece hoy el tablón (los que no has aceptado ya). Cambian cada día de partida. */
export function contractBoard(state: GameState, t = state.now): Contract[] {
  const w = contractWindow(state, t);
  const rng = rngFor(state, "contratos", w);
  const home = homePlanet(state).coords;
  const near = stations(state).filter((s) => s.galaxy === home.galaxy);
  const H = (h: number) => (h * HOUR) / state.speed;
  const out: Contract[] = [];
  const goodsOk = (state.research.comercio ?? 0) >= 2;
  for (let i = 0; i < 3; i++) {
    const pool: ItemId[] = goodsOk ? [...ITEMS] : [...RESOURCES];
    const item = pool[rng.int(pool.length)]!;
    const value = 15_000 + rng.int(45_000) * (1 + w / 20);
    const qty = roundTo(value / REF_PRICE[item], REF_PRICE[item] >= 20 ? 10 : 500);
    const st = near[rng.int(near.length)]!;
    const far = Math.min(1, distance(home, stationCoords(st)) / 40_000);
    const reward = Math.round(qty * REF_PRICE[item] * (1.3 + 0.3 * rng.next() + 0.4 * far) * (st.security === "sin_ley" ? 1.3 : st.security === "baja" ? 1.1 : 1));
    out.push({
      id: `${w}-${i}`, kind: "entrega", title: `Entrega de ${ITEM_NAMES[item].toLowerCase()} en ${st.name}`, item, qty, stationId: st.id,
      reward, durationMs: H(72),
    });
  }
  const nests = state.nests.filter((n) => n.destroyedAt === null);
  if (nests.length) {
    const n = nests[rng.int(nests.length)]!;
    out.push({
      id: `${w}-3`, kind: "caza", title: `Recompensa por ${n.name}`, nestId: n.id,
      reward: Math.round(2500 * n.tier * n.tier * Math.max(1, n.growth)), durationMs: H(96),
    });
  }
  const taken = new Set(state.contracts.map((c) => c.id));
  return out.filter((c) => !taken.has(c.id));
}

export const activeContracts = (state: GameState) => state.contracts.filter((c) => c.status === "activo");

export function acceptContract(state: GameState, contractId: string, nowMs: number): Result<Contract> {
  advance(state, nowMs);
  if ((state.research.comercio ?? 0) < 1) return fail("Investiga Comercio interestelar 1");
  if (activeContracts(state).length >= TRADE.maxContracts) return fail(`Como mucho ${TRADE.maxContracts} contratos a la vez`);
  const c = contractBoard(state).find((x) => x.id === contractId);
  if (!c) return fail("Ese contrato ya no está en el tablón");
  const taken: Contract = { ...c, acceptedAt: state.now, deadline: state.now + c.durationMs, status: "activo" };
  state.contracts.push(taken);
  trimContracts(state);
  return { ok: true, value: taken };
}

export function abandonContract(state: GameState, contractId: string, nowMs: number): boolean {
  advance(state, nowMs);
  const c = state.contracts.find((x) => x.id === contractId && x.status === "activo");
  if (!c) return false;
  c.status = "fallido";
  c.doneAt = state.now;
  return true;
}

function trimContracts(state: GameState) {
  const done = state.contracts.filter((c) => c.status !== "activo");
  if (done.length > 12) {
    const drop = new Set(done.slice(0, done.length - 12));
    state.contracts = state.contracts.filter((c) => !drop.has(c));
  }
}

function completeContract(state: GameState, c: Contract, t: number) {
  c.status = "cumplido";
  c.doneAt = t;
  state.credits += c.reward;
  pushLog(state, { at: t, type: "contrato_cumplido", contractId: c.id, title: c.title, reward: c.reward });
}

function processContracts(state: GameState, t: number): boolean {
  let changed = false;
  for (const c of activeContracts(state)) {
    if (c.kind === "caza") {
      const n = state.nests.find((x) => x.id === c.nestId);
      if (n && n.destroyedAt !== null && n.destroyedAt >= (c.acceptedAt ?? 0) && n.destroyedAt <= t) {
        completeContract(state, c, n.destroyedAt);
        changed = true;
        continue;
      }
    }
    if (c.deadline != null && c.deadline <= t) {
      c.status = "fallido";
      c.doneAt = c.deadline;
      pushLog(state, { at: c.deadline, type: "contrato_fallido", contractId: c.id, title: c.title });
      changed = true;
    }
  }
  if (changed) trimContracts(state);
  return changed;
}

// ───────────────────────────── Carga de una misión ─────────────────────────────

const carried = (m: Mission, item: ItemId) => (isGood(item) ? m.goods?.[item] ?? 0 : m.cargo[item as ResourceId]);
function addCarried(m: Mission, item: ItemId, n: number) {
  if (isGood(item)) {
    m.goods ??= {};
    const v = (m.goods[item] ?? 0) + n;
    if (v <= 1e-9) delete m.goods[item];
    else m.goods[item] = v;
  } else m.cargo[item as ResourceId] += n;
}
export const missionLoad = (m: Pick<Mission, "cargo" | "goods">) => m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3 + goodsTotal(m.goods);

/**
 * Un convoy llega a una estación (ya resuelta la posible emboscada): entrega
 * los contratos de esa estación, vende la carga y compra lo pedido con los
 * créditos del imperio hasta llenar la bodega. Devuelve el resumen.
 */
export function tradeAtStation(state: GameState, m: Mission, t: number) {
  const st = stationById(state, (m.target as { stationId: string }).stationId)!;
  const sold: Partial<Record<ItemId, number>> = {};
  const bought: Partial<Record<ItemId, number>> = {};
  let credits = 0;
  let contracts = 0;
  for (const c of activeContracts(state)) {
    if (c.kind !== "entrega" || c.stationId !== st.id || !c.item || !c.qty) continue;
    if (carried(m, c.item) + 1e-9 < c.qty) continue;
    addCarried(m, c.item, -c.qty);
    completeContract(state, c, t);
    contracts += c.reward;
  }
  const tax = taxRate(state, st.id);
  if (m.trade?.sellAll !== false) {
    for (const item of ITEMS) {
      const n = Math.floor(carried(m, item));
      if (n <= 0) continue;
      const price = fill(state, st.id, item, -n, t);
      const got = n * price * (1 - tax);
      addCarried(m, item, -n);
      state.credits += got;
      credits += got;
      sold[item] = n;
    }
  }
  // Cada cosa en su bodega: la mena y los materiales en la de carga, el hélix y la munición en las suyas.
  const holds = holdsOf(m.ships, m.damaged);
  const used = loadVolumes(m.cargo, m.goods);
  for (const [item, want] of Object.entries(m.trade?.buy ?? {}) as [ItemId, number][]) {
    const h = holdOf(item);
    const room = Math.floor((holds[h] - used[h]) / ITEM_VOLUME[item]);
    if (!(want > 0) || room <= 0) continue;
    const n = affordableUnits(state, st.id, item, Math.min(want, room), state.credits, tax, t);
    if (n <= 0) continue;
    const price = fill(state, st.id, item, n, t);
    const cost = n * price * (1 + tax);
    state.credits = Math.max(0, state.credits - cost);
    credits -= cost;
    addCarried(m, item, n);
    bought[item] = n;
    used[h] += n * ITEM_VOLUME[item];
  }
  return { sold, bought, credits, contracts };
}

// ───────────────────────────── Rutas automáticas ─────────────────────────────

export const ROUTE_TECH = 3;
const ROUTE_RETRY_H = 2;

export function routeLock(state: GameState): string | null {
  return (state.research.comercio ?? 0) < ROUTE_TECH ? `Investiga Comercio interestelar ${ROUTE_TECH}` : null;
}

/** Carga del próximo viaje: lo que sobra sobre lo que se deja en el origen, hasta llenar la bodega. */
export function routeLoad(state: GameState, r: Route): { cargo: Resources; goods: Goods; fuel: number; capacity: number } {
  const from = getPlanet(state, r.from);
  const to = getPlanet(state, r.to);
  const leg = legOf(state, r.ships, from.coords, to.coords);
  const fuel = Math.ceil(fuelCost(r.ships, leg.distance, state.research));
  const holds = holdsOf(r.ships);
  const capacity = holds.general;
  const cargo = emptyResources();
  const goods: Goods = {};
  for (const res of RESOURCES) cargo[res] = Math.max(0, Math.floor(from.resources[res] - r.keep[res]));
  if (r.goods) {
    for (const g of GOODS) {
      // El hélix del viaje (ida y vuelta) se queda en el origen.
      const n = Math.floor((from.goods?.[g] ?? 0) - (g === "helix" ? fuel * 2 : 0));
      if (n > 0 && holds[holdOf(g)] > 0) goods[g] = n;
    }
  }
  // Cada bodega se llena por separado.
  const vol = loadVolumes(cargo, goods);
  const k = (h: HoldId) => (vol[h] > holds[h] && vol[h] > 0 ? holds[h] / vol[h] : 1);
  const kg = k("general");
  for (const res of RESOURCES) cargo[res] = Math.floor(cargo[res] * kg);
  for (const g of GOODS) if (goods[g]) goods[g] = Math.floor(goods[g]! * k(holdOf(g)));
  return { cargo, goods, fuel, capacity };
}

function launchRoute(state: GameState, r: Route, t: number) {
  r.nextTryAt = null;
  if (!r.active) return;
  const from = state.planets.find((x) => x.id === r.from);
  const to = state.planets.find((x) => x.id === r.to);
  if (!from || !to) {
    r.active = false;
    return;
  }
  const load = routeLoad(state, r);
  const total = RESOURCES.reduce((a, x) => a + load.cargo[x], 0) + goodsTotal(load.goods);
  const ready = Object.entries(r.ships).every(([id, n]) => (from.ships[id] ?? 0) >= n);
  if (!ready || total < Math.min(1000, load.capacity * 0.1)) {
    r.nextTryAt = t + (ROUTE_RETRY_H * HOUR) / state.speed;
    return;
  }
  const res = launchMission(state, r.from, "transporte", { type: "orbita", planetId: r.to }, r.ships, { cargo: load.cargo, goods: load.goods });
  if (!res.ok) {
    r.nextTryAt = t + (ROUTE_RETRY_H * HOUR) / state.speed;
    return;
  }
  res.value.routeId = r.id;
  r.missionId = res.value.id;
  r.trips++;
}

/** Crea una ruta automática de cargueros entre dos asentamientos propios y sale el primer viaje. */
export function createRoute(
  state: GameState, from: string, to: string, ships: Record<string, number>, keep: Resources, goods: boolean, nowMs: number,
): Result<Route> {
  advance(state, nowMs);
  const lock = routeLock(state);
  if (lock) return fail(lock);
  const a = state.planets.find((x) => x.id === from);
  const b = state.planets.find((x) => x.id === to);
  if (!a || !b) return fail("Elige dos asentamientos tuyos");
  if (a.id === b.id) return fail("El origen y el destino son el mismo");
  const chosen: Record<string, number> = {};
  for (const [id, n] of Object.entries(ships)) if (n > 0) chosen[id] = Math.floor(n);
  if (Object.keys(chosen).length === 0) return fail("Elige los cargueros de la ruta");
  for (const [id, n] of Object.entries(chosen)) {
    if (!missionAllows("transporte", id)) return fail(`${SHIP_CLASSES[id]?.name ?? id} no sirve para transportar`);
    if ((a.ships[id] ?? 0) < n) return fail(`No hay ${n} ${SHIP_CLASSES[id]!.name.toLowerCase()} en ${a.name}`);
  }
  if (state.routes.filter((r) => r.active).length >= 5) return fail("Como mucho 5 rutas activas");
  const r: Route = {
    id: state.nextId++, owner: a.owner, from, to, ships: chosen, keep: { ...emptyResources(), ...keep }, goods, active: true, missionId: null, nextTryAt: null, trips: 0,
  };
  state.routes.push(r);
  launchRoute(state, r, state.now);
  return { ok: true, value: r };
}

/** Para una ruta: el viaje en curso termina y los cargueros se quedan en el origen. */
export function stopRoute(state: GameState, routeId: number, nowMs: number): boolean {
  advance(state, nowMs);
  const r = state.routes.find((x) => x.id === routeId);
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

// ───────────────────────────── Reloj del mercado ─────────────────────────────

/** Próximo suceso del mercado: hora de cruzar órdenes, reintento de rutas, plazos de contratos. */
export function marketNextEvent(state: GameState): number {
  if (!state.market) return Infinity;
  let next = Infinity;
  if (state.market.orders.length) next = state.market.lastTick + tickMs(state);
  for (const r of state.routes) if (r.active && r.nextTryAt != null && r.nextTryAt < next) next = r.nextTryAt;
  for (const c of state.contracts) if (c.status === "activo" && c.deadline != null && c.deadline < next) next = c.deadline;
  return next;
}

export function processMarketAt(state: GameState, t: number): boolean {
  if (!state.market) return false;
  let changed = false;
  const step = tickMs(state);
  if (!state.market.orders.length) {
    const k = Math.floor((t - state.createdAt) / step);
    state.market.lastTick = Math.max(state.market.lastTick, state.createdAt + k * step);
  } else {
    while (state.market.lastTick + step <= t + 1e-6) {
      state.market.lastTick += step;
      orderTick(state, state.market.lastTick);
      changed = true;
      if (!state.market.orders.length) break;
    }
  }
  for (const r of state.routes) {
    if (r.active && r.missionId == null && r.nextTryAt != null && r.nextTryAt <= t) {
      launchRoute(state, r, r.nextTryAt);
      changed = true;
    }
  }
  if (processContracts(state, t)) changed = true;
  return changed;
}

// ───────────────────────────── Comerciante y reprocesado ─────────────────────────────

/** Comerciante: cambia un recurso básico por otro al precio de referencia, perdiendo una parte. En cualquier asentamiento. */
export function merchantQuote(from: ResourceId, to: ResourceId, amount: number): number {
  if (from === to) return 0;
  return Math.floor((amount * REF_PRICE[from] * (1 - TRADE.merchantFee)) / REF_PRICE[to]);
}

export function merchantTrade(state: GameState, planetId: string, from: ResourceId, to: ResourceId, amount: number, nowMs: number): Result<number> {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  if (!RESOURCES.includes(from) || !RESOURCES.includes(to) || from === to) return fail("Elige dos recursos distintos");
  const n = Math.floor(amount);
  if (!(n > 0)) return fail("Elige una cantidad");
  if (p.resources[from] + 1e-9 < n) return fail("No tienes tanto");
  const got = merchantQuote(from, to, n);
  if (got <= 0) return fail("Cantidad demasiado pequeña");
  p.resources[from] -= n;
  p.resources[to] += got;
  return { ok: true, value: got };
}

export const reprocessYield = (state: GameState) =>
  Math.min(TRADE.reprocessMax, TRADE.reprocessBase + TRADE.reprocessPerLevel * (state.research.reprocesado ?? 0));

/** Lo que devuelve reprocesar `n` unidades (naves sanas o defensas) en la refinería. */
export function reprocessQuote(state: GameState, unitId: string, n: number): Resources {
  const c = SHIP_CLASSES[unitId];
  const out = emptyResources();
  if (!c) return out;
  const k = reprocessYield(state) * n;
  for (const r of RESOURCES) out[r] = Math.floor(c.cost[r] * k);
  return out;
}

export function reprocess(state: GameState, planetId: string, unitId: string, n: number, nowMs: number): Result<Resources> {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  if ((p.buildings.refineria ?? 0) < 1) return fail("Hace falta una refinería");
  const c = SHIP_CLASSES[unitId];
  if (!c || !PRODUCTION_BY_ID[unitId]) return fail("Eso no se puede reprocesar");
  const k = Math.floor(n);
  if (!(k > 0)) return fail("Elige cuántas");
  const pool = c.immobile && unitId !== "satelite_solar" ? p.defenses : p.ships;
  if ((pool[unitId] ?? 0) < k) return fail(`No hay ${k} ${c.name.toLowerCase()} en buen estado`);
  pool[unitId] = (pool[unitId] ?? 0) - k;
  if (pool[unitId] === 0) delete pool[unitId];
  const got = reprocessQuote(state, unitId, k);
  for (const r of RESOURCES) p.resources[r] += got[r];
  return { ok: true, value: got };
}

export type { FleetCheck };
