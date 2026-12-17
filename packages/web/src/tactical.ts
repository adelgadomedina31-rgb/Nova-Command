/**
 * Fase 8C: pizarra táctica. A partir de las flotas que preparas (las de este
 * planeta y las que se suman de otros) y de lo que sabes del objetivo, arma lo
 * que se dibuja: cada flota con su composición, el grupo enemigo al que apunta
 * su orden de fuego, los haces de su guerra electrónica con la cobertura
 * estimada, quién protege a quién, quién flanquea y los avisos del plan.
 *
 * Puro: no toca el estado. Las reglas copian las del motor (combat/battle.ts:
 * grupos de cada orden de fuego, cobertura 1 − e^(−potencia/puntos), escolta y
 * flanqueo) para que lo que se ve sea lo que pasará. Pruebas en
 * test/pizarra-tactica.test.ts.
 */
import {
  COMBAT, FIRE_ORDER_TEXT, SHIP_CLASSES, ewarReach, hullClassOf,
  type FireOrder, type FleetStance, type ShipClass,
} from "@nova/engine";
import { SHIP_CAT_ORDER, battleCat, unitValue, type BattleCat } from "./report-summary";

/** Una flota del plan tal como la tiene el envío. */
export interface BoardFleetInput {
  /** Clave estable en la pizarra ("d0", "r12", "a5"). */
  id: string;
  name: string;
  /** Planeta de salida si no es el del envío. */
  origin?: string;
  ships: Record<string, number>;
  fireOrder: FireOrder;
  stance: FleetStance;
  /** Con «proteger»: id (en la pizarra) de la flota protegida. */
  protects?: string;
  flagship?: string;
  /** Se pueden cambiar sus órdenes desde la pizarra (no las de una flota ya en camino). */
  editable: boolean;
}

/** Lo que sabes del objetivo. Sin naves ni defensas: no hay datos. */
export interface BoardEnemyInput {
  title: string;
  ships?: Record<string, number>;
  defenses?: Record<string, number>;
  /** Cuándo se tomaron los datos (escaneo). */
  at?: number;
}

export type ZoneKey = "cazas" | "escoltas" | "capitales" | "logistica" | "defensas" | "todo";
export type EwarKind = "paint" | "ecm" | "web";

export const ZONE_NAMES: Record<ZoneKey, string> = {
  cazas: "Cazas",
  escoltas: "Escoltas y guerra electrónica",
  capitales: "Capitales",
  logistica: "Logística e insignia",
  defensas: "Defensas",
  todo: "Toda la fuerza enemiga",
};
const ZONE_ORDER: ZoneKey[] = ["cazas", "escoltas", "capitales", "logistica", "defensas"];

/** Qué hace cada tipo de guerra electrónica (verbo de la pizarra y nombre largo). */
export const EWAR_TEXT: Record<EwarKind, { verb: string; name: string; text: string }> = {
  paint: { verb: "Marca", name: "Pintado de blancos", text: "las naves marcadas esquivan menos y todo tu bando les tira antes" },
  ecm: { verb: "Interfiere", name: "Interferencia", text: "las naves medianas y grandes interferidas aciertan menos" },
  web: { verb: "Sujeta", name: "Inhibidor", text: "las naves sujetas sufren más persecución y, con la mitad sujeta, no pueden retirarse" },
};

/** Colores de las flotas (en el orden del envío). */
export const FLEET_COLORS = ["#5cd6ff", "#ffa24c", "#b4f06a", "#c58bff", "#ff7eb6", "#ffe066", "#7cf5d6", "#ff9a7a"];

export interface CatSlice { cat: BattleCat; n: number; value: number }
export interface EwarGroup { kind: EwarKind; power: number; ships: { id: string; n: number }[] }

