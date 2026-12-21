/**
 * Civilizaciones vecinas y diplomacia.
 *
 * Cada grupo de los mundos vecinos es una civilización con carácter propio.
 * Con el reloj (también sin conexión) piensan cada pocas horas de partida:
 * su actitud hacia ti se mueve, fundan mundos nuevos (las expansionistas, más
 * deprisa y hacia ti), te proponen trueques, te declaran la guerra y te
 * atacan, se cansan de la guerra y piden la paz.
 *
 * Trueque (mezcla de Stellaris/Civilization, Anno y Offworld): acuerdos
 * continuos por hora que mueven recursos entre tu planeta y la civilización.
 * El cambio sale de la rareza de extracción, de lo que a esa civilización le
 * falta o le sobra en este momento, de su actitud, de la confianza que gana el
 * acuerdo con el tiempo y de la comisión que baja la Embajada. Se enciende y
 * se apaga cuando quieras, sin penalización (apagarlo reinicia la confianza).
 */
import { RESOURCES, type ResourceId, type Resources } from "../data/buildings";
import {
  DIPLO, EMBASSY, GROUP_TEMPER, NEW_CIVS, PACTS, RARITY, TEMPERS, BARTER,
  type Civ, type CivNote, type DiplomacyState, type NpcWar, type PactKind, type TradeDeal,
} from "../data/diplomacy";
import { SHIP_CLASSES } from "../data/ships";
import { WORLD, type NpcSide, type NpcWorld, type WCoords } from "../data/world";
import { makeNpcWorld, npcBody, npcGarrison } from "../data/worldgen";
import type { NpcWorldKind } from "../data/world";
import { createRng } from "../rng";
import { advance, capacities } from "./economy";
import { addReport, battleSeed, closeTeam, count, jointPartners, missionFleetName } from "./fleet";
import { stampDetection } from "./sensors";
import { homePlanet, pushLog, type BattleReport, type GameState, type Mission, type PirateNest, type Planet, type Raid } from "./state";
import { fight, freshWorldId, gapToEmpire, lostOf, midway, newEvent, npcTravelMs, outcomeOf, scaleShips, shareLoot, spawnDebris, splitDefenses, sysGap, winGoods, worldOf } from "./world";
import { securityAt } from "./fleet";
import { adaptFleet, adaptStale, observe } from "./adapt";
import { playerPower, relOf, worldPower, type PowerSeen } from "./power";

const H = 3_600_000;
const gh = (state: GameState, h: number) => (h * H) / state.speed;
type Check<T> = { ok: true; value: T } | { ok: false; reason: string };
const KINDS: NpcWorldKind[] = ["minera", "comercial", "agricola", "industrial", "fortaleza"];
const clampAtt = (x: number) => Math.max(-100, Math.min(100, x));
const mix = (...xs: number[]) => {
  let h = 0x9e3779b9;
  for (const x of xs) {
    h ^= x >>> 0;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
  }
  return h >>> 0;
};
const civIndex = (c: Civ) => Number(c.id.replace(/\D/g, "")) || 0;

// ───────────────────────────── Estado ─────────────────────────────

/** Diplomacia de la partida (se crea la primera vez con los grupos de los mundos vecinos). */
export function diplomacyOf(state: GameState): DiplomacyState {
  const w = worldOf(state);
  if (!w.diplomacy) {
    const names = [...new Set(w.worlds.map((x) => x.group))];
    const civs = names.map((name, i): Civ => {
      const temper = GROUP_TEMPER[name] ?? "neutral";
      const T = TEMPERS[temper];
      return {
        id: `c${i + 1}`, name, temper, attitude: T.base,
        thinkAt: state.now + gh(state, DIPLO.thinkH) * (0.3 + 0.12 * i),
        expandAt: state.now + gh(state, (DIPLO.expandH / T.expand) * (0.5 + 0.1 * i)),
        offerAt: state.now + gh(state, 10 + 6 * i),
        history: [],
      };
    });
    w.diplomacy = { civs, deals: [], tallyAt: state.now };
  }
  // Un grupo que aparece después (por ejemplo, colonos de un suceso) también es civilización.
  const d = w.diplomacy;
  for (const x of w.worlds) {
    if (d.civs.some((c) => c.name === x.group)) continue;
    const temper = GROUP_TEMPER[x.group] ?? "neutral";
    d.civs.push({
      id: `c${d.civs.length + 1}`, name: x.group, temper, attitude: TEMPERS[temper].base,
      thinkAt: state.now + gh(state, DIPLO.thinkH), expandAt: state.now + gh(state, DIPLO.expandH), offerAt: state.now + gh(state, 24), history: [],
    });
  }
  return d;
}

export const civById = (state: GameState, id: string) => diplomacyOf(state).civs.find((c) => c.id === id);
export const civOfWorld = (state: GameState, w: NpcWorld) => diplomacyOf(state).civs.find((c) => c.name === w.group);
export const civWorlds = (state: GameState, c: Civ) => (state.world?.worlds ?? []).filter((w) => w.group === c.name);
export const worldById = (state: GameState, id: string) => state.world?.worlds.find((w) => w.id === id);

/** Nivel de la Embajada más alta del imperio (la diplomacia es de todo el imperio). */
export function embassyLevel(state: GameState): number {
  let l = 0;
  for (const p of state.planets) l = Math.max(l, p.buildings.embajada ?? 0);
  return l;
}

function note(state: GameState, c: Civ, at: number, text: string, tone: CivNote["tone"], log = true) {
  c.history.push({ at, text, tone });
  if (c.history.length > 14) c.history.splice(0, c.history.length - 14);
  if (log) pushLog(state, { at, type: "diplomacia", civId: c.id, text: `${c.name}: ${text}` });
}

/**
 * Fase 9: poder de una civilización, en la misma escala que el tuyo: la base,
 * 30 por el nivel de su mundo mayor y la fuerza de todas sus flotas y
 * defensas juntas (las de todos sus mundos).
 */
export function civPower(state: GameState, c: Civ): number {
  const worlds = civWorlds(state, c);
  if (worlds.length === 0) return 0;
  const ships: Record<string, number> = {};
  const defenses: Record<string, number> = {};
  for (const w of worlds) {
    for (const [id, n] of Object.entries(w.ships)) ships[id] = (ships[id] ?? 0) + n;
    for (const [id, n] of Object.entries(w.defenses)) defenses[id] = (defenses[id] ?? 0) + n;
  }
  return worldPower({ level: Math.max(...worlds.map((w) => w.level)), ships, defenses });
}

/** Una civilización frente a ti (poder contra poder). */
export const seenCiv = (state: GameState, c: Civ): PowerSeen => {
  const value = civPower(state, c);
  const mine = playerPower(state);
  return { kind: "poder", value, mine, rel: relOf(value / Math.max(1, mine)) };
};

/** Lo que planea (solo con Inteligencia en la Embajada). */
export function civIntent(state: GameState, c: Civ): string {
  if (c.gone) return "Ya no existe.";
  if (c.war) {
    const left = c.war.nextAttackAt - state.now;
    return left > 0 ? `Prepara otro ataque contra ti (en unas ${Math.max(1, Math.round(left / H))} h).` : "Su flota está en camino.";
  }
  const T = TEMPERS[c.temper];
  if (T.aggression > 0 && c.attitude <= DIPLO.warBelow + 10 && c.pact !== "no_agresion" && !(c.truceUntil && c.truceUntil > state.now))
    return "Habla de guerra: si su actitud baja un poco más, te la declarará.";
  if (c.temper === "expansionista") return "Quiere crecer: buscará sistemas libres cerca de los tuyos.";
  if (c.attitude >= 30) return "Te ve como un socio fiable.";
  return "Sin planes contra ti por ahora.";
}

