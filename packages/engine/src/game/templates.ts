/**
 * Fase 10 · Plantillas de misión: una composición de flota con sus órdenes
 * (doctrina, formación, orden de fuego, objetivo) y las ayudas del asistente
 * (cisternas, cazas a bordo y munición) para repetir un envío en dos toques.
 * Son del imperio (sirven desde cualquier planeta): al cargarlas se toma de
 * cada nave lo que haya libre allí.
 */
import type { FireOrder } from "../combat/types";
import type { AttackObjective } from "../data/pirates";
import { SHIP_CLASSES } from "../data/ships";
import type { Doctrine } from "../data/terrain";
import type { GameState, MissionKind } from "./state";

export interface MissionTemplate {
  id: number;
  name: string;
  /** Para qué tipo de misión se guardó (ataque, escolta…). */
  kind: MissionKind;
  ships: Record<string, number>;
  doctrine?: Doctrine;
  formation?: string;
  fireOrder?: FireOrder;
  objective?: AttackObjective;
  noQuarter?: boolean;
  /** Ayudas del asistente que se aplican al cargarla. */
  autoTankers?: boolean;
  autoFighters?: boolean;
  bestAmmo?: boolean;
}

/** Como mucho, tantas plantillas por imperio. */
export const TEMPLATE_MAX = 24;

export const missionTemplatesOf = (state: GameState): MissionTemplate[] => state.missionTemplates ?? [];

/** Guarda una plantilla (con el mismo nombre, la reemplaza). */
export function saveMissionTemplate(state: GameState, t: Omit<MissionTemplate, "id"> & { id?: number }): { ok: true; value: MissionTemplate } | { ok: false; reason: string } {
  const name = t.name.trim().slice(0, 40);
  if (!name) return { ok: false, reason: "Ponle nombre a la plantilla" };
  const ships: Record<string, number> = {};
  for (const [id, n] of Object.entries(t.ships)) {
    const c = SHIP_CLASSES[id];
    const k = Math.floor(n);
    if (!c || c.immobile || !(k > 0)) continue;
    ships[id] = k;
  }
  if (Object.keys(ships).length === 0) return { ok: false, reason: "Una plantilla necesita al menos una nave" };
  const list = (state.missionTemplates ??= []);
  const same = list.find((x) => x.id === t.id) ?? list.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!same && list.length >= TEMPLATE_MAX) return { ok: false, reason: `Como mucho ${TEMPLATE_MAX} plantillas: borra alguna` };
  const clean: MissionTemplate = { id: same?.id ?? state.nextId++, name, kind: t.kind, ships };
  for (const k of ["doctrine", "formation", "fireOrder", "objective"] as const) if (t[k]) (clean as unknown as Record<string, unknown>)[k] = t[k];
  if (t.noQuarter) clean.noQuarter = true;
  if (t.autoTankers) clean.autoTankers = true;
  if (t.autoFighters) clean.autoFighters = true;
  if (t.bestAmmo) clean.bestAmmo = true;
  if (same) list[list.indexOf(same)] = clean;
  else list.push(clean);
  return { ok: true, value: clean };
}

export function deleteMissionTemplate(state: GameState, id: number): boolean {
  const list = state.missionTemplates ?? [];
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return false;
  list.splice(i, 1);
  return true;
}

/** Naves de una plantilla que se pueden llevar con lo que hay libre (y lo que falta). */
export function templateShips(t: MissionTemplate, free: Record<string, number>): { ships: Record<string, number>; missing: Record<string, number> } {
  const ships: Record<string, number> = {};
  const missing: Record<string, number> = {};
  for (const [id, n] of Object.entries(t.ships)) {
    const k = Math.min(n, Math.max(0, Math.floor(free[id] ?? 0)));
    if (k > 0) ships[id] = k;
    if (k < n) missing[id] = n - k;
  }
  return { ships, missing };
}
