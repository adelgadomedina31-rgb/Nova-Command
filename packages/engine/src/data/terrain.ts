/** Terrenos de batalla. Frente en puntos de tamaño (Infinity = sin límite). */
export interface Terrain {
  id: string;
  name: string;
  frontage: number;
  /** Cobertura que recibe el defensor (reduce el daño que le hacen). */
  defenderCover: number;
  /** Cobertura para ambos. */
  sharedCover: number;
  accuracyMod: number;
  shieldMod: number;
  allowsAmbush: boolean;
  /** Fase 2: acierto de las armas L y los torpedos (−0,15 = aciertan un 15 % menos: las rocas estorban a las piezas lentas). */
  heavyAccuracyMod?: number;
  /** Fase 2: parte de la penalización de puntería que recuperan misiles y torpedos (se guían solos). */
  guidedRecover?: number;
  /** Fase 2: cada nave XL que dispara ocupa esta parte del frente: como mucho 1 XL por cada tantos puntos. */
  xlPerFrontage?: number;
  /** Fase 2: las celdas de energía se gastan este múltiplo (el calor de la estrella). */
  cellCost?: number;
}

export const TERRAINS: Record<string, Terrain> = {
  abierto: { id: "abierto", name: "Espacio abierto", frontage: Infinity, defenderCover: 0, sharedCover: 0, accuracyMod: 0, shieldMod: 1, allowsAmbush: false },
  asteroides: { id: "asteroides", name: "Campo de asteroides", frontage: 45, defenderCover: 0.2, sharedCover: 0, accuracyMod: 0, shieldMod: 1, allowsAmbush: true, heavyAccuracyMod: -0.15, xlPerFrontage: 15 },
  nebulosa: { id: "nebulosa", name: "Nebulosa", frontage: Infinity, defenderCover: 0, sharedCover: 0.1, accuracyMod: -0.1, shieldMod: 1, allowsAmbush: true, guidedRecover: 0.5 },
  estrella: { id: "estrella", name: "Cerca de una estrella", frontage: Infinity, defenderCover: 0, sharedCover: 0, accuracyMod: 0, shieldMod: 0.85, allowsAmbush: false, cellCost: 1.2 },
};

export type Doctrine = "asalto" | "defensa" | "emboscada" | "flanqueo";

/** Matriz de doctrinas: valor de la fila contra la columna (documento: "Doctrinas"). */
export const DOCTRINE_MATRIX: Record<Doctrine, Record<Doctrine, number>> = {
  asalto: { asalto: 1, defensa: 0.9, emboscada: 0.85, flanqueo: 1.15 },
  defensa: { asalto: 1.15, defensa: 1, emboscada: 1, flanqueo: 0.9 },
  emboscada: { asalto: 1.25, defensa: 1, emboscada: 1, flanqueo: 0.9 },
  flanqueo: { asalto: 0.9, defensa: 1.2, emboscada: 1.1, flanqueo: 1 },
};

/** Qué hace cada terreno, en una línea (avisos, informes y visor de batalla). */
export const TERRAIN_EFFECTS: Record<string, string> = {
  abierto: "Sin cobertura ni límite de frente. Huir es más fácil.",
  asteroides: "Frente de 45 puntos y como mucho 3 naves XL disparando. Armas L y torpedos aciertan un 15 % menos. El defensor tiene un 20 % de cobertura.",
  nebulosa: "−10 % de puntería y 10 % de cobertura para todos. Misiles y torpedos recuperan la mitad de la penalización.",
  estrella: "Escudos al 85 %. Las celdas de energía se gastan un 20 % más.",
};

/** Postura orbital de la defensa de un planeta (Fase 2). */
export type OrbitalPosture = "alta" | "media" | "baja";

export const POSTURES: Record<OrbitalPosture, { name: string; text: string; fleeCost: number; satelliteLoss: number }> = {
  alta: { name: "Órbita alta", text: "Combate en espacio abierto, lejos de todo: la flota huye más fácil (el salto cuesta un 40 % menos de hélix). Los satélites solares solo caen si el enemigo vence a tu flota y llega a la órbita.", fleeCost: 0.6, satelliteLoss: 1 },
  media: { name: "Órbita media", text: "Combate en el terreno natural del planeta. Los satélites solares solo caen si el enemigo vence a tu flota y llega a la órbita.", fleeCost: 1, satelliteLoss: 1 },
  baja: { name: "Órbita baja", text: "Busca cobertura (asteroides o nebulosa), pero huir cuesta un 50 % más de hélix y se pelea entre los satélites solares: caen siempre, y más.", fleeCost: 1.5, satelliteLoss: 1.5 },
};

/**
 * Terreno de una intercepción o emboscada en el espacio (Fase 2): depende de
 * la seguridad de la región. Alta 70/20/10, baja 40/35/25, sin ley 20/40/40
 * (abierto / nebulosa / asteroides). `roll` es un número 0..1 del azar de la partida.
 */
export const INTERCEPT_TERRAIN: Record<"alta" | "baja" | "sin_ley", [number, number, number]> = {
  alta: [0.7, 0.2, 0.1],
  baja: [0.4, 0.35, 0.25],
  sin_ley: [0.2, 0.4, 0.4],
};

export function interceptTerrain(security: "alta" | "baja" | "sin_ley", roll: number): string {
  const [a, n] = INTERCEPT_TERRAIN[security];
  if (roll < a) return "abierto";
  if (roll < a + n) return "nebulosa";
  return "asteroides";
}