// ───────────────────────────── Trueque ─────────────────────────────

/** Cambio actual de un trueque: cuánto recibes por cada unidad que das. */
export function tradeRate(state: GameState, c: Civ, give: ResourceId, get: ResourceId, since?: number): { rate: number; parts: { label: string; k: number }[] } {
  const parts: { label: string; k: number }[] = [];
  const base = RARITY[give] / RARITY[get];
  parts.push({ label: "Rareza", k: base });
  let demand = 1;
  if (c.needs === give) demand *= 1 + BARTER.needBonus;
  if (c.surplus === get) demand *= 1 + BARTER.surplusBonus;
  if (c.needs === get) demand *= 1 - BARTER.needBonus * 0.6;
  if (c.surplus === give) demand *= 1 - BARTER.surplusBonus * 0.6;
  if (demand !== 1) parts.push({ label: "Su demanda", k: demand });
  const att = 1 + c.attitude / 400;
  parts.push({ label: "Actitud", k: att });
  const days = since != null ? Math.max(0, ((state.now - since) * state.speed) / (24 * H)) : 0;
  const trust = 1 + Math.min(BARTER.trustMax, BARTER.trustPerDay * days);
  if (trust > 1) parts.push({ label: "Confianza", k: trust });
  const fee = c.pact === "alianza" ? 0 : EMBASSY.fee(embassyLevel(state));
  parts.push({ label: "Comisión", k: 1 - fee });
  return { rate: base * demand * att * trust * (1 - fee), parts };
}

export const dealRate = (state: GameState, d: TradeDeal) => {
  const c = civById(state, d.civId);
  return c ? tradeRate(state, c, d.give, d.get, d.since).rate : 0;
};

/** Volumen máximo de un trueque (lo que das por hora, ya con la velocidad del universo). */
export function dealVolumeCap(state: GameState, civ?: Civ): number {
  const v = EMBASSY.volume(embassyLevel(state)) * state.speed;
  return Math.round(civ?.pact === "alianza" ? v * 1.25 : v);
}

const dealLive = (state: GameState, d: TradeDeal) => {
  if (!d.active) return false;
  const c = civById(state, d.civId);
  return !!c && !c.war && !c.gone;
};

/**
 * Suma los trueques del planeta a su producción por hora (se llama desde
 * productionRates). Si no queda del recurso que das y no se produce bastante,
 * el trueque entrega solo lo que llega; si el almacén de lo que recibes está
 * lleno, se pausa.
 */
export function applyDeals(state: GameState | undefined, p: Planet, perHour: Resources) {
  const deals = state?.world?.diplomacy?.deals;
  if (!state || !deals || deals.length === 0) return;
  const cap = capacities(p);
  for (const d of deals) {
    if (d.planetId !== p.id || !dealLive(state, d)) continue;
    if (p.resources[d.get] >= cap[d.get] - 1) continue;
    let give = d.givePerH;
    if (p.resources[d.give] <= 1e-6) give = Math.min(give, Math.max(0, perHour[d.give]));
    if (give <= 0) continue;
    perHour[d.give] -= give;
    perHour[d.get] += give * dealRate(state, d);
  }
}

/** Trueques activos con una civilización. */
const activeWith = (state: GameState, c: Civ) => diplomacyOf(state).deals.filter((d) => d.civId === c.id && d.active).length;

export function dealLimits(state: GameState): { active: number; max: number } {
  const d = diplomacyOf(state);
  return { active: d.deals.filter((x) => x.active).length, max: EMBASSY.deals(embassyLevel(state)) };
}

function tradeLock(state: GameState, c: Civ): string | null {
  if (embassyLevel(state) < 1) return "Construye una Embajada";
  if (c.gone) return "Esa civilización ya no existe";
  if (c.war) return "Estás en guerra con ellos";
  if (c.attitude < DIPLO.tradeMin) return `${c.name} no quiere comerciar contigo (actitud ${Math.round(c.attitude)})`;
  return null;
}

export function createDeal(
  state: GameState, civId: string, planetId: string, give: ResourceId, get: ResourceId, givePerH: number, nowMs: number,
): Check<TradeDeal> {
  advance(state, nowMs);
  const c = civById(state, civId);
  if (!c) return { ok: false, reason: "Esa civilización no existe" };
  const lock = tradeLock(state, c);
  if (lock) return { ok: false, reason: lock };
  const p = state.planets.find((x) => x.id === planetId);
  if (!p) return { ok: false, reason: "Ese asentamiento no existe" };
  if (!RESOURCES.includes(give) || !RESOURCES.includes(get) || give === get) return { ok: false, reason: "Elige dos recursos distintos" };
  const lim = dealLimits(state);
  if (lim.active >= lim.max) return { ok: false, reason: `Ya tienes ${lim.active} trueques activos, el máximo con tu Embajada` };
  const cap = dealVolumeCap(state, c);
  const v = Math.floor(givePerH);
  if (!(v > 0)) return { ok: false, reason: "Elige cuánto das por hora" };
  if (v > cap) return { ok: false, reason: `Con tu Embajada, como mucho ${cap.toLocaleString("es-ES")} por hora` };
  const d = diplomacyOf(state);
  const deal: TradeDeal = { id: state.nextId++, civId, planetId, give, get, givePerH: v, active: true, createdAt: state.now, since: state.now };
  d.deals.push(deal);
  note(state, c, state.now, "Firmasteis un trueque.", "good", false);
  state.actedAt = nowMs;
  return { ok: true, value: deal };
}

/** Enciende o apaga un trueque, sin penalización (apagarlo reinicia la confianza). */
export function setDealActive(state: GameState, dealId: number, active: boolean, nowMs: number): Check<null> {
  advance(state, nowMs);
  const d = diplomacyOf(state).deals.find((x) => x.id === dealId);
  if (!d) return { ok: false, reason: "Ese trueque no existe" };
  if (d.active === active) return { ok: true, value: null };
  if (active) {
    const c = civById(state, d.civId)!;
    const lock = tradeLock(state, c);
    if (lock) return { ok: false, reason: lock };
    const lim = dealLimits(state);
    if (lim.active >= lim.max) return { ok: false, reason: `Ya tienes ${lim.active} trueques activos, el máximo con tu Embajada` };
    d.givePerH = Math.min(d.givePerH, dealVolumeCap(state, c));
    d.since = state.now;
  }
  d.active = active;
  state.actedAt = nowMs;
  return { ok: true, value: null };
}

export function setDealVolume(state: GameState, dealId: number, givePerH: number, nowMs: number): Check<null> {
  advance(state, nowMs);
  const d = diplomacyOf(state).deals.find((x) => x.id === dealId);
  if (!d) return { ok: false, reason: "Ese trueque no existe" };
  const cap = dealVolumeCap(state, civById(state, d.civId));
  const v = Math.floor(givePerH);
  if (!(v > 0) || v > cap) return { ok: false, reason: `Entre 1 y ${cap.toLocaleString("es-ES")} por hora` };
  d.givePerH = v;
  state.actedAt = nowMs;
  return { ok: true, value: null };
}

export function removeDeal(state: GameState, dealId: number, nowMs: number): Check<null> {
  advance(state, nowMs);
  const d = diplomacyOf(state);
  const i = d.deals.findIndex((x) => x.id === dealId);
  if (i < 0) return { ok: false, reason: "Ese trueque no existe" };
  d.deals.splice(i, 1);
  state.actedAt = nowMs;
  return { ok: true, value: null };
}

