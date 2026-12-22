/**
 * Centros principales: el primer edificio de cada luna, colonia y puesto
 * avanzado. Sin él no se construye nada más. Su nivel abre edificios
 * (`CENTER_TIER`) y decide cuántos cargueros propios tiene y de qué tamaño
 * (`centerFleet`), que llevan solos al planeta natal lo que sobra
 * (game/centers.ts).
 */
import type { BodyOwnership, BuildingId, Resources } from "./buildings";

/** Edificio principal según el tipo de asentamiento (la capital tiene el Alto Mando). */
export const CENTER_OF: Record<BodyOwnership, BuildingId> = { planeta: "centro_colonial", luna: "base_lunar", puesto: "centro_avanzada" };
export const CENTER_IDS: readonly BuildingId[] = ["centro_colonial", "base_lunar", "centro_avanzada"];
export const isCenter = (b: BuildingId) => CENTER_IDS.includes(b);

/** Lo que trae la nave que funda: el centro a nivel 1 y un resto para las primeras minas y centrales. */
export const CENTER_SUPPLIES: Resources = { ferrita: 2000, silicio: 2000, helio3: 500 };

/** Nivel del centro que pide cada edificio (los que no están, nivel 1). */
export const CENTER_TIER: Partial<Record<BuildingId, number>> = {
  // 2: industria básica, astilleros ligeros y combustible avanzado.
  laboratorio: 2, hangar: 2, astillero_pequeno: 2, dique_reparacion: 2, refineria: 2, fundicion: 2, extractor_menas: 2, extractor_raros: 2,
  fabrica_municion: 2, cargador_celdas: 2, puerto_comercial: 2, almacen_menas: 2, almacen_intermedios: 2, almacen_refinados: 2,
  planta_baterias: 2, banco_baterias: 2, bunker_ferrita: 2, bunker_silicio: 2, bunker_helio3: 2, phalanx_lunar: 2,
  // 3: industria media.
  laminadora: 3, planta_electromagnetica: 3, academia: 3, embajada: 3, boveda: 3, astillero_mediano: 3,
  // 4: lo más avanzado.
  fabrica_componentes: 4, astillero_orbital: 4,
};
export const centerTier = (b: BuildingId) => (isCenter(b) ? 0 : CENTER_TIER[b] ?? 1);

/** Cargueros propios de un centro de ese nivel: de carga, cisternas (hélix) y de munición. */
export function centerFleet(level: number): Record<string, number> {
  const n = Math.floor(level);
  if (n <= 0) return {};
  if (n <= 2) return { carguero_mediano: 1 + n, cisterna_ligera: n, nave_suministro: 1 };
  if (n <= 5) return { carguero_pesado: n - 1, cisterna: n - 2, nave_suministro_media: 1 };
  if (n <= 9) return { granelero: n - 4, cisterna_pesada: Math.ceil((n - 5) / 2), nave_arsenal: 1 };
  return { carguero_colosal: n - 8, cisterna_pesada: n - 7, nave_arsenal: n - 8 };
}

export const CENTER_EXPORTS = {
  /** Valores con los que arranca todo centro nuevo. */
  everyH: 4,
  amount: 10_000,
  keepPct: 30,
  /** Horas de reloj real que se pueden elegir entre salidas. */
  everyChoices: [1, 2, 4, 8, 12, 24],
  /** Horas de partida entre intentos cuando no hay nada que llevar o algo lo impide. */
  retryH: 4,
  /** Horas de partida que tarda el centro en reponer cada carguero perdido. */
  rebuildH: 6,
  /** Parte de los cargueros que se llevan los asaltantes si ganan. */
  captured: 0.5,
  /** Menos que esto no merece un viaje. */
  minLoad: 100,
} as const;
