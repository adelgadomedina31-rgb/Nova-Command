/**
 * Resumen del informe de batalla: lo que un jugador quiere saber de un vistazo
 * (quién ganó, por qué, qué perdió cada bando y lo que pesaba) a partir del
 * BattleResult. Puro: no toca el estado y se prueba en test/informe-batalla.test.ts.
 */
import {
  SHIP_CLASSES, TERRAINS, defenseLayer, hullClassOf, ORBITAL_LAYER,
  type BattleReport, type SideResult,
} from "@nova/engine";

export type BattleCat =
  | "cazas" | "fragatas" | "destructores" | "cruceros" | "acorazados" | "titanes" | "portanaves" | "logistica" | "transporte"
  | "orbitales" | "superficie";

/** Orden de las clases en el informe: de las más pequeñas a las capitales, luego apoyo y defensas. */
export const SHIP_CAT_ORDER: BattleCat[] = ["cazas", "fragatas", "destructores", "cruceros", "acorazados", "titanes", "portanaves", "logistica", "transporte"];
export const DEFENSE_CAT_ORDER: BattleCat[] = ["orbitales", "superficie"];
export const CAT_NAMES: Record<BattleCat, { one: string; many: string }> = {
  cazas: { one: "caza", many: "Cazas" },
  fragatas: { one: "fragata", many: "Fragatas" },
  destructores: { one: "destructor", many: "Destructores" },
  cruceros: { one: "crucero", many: "Cruceros" },
  acorazados: { one: "acorazado", many: "Acorazados" },
  titanes: { one: "titán", many: "Titanes" },
  portanaves: { one: "portanaves", many: "Portanaves" },
  logistica: { one: "nave de logística", many: "Logística y apoyo" },
  transporte: { one: "transporte", many: "Transporte" },
  orbitales: { one: "defensa orbital", many: "Defensas orbitales" },
  superficie: { one: "defensa de superficie", many: "Defensas de superficie" },
};
/** "3 fragatas", "1 titán", "2 naves de logística". */
export function catCount(cat: BattleCat, n: number): string {
  const one = CAT_NAMES[cat].one;
  if (n === 1) return `1 ${one}`;
  const plural: Partial<Record<BattleCat, string>> = { titanes: "titanes", portanaves: "portanaves", logistica: "naves de logística", transporte: "transportes", orbitales: "defensas orbitales", superficie: "defensas de superficie" };
  return `${n.toLocaleString("es-ES")} ${plural[cat] ?? CAT_NAMES[cat].many.toLowerCase()}`;
}

const TRANSPORT = new Set(["carguero_ligero", "carguero_mediano", "carguero_pesado", "transporte_rapido", "transporte_blindado", "mercante_armado", "granelero", "carguero_colosal"]);

/** Clase del informe de una unidad. */
export function battleCat(id: string): BattleCat {
  const c = SHIP_CLASSES[id];
  if (!c) return "logistica";
  if (c.immobile) return defenseLayer(id) === ORBITAL_LAYER ? "orbitales" : "superficie";
  if (c.tags.includes("caza")) return "cazas";
  const base = c.variantOf ?? id;
  if (base.startsWith("fragata")) return "fragatas";
  if (base.startsWith("destructor")) return "destructores";
  if (base.startsWith("crucero")) return "cruceros";
  if (base === "titan") return "titanes";
  if (base === "portanaves") return "portanaves";
  if (base === "acorazado" || base === "dreadnought" || base === "bombardero_linea") return "acorazados";
  if (TRANSPORT.has(base)) return "transporte";
  if (c.combatant && !c.civil && !c.mining && !c.logistics && !c.repair && c.tags.some((t) => t !== "apoyo")) {
    const k = hullClassOf(c);
    return k === "S" ? "fragatas" : k === "M" ? "cruceros" : "acorazados";
  }
  return "logistica";
}

/** Valor de una unidad: lo que costó construirla, en miles de recursos (pesa igual una fragata que 4 cazas que valgan lo mismo). */
export function unitValue(id: string): number {
  const c = SHIP_CLASSES[id];
  return c ? (c.cost.ferrita + c.cost.silicio + c.cost.helio3) / 1000 : 0;
}

export interface Tally { total: number; alive: number; out: number; lost: number; value: number; valueLost: number }
export interface ClassTally extends Tally { id: string }
export interface CatTally extends Tally { cat: BattleCat; classes: ClassTally[] }
/** Una flota del bando: su balance y lo que aportó (Fase 8). */
export interface FleetTally extends Tally { name: string; dealt?: number; screened?: number; flankedFrom?: number }
export interface SideTally extends Tally {
  ships: CatTally[];
  defenses: CatTally[];
  /** Naves y defensas solas (cada una con su propio total y valor). */
  shipTotal: Tally;
  defenseTotal: Tally;
  /** Reserva que no entró en combate. */
  idle: number;
  /** Flotas del bando (si eran varias), sin las capas de defensas. */
  fleets: FleetTally[];
}