/** Acepta lo que te proponen (un trueque, en el planeta que elijas, o la paz). */
export function acceptOffer(state: GameState, civId: string, planetId: string, nowMs: number): Check<string> {
  advance(state, nowMs);
  const c = civById(state, civId);
  if (!c?.offer) return { ok: false, reason: "No hay ninguna propuesta" };
  const o = c.offer;
  if (o.kind === "paz") {
    makePeace(state, c, state.now, "Aceptaste la paz que pedían.");
    state.actedAt = nowMs;
    return { ok: true, value: "Paz firmada" };
  }
  c.offer = undefined;
  const r = createDeal(state, civId, planetId, o.give!, o.get!, Math.min(o.perH ?? 1, dealVolumeCap(state, c)), nowMs);
  if (!r.ok) {
    c.offer = o;
    return r;
  }
  c.attitude = clampAtt(c.attitude + 4);
  return { ok: true, value: "Trueque en marcha" };
}

export function rejectOffer(state: GameState, civId: string, nowMs: number): Check<null> {
  advance(state, nowMs);
  const c = civById(state, civId);
  if (!c?.offer) return { ok: false, reason: "No hay ninguna propuesta" };
  c.offer = undefined;
  c.attitude = clampAtt(c.attitude - 1);
  state.actedAt = nowMs;
  return { ok: true, value: null };
}

// ───────────────────────────── Guerra, paz, pactos y regalos ─────────────────────────────

function startWar(state: GameState, c: Civ, at: number, by: "jugador" | "ellos") {
  const rng = createRng(mix(state.seed, civIndex(c), Math.floor(at / 1000)));
  c.war = { since: at, by, nextAttackAt: at + gh(state, (by === "ellos" ? 10 : 24) + rng.int(14)), attacks: 0, weariness: 0 };
  c.offer = undefined;
  c.attitude = clampAtt(Math.min(c.attitude, -70));
  for (const d of diplomacyOf(state).deals) if (d.civId === c.id) d.active = false;
  const broke = c.pact;
  c.pact = undefined;
  if (by === "jugador") {
    const hit = broke === "alianza" ? 30 : broke === "no_agresion" ? 20 : c.temper === "pacifica" ? 12 : 6;
    for (const o of diplomacyOf(state).civs) if (o !== c && !o.gone) {
      o.attitude = clampAtt(o.attitude - hit);
      if (broke) note(state, o, at, `Rompiste tu ${PACTS[broke].name.toLowerCase()} con ${c.name}: ya no se fían de ti.`, "bad", false);
    }
    note(state, c, at, broke ? `Les declaraste la guerra rompiendo tu ${PACTS[broke].name.toLowerCase()}.` : "Les declaraste la guerra.", "bad");
  } else note(state, c, at, "Te declaran la guerra.", "bad");
}

export function declareWar(state: GameState, civId: string, nowMs: number): Check<null> {
  advance(state, nowMs);
  const c = civById(state, civId);
  if (!c || c.gone) return { ok: false, reason: "Esa civilización no existe" };
  if (c.war) return { ok: false, reason: "Ya estáis en guerra" };
  startWar(state, c, state.now, "jugador");
  state.actedAt = nowMs;
  return { ok: true, value: null };
}

function makePeace(state: GameState, c: Civ, at: number, text: string) {
  c.war = undefined;
  c.offer = undefined;
  c.truceUntil = at + gh(state, DIPLO.truceH);
  c.attitude = clampAtt(Math.max(c.attitude, -20));
  note(state, c, at, text, "good");
}

/** Cómo de dispuestos están a firmar la paz (60 o más: aceptan) y el tributo que la aseguraría. */
export function peaceTerms(state: GameState, c: Civ): { score: number; need: number; tribute: number } {
  const w = c.war;
  if (!w) return { score: 100, need: 60, tribute: 0 };
  const score = Math.round(w.weariness + EMBASSY.peacePerLevel * embassyLevel(state) + c.attitude / 3 + (w.by === "ellos" ? 0 : 10) - (c.temper === "belicosa" ? 15 : 0));
  const need = 60;
  const lv = civWorlds(state, c).reduce((a, x) => a + x.level, 0);
  const tribute = score >= need ? 0 : Math.round((need - score) * 60 * (1 + lv / 4));
  return { score, need, tribute };
}

export function proposePeace(state: GameState, civId: string, payTribute: boolean, nowMs: number): Check<"aceptada" | "rechazada"> {
  advance(state, nowMs);
  const c = civById(state, civId);
  if (!c?.war) return { ok: false, reason: "No estáis en guerra" };
  if (embassyLevel(state) < 1) return { ok: false, reason: "Hace falta una Embajada para negociar" };
  if (c.peaceTryAt && c.peaceTryAt > state.now) return { ok: false, reason: "Acaban de rechazar tu propuesta: espera unas horas" };
  const t = peaceTerms(state, c);
  if (t.score >= t.need || payTribute) {
    if (payTribute && t.tribute > 0) {
      if (state.credits + 1e-9 < t.tribute) return { ok: false, reason: `Faltan ${Math.ceil(t.tribute - state.credits).toLocaleString("es-ES")} créditos para el tributo` };
      state.credits -= t.tribute;
    }
    makePeace(state, c, state.now, t.tribute > 0 && payTribute ? `Firmasteis la paz (pagaste ${t.tribute.toLocaleString("es-ES")} créditos de tributo).` : "Aceptan tu propuesta de paz.");
    state.actedAt = nowMs;
    return { ok: true, value: "aceptada" };
  }
  c.peaceTryAt = state.now + gh(state, 12);
  note(state, c, state.now, "Rechazan tu propuesta de paz.", "bad", false);
  state.actedAt = nowMs;
  return { ok: true, value: "rechazada" };
}

export function pactLock(state: GameState, c: Civ, kind: PactKind): string | null {
  const P = PACTS[kind];
  if (c.gone) return "Esa civilización ya no existe";
  if (c.war) return "Primero firmad la paz";
  if (embassyLevel(state) < P.embassy) return `Hace falta Embajada ${P.embassy}`;
  if (c.attitude < P.attitude) return `Hace falta actitud ${P.attitude} (tienen ${Math.round(c.attitude)})`;
  if (c.pact === kind) return "Ya lo tenéis";
  return null;
}

export function signPact(state: GameState, civId: string, kind: PactKind, nowMs: number): Check<null> {
  advance(state, nowMs);
  const c = civById(state, civId);
  if (!c) return { ok: false, reason: "Esa civilización no existe" };
  const lock = pactLock(state, c, kind);
  if (lock) return { ok: false, reason: lock };
  c.pact = kind;
  note(state, c, state.now, `Firmasteis un ${PACTS[kind].name.toLowerCase()}.`, "good");
  state.actedAt = nowMs;
  return { ok: true, value: null };
}

/** Deja un pacto sin romperlo (sin guerra): baja un poco la actitud. */
export function cancelPact(state: GameState, civId: string, nowMs: number): Check<null> {
  advance(state, nowMs);
  const c = civById(state, civId);
  if (!c?.pact) return { ok: false, reason: "No tenéis ningún pacto" };
  note(state, c, state.now, `Dejaste el ${PACTS[c.pact].name.toLowerCase()}.`, "info", false);
  c.pact = undefined;
  c.attitude = clampAtt(c.attitude - 10);
  state.actedAt = nowMs;
  return { ok: true, value: null };
}

export function giftLock(state: GameState, c: Civ): string | null {
  if (embassyLevel(state) < 1) return "Construye una Embajada";
  if (c.gone) return "Esa civilización ya no existe";
  if (c.giftAt && state.now - c.giftAt < gh(state, DIPLO.giftEveryH)) return "Ya les mandaste un regalo hoy";
  if (state.credits < DIPLO.giftCredits) return `Hace falta ${DIPLO.giftCredits} créditos`;
  return null;
}