export interface BoardFleet extends BoardFleetInput {
  color: string;
  total: number;
  /** Valor (coste/1000) de sus naves. */
  value: number;
  cats: CatSlice[];
  ewar: EwarGroup[];
  /** Fuego antiaéreo (daño por ronda de las armas que prefieren cazas). */
  aa: number;
  /** Lleva escoltas antiaéreas (fragatas o destructores con armas contra cazas). */
  escortAA: boolean;
  /** Naves grandes y capitales (L y XL) de combate. */
  heavy: number;
  /** Velocidad media de sus naves (la que cuenta para flanquear). */
  speed: number;
  /** Naves de apoyo y logística que lleva. */
  support: number;
  /** Puntos de tamaño de combate (para la escolta). */
  points: number;
  /** Grupo enemigo al que apunta su orden de fuego. */
  target: ZoneKey;
}

export interface BoardZone {
  key: ZoneKey;
  name: string;
  ships: number;
  value: number;
  /** Parte del valor enemigo (0–1). */
  share: number;
  /** "Acorazado ×4 · Titán ×1". */
  detail: string;
}

export interface BoardLink {
  kind: "fuego" | "proteger" | "flanqueo" | EwarKind;
  from: string;
  /** Id de flota (proteger) o grupo enemigo. */
  to: string;
  label: string;
  /** Cobertura estimada (guerra electrónica) o parte desviada (escolta), 0–1. */
  share?: number;
}

export type NoteLevel = "peligro" | "aviso" | "bien";
export interface BoardNote { level: NoteLevel; text: string; fleet?: string }

export interface BoardEnemy {
  title: string;
  known: boolean;
  at?: number;
  zones: BoardZone[];
  total: number;
  value: number;
  speed: number;
  /** Su guerra electrónica, por tipo. */
  ewar: EwarGroup[];
}

export interface Board {
  fleets: BoardFleet[];
  enemy: BoardEnemy;
  links: BoardLink[];
  notes: BoardNote[];
}

// ---------------------------------------------------------------------------
// Reglas del motor, a nivel de clase de nave.

type Col = "caza" | "S" | "M" | "L" | "XL";
const COLS: Col[] = ["caza", "S", "M", "L", "XL"];
function colOf(c: ShipClass): Col {
  if (c.tags.includes("caza")) return "caza";
  if (c.immobile) return c.tags.includes("capital") ? "XL" : c.tags.includes("grande") ? "L" : c.tags.includes("media") ? "M" : "S";
  return hullClassOf(c);
}
/** Puntos que cuenta una nave para la guerra electrónica (como el motor). */
const ewarSize = (c: ShipClass) => (c.tags.includes("caza") ? Math.max(0.1, c.sizePoints) : Math.max(0.5, c.sizePoints));

/** Grupo enemigo de una clase en la pizarra. */
export function zoneOf(id: string): Exclude<ZoneKey, "todo"> {
  const c = SHIP_CLASSES[id];
  if (!c) return "logistica";
  if (c.immobile) return "defensas";
  if (c.tags.includes("caza")) return "cazas";
  if (!c.combatant || c.repair || c.logistics) return "logistica";
  if (c.ewar) return "escoltas";
  const k = hullClassOf(c);
  return k === "L" || k === "XL" ? "capitales" : "escoltas";
}

/** ¿Prioriza esta orden de fuego a esta clase? (inOrderGroup del motor). */
function inOrder(order: FireOrder, c: ShipClass, heaviest: number): boolean {
  switch (order) {
    case "concentrado": return COLS.indexOf(colOf(c)) >= heaviest;
    case "cazar_escoltas": {
      if (c.ewar) return true;
      const col = colOf(c);
      return c.combatant && !c.immobile && (col === "S" || col === "M");
    }
    case "atacar_logistica": return !c.combatant || !!c.repair || !!c.logistics;
    default: return true;
  }
}

type Stack = { id: string; c: ShipClass; n: number }[];
const stackOf = (rec: Record<string, number> | undefined): Stack =>
  Object.entries(rec ?? {}).flatMap(([id, n]) => (n > 0 && SHIP_CLASSES[id] ? [{ id, c: SHIP_CLASSES[id]!, n }] : []));
