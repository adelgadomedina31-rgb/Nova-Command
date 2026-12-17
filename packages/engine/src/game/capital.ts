/**
 * Fase 5 · Reglas de la capital: capacidad de mando, Astillero Capital y
 * biomas (los datos están en data/capital.ts).
 */
import { BIOME, BIOMES, BUILDING_ERA, CAPITAL_YARD, COMMAND, ERAS, ERA_CAPS, SETTLE_CAPS, UNIT_ERA, biomeAffine, type BiomeId } from "../data/capital";
import { BUILDINGS, type BuildingId } from "../data/buildings";
import { TECHS, type TechId } from "../data/research";
import { ITEM_NAMES, type GoodId } from "../data/goods";
import type { Requirement } from "./economy";
import { PRODUCTION_BY_ID } from "../data/production";
import { SHIP_CLASSES, hullClassOf } from "../data/ships";
import { homePlanet, type GameState, type Planet } from "./state";

/** ¿Es la capital del imperio? */
export const isCapital = (state: GameState, p: Planet) => p.id === state.homeId;

/** Puntos de mando que gasta un asentamiento (la capital, 0). */
export function commandCost(state: GameState, p: Planet): number {
  if (isCapital(state, p)) return 0;
  return COMMAND.cost[p.kind ?? "planeta"] ?? 0;
}

/** Puntos de mando que gastan todos tus asentamientos. */
export function commandUsed(state: GameState): number {
  let n = 0;
  for (const p of state.planets) if (!p.owner || p.owner === state.player.id) n += commandCost(state, p);
  return n;
}

/** Capacidad de mando: Alto Mando de la capital y Administración imperial. */
export function commandCapacity(state: GameState, altoMando = homePlanet(state).buildings.alto_mando ?? 0): number {
  return COMMAND.base + COMMAND.perLevel * altoMando + COMMAND.perAdminLevel * (state.research.administracion_imperial ?? 0);
}

// ───────────────────────────── Cupo de asentamientos por era ─────────────────────────────

export type SettleSlot = "colonias" | "puestos";

/** Hueco del cupo que ocupa un asentamiento (null: la capital y sus lunas no cuentan). */
export function settleSlotOf(state: GameState, p: Planet): SettleSlot | null {
  if (p.owner && p.owner !== state.player.id) return null;
  if (isCapital(state, p)) return null;
  if ((p.kind ?? "planeta") === "planeta") return "colonias";
  const home = homePlanet(state);
  const capitalMoon = p.kind === "luna" && p.coords.galaxy === home.coords.galaxy && p.coords.system === home.coords.system && p.body.startsWith(`${home.body}l`);
  return capitalMoon ? null : "puestos";
}

/** Cupo de colonias y de puestos (con lunas) que da la era actual. null en partidas sin eras. */
export function settleCaps(state: GameState): Record<SettleSlot, number> | null {
  if (!erasOn(state)) return null;
  const am = Math.min(SETTLE_CAPS.colonias.length - 1, Math.max(0, homePlanet(state).buildings.alto_mando ?? 0));
  return { colonias: SETTLE_CAPS.colonias[am]!, puestos: SETTLE_CAPS.puestos[am]! };
}

/** Asentamientos que ya ocupan cada cupo. */
export function settleUsed(state: GameState): Record<SettleSlot, number> {
  const out: Record<SettleSlot, number> = { colonias: 0, puestos: 0 };
  for (const p of state.planets) {
    const s = settleSlotOf(state, p);
    if (s) out[s]++;
  }
  return out;
}

/** Por qué no cabe otro asentamiento de ese tipo (null si cabe). `flying`: los que ya van de camino. */
export function settleCapLock(state: GameState, slot: SettleSlot, flying = 0): string | null {
  const caps = settleCaps(state);
  if (!caps) return null;
  const used = settleUsed(state)[slot] + flying;
  if (used < caps[slot]) return null;
  const am = homePlanet(state).buildings.alto_mando ?? 0;
  const next = SETTLE_CAPS[slot].findIndex((n, i) => i > am && n > caps[slot]);
  const what = slot === "colonias" ? "colonias" : "puestos avanzados y lunas";
  const up = next > 0 ? `: sube el Alto Mando a ${next} para tener ${SETTLE_CAPS[slot][next]}` : "";
  return `Cupo de ${what} lleno (${used} de ${caps[slot]}${flying > 0 ? ", contando las naves de camino" : ""})${up}`;
}