const zero = (): Tally => ({ total: 0, alive: 0, out: 0, lost: 0, value: 0, valueLost: 0 });
const addTo = (a: Tally, b: Tally) => {
  a.total += b.total; a.alive += b.alive; a.out += b.out; a.lost += b.lost; a.value += b.value; a.valueLost += b.valueLost;
};

function classTallies(byClass: SideResult["byClass"], idle: Record<string, number> = {}): ClassTally[] {
  const out: ClassTally[] = [];
  for (const [id, c] of Object.entries(byClass)) {
    const wait = idle[id] ?? 0;
    const total = c.destroyed + c.disabled + c.lostInRetreat + c.survived - wait;
    if (total <= 0) continue;
    const lost = c.destroyed + c.lostInRetreat;
    const v = unitValue(id);
    out.push({ id, total, alive: c.survived - wait, out: c.disabled, lost, value: v * total, valueLost: v * (lost + c.disabled) });
  }
  return out;
}

function byCat(classes: ClassTally[], order: BattleCat[]): CatTally[] {
  const m = new Map<BattleCat, CatTally>();
  for (const t of classes) {
    const cat = battleCat(t.id);
    if (!order.includes(cat)) continue;
    const g = m.get(cat) ?? { cat, classes: [], ...zero() };
    g.classes.push(t);
    addTo(g, t);
    m.set(cat, g);
  }
  for (const g of m.values()) g.classes.sort((a, b) => unitValue(b.id) - unitValue(a.id));
  return order.filter((c) => m.has(c)).map((c) => m.get(c)!);
}

/** Recuento de un bando: por clase del informe, defensas aparte y, si eran varias, por flota. */
export function sideTally(side: SideResult, fleetNames: string[] = []): SideTally {
  const classes = classTallies(side.byClass, side.idle);
  const ships = byCat(classes, SHIP_CAT_ORDER);
  const defenses = byCat(classes, DEFENSE_CAT_ORDER);
  const shipTotal = zero();
  const defenseTotal = zero();
  ships.forEach((c) => addTo(shipTotal, c));
  defenses.forEach((c) => addTo(defenseTotal, c));
  const all = zero();
  addTo(all, shipTotal);
  addTo(all, defenseTotal);
  const fleets: SideTally["fleets"] = [];
  const pf = side.perFleet ?? [];
  if (pf.length > 1) {
    pf.forEach((f, i) => {
      const cs = classTallies(f.byClass).filter((t) => !SHIP_CLASSES[t.id]?.immobile);
      if (cs.length === 0) return; // una capa de defensas
      const t = zero();
      cs.forEach((c) => addTo(t, c));
      const st = side.fleetStats?.[i];
      fleets.push({ name: fleetNames[i] ?? `Flota ${i + 1}`, ...t, ...(st ? { dealt: st.dealt, screened: st.screened, flankedFrom: st.flankedFrom } : {}) });
    });
  }
  const idle = Object.values(side.idle ?? {}).reduce((a, n) => a + n, 0);
  return { ...all, ships, defenses, shipTotal, defenseTotal, idle, fleets: fleets.length > 1 ? fleets : [] };
}

export const fireTotals = (side: SideResult) => {
  const t = { shots: 0, hits: 0, damage: 0, shield: 0, hull: 0 };
  for (const f of Object.values(side.fire ?? {})) {
    if (!f) continue;
    t.shots += f.shots; t.hits += f.hits; t.shield += f.shield; t.hull += f.hull; t.damage += f.shield + f.hull;
  }
  return t;
};
const accOf = (s: SideResult) => { const f = fireTotals(s); return f.shots > 0 ? f.hits / f.shots : 0; };

export type Tone = "good" | "bad";
export interface Reason { tone: Tone; title: string; text: string; weight: number }
export interface Moment { label: string; tone: "me" | "them" | "good" | "bad" | "neutral"; text: string }
export interface VersusRow { label: string; me: number; them: number; fmt: "num" | "pct" | "big" }

export interface BattleSummary {
  npc: boolean;
  meKey: "atacante" | "defensor";
  themKey: "atacante" | "defensor";
  meName: string;
  themName: string;
  me: SideTally;
  them: SideTally;
  /** Fracción de la fuerza de combate que le queda a cada bando (0..1). */
  forceLeft: { me: number; them: number };
  outcome: BattleReport["outcome"];
  /** "Muy cara" cuando ganas perdiendo más de la mitad de tu valor. */
  tag?: string;
  /** Frase del resultado; las partes entre ** van en negrita. */
  sentence: string;
  reasonsTitle: string;
  reasons: Reason[];
  advice?: { title: string; text: string };
  versus: VersusRow[];
  moments: Moment[];
  rounds: number;
  terrain?: string;
}