const pts = (s: Stack) => s.reduce((a, x) => a + ewarSize(x.c) * x.n, 0);
const count = (s: Stack) => s.reduce((a, x) => a + x.n, 0);
function avgSpeed(s: Stack): number {
  const n = count(s);
  return n > 0 ? s.reduce((a, x) => a + x.c.speed * x.n, 0) / n : 0;
}

/** Guerra electrónica de un grupo de naves, por tipo. */
function ewarOf(s: Stack): EwarGroup[] {
  const out: EwarGroup[] = [];
  for (const kind of ["paint", "ecm", "web"] as EwarKind[]) {
    const ships = s.filter((x) => (x.c.ewar?.[kind] ?? 0) > 0);
    if (ships.length === 0) continue;
    out.push({ kind, power: ships.reduce((a, x) => a + (x.c.ewar![kind] ?? 0) * x.n, 0), ships: ships.map((x) => ({ id: x.id, n: x.n })) });
  }
  return out;
}

/** Cobertura estimada de una guerra electrónica con esta orden de fuego (applyEwar del motor). */
export function ewarCoverage(kind: EwarKind, power: number, order: FireOrder, enemy: Stack): number {
  const mobile = enemy.filter((x) => !x.c.immobile);
  const pool = kind === "paint" ? enemy : kind === "web" ? mobile : mobile.filter((x) => x.c.combatant && colOf(x.c) !== "caza" && colOf(x.c) !== "S");
  if (pool.length === 0) return 0;
  const heaviest = Math.max(0, ...enemy.map((x) => COLS.indexOf(colOf(x.c))));
  const focused = order === "equilibrado" ? pool : pool.filter((x) => inOrder(order, x.c, heaviest));
  return ewarReach(power, pts(focused.length > 0 ? focused : pool)).coverage;
}

/** Grupo de la pizarra al que apunta una orden de fuego (si no hay de ese grupo, a todo). */
function orderZone(order: FireOrder, present: Set<ZoneKey>): ZoneKey {
  const pick = (...ks: ZoneKey[]) => ks.find((k) => present.has(k)) ?? "todo";
  switch (order) {
    case "concentrado": return pick("capitales", "escoltas", "cazas");
    case "cazar_escoltas": return pick("escoltas");
    case "atacar_logistica": return pick("logistica");
    default: return "todo";
  }
}

const isAA = (w: ShipClass["weapons"][number]) => !!w.prefers?.includes("caza") || !!w.onlyTags?.includes("caza");
const pct = (x: number) => `${Math.round(100 * x)} %`;
const listShips = (ships: { id: string; n: number }[]) => ships.map((s) => `${SHIP_CLASSES[s.id]?.name ?? s.id} ×${s.n.toLocaleString("es-ES")}`).join(", ");

// ---------------------------------------------------------------------------