export function sendGift(state: GameState, civId: string, nowMs: number): Check<null> {
  advance(state, nowMs);
  const c = civById(state, civId);
  if (!c) return { ok: false, reason: "Esa civilización no existe" };
  const lock = giftLock(state, c);
  if (lock) return { ok: false, reason: lock };
  state.credits -= DIPLO.giftCredits;
  c.giftAt = state.now;
  c.attitude = clampAtt(c.attitude + (c.war ? DIPLO.giftAttitude / 2 : DIPLO.giftAttitude));
  c.favor = Math.min(DIPLO.favorMax, (c.favor ?? 0) + DIPLO.favorPerGift);
  if (c.war) c.war.weariness = Math.min(100, c.war.weariness + 5);
  note(state, c, state.now, "Recibieron tu regalo.", "good", false);
  state.actedAt = nowMs;
  return { ok: true, value: null };
}

// ───────────────────────────── Atacar un mundo vecino ─────────────────────────────

/** Al salir un ataque contra un mundo: si no estabais en guerra, se la declaras. */
export function onWorldAttackLaunched(state: GameState, worldId: string, at: number) {
  const w = worldById(state, worldId);
  const c = w ? civOfWorld(state, w) : undefined;
  if (c && !c.war) startWar(state, c, at, "jugador");
}

export const npcSideOfWorld = (state: GameState, w: NpcWorld): NpcSide => ({
  name: `${w.name} · ${civOfWorld(state, w)?.name ?? w.group}`,
  ships: { ...w.ships }, defenses: { ...w.defenses }, pilots: Math.min(5, w.level), commander: w.level + 1, pirate: false, worldId: w.id,
});

/** Tu flota llega a un mundo vecino: asedio contra su guarnición y, si ganas, lo que pedía el objetivo. */
export function attackWorld(state: GameState, m: Mission, t: number) {
  const target = m.target as { type: "mundo"; worldId: string };
  const w = worldById(state, target.worldId);
  if (!w) {
    addReport(state, { at: t, kind: "ataque", title: "El mundo ya no estaba", outcome: "informe", note: "Lo arrasaron antes de que llegaras." });
    return;
  }
  const c = civOfWorld(state, w);
  if (c && !c.war) startWar(state, c, t, "jugador");
  // Fase 9: recuerdan lo que traes (IA adaptativa).
  if (c) c.adapt = observe(c.adapt, { ...m.ships, ...Object.fromEntries(m.damaged.map((d) => [d.id, 1])) }, t);
  const objective = m.objective ?? "saqueo";
  // Si vienes a borrarlo del mapa, una parte de su flota se aparta para escoltar
  // la evacuación: no entra en la batalla en órbita y huye antes del asalto a la superficie.
  const evacuating = objective === "destruccion_total" && w.level <= 2;
  const escort = evacuating ? fleeShare(w.ships) : {};
  for (const [id, n] of Object.entries(escort)) w.ships[id] = (w.ships[id] ?? 0) - n;
  const side = npcSideOfWorld(state, w);
  // Fase 8B: las flotas de la misma fuerza de tarea que llegan a la vez atacan juntas.
  const team = [m, ...jointPartners(state, m, t)];
  const r = fight(state, t, m.id * 17 + 3, { npc: [], missions: team, doctrine: m.doctrine ?? "asalto" }, { npc: [side], missions: [], doctrine: "defensa" }, { siege: true, coords: w.coords, bodyId: `p${w.coords.position}` });
  const alive = splitDefenses(side, r.npcB[0]?.ships ?? {});
  w.ships = alive.ships;
  w.defenses = alive.defenses;
  const won = r.battle.winner === "atacante";
  const rng = createRng(battleSeed(state, m.id * 71 + 9));
  let loot: Resources | undefined;
  let note2 = "";
  let razed = false;
  const sv = won ? winGoods(team, r.battle.defensor, m.id * 43 + 7) : {};
  if (won) {
    const fresh = !(w.raidedUntil && w.raidedUntil > t);
    const base = 1500 * w.level * w.level * (state.speed / 4) * (fresh ? 1 : 0.25) * (objective === "saqueo" ? 1 : 0.4);
    const want = {
      ferrita: Math.round(base * (0.8 + 0.4 * rng.next())),
      silicio: Math.round(base * 0.6 * (0.8 + 0.4 * rng.next())),
      helio3: Math.round(base * 0.25 * (0.8 + 0.4 * rng.next())),
    };
    if (objective !== "destruir_defensas") loot = shareLoot(team, want);
    w.raidedUntil = t + gh(state, 72);
    if (objective === "destruir_defensas") {
      w.defenses = {};
      note2 = "Sus defensas quedaron arrasadas.";
    } else if (objective === "bombardeo") {
      w.level = Math.max(1, w.level - 1);
      note2 = `Bombardeado: baja a nivel ${w.level}.`;
    } else if (objective === "destruccion_total") {
      if (w.level <= 2) razed = true;
      else {
        w.level -= 2;
        w.defenses = {};
        note2 = `Resiste en la superficie: baja a nivel ${w.level}. Otro asalto total lo borrará del mapa.`;
      }
    } else note2 = fresh ? "Saqueado." : "Lo habían saqueado hace poco: quedaba poco que llevarse.";
  } else note2 = r.battle.winner === "empate" ? "Ninguno pudo con el otro." : "Su guarnición resistió.";
  if (c) {
    if (c.war) c.war.weariness = Math.min(100, c.war.weariness + (won ? (razed ? 35 : 20) : 6));
    c.attitude = clampAtt(c.attitude - 8);
  }
  if (!razed) for (const [id, n] of Object.entries(escort)) w.ships[id] = (w.ships[id] ?? 0) + n; // la escolta vuelve a su puesto
  let refuge: NpcWorld | null = null;
  if (razed) {
    // Huyen la escolta de la evacuación y lo que quedó en pie en órbita, y fundan otro mundo.
    const fled: Record<string, number> = { ...escort };
    for (const [id, n] of Object.entries(w.ships)) if (n > 0) fled[id] = (fled[id] ?? 0) + n;
    refuge = foundRefuge(state, w, fled, t, rng);
    const saved = count(fled);
    const ws = worldOf(state).worlds;
    ws.splice(ws.indexOf(w), 1);
    note2 = "Sin cuartel: el mundo deja de existir.";
    if (refuge) {
      note2 += ` Antes del asalto a la superficie, parte de sus fuerzas huyó${saved > 0 ? ` (${saved} naves)` : ""} con colonos y fundó ${refuge.name} [${refuge.coords.galaxy}:${refuge.coords.system}:${refuge.coords.position}].`;
      if (c) note(state, c, t, `Los supervivientes de ${w.name} fundaron ${refuge.name} [${refuge.coords.galaxy}:${refuge.coords.system}:${refuge.coords.position}].`, "info");
    } else if (saved > 0) note2 += " Los que huyeron no encontraron dónde asentarse y se dispersaron.";
    if (c) {
      c.razed = (c.razed ?? 0) + 1;
      note(state, c, t, `Arrasaste ${w.name}.`, "bad");
      if (c.temper === "pacifica") for (const o of diplomacyOf(state).civs) if (o !== c && !o.gone) o.attitude = clampAtt(o.attitude - 10);
      if (civWorlds(state, c).length === 0) {
        c.gone = true;
        c.war = undefined;
        note(state, c, t, "Su último mundo cayó: la civilización desaparece.", "bad");
      }
    }
  } else if (c && won) note(state, c, t, `Tu flota venció en ${w.name}.`, "bad", false);
  addReport(state, {
    at: t, kind: "ataque", title: `Ataque a ${w.name} · ${c?.name ?? w.group}`, playerSide: "atacante", battle: r.battle,
    outcome: outcomeOf(r.battle, "atacante"), loot, ...sv, note: note2,
    fleetNames: team.length > 1 ? team.map((x) => missionFleetName(state, x)) : undefined,
  });
  spawnDebris(state, t, w.coords, r.battle.debris, lostOf(r.battle.defensor), m.id * 19 + 5, r.battle.debrisGoods);
  closeTeam(state, team, t);
}