/** Puntos de más (0 si cabes). */
export const commandExcess = (state: GameState) => Math.max(0, commandUsed(state) - commandCapacity(state));

/** Producción que se pierde por pasarse de la capacidad de mando (0..0,6). */
export function commandPenaltyFraction(state: GameState): number {
  return Math.min(COMMAND.maxPenalty, COMMAND.penaltyPerPoint * commandExcess(state));
}

/** Multiplicador de producción de un asentamiento por la capacidad de mando (la capital no lo sufre). */
export function commandPenalty(state: GameState, p: Planet): number {
  if (isCapital(state, p)) return 1;
  return 1 - commandPenaltyFraction(state);
}

/** Nivel de Alto Mando que cubre `used` puntos de mando (para la migración). */
export function altoMandoFor(used: number, admin: number): number {
  const need = used - COMMAND.base - COMMAND.perAdminLevel * admin;
  return need <= 0 ? 0 : Math.ceil(need / COMMAND.perLevel);
}

// ───────────────────────────── Astillero Capital ─────────────────────────────

/** Naves XL (capitales): las que piden Astillero Capital. Las defensas no. */
export function needsCapitalYard(unitId: string): boolean {
  const d = PRODUCTION_BY_ID[unitId];
  const c = SHIP_CLASSES[unitId];
  if (!d || !c || d.facility === "centro_defensa" || d.facility === "fabrica_municion") return false;
  return hullClassOf(c) === "XL";
}

export type CapitalYardCheck = { ok: true; costFactor: number } | { ok: false; reason: string };

/** ¿Se puede fabricar esa nave XL en ese asentamiento? Y a qué coste. */
export function capitalYardCheck(state: GameState | undefined, p: Planet, unitId: string): CapitalYardCheck {
  if (!needsCapitalYard(unitId)) return { ok: true, costFactor: 1 };
  if (!state) return { ok: false, reason: "Requiere Astillero Capital" };
  if (isCapital(state, p)) {
    return (p.buildings.astillero_capital ?? 0) >= 1 ? { ok: true, costFactor: 1 } : { ok: false, reason: "Requiere Astillero Capital" };
  }
  const orbital = p.buildings.astillero_orbital ?? 0;
  const mando = homePlanet(state).buildings.alto_mando ?? 0;
  if (orbital >= CAPITAL_YARD.colonyOrbital && mando >= CAPITAL_YARD.colonyCommand) return { ok: true, costFactor: CAPITAL_YARD.colonyCostFactor };
  return {
    ok: false,
    reason: `Las naves capitales se fabrican en la capital con Astillero Capital; en una colonia, con Astillero orbital ${CAPITAL_YARD.colonyOrbital} y Alto Mando ${CAPITAL_YARD.colonyCommand} en la capital (coste ×${CAPITAL_YARD.colonyCostFactor})`,
  };
}

/** Multiplicador de coste de una nave en ese asentamiento (1 o ×4 en una colonia). */
export function unitCostFactor(state: GameState | undefined, p: Planet, unitId: string): number {
  const c = capitalYardCheck(state, p, unitId);
  return c.ok ? c.costFactor : 1;
}

/** Niveles extra que suma el Astillero Capital a la velocidad de las naves XL de la capital. */
export function capitalYardLevels(state: GameState | undefined, p: Planet, unitId: string): number {
  if (!state || !isCapital(state, p) || !needsCapitalYard(unitId)) return 0;
  return p.buildings.astillero_capital ?? 0;
}

// ───────────────────────────── Biomas ─────────────────────────────

export const biomeName = (b: BiomeId | undefined) => (b ? BIOMES[b].name : "Sin bioma");

