/**
 * Fase 10 · Cálculos puros de la cabecera (sin React): estado de cada
 * recurso frente a su tope, el aviso de color y los tiempos de llenado o
 * vaciado; y el orden del selector de mundos. Probado en web/test/hud.test.ts.
 */
import type { GameState, Planet } from "@nova/engine";

/** Nivel de aviso de un recurso: normal, cerca del tope (ámbar), lleno o en déficit (rojo). */
export type HudLevel = "ok" | "near" | "full" | "deficit";

/** Desde qué parte del tope se avisa en ámbar. */
export const HUD_NEAR = 0.85;

export interface HudStatus {
  /** Llenado frente al tope (0–1); sin tope, 0. */
  fill: number;
  level: HudLevel;
  /** Tiempo hasta llenarse (ms) si sube y no está lleno. */
  fillMs: number | null;
  /** Tiempo hasta vaciarse (ms) si baja. */
  emptyMs: number | null;
  /** Parte de lo que hay que está a salvo de un saqueo (0–1). */
  safe: number;
}

/**
 * Estado de un recurso: `have` lo que hay, `cap` el tope (Infinity o 0 = sin
 * tope), `perHour` el flujo neto por hora y `guarded` lo que protegen el
 * búnker o la Bóveda.
 */
export function hudStatus(have: number, cap: number, perHour: number, guarded = 0): HudStatus {
  const capped = Number.isFinite(cap) && cap > 0;
  const fill = capped ? Math.max(0, Math.min(1, have / cap)) : 0;
  const full = capped && have >= cap - 0.5;
  const falling = perHour < -1e-9;
  const fillMs = capped && !full && perHour > 1e-9 ? ((cap - have) / perHour) * 3_600_000 : null;
  const emptyMs = falling && have > 0 ? (have / -perHour) * 3_600_000 : null;
  // Déficit: baja y se acaba en menos de un día (o ya está a cero y sigue bajando).
  const deficit = falling && (have <= 0 || (emptyMs !== null && emptyMs < 86_400_000));
  const level: HudLevel = deficit ? "deficit" : full ? "full" : capped && fill >= HUD_NEAR ? "near" : "ok";
  const safe = have > 0 ? Math.max(0, Math.min(1, guarded / have)) : 1;
  return { fill, level, fillMs, emptyMs, safe };
}

/** El peor de varios avisos (para el botón que abre el detalle). */
export function worstLevel(levels: HudLevel[]): HudLevel {
  const rank: Record<HudLevel, number> = { ok: 0, near: 1, full: 2, deficit: 3 };
  return levels.reduce<HudLevel>((a, b) => (rank[b] > rank[a] ? b : a), "ok");
}

/** Grupo de un asentamiento en el selector de mundos. */
export type WorldGroup = "capital" | "colonia" | "luna" | "puesto";

export const WORLD_GROUP_NAMES: Record<WorldGroup, string> = {
  capital: "Capital",
  colonia: "Colonias",
  luna: "Lunas",
  puesto: "Puestos avanzados",
};

export function worldGroup(game: Pick<GameState, "homeId">, p: Pick<Planet, "id" | "kind">): WorldGroup {
  if (p.id === game.homeId) return "capital";
  return p.kind === "luna" ? "luna" : p.kind === "puesto" ? "puesto" : "colonia";
}

/**
 * Mundos agrupados para el selector: capital, colonias, lunas y puestos, y
 * dentro de cada grupo por coordenadas (las lunas, justo tras su planeta).
 */
export function worldGroups<P extends Pick<Planet, "id" | "kind" | "coords" | "name">>(game: Pick<GameState, "homeId">, planets: P[]): { group: WorldGroup; planets: P[] }[] {
  const order: WorldGroup[] = ["capital", "colonia", "luna", "puesto"];
  const key = (p: P) => p.coords.galaxy * 1e6 + p.coords.system * 100 + p.coords.position;
  return order
    .map((group) => ({ group, planets: planets.filter((p) => worldGroup(game, p) === group).sort((a, b) => key(a) - key(b) || a.name.localeCompare(b.name)) }))
    .filter((g) => g.planets.length > 0);
}

/** Mundo anterior o siguiente en el orden del selector (da la vuelta). */
export function stepWorld<P extends Pick<Planet, "id" | "kind" | "coords" | "name">>(game: Pick<GameState, "homeId">, planets: P[], current: string, dir: 1 | -1): string {
  const flat = worldGroups(game, planets).flatMap((g) => g.planets);
  if (flat.length === 0) return current;
  const i = flat.findIndex((p) => p.id === current);
  const next = flat[(((i < 0 ? 0 : i) + dir) % flat.length + flat.length) % flat.length]!;
  return next.id;
}

/**
 * Valor de un botón rápido de cantidad: +1, +10, la mitad o el máximo.
 * Siempre entre `min` y `max`.
 */
export function quickQty(kind: "+1" | "+10" | "half" | "max", current: number, max: number, min = 0): number {
  const top = Math.max(min, Math.floor(max));
  const cur = Math.max(min, Math.floor(current) || 0);
  const v = kind === "+1" ? cur + 1 : kind === "+10" ? cur + 10 : kind === "half" ? Math.floor(top / 2) : top;
  return Math.max(min, Math.min(top, v));
}