/** Mundo NPC destruido del todo: parte de sus fuerzas huye y coloniza otro planeta. */
export const NPC_FLIGHT = {
  /** Parte de su flota que se aparta para escoltar la evacuación (no lucha en órbita). */
  share: 0.25,
  /** A cuántos sistemas buscan refugio (lejos de ti si pueden). */
  minGap: 3,
  maxGap: 12,
};

/** La escolta de la evacuación: una parte de cada tipo de nave de guerra. */
export function fleeShare(ships: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(ships)) {
    const k = Math.floor(n * NPC_FLIGHT.share);
    if (k > 0) out[id] = k;
  }
  return out;
}

/**
 * Los que huyen de un mundo arrasado fundan uno nuevo de nivel 1 de la misma
 * civilización, en un sistema libre cercano (alejándose de tus dominios), con
 * las naves que salvaron. Sin sitio libre, se dispersan (devuelve null).
 */
function foundRefuge(state: GameState, from: NpcWorld, fled: Record<string, number>, t: number, rng: ReturnType<typeof createRng>): NpcWorld | null {
  const w = worldOf(state);
  const home = homePlanet(state).coords;
  const taken = new Set([...w.worlds.map((x) => x.coords.system), ...state.planets.map((p) => p.coords.system), ...state.nests.map((n) => n.coords.system)]);
  const away = Math.sign(from.coords.system - home.system) || 1;
  for (let tries = 0; tries < 12; tries++) {
    const d = NPC_FLIGHT.minGap + rng.int(NPC_FLIGHT.maxGap - NPC_FLIGHT.minGap + 1);
    const dir = tries < 8 ? away : -away;
    const system = Math.max(1, Math.min(499, from.coords.system + dir * d));
    if (taken.has(system)) continue;
    const body = npcBody(state.seed, homePlanet(state).coords, from.coords.galaxy, system, rng.next());
    if (!body) continue;
    const nw = makeNpcWorld(freshWorldId(state), body.name, from.group, from.kind, { galaxy: from.coords.galaxy, system, position: body.position }, 1, t, state.speed);
    for (const [id, n] of Object.entries(fled)) if (n > 0) nw.ships[id] = (nw.ships[id] ?? 0) + n;
    w.worlds.push(nw);
    return nw;
  }
  return null;
}

/** Una sonda en un mundo vecino: su guarnición. */
export function spyWorld(state: GameState, m: Mission, t: number) {
  const target = m.target as { type: "mundo"; worldId: string };
  const w = worldById(state, target.worldId);
  if (!w) return;
  const c = civOfWorld(state, w);
  const list = (o: Record<string, number>) => Object.entries(o).filter(([, n]) => n > 0).map(([id, n]) => `${n} ${SHIP_CLASSES[id]?.name.toLowerCase() ?? id}`).join(", ") || "nada";
  // Fase 10: el escaneo queda guardado para el compositor (Simular combate y asistente).
  w.intel = { at: t, ships: { ...w.ships }, defenses: { ...w.defenses } };
  addReport(state, {
    at: t, kind: "espionaje", title: `Espionaje en ${w.name} · ${c?.name ?? w.group}`, outcome: "informe",
    intel: { at: t, ships: { ...w.ships }, defenses: { ...w.defenses }, loot: { ferrita: 0, silicio: 0, helio3: 0 } }, worldId: w.id,
    note: `Nivel ${w.level}. Naves: ${list(w.ships)}. Defensas: ${list(w.defenses)}.${w.raidedUntil && w.raidedUntil > t ? " Se recupera de un saqueo." : ""}`,
  });
}

// ───────────────────────────── Sus ataques ─────────────────────────────

/** Para el asedio de un planeta tuyo: la flota de la civilización hace de «nido» (sin guardar nada en él). */
export function civRaidNest(state: GameState, raid: Raid): PirateNest {
  const c = civById(state, raid.civId!);
  const w = raid.worldId ? worldById(state, raid.worldId) : undefined;
  return {
    id: `civ:${raid.civId}`, name: c?.name ?? "Civilización", tier: Math.max(1, Math.min(5, w?.level ?? 3)), type: "saqueadores",
    coords: { ...(w?.coords ?? homePlanet(state).coords) }, terrainId: "abierto", ships: {}, defenses: {},
    loot: { ferrita: 0, silicio: 0, helio3: 0 }, debris: { ferrita: 0, silicio: 0 }, growth: 1, lastGrowthAt: 0,
    destroyedAt: 0, respawnAt: null, nextRaidAt: Infinity, intel: null, seen: true,
  };
}

/** Su ataque terminó: los supervivientes vuelven a su mundo y la guerra los cansa (más si pierden). */
export function civRaidResolved(state: GameState, raid: Raid, outcome: BattleReport["outcome"], survivors: Record<string, number>) {
  const c = civById(state, raid.civId!);
  const w = raid.worldId ? worldById(state, raid.worldId) : undefined;
  if (w) for (const [id, n] of Object.entries(survivors)) w.ships[id] = (w.ships[id] ?? 0) + n;
  if (!c) return;
  const p = state.planets.find((x) => x.id === raid.planetId);
  // Si pierden se cansan mucho; si ganan, el botín también les quita ganas de seguir.
  if (c.war) c.war.weariness = Math.min(100, c.war.weariness + (outcome === "victoria" ? 25 : 10));
  note(state, c, raid.arriveAt, outcome === "victoria" ? `Su ataque a ${p?.name ?? "tu planeta"} fracasó.` : `Atacaron ${p?.name ?? "tu planeta"}.`, outcome === "victoria" ? "good" : "bad", false);
}

function launchAttack(state: GameState, c: Civ, at: number, rng: ReturnType<typeof createRng>) {
  const targets = state.planets.filter((p) => (p.kind ?? "planeta") === "planeta");
  const worlds = civWorlds(state, c);
  if (targets.length === 0 || worlds.length === 0) return;
  // Del mundo más fuerte cercano, al planeta tuyo más cercano.
  const near = (w: NpcWorld) => Math.min(...targets.map((p) => sysGap(w.coords, p.coords)));
  const from = [...worlds].sort((a, b) => b.level - a.level || near(a) - near(b))[0]!;
  const p = [...targets].sort((a, b) => sysGap(from.coords, a.coords) - sysGap(from.coords, b.coords))[0]!;
  const lvl = Math.min(5, from.level + 1);
  const k = (1 + Math.min(1, 0.2 * c.war!.attacks)) * (c.temper === "belicosa" ? 1.3 : 1);
  // Fase 9: su flota de ataque lleva lo que mejor contrarresta lo que te vieron.
  const ships = adaptFleet(scaleShips(npcGarrison("fortaleza", lvl).ships, k), adaptStale(c.adapt, at, state.speed) ? undefined : c.adapt, lvl);
  const garrison = scaleShips(from.ships, 0.5);
  for (const [id, n] of Object.entries(garrison)) {
    ships[id] = (ships[id] ?? 0) + n;
    from.ships[id] = Math.max(0, (from.ships[id] ?? 0) - n);
  }
  if (count(ships) === 0) return;
  const objective = rng.chance(0.65) ? "saqueo" : rng.chance(0.5) ? "bombardeo" : "destruir_defensas";
  const travel = npcTravelMs(state, ships, from.coords as WCoords, p.coords, 1.2);
  const raid: Raid = { id: state.nextId++, nestId: "", civId: c.id, worldId: from.id, objective, planetId: p.id, ships, launchAt: at, arriveAt: at + travel, detectedAt: at, intelLevel: 0 };
  state.raids.push(raid);
  c.war!.attacks++;
  stampDetection(state, raid, c.name, true);
}