const pct = (x: number) => `${Math.round(x * 100)} %`;
const n = (x: number) => Math.round(x).toLocaleString("es-ES");
const big = (x: number) =>
  x >= 1e6 ? `${(x / 1e6).toLocaleString("es-ES", { maximumFractionDigits: 1 })} M` : x >= 1e4 ? `${Math.round(x / 1000).toLocaleString("es-ES")} k` : n(x);

/** "8 destructores y 8 fragatas" con las clases que más cayeron (de una ronda o de toda la batalla). */
function lostText(lost: Record<string, number> | undefined, max = 2): string {
  const m = new Map<BattleCat, number>();
  for (const [id, q] of Object.entries(lost ?? {})) if (q > 0) m.set(battleCat(id), (m.get(battleCat(id)) ?? 0) + q);
  const val = new Map<BattleCat, number>();
  for (const [id, q] of Object.entries(lost ?? {})) val.set(battleCat(id), (val.get(battleCat(id)) ?? 0) + q * unitValue(id));
  // Primero lo que más valía: 1 acorazado pesa más que 20 cazas.
  const list = [...m.entries()].filter(([, q]) => q > 0).sort((a, b) => (val.get(b[0]) ?? 0) - (val.get(a[0]) ?? 0));
  if (list.length === 0) return "";
  const head = list.slice(0, max).map(([c, q]) => catCount(c, q));
  const rest = list.slice(max).reduce((a, [, q]) => a + q, 0);
  if (rest > 0) head.push(`${n(rest)} más`);
  return head.length > 1 ? `${head.slice(0, -1).join(", ")} y ${head[head.length - 1]}` : head[0]!;
}
const lostCount = (lost: Record<string, number> | undefined) => Object.values(lost ?? {}).reduce((a, q) => a + q, 0);
const lostValue = (lost: Record<string, number> | undefined) => Object.entries(lost ?? {}).reduce((a, [id, q]) => a + unitValue(id) * q, 0);
/** Clases grandes (las que pesan en una batalla de late game). */
const HEAVY: BattleCat[] = ["acorazados", "titanes", "portanaves"];