/** Velocidad de un edificio por el bioma (1,25 si es afín). */
export const biomeSpeed = (p: Planet, b: BuildingId) => (biomeAffine(p.biome, b) ? 1 + BIOME.speed : 1);

/** Energía que gasta un edificio por el bioma (0,8 si es afín). */
export const biomeEnergy = (p: Planet, b: BuildingId) => (biomeAffine(p.biome, b) ? 1 - BIOME.energy : 1);

/** ¿Tiene el bioma de ese planeta mena que extraer? */
export const biomeHasOre = (p: Planet) => !!p.biome && Object.keys(BIOMES[p.biome].ore).length > 0 && ((p.kind ?? "planeta") === "planeta" || p.kind === "puesto");

// ───────────────────────────── Fase 5b: eras del Alto Mando ─────────────────────────────

/** Las eras bloquean edificios, naves y niveles (las partidas de prueba que fijan la velocidad las apagan). */
export const erasOn = (state: GameState | undefined) => !!state && !state.noEras;

/** Nivel del Alto Mando de la capital. */
export const altoMandoLevel = (state: GameState) => homePlanet(state).buildings.alto_mando ?? 0;

const own = (state: GameState) => state.planets.filter((p) => !p.owner || p.owner === state.player.id);

/** Lo que cuentan los hitos de las eras. */
export function eraProgress(state: GameState) {
  const ps = own(state);
  const colonies = ps.filter((p) => p.kind === "planeta" && p.id !== state.homeId);
  return {
    colonies: colonies.length,
    moonBases: ps.filter((p) => p.kind === "luna" && (p.buildings.base_lunar ?? 0) >= 1).length,
    techLevels: Object.values(state.research).reduce((a, n) => a + (n ?? 0), 0),
    biomes: new Set(colonies.map((p) => p.biome).filter(Boolean)).size,
    building: (b: BuildingId) => ps.reduce((a, p) => Math.max(a, p.buildings[b] ?? 0), 0),
  };
}

/** Hitos que pide el próximo nivel del Alto Mando (cumplidos o no). */
export function eraMilestones(state: GameState, level: number): Requirement[] {
  const e = ERAS[level - 1];
  if (!e) return [{ kind: "lugar", label: "El Alto Mando ya está al máximo", ok: false }];
  const g = eraProgress(state);
  const m = e.milestones;
  const out: Requirement[] = [];
  const count = (label: string, have: number, need?: number) => {
    if (need) out.push({ kind: "lugar", label: `${label}: ${Math.min(have, need)}/${need}`, ok: have >= need, have, need });
  };
  count("Colonias", g.colonies, m.colonies);
  count("Lunas con Base lunar", g.moonBases, m.moonBases);
  count("Niveles de tecnología en total", g.techLevels, m.techLevels);
  count("Colonias de biomas distintos", g.biomes, m.biomes);
  for (const [b, lvl] of Object.entries(m.buildings ?? {}) as [BuildingId, number][]) {
    const have = g.building(b);
    out.push({ kind: "edificio", id: b, label: `${BUILDINGS[b].name} ${lvl} (en el imperio)`, ok: have >= lvl, have, need: lvl });
  }
  for (const [t, lvl] of Object.entries(m.tech ?? {}) as [TechId, number][]) {
    const have = state.research[t] ?? 0;
    out.push({ kind: "tecnologia", id: t, label: `${TECHS[t].name} ${lvl}`, ok: have >= lvl, have, need: lvl });
  }
  return out;
}

/** Nivel máximo de un edificio con el Alto Mando actual (Infinity sin eras). */
export function eraBuildingCap(state: GameState | undefined, b: BuildingId): number {
  if (!erasOn(state) || b === "alto_mando") return Infinity;
  const am = altoMandoLevel(state!);
  if (b === "fabrica_robots") return am + ERA_CAPS.robotsOver;
  return ERA_CAPS.buildingBase + ERA_CAPS.buildingPerLevel * am;
}