// ───────────────────────────── Turno de cada civilización ─────────────────────────────

function expand(state: GameState, c: Civ, at: number, rng: ReturnType<typeof createRng>) {
  const w = worldOf(state);
  if (w.worlds.length >= DIPLO.maxWorlds) return;
  const mine = civWorlds(state, c).filter((x) => x.level >= 2);
  if (mine.length === 0) return;
  const home = homePlanet(state).coords;
  const src = c.temper === "expansionista" && rng.chance(0.7)
    ? [...mine].sort((a, b) => sysGap(a.coords, home) - sysGap(b.coords, home))[0]!
    : mine[rng.int(mine.length)]!;
  const taken = new Set([...w.worlds.map((x) => x.coords.system), ...state.planets.map((p) => p.coords.system), ...state.nests.map((n) => n.coords.system)]);
  for (let tries = 0; tries < 8; tries++) {
    const d = 2 + rng.int(9);
    const toward = c.temper === "expansionista" && rng.chance(0.7) ? Math.sign(home.system - src.coords.system) || 1 : rng.next() < 0.5 ? -1 : 1;
    const system = Math.max(1, Math.min(499, src.coords.system + toward * d));
    if (taken.has(system)) continue;
    const body = npcBody(state.seed, homePlanet(state).coords, src.coords.galaxy, system, rng.next());
    if (!body) continue;
    const nw = makeNpcWorld(freshWorldId(state), body.name, c.name, KINDS[rng.int(KINDS.length)]!, { galaxy: src.coords.galaxy, system, position: body.position }, 1, at, state.speed, src.id);
    w.worlds.push(nw);
    const gap = Math.min(...state.planets.map((p) => sysGap(p.coords, nw.coords)));
    note(state, c, at, `Fundaron ${nw.name} [${nw.coords.galaxy}:${nw.coords.system}:${nw.coords.position}], a ${gap} sistemas de tus dominios.`, gap <= 8 && TEMPERS[c.temper].aggression > 0.5 ? "bad" : "info");
    if (gap <= 8 && TEMPERS[c.temper].aggression > 0.5) c.attitude = clampAtt(c.attitude - 6);
    return;
  }
}

function rotateMarket(state: GameState, c: Civ, at: number, rng: ReturnType<typeof createRng>) {
  const needs = RESOURCES[rng.int(RESOURCES.length)]!;
  const rest = RESOURCES.filter((r) => r !== needs);
  c.needs = needs;
  c.surplus = rest[rng.int(rest.length)]!;
  c.marketUntil = at + gh(state, BARTER.marketH * (0.75 + 0.5 * rng.next()));
}

function think(state: GameState, c: Civ, at: number) {
  const rng = createRng(mix(state.seed, civIndex(c), Math.floor(at / 1000)));
  const T = TEMPERS[c.temper];
  const lvl = embassyLevel(state);
  const worlds = civWorlds(state, c);
  if (worlds.length === 0) {
    if (!c.gone) {
      c.gone = true;
      c.war = undefined;
      note(state, c, at, "Ya no le quedan mundos.", "info");
    }
    return;
  }
  if (!c.marketUntil || at >= c.marketUntil) rotateMarket(state, c, at, rng);
  if (c.offer && c.offer.expiresAt <= at) c.offer = undefined;

  // Actitud: tiende a su punto de equilibrio (carácter, Embajada, trueques, pactos y fronteras).
  let target = T.base;
  if (c.temper !== "belicosa") target += EMBASSY.goodwill(lvl);
  target += Math.min(24, 8 * activeWith(state, c));
  if (c.favor) {
    target += c.favor;
    c.favor = Math.max(0, c.favor - DIPLO.favorDecay);
  }
  if (c.pact === "no_agresion") target += 10;
  if (c.pact === "alianza") target += 20;
  const border = Math.min(...worlds.map((w) => Math.min(...state.planets.map((p) => sysGap(p.coords, w.coords)))));
  if (T.aggression > 0.5 && border <= 6) target -= 15;
  if (c.war) target = Math.min(target, -60);
  const step = DIPLO.drift + (activeWith(state, c) > 0 ? BARTER.attitudePerTurn : 0);
  c.attitude = clampAtt(c.attitude + Math.max(-step, Math.min(step, target - c.attitude)));

  const calm = at < state.createdAt + gh(state, DIPLO.peaceDays * 24);
  if (c.war) {
    c.war.weariness = Math.min(100, c.war.weariness + 0.75);
    // Agotados del todo: se retiran de la guerra por su cuenta.
    if (c.war.weariness >= 100) {
      makePeace(state, c, at, "Agotados, se retiran de la guerra: hay tregua.");
      return;
    }
    if (at >= c.war.nextAttackAt) {
      launchAttack(state, c, at, rng);
      c.war.nextAttackAt = at + gh(state, DIPLO.attackEveryH * (0.8 + 0.4 * rng.next()));
    }
    if (c.war.weariness >= 70 && !c.offer && rng.chance(0.3)) {
      c.offer = { kind: "paz", at, expiresAt: at + gh(state, DIPLO.offerLastsH) };
      note(state, c, at, "Están cansados de la guerra: te piden la paz.", "good");
    }
  } else if (!calm && T.aggression > 0 && c.pact !== "no_agresion" && c.pact !== "alianza" && !(c.truceUntil && c.truceUntil > at) && c.attitude <= DIPLO.warBelow && rng.chance(0.25 * T.aggression)) {
    startWar(state, c, at, "ellos");
  } else if (lvl >= 1 && !c.offer && at >= c.offerAt && c.attitude >= DIPLO.tradeMin && rng.chance(Math.min(0.95, T.trade + (c.attitude > 30 ? 0.15 : 0)))) {
    // Te proponen dar lo que les falta a cambio de lo que les sobra.
    const perH = Math.max(1, Math.round(dealVolumeCap(state, c) * (0.35 + 0.3 * rng.next())));
    c.offer = { kind: "trueque", give: c.needs, get: c.surplus, perH, at, expiresAt: at + gh(state, DIPLO.offerLastsH) };
    c.offerAt = at + gh(state, DIPLO.offerEveryH * (1 + rng.next()));
    note(state, c, at, "Te proponen un trueque.", "info");
  }

  // Aliados: de vez en cuando te mandan un regalo de lo que les sobra.
  if (c.pact === "alianza" && (!c.giftAt || at - c.giftAt >= gh(state, 48)) && c.surplus) {
    const home = homePlanet(state);
    const n = Math.round(dealVolumeCap(state, c) * 2);
    const room = Math.max(0, capacities(home)[c.surplus] - home.resources[c.surplus]);
    const got = Math.min(n, room);
    if (got > 0) {
      home.resources[c.surplus] += got;
      c.giftAt = at;
      note(state, c, at, `Te regalan ${got.toLocaleString("es-ES")} de ${c.surplus === "helio3" ? "helio-3" : c.surplus} (llegan a ${home.name}).`, "good");
    }
  }

  maybeStartNpcWar(state, c, at, rng);

  if (at >= c.expandAt) {
    expand(state, c, at, rng);
    c.expandAt = at + gh(state, (DIPLO.expandH / T.expand) * (0.8 + 0.4 * rng.next()));
  }
}

export function diplomacyNextEvent(state: GameState): number {
  const d = state.world?.diplomacy;
  if (!d) return state.world && !state.world.off && state.world.worlds.length > 0 ? state.now : Infinity;
  let next = d.arrivalAt ?? Infinity;
  for (const c of d.civs) if (!c.gone && c.thinkAt < next) next = c.thinkAt;
  for (const x of d.npcWars ?? []) next = Math.min(next, x.nextAt, x.until);
  return next;
}