export function battleSummary(r: BattleReport, fleetNames: { atacante?: string[]; defensor?: string[] } = {}): BattleSummary | null {
  const b = r.battle;
  if (!b) return null;
  const npc = !r.playerSide;
  const meKey = r.playerSide === "defensor" ? "defensor" : "atacante";
  const themKey = meKey === "atacante" ? "defensor" : "atacante";
  const A = b[meKey];
  const B = b[themKey];
  const meName = npc ? b.names?.[meKey] ?? "Atacante" : "Tú";
  const themName = b.names?.[themKey] ?? (themKey === "atacante" ? "Atacante" : "Defensor");
  const playerFleets = r.fleetNames && r.fleetNames.length > 1 ? r.fleetNames : undefined;
  const me = sideTally(A, fleetNames[meKey] ?? (npc ? undefined : playerFleets));
  const them = sideTally(B, fleetNames[themKey]);
  const forceLeft = {
    me: A.startPoints > 0 ? A.endPoints / A.startPoints : 0,
    them: B.startPoints > 0 ? B.endPoints / B.startPoints : 0,
  };
  const rounds = b.roundsFought;
  const won = b.winner === meKey;
  const lost = b.winner === themKey;
  const outcome: BattleReport["outcome"] = won ? "victoria" : lost ? "derrota" : "empate";
  const myLossShare = me.value > 0 ? me.valueLost / me.value : 0;
  const theirLossShare = them.value > 0 ? them.valueLost / them.value : 0;
  const myUnitLoss = me.total > 0 ? (me.lost + me.out) / me.total : 0;
  const tag = won && (myLossShare >= 0.5 || myUnitLoss >= 0.75) ? "MUY CARA" : undefined;
  const rr = b.rounds;
  const last = rr[rr.length - 1];
  const startMorale = { me: rr[0]?.[meKey].morale ?? 0, them: rr[0]?.[themKey].morale ?? 0 };

  // ── Frase del resultado ──
  const roundTxt = (k: number) => `${k === 1 ? "la ronda 1" : `la ronda ${k}`}`;
  const lossLine = npc
    ? `${meName} perdió **${n(me.lost + me.out)} de ${n(me.total)}** unidades y ${themName}, **${n(them.lost + them.out)} de ${n(them.total)}**.`
    : `Perdiste **${n(me.lost + me.out)} de tus ${n(me.total)}** unidades y te queda el **${pct(1 - myLossShare)}** del valor de tu flota.`;
  let sentence: string;
  if (won) {
    const how = B.retreated ? `${themName} **se retiró en ${roundTxt(rounds)}**` : `**no quedó nada de ${themName}** tras ${rounds} ${rounds === 1 ? "ronda" : "rondas"}`;
    sentence = `${b.regroupedAfter != null ? `Tras ${b.regroupedAfter} rondas igualadas, ${npc ? meName : "tu flota"} siguió **¡a muerte!** y ` : ""}${how}. ${lossLine}`;
  } else if (lost) {
    const how = A.retreated ? `${npc ? meName : "Tu flota"} **se retiró en ${roundTxt(rounds)}**` : `**${npc ? `${meName} perdió` : "Perdiste"} todas ${npc ? "sus" : "tus"} unidades de combate** en ${rounds} ${rounds === 1 ? "ronda" : "rondas"}`;
    const touched = them.valueLost < them.value * 0.05 ? (npc ? "" : " sin apenas hacerles daño") : "";
    sentence = `${how}${touched}. ${lossLine}`;
  } else {
    sentence = `Tras **${rounds} ${rounds === 1 ? "ronda" : "rondas"}** seguíais los dos en pie${/munición/i.test(b.reason) ? " y sin munición" : ""}. ${lossLine}`;
  }

  // ── Por qué ──
  const R: Reason[] = [];
  const accMe = accOf(A);
  const accThem = accOf(B);
  const fMe = fireTotals(A);
  const fThem = fireTotals(B);
  const yo = npc ? meName : "Tú";
  if (A.fire && B.fire && Math.abs(accMe - accThem) >= 0.05) {
    const better = accMe > accThem;
    R.push({
      tone: better ? "good" : "bad", weight: 2 + Math.abs(accMe - accThem) * 10,
      title: better ? (npc ? `${meName} disparó mejor` : "Disparaste mejor") : (npc ? `${themName} disparó mejor` : "Dispararon mejor"),
      text: `${npc ? `${meName} acertó` : "Acertaste"} el ${pct(accMe)} de ${npc ? "sus" : "tus"} disparos; ${npc ? themName : "ellos"}, el ${pct(accThem)}.`,
    });
  }
  if (fMe.damage > 0 && fThem.damage > 0) {
    const ratio = fMe.damage / fThem.damage;
    if (ratio >= 1.25 || ratio <= 0.8) {
      const more = ratio > 1;
      R.push({
        tone: more ? "good" : "bad", weight: 2.5 + Math.abs(Math.log(ratio)) * 2,
        title: more ? (npc ? `${meName} hizo más daño` : "Hiciste más daño") : (npc ? `${themName} hizo más daño` : "Te hicieron más daño"),
        text: `${yo === "Tú" ? "Hiciste" : `${meName} hizo`} ${big(fMe.damage)} de daño y ${npc ? themName : "ellos"} ${big(fThem.damage)}.`,
      });
    }
  }
  // Intercambio de valor: lo que más cuenta en una flota grande.
  if (me.value > 0 && them.value > 0 && Math.abs(myLossShare - theirLossShare) >= 0.15) {
    const better = myLossShare < theirLossShare;
    R.push({
      tone: better ? "good" : "bad", weight: 3 + Math.abs(myLossShare - theirLossShare) * 3,
      title: better ? (npc ? `${meName} perdió menos de lo que valía` : "Perdiste menos de lo que valías") : (npc ? `${meName} perdió más de lo que valía` : "Perdiste más de lo que valías"),
      text: `${npc ? `${meName} perdió` : "Perdiste"} el ${pct(myLossShare)} del valor de ${npc ? "su" : "tu"} flota; ${npc ? themName : "ellos"}, el ${pct(theirLossShare)}.`,
    });
  }
  if (B.retreated && last) {
    R.push({ tone: "good", weight: 3, title: npc ? `La moral de ${themName} se rompió` : "Su moral se rompió", text: `Pasó de ${Math.round(startMorale.them)} a ${Math.round(B.morale)} y ${themName} se retiró.` });
  }
  if (A.retreated && last) {
    R.push({ tone: "bad", weight: 3, title: npc ? `La moral de ${meName} se rompió` : "Tu moral se rompió", text: `Bajó de ${Math.round(startMorale.me)} a ${Math.round(A.morale)} y ${npc ? meName : "tu flota"} se retiró.` });
  }
  const repMe = A.repaired?.hull ?? 0;
  const repThem = B.repaired?.hull ?? 0;
  if (repMe > 0 && repMe >= 1.5 * repThem) {
    R.push({ tone: "good", weight: 1.5 + Math.min(2, repMe / Math.max(1, repThem) / 2), title: npc ? `${meName} reparó más` : "Reparaste más que ellos", text: `${npc ? "Sus" : "Tus"} naves de reparación recuperaron ${big(repMe)} de casco${A.repaired?.shield ? ` y ${big(A.repaired.shield)} de escudo` : ""}; ${npc ? themName : "ellos"}, ${big(repThem)}.` });
  } else if (repThem > 0 && repThem >= 1.5 * repMe) {
    R.push({ tone: "bad", weight: 1.5, title: npc ? `${themName} reparó más` : "Repararon más que tú", text: `Sus naves de reparación recuperaron ${big(repThem)} de casco; ${npc ? meName : "las tuyas"}, ${big(repMe)}.` });
  }
  const pdMe = (A.missilesFaced ?? 0) > 0 ? (A.intercepted ?? 0) / A.missilesFaced! : 0;
  const pdThem = (B.missilesFaced ?? 0) > 0 ? (B.intercepted ?? 0) / B.missilesFaced! : 0;
  if ((A.missilesFaced ?? 0) > 20 && pdMe - pdThem >= 0.1) {
    R.push({ tone: "good", weight: 1.5, title: "Tu defensa de punto funcionó", text: `Derribó el ${pct(pdMe)} de sus misiles y torpedos (${n(A.intercepted ?? 0)}).` });
  }
  // Fuego de lejos en la aproximación de un asedio.
  const approach = rr.filter((x) => /aproximaci/i.test(x.phase ?? ""));
  if (approach.length > 0) {
    const dMe = approach.reduce((a, x) => a + (x.fire?.[meKey].damage ?? 0), 0);
    const dThem = approach.reduce((a, x) => a + (x.fire?.[themKey].damage ?? 0), 0);
    if (dThem >= 2 * Math.max(1, dMe)) R.push({ tone: "bad", weight: 4, title: npc ? `${meName} recibió fuego de lejos` : "Te dispararon desde lejos", text: `En ${approach.length} ${approach.length === 1 ? "ronda" : "rondas"} de aproximación ${npc ? themName : "sus defensas"} hicieron ${big(dThem)} de daño y ${npc ? meName : "tú"} ${big(dMe)}.` });
    else if (dMe >= 2 * Math.max(1, dThem)) R.push({ tone: "good", weight: 3, title: "Ganaste la aproximación", text: `Tu fuego de largo alcance hizo ${big(dMe)} de daño antes del choque; el suyo, ${big(dThem)}.` });
  }
  const heavyMe = me.ships.filter((c) => HEAVY.includes(c.cat));
  if (heavyMe.length > 0 && heavyMe.every((c) => c.lost + c.out === 0) && them.ships.some((c) => c.lost > 0)) {
    R.push({ tone: "good", weight: 2.5, title: npc ? `Las naves grandes de ${meName} aguantaron` : "Tus naves grandes aguantaron", text: `${heavyMe.map((c) => catCount(c.cat, c.total)).join(", ")}: terminaron enteros y siguieron disparando.` });
  }
  if (b.regroupedAfter != null && won) {
    R.push({ tone: "good", weight: 3.5, title: "Ir ¡a muerte! decidió la batalla", text: `Tras ${b.regroupedAfter} rondas sin vencedor la flota siguió peleando y su moral cedió primero (${Math.round(B.morale)} contra ${Math.round(A.morale)}).` });
  }
  if (/munición/i.test(b.reason) && !won) R.push({ tone: "bad", weight: 4, title: "Os quedasteis sin munición", text: "Las armas que gastan cargas dejaron de disparar antes de terminar." });
  if (me.value > 0 && them.value > 0) {
    const ratio = me.value / them.value;
    if (ratio >= 1.5) R.push({ tone: "good", weight: 1 + ratio, title: "Llegaste con más", text: `${npc ? meName : "Tu flota"} valía ${ratio.toLocaleString("es-ES", { maximumFractionDigits: 1 })} veces la suya.` });
    if (ratio <= 0.67) R.push({ tone: "bad", weight: 1 + 1 / ratio, title: "Llegaste en inferioridad", text: `${npc ? themName : "Su fuerza"} valía ${(1 / ratio).toLocaleString("es-ES", { maximumFractionDigits: 1 })} veces ${npc ? `la de ${meName}` : "la tuya"}.` });
  }
  // ── Fase 8: guerra electrónica, insignia y papeles entre flotas ──
  const ewMe = A.ewar;
  const ewThem = B.ewar;
  const share = (x: number) => pct(Math.min(1, x));
  if (ewMe && ewMe.paintedKilled > 0) R.push({ tone: "good", weight: 2 + Math.min(2, ewMe.paintedKilled / Math.max(1, them.total) * 4), title: npc ? `${meName} marcó sus blancos` : "Tus marcadores señalaron los blancos", text: `Las naves de pintado cubrieron hasta el ${share(ewMe.coverage.paint)} de ${npc ? themName : "su flota"}; ${n(ewMe.paintedKilled)} ${ewMe.paintedKilled === 1 ? "nave marcada cayó" : "naves marcadas cayeron"}.` });
  if (ewThem && ewThem.paintedKilled > 0) R.push({ tone: "bad", weight: 2 + Math.min(2, ewThem.paintedKilled / Math.max(1, me.total) * 4), title: npc ? `${themName} marcó a ${meName}` : "Te marcaron como blanco", text: `Su pintado cubrió hasta el ${share(ewThem.coverage.paint)} de ${npc ? meName : "tu flota"} y ${n(ewThem.paintedKilled)} de esas naves cayeron.` });
  if (ewMe && ewMe.jamMisses >= 10) R.push({ tone: "good", weight: 1.5 + Math.min(2, ewMe.jamMisses / 200), title: npc ? `${meName} cegó sus sensores` : "Cegaste sus sensores", text: `La interferencia cubrió hasta el ${share(ewMe.coverage.ecm)} de ${npc ? themName : "su flota"}: unos ${n(ewMe.jamMisses)} disparos suyos fallaron por ella.` });
  if (ewThem && ewThem.jamMisses >= 10) R.push({ tone: "bad", weight: 1.5 + Math.min(2, ewThem.jamMisses / 200), title: npc ? `${themName} cegó a ${meName}` : "Te cegaron los sensores", text: `Su interferencia hizo fallar unos ${n(ewThem.jamMisses)} disparos ${npc ? `de ${meName}` : "tuyos"}. Más tecnología de guerra electrónica la resiste mejor.` });
  if (ewMe && (ewMe.trapped > 0 || ewMe.heldRetreat > 0)) R.push({ tone: "good", weight: 2.5 + Math.min(2, ewMe.trapped / Math.max(1, them.total) * 5), title: npc ? `${meName} no los dejó escapar` : "No los dejaste escapar", text: `${ewMe.trapped > 0 ? `Los inhibidores atraparon ${n(ewMe.trapped)} ${ewMe.trapped === 1 ? "nave" : "naves"} en la huida` : "Los inhibidores les impidieron saltar"}${ewMe.heldRetreat > 0 ? ` y frenaron ${ewMe.heldRetreat} ${ewMe.heldRetreat === 1 ? "intento" : "intentos"} de retirada` : ""}.` });
  if (ewThem && (ewThem.trapped > 0 || ewThem.heldRetreat > 0)) R.push({ tone: "bad", weight: 2.5 + Math.min(2, ewThem.trapped / Math.max(1, me.total) * 5), title: npc ? `${meName} quedó atrapado` : "Te atraparon", text: `Sus inhibidores ${ewThem.trapped > 0 ? `retuvieron ${n(ewThem.trapped)} ${ewThem.trapped === 1 ? "nave tuya" : "naves tuyas"} al huir` : "no te dejaron saltar a tiempo"}.` });
  if (A.flagshipLostRound != null) R.push({ tone: "bad", weight: 2.5, title: npc ? `${meName} perdió su insignia` : "Perdiste la nave insignia", text: `Cayó en la ronda ${A.flagshipLostRound}: la flota perdió el mando y la moral bajó.` });
  if (B.flagshipLostRound != null) R.push({ tone: "good", weight: 2.5, title: npc ? `${meName} hundió su insignia` : "Hundiste su insignia", text: `Cayó en la ronda ${B.flagshipLostRound} y su moral se resintió.` });
  const fsMe = A.fleetStats ?? [];
  const screenedMe = fsMe.reduce((a, f) => a + f.screened, 0);
  if (screenedMe > 0 && !npc) R.push({ tone: "good", weight: 1.5 + Math.min(2, screenedMe / Math.max(1, fThem.damage) * 4), title: "Tus escoltas cubrieron", text: `Las flotas en «Proteger» se llevaron ${big(screenedMe)} de daño que iba a las que protegían.` });

  const wantTone: Tone | null = won ? "good" : lost ? "bad" : null;
  const reasons = R.filter((x) => !wantTone || x.tone === wantTone).sort((a, b2) => b2.weight - a.weight).slice(0, 3);
  if (reasons.length === 0) reasons.push(...R.sort((a, b2) => b2.weight - a.weight).slice(0, 3));
  const reasonsTitle = won ? (npc ? `Por qué ganó ${meName}` : "Por qué ganaste") : lost ? (npc ? `Por qué ganó ${themName}` : "Por qué perdiste") : "Por qué nadie ganó";

  // ── Qué te faltó / lo que costó ──
  let advice: BattleSummary["advice"];
  const heavyThem = them.ships.filter((c) => HEAVY.includes(c.cat) && c.alive > 0);
  if (!npc) {
    if (tag) {
      advice = { title: "Lo que costó", text: `Perdiste **${n(me.lost)}** unidades y otras **${n(me.out)}** quedaron fuera de combate (vuelven dañadas). Una victoria así deja tu flota a medio reconstruir.` };
    } else if (lost && approach.length > 0 && R.some((x) => x.title === "Te dispararon desde lejos")) {
      advice = { title: "Qué te faltó", text: `Tenían **${n(them.defenseTotal.total)} defensas y ${n(them.shipTotal.total)} naves**. Te faltó **alcance** (cañones de riel, bombarderos de línea) o más flotas a la vez. Espía antes y compara su poder con el tuyo.` };
    } else if (lost && me.value > 0 && them.value / me.value >= 1.5) {
      advice = { title: "Qué te faltó", text: `Su flota valía **${(them.value / me.value).toLocaleString("es-ES", { maximumFractionDigits: 1 })} veces** la tuya. Espía antes y ataca con más flotas a la vez.` };
    } else if (won && B.retreated && heavyThem.length > 0) {
      const esc = heavyThem.map((c) => catCount(c.cat, c.alive));
      advice = { title: "Ojo para la próxima", text: `Escaparon **${esc.length > 1 ? `${esc.slice(0, -1).join(", ")} y ${esc[esc.length - 1]}` : esc[0]}**. Te faltó daño pesado (cañones de riel o plasma) para hundir sus naves grandes antes de que huyeran.` };
    } else if (/munición/i.test(b.reason)) {
      advice = { title: "Qué te faltó", text: "**Munición.** Lleva naves de munición o más cargas en las bodegas para batallas largas." };
    } else if ((B.missilesFaced ?? 0) > 100 && pdThem >= 0.4) {
      advice = { title: "Ojo para la próxima", text: `Su defensa de punto derribó el **${pct(pdThem)}** de tus misiles: contra esta flota, los misiles rinden poco.` };
    } else if (lost && ewThem && (ewThem.jamMisses >= 50 || ewThem.trapped > 0) && !ewMe) {
      advice = { title: "Qué te faltó", text: `**Guerra electrónica.** Su flota llevaba ${ewThem.trapped > 0 ? "inhibidores" : "interferencia"} y la tuya nada. Investiga Guerra electrónica y suma fragatas Púlsar o destructores Eclipse; más tecnología también resiste mejor la suya.` };
    } else if (me.fleets.length > 1) {
      const worst = [...me.fleets].sort((a, b2) => b2.valueLost / Math.max(1, b2.value) - a.valueLost / Math.max(1, a.value))[0]!;
      if (worst.value > 0 && worst.valueLost / worst.value >= 0.4) advice = { title: "Ojo para la próxima", text: `**${worst.name}** fue la más castigada: perdió el ${pct(worst.valueLost / worst.value)} de su valor.` };
    }
  }

  // ── Cara a cara ──
  const versus: VersusRow[] = [
    { label: "Unidades al empezar", me: me.total, them: them.total, fmt: "num" },
    { label: "En pie al final", me: me.alive, them: them.alive, fmt: "num" },
    { label: "Valor que queda", me: me.value > 0 ? 1 - myLossShare : 0, them: them.value > 0 ? 1 - theirLossShare : 0, fmt: "pct" },
  ];
  if (A.fire || B.fire) {
    versus.push({ label: "Puntería", me: accMe, them: accThem, fmt: "pct" });
    versus.push({ label: "Daño causado", me: fMe.damage, them: fThem.damage, fmt: "big" });
  }
  if ((A.missilesFaced ?? 0) + (B.missilesFaced ?? 0) > 0) versus.push({ label: "Misiles derribados", me: A.intercepted ?? 0, them: B.intercepted ?? 0, fmt: "big" });
  if (repMe + repThem > 0) versus.push({ label: "Casco reparado", me: repMe, them: repThem, fmt: "big" });
  if ((ewMe?.jamMisses ?? 0) + (ewThem?.jamMisses ?? 0) > 0) versus.push({ label: "Fallos por interferencia", me: ewThem?.jamMisses ?? 0, them: ewMe?.jamMisses ?? 0, fmt: "big" });
  if ((ewMe?.paintedKilled ?? 0) + (ewThem?.paintedKilled ?? 0) > 0) versus.push({ label: "Marcadas y hundidas", me: ewMe?.paintedKilled ?? 0, them: ewThem?.paintedKilled ?? 0, fmt: "num" });
  versus.push({ label: "Moral al final", me: Math.max(0, A.morale), them: Math.max(0, B.morale), fmt: "num" });

  // ── Momentos clave ──
  const cand: (Moment & { round: number; score: number })[] = [];
  const meLostR = (x: (typeof rr)[number]) => x.lost?.[meKey];
  const themLostR = (x: (typeof rr)[number]) => x.lost?.[themKey];
  for (const x of rr.slice(1)) {
    const lm = meLostR(x);
    const lt = themLostR(x);
    const vm = lostValue(lm);
    const vt = lostValue(lt);
    const label = /aproximaci/i.test(x.phase ?? "") ? `APROX. ${x.round}` : `RONDA ${x.round}`;
    const fightersMe = Object.entries(lm ?? {}).filter(([id]) => battleCat(id) === "cazas").reduce((a, [, q]) => a + q, 0);
    const fightersThem = Object.entries(lt ?? {}).filter(([id]) => battleCat(id) === "cazas").reduce((a, [, q]) => a + q, 0);
    if (x.round <= 2 && fightersMe + fightersThem >= 20) {
      cand.push({ round: x.round, score: 2, label, tone: "neutral", text: `Choque de cazas: caen ${n(fightersThem)} de ${npc ? themName : "los suyos"} y ${n(fightersMe)} ${npc ? `de ${meName}` : "tuyos"}.` });
      continue;
    }
    if (/muerte/i.test(x.phase ?? "") && /reagrup|retirada/i.test(x.phase ?? "")) {
      cand.push({ round: x.round, score: 5, label, tone: "me", text: "Nadie gana: la flota se reagrupa y vuelve ¡a muerte!" });
      continue;
    }
    if (vt > 0) cand.push({ round: x.round, score: (vt / Math.max(1, them.value)) * 40, label, tone: "me", text: `${npc ? `${meName} hunde` : "Hundes"} ${lostText(lt)}.` });
    if (vm > 0) cand.push({ round: x.round, score: (vm / Math.max(1, me.value)) * 40, label, tone: "them", text: `${npc ? `${meName} pierde` : "Pierdes"} ${lostText(lm)}.` });
    if ((x.intercepted?.[meKey] ?? 0) >= 300 && !npc && vt + vm === 0) cand.push({ round: x.round, score: 0.3, label, tone: "me", text: `Tu defensa de punto derriba ${n(x.intercepted![meKey])} misiles.` });
  }
  const names = fleetNames[meKey] ?? (npc ? undefined : playerFleets);
  fsMe.forEach((f, i) => {
    if (f.flankedFrom != null) cand.push({ round: f.flankedFrom, score: 3, label: `RONDA ${f.flankedFrom}`, tone: "me", text: `${names?.[i] ?? (npc ? meName : "Tu flota")} rodea al enemigo y le da por el costado.` });
  });
  (B.fleetStats ?? []).forEach((f) => {
    if (f.flankedFrom != null) cand.push({ round: f.flankedFrom, score: 3, label: `RONDA ${f.flankedFrom}`, tone: "them", text: `${themName} te flanquea con sus naves rápidas.` });
  });
  // Una por ronda (la más importante), las cuatro mejores, en orden.
  const best = new Map<number, (typeof cand)[number]>();
  for (const c of cand) if (!best.has(c.round) || best.get(c.round)!.score < c.score) best.set(c.round, c);
  // La caída de una insignia siempre sale: se suma al momento de su ronda.
  const flagMoment = (round: number | undefined, tone: Moment["tone"], text: string) => {
    if (round == null) return;
    const cur = best.get(round);
    if (cur) best.set(round, { ...cur, score: cur.score + 100, text: `${cur.text} ${text}` });
    else best.set(round, { round, score: 100, label: `RONDA ${round}`, tone, text });
  };
  flagMoment(B.flagshipLostRound, "me", "Cae su nave insignia.");
  flagMoment(A.flagshipLostRound, "them", `Cae ${npc ? `la insignia de ${meName}` : "tu nave insignia"}.`);
  const moments: Moment[] = [...best.values()].sort((a, b2) => b2.score - a.score).slice(0, 4).sort((a, b2) => a.round - b2.round).map(({ label, tone, text }) => ({ label, tone, text }));
  const endText = won
    ? B.retreated ? `${themName} se retira con ${n(them.alive)} ${them.alive === 1 ? "unidad" : "unidades"}.` : `Cae lo último de ${themName}.`
    : lost ? (A.retreated ? `${npc ? meName : "Tu flota"} se retira con la moral en ${Math.max(0, Math.round(A.morale))}.` : `Cae lo último de ${npc ? meName : "tu flota"}.`)
    : "Fin del combate: nadie se impone.";
  moments.push({ label: "FINAL", tone: won ? "good" : lost ? "bad" : "neutral", text: endText });

  return {
    npc, meKey, themKey, meName, themName, me, them, forceLeft, outcome, tag, sentence, reasonsTitle, reasons, advice, versus, moments, rounds,
    terrain: b.terrainId ? TERRAINS[b.terrainId]?.name : undefined,
  };
}

/** Bajas de una ronda para la tabla del informe detallado: por clase del informe. */
export function roundLosses(lost: Record<string, number> | undefined): { cat: BattleCat; n: number }[] {
  const m = new Map<BattleCat, number>();
  for (const [id, q] of Object.entries(lost ?? {})) if (q > 0) m.set(battleCat(id), (m.get(battleCat(id)) ?? 0) + q);
  return [...m.entries()].map(([cat, q]) => ({ cat, n: q })).sort((a, b) => SHIP_CAT_ORDER.concat(DEFENSE_CAT_ORDER).indexOf(a.cat) - SHIP_CAT_ORDER.concat(DEFENSE_CAT_ORDER).indexOf(b.cat));
}

export { lostCount };