/** Arma la pizarra. */
export function buildBoard(inputs: BoardFleetInput[], enemyIn: BoardEnemyInput): Board {
  const enemyStack = [...stackOf(enemyIn.ships), ...stackOf(enemyIn.defenses)];
  const known = enemyStack.length > 0;

  // Enemigo por grupos.
  const zones: BoardZone[] = [];
  const enemyValue = enemyStack.reduce((a, x) => a + unitValue(x.id) * x.n, 0);
  for (const key of ZONE_ORDER) {
    const members = enemyStack.filter((x) => zoneOf(x.id) === key).sort((a, b) => unitValue(b.id) * b.n - unitValue(a.id) * a.n);
    if (members.length === 0) continue;
    const value = members.reduce((a, x) => a + unitValue(x.id) * x.n, 0);
    const shown = members.slice(0, 2).map((x) => `${x.c.name} ×${x.n.toLocaleString("es-ES")}`);
    if (members.length > 2) shown.push(`+${members.length - 2} tipos`);
    zones.push({ key, name: ZONE_NAMES[key], ships: count(members), value, share: enemyValue > 0 ? value / enemyValue : 0, detail: shown.join(" · ") });
  }
  if (!known) zones.push({ key: "todo", name: "Composición desconocida", ships: 0, value: 0, share: 1, detail: "Sin escaneo: manda una sonda para verla" });
  const present = new Set(zones.map((z) => z.key));
  const enemyMobileCombat = enemyStack.filter((x) => !x.c.immobile && x.c.combatant);
  const enemy: BoardEnemy = {
    title: enemyIn.title, known, at: enemyIn.at, zones, total: count(enemyStack), value: enemyValue,
    speed: avgSpeed(enemyMobileCombat), ewar: ewarOf(enemyStack),
  };

  // Flotas.
  const live = inputs.filter((f) => Object.values(f.ships).some((n) => n > 0));
  const fleets: BoardFleet[] = live.map((f, i) => {
    const s = stackOf(f.ships);
    const cats = new Map<BattleCat, CatSlice>();
    for (const x of s) {
      const cat = battleCat(x.id);
      const slot = cats.get(cat) ?? { cat, n: 0, value: 0 };
      slot.n += x.n;
      slot.value += unitValue(x.id) * x.n;
      cats.set(cat, slot);
    }
    return {
      ...f,
      color: FLEET_COLORS[i % FLEET_COLORS.length]!,
      total: count(s),
      value: s.reduce((a, x) => a + unitValue(x.id) * x.n, 0),
      cats: SHIP_CAT_ORDER.flatMap((c) => (cats.has(c) ? [cats.get(c)!] : [])),
      ewar: ewarOf(s),
      aa: s.reduce((a, x) => a + x.n * x.c.weapons.filter(isAA).reduce((b, w) => b + w.damage * w.shots, 0), 0),
      escortAA: s.some((x) => x.c.combatant && !x.c.tags.includes("caza") && (hullClassOf(x.c) === "S" || hullClassOf(x.c) === "M") && x.c.weapons.some(isAA)),
      heavy: count(s.filter((x) => x.c.combatant && !x.c.tags.includes("caza") && (hullClassOf(x.c) === "L" || hullClassOf(x.c) === "XL"))),
      speed: avgSpeed(s.filter((x) => !x.c.immobile)),
      support: count(s.filter((x) => !x.c.combatant || x.c.repair || x.c.logistics)),
      points: s.reduce((a, x) => a + (x.c.combatant ? x.c.sizePoints * x.n : 0), 0),
      target: known ? orderZone(f.fireOrder, present) : "todo",
    };
  });
  const byId = new Map(fleets.map((f) => [f.id, f]));
  const protectorsOf = (id: string) => fleets.filter((f) => f.stance === "proteger" && f.protects === id && byId.has(id));

  // Enlaces.
  const links: BoardLink[] = [];
  for (const f of fleets) {
    const protecting = f.stance === "proteger" && f.protects !== undefined ? byId.get(f.protects) : undefined;
    if (protecting) {
      const share = Math.min(COMBAT.protect.max, COMBAT.protect.perRatio * (protecting.points > 0 ? f.points / protecting.points : 1));
      links.push({ kind: "proteger", from: f.id, to: protecting.id, label: `Cubre ~${pct(share)} del fuego`, share });
    }
    links.push({ kind: f.stance === "flanquear" ? "flanqueo" : "fuego", from: f.id, to: f.target, label: f.stance === "flanquear" ? `Flanquea · ${FIRE_ORDER_TEXT[f.fireOrder].name}` : FIRE_ORDER_TEXT[f.fireOrder].name });
    for (const g of f.ewar) {
      const cov = known ? ewarCoverage(g.kind, g.power, f.fireOrder, enemyStack) : undefined;
      links.push({ kind: g.kind, from: f.id, to: f.target, label: cov === undefined ? `${EWAR_TEXT[g.kind].verb} · ¿?` : `${EWAR_TEXT[g.kind].verb} ~${pct(cov)}`, share: cov });
    }
  }

  // Avisos.
  const notes: BoardNote[] = [];
  if (!known) notes.push({ level: "aviso", text: "Sin escaneo del objetivo: la pizarra no puede estimar tu guerra electrónica ni si podrás flanquear. Manda una sonda antes." });
  const enemyNames = (kind: EwarKind) => listShips(enemy.ewar.find((g) => g.kind === kind)?.ships ?? []);
  if (enemy.ewar.some((g) => g.kind === "ecm")) notes.push({ level: "peligro", text: `El enemigo lleva interferencia (${enemyNames("ecm")}): tus naves medianas y grandes acertarán menos. Cazar escoltas la quita antes.` });
  if (enemy.ewar.some((g) => g.kind === "web")) notes.push({ level: "aviso", text: `El enemigo puede sujetarte (${enemyNames("web")}): si sujeta a la mitad de tu fuerza, no podrás retirarte.` });
  if (enemy.ewar.some((g) => g.kind === "paint")) notes.push({ level: "aviso", text: `El enemigo marca blancos (${enemyNames("paint")}): las naves marcadas reciben el fuego de todo su bando.` });
  const enemyFighters = enemyStack.filter((x) => x.c.tags.includes("caza")).reduce((a, x) => a + x.n, 0);
  for (const f of fleets) {
    if (f.stance === "flanquear" && known) {
      if (f.speed < enemy.speed) notes.push({ level: "peligro", fleet: f.id, text: `${f.name} es más lenta que el enemigo (velocidad media ${Math.round(f.speed).toLocaleString("es-ES")} frente a ${Math.round(enemy.speed).toLocaleString("es-ES")}): no podrá flanquear y solo asaltará.` });
      else notes.push({ level: "bien", fleet: f.id, text: `${f.name} es más rápida que el enemigo: desde la ronda 2 alcanza su retaguardia (recibe un 30 % más de fuego).` });
    }
    // Los torpedos de los cazas buscan naves grandes: las capitales quieren escoltas antiaéreas cerca.
    const covered = f.escortAA || protectorsOf(f.id).some((p) => p.escortAA);
    if (enemyFighters > 0 && f.heavy > 0 && !covered) {
      notes.push({ level: "aviso", fleet: f.id, text: `${f.name} lleva naves grandes sin escoltas antiaéreas contra ${enemyFighters.toLocaleString("es-ES")} cazas enemigos (sus torpedos buscan a las grandes): suma fragatas de escolta o que otra flota la proteja.` });
    }
    if (f.support > 0 && fleets.length > 1 && protectorsOf(f.id).length === 0) {
      notes.push({ level: "aviso", fleet: f.id, text: `Nadie protege la logística de ${f.name} (${f.support.toLocaleString("es-ES")} ${f.support === 1 ? "nave" : "naves"} de apoyo). Pon a otra flota a «Proteger a ${f.name}».` });
    }
    if (known && f.target === "todo" && (f.fireOrder === "atacar_logistica" || f.fireOrder === "cazar_escoltas")) {
      notes.push({ level: "aviso", fleet: f.id, text: `${f.name}: el enemigo no lleva ${f.fireOrder === "atacar_logistica" ? "logística" : "escoltas"}; su fuego se reparte como Equilibrado.` });
    }
    if (f.ewar.length > 0 && f.fireOrder === "equilibrado" && known && enemy.total > 0) {
      notes.push({ level: "aviso", fleet: f.id, text: `La guerra electrónica de ${f.name} se reparte por toda la fuerza enemiga: con una orden de fuego se concentra en un grupo y cubre más.` });
    }
  }
  if (known && !notes.some((n) => n.level !== "bien")) notes.push({ level: "bien", text: "Plan sin huecos evidentes." });
  const rank: Record<NoteLevel, number> = { peligro: 0, aviso: 1, bien: 2 };
  notes.sort((a, b) => rank[a.level] - rank[b.level]);

  return { fleets, enemy, links, notes };
}