export function processDiplomacyAt(state: GameState, t: number): boolean {
  const w = state.world;
  if (!w || w.off || w.worlds.length === 0) return false;
  const fresh = !w.diplomacy;
  const d = diplomacyOf(state);
  let changed = fresh;
  for (let guard = 0; guard < 2000; guard++) {
    const c = d.civs.filter((x) => !x.gone && x.thinkAt <= t).sort((a, b) => a.thinkAt - b.thinkAt)[0];
    if (!c) break;
    const at = c.thinkAt;
    c.thinkAt = at + gh(state, DIPLO.thinkH);
    think(state, c, at);
    changed = true;
  }
  // Guerras entre civilizaciones: batallas por sus mundos hasta que firman la paz.
  for (let guard = 0; guard < 500; guard++) {
    const x = (d.npcWars ?? []).filter((y) => Math.min(y.nextAt, y.until) <= t).sort((p, q) => Math.min(p.nextAt, p.until) - Math.min(q.nextAt, q.until))[0];
    if (!x) break;
    stepNpcWar(state, x, Math.min(x.nextAt, x.until));
    changed = true;
  }
  // Llegan civilizaciones nuevas de fuera de la región.
  if (d.arrivalAt == null) d.arrivalAt = state.now + gh(state, DIPLO.arrivalH[0]);
  for (let guard = 0; guard < 100 && d.arrivalAt <= t; guard++) {
    const at: number = d.arrivalAt;
    const rng = createRng(mix(state.seed, 0xa77, Math.floor(at / 1000)));
    d.arrivalAt = at + gh(state, DIPLO.arrivalH[0] + rng.int(DIPLO.arrivalH[1] - DIPLO.arrivalH[0]));
    spawnArrival(state, at, rng);
    changed = true;
  }
  return changed;
}

// ───────────────────────────── Guerras entre civilizaciones ─────────────────────────────

/** Civilización con la que está en guerra otra (si alguna). */
export function npcWarsOf(state: GameState, c: Civ): NpcWar[] {
  return (diplomacyOf(state).npcWars ?? []).filter((x) => x.a === c.id || x.b === c.id);
}

function maybeStartNpcWar(state: GameState, c: Civ, at: number, rng: ReturnType<typeof createRng>) {
  const d = diplomacyOf(state);
  const wars = (d.npcWars ??= []);
  if (wars.length >= DIPLO.npcWarsMax || npcWarsOf(state, c).length > 0 || (c.newUntil && c.newUntil > at)) return;
  const T = TEMPERS[c.temper];
  if (!rng.chance(0.05 * T.aggression + (c.temper === "expansionista" ? 0.02 : 0))) return;
  const mine = civWorlds(state, c);
  if (mine.length === 0) return;
  const gapTo = (o: Civ) => Math.min(...civWorlds(state, o).map((w) => Math.min(...mine.map((m) => sysGap(m.coords, w.coords)))));
  const foes = d.civs.filter((o) => o !== c && !o.gone && !(o.newUntil && o.newUntil > at) && civWorlds(state, o).length > 0 && npcWarsOf(state, o).length === 0)
    .sort((a, b) => gapTo(a) - gapTo(b));
  const foe = foes[0];
  if (!foe || gapTo(foe) > 80) return;
  const until = at + gh(state, DIPLO.npcWarH[0] + rng.int(DIPLO.npcWarH[1] - DIPLO.npcWarH[0]));
  wars.push({ a: c.id, b: foe.id, since: at, until, nextAt: at + gh(state, 12 + rng.int(24)), battles: 0, conquests: 0 });
  note(state, c, at, `Declaran la guerra a ${foe.name}.`, "info");
  note(state, foe, at, `${c.name} les declara la guerra.`, "info", false);
}

function stepNpcWar(state: GameState, x: NpcWar, at: number) {
  const d = diplomacyOf(state);
  const A = civById(state, x.a);
  const B = civById(state, x.b);
  const end = () => d.npcWars!.splice(d.npcWars!.indexOf(x), 1);
  if (!A || !B || A.gone || B.gone) return void end();
  if (at >= x.until) {
    end();
    note(state, A, at, `Firman la paz con ${B.name} tras ${x.battles} batallas${x.conquests ? ` y ${x.conquests} mundos conquistados` : ""}.`, "info");
    note(state, B, at, `Firman la paz con ${A.name}.`, "info", false);
    return;
  }
  const rng = createRng(mix(state.seed, 0xbad, x.battles, Math.floor(at / 1000)));
  x.nextAt = at + gh(state, DIPLO.npcBattleH[0] + rng.int(DIPLO.npcBattleH[1] - DIPLO.npcBattleH[0]));
  // Ataca el más fuerte casi siempre; a veces el débil contraataca.
  const pa = civPower(state, A);
  const pb = civPower(state, B);
  const [atk, def] = rng.chance(pa / Math.max(1, pa + pb) * 0.8 + 0.1) ? [A, B] : [B, A];
  const mine = civWorlds(state, atk);
  const theirs = civWorlds(state, def);
  if (mine.length === 0 || theirs.length === 0) return void end();
  const near = (w: NpcWorld, list: NpcWorld[]) => Math.min(...list.map((o) => sysGap(o.coords, w.coords)));
  const target = [...theirs].sort((p, q) => near(p, mine) - near(q, mine))[0]!;
  const from = [...mine].sort((p, q) => sysGap(p.coords, target.coords) - sysGap(q.coords, target.coords) || q.level - p.level)[0]!;
  const ships = scaleShips(npcGarrison("fortaleza", Math.min(5, from.level + 1)).ships, 0.6);
  const sent = scaleShips(from.ships, 0.55);
  for (const [id, n] of Object.entries(sent)) {
    ships[id] = (ships[id] ?? 0) + n;
    from.ships[id] = Math.max(0, (from.ships[id] ?? 0) - n);
  }
  if (count(ships) === 0) return;
  x.battles++;
  const side: NpcSide = { name: `Flota de ${atk.name}`, ships, pilots: Math.min(5, from.level), commander: from.level + 1, pirate: false };
  const defSide: NpcSide = { name: `${target.name} · ${def.name}`, ships: { ...target.ships }, defenses: { ...target.defenses }, pilots: Math.min(5, target.level), commander: target.level + 1, pirate: false, worldId: target.id };
  const civWar = { a: atk.id, b: def.id, fromWorldId: from.id };
  if (gapToEmpire(state, target.coords) <= DIPLO.visibleGap) {
    // Cerca de ti: un suceso de batalla al que puedes unirte por uno de los bandos.
    const travel = npcTravelMs(state, ships, from.coords, target.coords, 1.2);
    const battleAt = at + travel;
    const sec = securityAt(state, target.coords);
    const e = newEvent(state, "batalla", at, { ...target.coords }, `${atk.name} ataca ${target.name}`,
      `Guerra entre ${atk.name} y ${def.name}. Llega antes de la batalla para ayudar a un bando: quien ayudes te lo agradecerá y el otro te lo tendrá en cuenta. Si cae un mundo pequeño, cambia de manos.`,
      battleAt, {
        from: { ...from.coords }, fromName: from.name, departAt: at, arriveAt: battleAt, way: midway(from.coords, target.coords),
        battleAt, sides: [side, defSide], worldId: target.id, civWar, reward: Math.round((1500 + rng.int(2500)) * (sec === "sin_ley" ? 2 : sec === "baja" ? 1.5 : 1)), nextAt: battleAt,
      });
    worldOf(state).events.push(e);
    pushLog(state, { at, type: "suceso_nuevo", eventId: e.id, title: e.title });
    return;
  }
  // Lejos: se resuelve sola.
  const r = fight(state, at, mix(x.battles, civIndex(atk)) % 100000, { npc: [side], missions: [], doctrine: "asalto" }, { npc: [defSide], missions: [], doctrine: "defensa" }, { siege: true, coords: target.coords, bodyId: `p${target.coords.position}` });
  const aWon = r.battle.winner === "atacante";
  target.ships = splitDefenses(defSide, r.npcB[0]?.ships ?? {}).ships;
  if (aWon) {
    target.level = Math.max(1, target.level - 1);
    target.raidedUntil = at + gh(state, 48);
  }
  onCivBattle(state, civWar, aWon, target, r.npcA[0]?.ships ?? {}, null, at, x.battles);
}