/** Nivel máximo de una tecnología con el Alto Mando actual (Estado mayor: el del Alto Mando). */
export function eraTechCap(state: GameState, tech?: TechId): number {
  if (!erasOn(state)) return Infinity;
  if (tech === "estado_mayor") return altoMandoLevel(state);
  return ERA_CAPS.techBase + ERA_CAPS.techPerLevel * altoMandoLevel(state);
}

const amReq = (state: GameState, need: number): Requirement => {
  const have = altoMandoLevel(state);
  return { kind: "edificio", id: "alto_mando", label: `Alto Mando ${need} (era ${ERAS[need - 1]?.era ?? ""})`, ok: have >= need, have, need };
};

/** Requisitos de era de un edificio: el Alto Mando que lo abre y el tope de nivel. */
export function buildingEraRequirements(state: GameState | undefined, p: Planet, b: BuildingId, nextLevel: number): Requirement[] {
  if (b === "alto_mando") return state ? eraMilestones(state, nextLevel) : [];
  if (!erasOn(state)) return [];
  const out: Requirement[] = [];
  const need = BUILDING_ERA[b];
  if (need) out.push(amReq(state!, need));
  const cap = eraBuildingCap(state, b);
  if (nextLevel > cap) {
    const am = altoMandoLevel(state!);
    out.push({ kind: "lugar", label: `Tope de tu era: nivel ${cap}${b === "fabrica_robots" ? " (Alto Mando + 2)" : ""}. Sube el Alto Mando (ahora ${am})`, ok: false, have: nextLevel - 1, need: cap });
  }
  return out;
}

/** Requisito de era de una tecnología (tope por el Alto Mando). */
export function techEraRequirements(state: GameState, tech: TechId, nextLevel: number): Requirement[] {
  const cap = eraTechCap(state, tech);
  if (nextLevel <= cap) return [];
  const what = tech === "estado_mayor" ? `Estado mayor no pasa del nivel de tu Alto Mando (${cap})` : `Tope de tu era: nivel ${cap}`;
  return [{ kind: "lugar", label: `${what}. Sube el Alto Mando (ahora ${altoMandoLevel(state)})`, ok: false, have: nextLevel - 1, need: cap }];
}

/** Alto Mando que pide una nave o defensa. */
export function unitEra(unitId: string): number {
  if (UNIT_ERA[unitId]) return UNIT_ERA[unitId]!;
  const c = SHIP_CLASSES[unitId];
  if (!c) return 0;
  if (c.variantOf && UNIT_ERA[c.variantOf]) return UNIT_ERA[c.variantOf]!;
  const hull = hullClassOf(c);
  if (c.immobile) return hull === "XL" ? 8 : 0;
  // Naves de guerra: medianas en la era 3, grandes en la 6, capitales en la 7.
  if (c.combatant && !c.tags.includes("apoyo")) return hull === "M" ? 3 : hull === "L" ? 6 : hull === "XL" ? 7 : 0;
  // Civiles y mineras: grandes en la era 3, colosales en la 7.
  return hull === "XL" ? 7 : hull === "L" ? 3 : 0;
}

export function unitEraRequirements(state: GameState | undefined, unitId: string): Requirement[] {
  if (!erasOn(state)) return [];
  const need = unitEra(unitId);
  return need > 0 ? [amReq(state!, need)] : [];
}

/** Coste, materiales, créditos y horas reales de un nivel del Alto Mando. */
export function eraCost(level: number) {
  const e = ERAS[level - 1] ?? ERAS[ERAS.length - 1]!;
  return { cost: { ...e.cost }, goods: { ...(e.goods ?? {}) }, credits: e.credits ?? 0, hours: e.hours };
}

/** Texto de los materiales de una era ("2.000 lingotes de titanio"). */
export const eraGoodsText = (level: number) =>
  (Object.entries(ERAS[level - 1]?.goods ?? {}) as [GoodId, number][]).map(([g, n]) => `${n.toLocaleString("es-ES")} ${ITEM_NAMES[g].toLowerCase()}`).join(", ");
