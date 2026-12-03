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
}

export const TERRAINS: Record<string, Terrain> = {
  abierto: { id: "abierto", name: "Espacio abierto", frontage: Infinity, defenderCover: 0, sharedCover: 0, accuracyMod: 0, shieldMod: 1, allowsAmbush: false },
  asteroides: { id: "asteroides", name: "Campo de asteroides", frontage: 45, defenderCover: 0.2, sharedCover: 0, accuracyMod: 0, shieldMod: 1, allowsAmbush: true },
  nebulosa: { id: "nebulosa", name: "Nebulosa", frontage: Infinity, defenderCover: 0, sharedCover: 0.1, accuracyMod: -0.1, shieldMod: 1, allowsAmbush: true },
  estrella: { id: "estrella", name: "Cerca de una estrella", frontage: Infinity, defenderCover: 0, sharedCover: 0, accuracyMod: 0, shieldMod: 0.85, allowsAmbush: false },
};

export type Doctrine = "asalto" | "defensa" | "emboscada" | "flanqueo";

/** Matriz de doctrinas: valor de la fila contra la columna (documento: "Doctrinas"). */
export const DOCTRINE_MATRIX: Record<Doctrine, Record<Doctrine, number>> = {
  asalto: { asalto: 1, defensa: 0.9, emboscada: 0.85, flanqueo: 1.15 },
  defensa: { asalto: 1.15, defensa: 1, emboscada: 1, flanqueo: 0.9 },
  emboscada: { asalto: 1.25, defensa: 1, emboscada: 1, flanqueo: 0.9 },
  flanqueo: { asalto: 0.9, defensa: 1.2, emboscada: 1.1, flanqueo: 1 },
};