/**
 * Resultado de una batalla entre civilizaciones: los supervivientes vuelven a
 * su mundo; un mundo pequeño que cae cambia de manos; quien recibió tu ayuda te
 * lo agradece y el otro bando no. Devuelve una frase para el suceso.
 */
export function onCivBattle(
  state: GameState, cw: { a: string; b: string; fromWorldId: string }, aWon: boolean, world: NpcWorld, attackerAlive: Record<string, number>,
  helped: "a" | "b" | null, t: number, salt: number,
): string {
  const A = civById(state, cw.a);
  const B = civById(state, cw.b);
  const from = worldById(state, cw.fromWorldId);
  if (from) for (const [id, n] of Object.entries(attackerAlive)) from.ships[id] = (from.ships[id] ?? 0) + n;
  if (!A || !B) return "";
  let out = "";
  if (helped) {
    const [friend, foe] = helped === "a" ? [A, B] : [B, A];
    friend.attitude = clampAtt(friend.attitude + 10);
    foe.attitude = clampAtt(foe.attitude - 12);
    note(state, friend, t, "Les ayudaste en su guerra.", "good", false);
    note(state, foe, t, `Ayudaste a ${friend.name} contra ellos.`, "bad", false);
  }
  const war = (diplomacyOf(state).npcWars ?? []).find((x) => (x.a === A.id && x.b === B.id) || (x.a === B.id && x.b === A.id));
  const rng = createRng(mix(state.seed, 0xc0c, salt, Math.floor(t / 1000)));
  if (aWon && world.group === B.name && world.level <= 1 && rng.chance(0.55)) {
    world.group = A.name;
    world.parentId = undefined;
    world.defenses = npcGarrison(world.kind, 1).defenses;
    if (war) war.conquests++;
    note(state, A, t, `Conquistan ${world.name} a ${B.name}.`, "info");
    note(state, B, t, `Pierden ${world.name} ante ${A.name}.`, "bad", false);
    out = `${A.name} conquista ${world.name}`;
    if (civWorlds(state, B).length === 0) {
      B.gone = true;
      B.war = undefined;
      note(state, B, t, "Su último mundo cayó: la civilización desaparece.", "bad");
      if (war) diplomacyOf(state).npcWars!.splice(diplomacyOf(state).npcWars!.indexOf(war), 1);
    }
  } else {
    note(state, A, t, aWon ? `Saquean ${world.name} (${B.name}).` : `Su ataque a ${world.name} fracasa.`, "info", false);
    note(state, B, t, aWon ? `${A.name} saquea ${world.name}.` : `${world.name} rechaza a ${A.name}.`, aWon ? "bad" : "good", false);
  }
  return out;
}

// ───────────────────────────── Civilizaciones nuevas ─────────────────────────────

function spawnArrival(state: GameState, at: number, rng: ReturnType<typeof createRng>) {
  const d = diplomacyOf(state);
  const w = worldOf(state);
  if (d.civs.filter((c) => !c.gone).length >= DIPLO.maxCivs || w.worlds.length >= DIPLO.maxWorlds) return;
  const used = new Set([...d.civs.map((c) => c.name), ...w.events.filter((e) => !e.done && e.newCiv).map((e) => e.newCiv!)]);
  const pick = NEW_CIVS.filter((c) => !used.has(c.name));
  if (pick.length === 0) return;
  const nc = pick[rng.int(pick.length)]!;
  const home = homePlanet(state).coords;
  const taken = new Set([...w.worlds.map((x) => x.coords.system), ...state.planets.map((p) => p.coords.system), ...state.nests.map((n) => n.coords.system)]);
  for (let i = 0; i < 10; i++) {
    const s = Math.max(1, Math.min(499, home.system + (rng.next() < 0.5 ? -1 : 1) * (8 + rng.int(30))));
    if (taken.has(s)) continue;
    const b = npcBody(state.seed, homePlanet(state).coords, home.galaxy, s, rng.next());
    if (!b) continue;
    const to: WCoords = { galaxy: home.galaxy, system: s, position: b.position };
    const edge = s > 250 ? Math.min(499, s + 60 + rng.int(40)) : Math.max(1, s - 60 - rng.int(40));
    const fromC: WCoords = { galaxy: home.galaxy, system: edge, position: 1 + rng.int(15) };
    const ships: Record<string, number> = { colonizadora: 1, carguero_mediano: 1, caza_ligero: 4 + rng.int(5), fragata_escolta: 1 + rng.int(2) };
    const departAt = at + gh(state, 2);
    const travel = npcTravelMs(state, ships, fromC, to, 1.6);
    const visible = gapToEmpire(state, to) <= DIPLO.visibleGap;
    const e = newEvent(state, "colonos", at, to, `Llegan los ${nc.name}`,
      `Una civilización nueva (${TEMPERS[nc.temper].name.toLowerCase()}) llega de fuera de la región con una colonizadora y una flota pequeña. Fundará su primer mundo en ${b.name}. Piden escolta: pagan si los acompañas.`,
      departAt + travel, {
        from: fromC, fromName: "Fuera de la región", way: midway(fromC, to), departAt, wayAt: departAt + travel * 0.5, arriveAt: departAt + travel,
        ships, pilots: 1, commander: 1, colony: b, newCiv: nc.name, reward: visible ? 1500 + rng.int(2000) : 0, nextAt: departAt,
      });
    w.events.push(e);
    if (visible) pushLog(state, { at, type: "suceso_nuevo", eventId: e.id, title: e.title });
    return;
  }
}

/** Los colonos de una civilización nueva fundaron su primer mundo: entra en la diplomacia. */
export function onCivArrived(state: GameState, name: string, w: NpcWorld, t: number) {
  const d = diplomacyOf(state);
  let c = d.civs.find((x) => x.name === name);
  if (!c) {
    const temper = GROUP_TEMPER[name] ?? "neutral";
    c = {
      id: `c${d.civs.length + 1}`, name, temper, attitude: TEMPERS[temper].base,
      thinkAt: t + gh(state, DIPLO.thinkH), expandAt: t + gh(state, DIPLO.expandH * 0.6), offerAt: t + gh(state, 24), history: [],
    };
    d.civs.push(c);
  }
  c.gone = false;
  c.newUntil = t + gh(state, DIPLO.newcomerDays * 24);
  note(state, c, t, `Llegan a la región y fundan ${w.name} [${w.coords.galaxy}:${w.coords.system}:${w.coords.position}].`, "info");
}

/** Para la interfaz: el planeta tuyo más cercano a una civilización y a cuántos sistemas. */
export function civBorder(state: GameState, c: Civ): number {
  const ws = civWorlds(state, c);
  if (ws.length === 0) return Infinity;
  return Math.min(...ws.map((w) => Math.min(...state.planets.map((p) => sysGap(p.coords, w.coords)))));
}

/** Para la interfaz: quién manda una incursión o un ataque (nido pirata o civilización). */
export function raidSourceName(state: GameState, raid: Raid): string {
  if (raid.civId) return civById(state, raid.civId)?.name ?? "Civilización";
  return state.nests.find((n) => n.id === raid.nestId)?.name ?? "Piratas";
}
