/** Tipos de daño, resistencias de escudo y blindaje, y tipos de munición. */
export type DamageType = "cinetico" | "termico" | "em" | "explosivo";
export const DAMAGE_TYPES: DamageType[] = ["cinetico", "termico", "em", "explosivo"];

export type Resists = Record<DamageType, number>;

/** Resistencias de los escudos (fracción 0..1). Documento: "Resistencias de los escudos". */
export const SHIELD_TYPES = {
  deflector: { cinetico: 0.25, termico: 0.25, em: 0.25, explosivo: 0.25 },
  reactivo: { cinetico: 0.45, termico: 0.1, em: 0.05, explosivo: 0.4 },
  disipador: { cinetico: 0.1, termico: 0.5, em: 0.2, explosivo: 0.15 },
  ionico: { cinetico: 0.15, termico: 0.2, em: 0.55, explosivo: 0.1 },
} satisfies Record<string, Resists>;
export type ShieldType = keyof typeof SHIELD_TYPES;

/** Resistencias del blindaje del casco (todas las naves por ahora; se podrá variar por clase). */
export const ARMOR_RESISTS: Resists = { cinetico: 0.2, termico: 0.3, em: 0.1, explosivo: 0.25 };

/** El daño EM vale ×1.5 contra escudos y ×0.5 contra casco. */
export const SHIELD_MULT: Partial<Record<DamageType, number>> = { em: 1.5 };
export const HULL_MULT: Partial<Record<DamageType, number>> = { em: 0.5 };

export interface AmmoType {
  id: string;
  name: string;
  damage: number; // multiplicador de daño
  penetration: number; // 0..1, reduce resistencias del objetivo
  accuracy: number; // se suma a la precisión
  /** Si cambia el tipo de daño (p. ej. explosiva → explosivo). */
  damageType?: DamageType;
  /** Daño extra contra casco sin escudo (expansiva) y factor contra blindaje. */
  vsHull?: number;
}

/** Tipos de munición de proyectil (documento: "Tipos dentro de una clase de proyectil"). */
export const AMMO_TYPES: Record<string, AmmoType> = {
  estandar: { id: "estandar", name: "Estándar", damage: 1, penetration: 0, accuracy: 0 },
  perforante: { id: "perforante", name: "Perforante", damage: 1.05, penetration: 0.4, accuracy: 0 },
  expansiva: { id: "expansiva", name: "Expansiva", damage: 1, penetration: 0, accuracy: 0, vsHull: 1.35 },
  fragmentacion: { id: "fragmentacion", name: "Fragmentación", damage: 0.8, penetration: 0, accuracy: 0.1 },
  alta_velocidad: { id: "alta_velocidad", name: "Alta velocidad", damage: 0.85, penetration: 0.15, accuracy: 0.05 },
  explosiva: { id: "explosiva", name: "Explosiva", damage: 1.25, penetration: 0.1, accuracy: -0.05, damageType: "explosivo" },
  guiada: { id: "guiada", name: "Guiada", damage: 1, penetration: 0, accuracy: 0.15 },
  nucleo_iridio: { id: "nucleo_iridio", name: "Núcleo de Iridio", damage: 1.6, penetration: 0.5, accuracy: 0 },
  // No se eligen: la flota va con poca munición o sin ella (los cañones disparan a ráfagas cortas).
  escasa: { id: "escasa", name: "Munición escasa", damage: 0.6, penetration: 0, accuracy: -0.05 },
  agotada: { id: "agotada", name: "Sin munición", damage: 0.2, penetration: 0, accuracy: -0.1 },
};
