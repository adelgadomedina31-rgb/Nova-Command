/** Tipos de daño, resistencias de escudo y blindaje, y tipos de munición. */
import type { WeaponFamily } from "./weapons";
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
  /** Daño extra contra escudos. */
  vsShield?: number;
  /** Armas que la usan. Sin lista: las de proyectil (cañones, cañones rotativos y riel). */
  families?: WeaponFamily[];
  /** Multiplica la penetración de blindaje del arma (perforante ×1,6, fragmentación ×0,6). Sin dato: ×1. */
  armorPen?: number;
}

const KINETIC: WeaponFamily[] = ["proyectil", "rotativo", "riel"];

/** Tipos de munición de proyectil (documento: "Tipos dentro de una clase de proyectil"). */
export const AMMO_TYPES: Record<string, AmmoType> = {
  estandar: { id: "estandar", name: "Estándar", damage: 1, penetration: 0, accuracy: 0 },
  perforante: { id: "perforante", name: "Perforante", damage: 1.05, penetration: 0.4, accuracy: 0, armorPen: 1.6 },
  expansiva: { id: "expansiva", name: "Expansiva", damage: 1, penetration: 0, accuracy: 0, vsHull: 1.35, armorPen: 0.7 },
  fragmentacion: { id: "fragmentacion", name: "Fragmentación", damage: 0.8, penetration: 0, accuracy: 0.1, armorPen: 0.6 },
  alta_velocidad: { id: "alta_velocidad", name: "Alta velocidad", damage: 0.85, penetration: 0.15, accuracy: 0.05, armorPen: 1.25 },
  explosiva: { id: "explosiva", name: "Explosiva", damage: 1.25, penetration: 0.1, accuracy: -0.05, damageType: "explosivo", armorPen: 0.9 },
  guiada: { id: "guiada", name: "Guiada", damage: 1, penetration: 0, accuracy: 0.15 },
  nucleo_iridio: { id: "nucleo_iridio", name: "Núcleo de Iridio", damage: 1.6, penetration: 0.5, accuracy: 0, families: ["riel"], armorPen: 1.8 },
  tungsteno: { id: "tungsteno", name: "Proyectil de tungsteno", damage: 1.1, penetration: 0.3, accuracy: 0, families: ["riel"], armorPen: 1.5 },
  // Láser: células de enfoque.
  multiespectral: { id: "multiespectral", name: "Célula multiespectral", damage: 1.1, penetration: 0, accuracy: 0, vsShield: 1.2, families: ["laser"] },
  infrarrojo: { id: "infrarrojo", name: "Célula infrarroja", damage: 0.9, penetration: 0, accuracy: 0.12, families: ["laser"], armorPen: 0.9 },
  gamma: { id: "gamma", name: "Célula gamma", damage: 1.05, penetration: 0.35, accuracy: -0.05, families: ["laser"], armorPen: 1.5 },
  // Plasma.
  plasma_sobrecargado: { id: "plasma_sobrecargado", name: "Plasma sobrecargado", damage: 1.3, penetration: 0.1, accuracy: -0.08, families: ["plasma"], armorPen: 1.2 },
  plasma_estabilizado: { id: "plasma_estabilizado", name: "Plasma estabilizado", damage: 0.95, penetration: 0, accuracy: 0.1, families: ["plasma"] },
  // Iónico.
  ion_saturado: { id: "ion_saturado", name: "Célula iónica saturada", damage: 1.1, penetration: 0, accuracy: 0, vsShield: 1.25, families: ["ionico"] },
  // Misiles.
  misil_perforante: { id: "misil_perforante", name: "Cabeza perforante", damage: 1.05, penetration: 0.35, accuracy: 0, families: ["misil"], armorPen: 1.6 },
  misil_enjambre: { id: "misil_enjambre", name: "Misil de enjambre", damage: 0.8, penetration: 0, accuracy: 0.15, families: ["misil"], armorPen: 0.8 },
  termobarico: { id: "termobarico", name: "Cabeza termobárica", damage: 1.3, penetration: 0, accuracy: -0.05, vsHull: 1.15, families: ["misil", "bomba"], armorPen: 0.8 },
  // Torpedos.
  torpedo_fusion: { id: "torpedo_fusion", name: "Torpedo de fusión", damage: 1.4, penetration: 0.2, accuracy: -0.05, families: ["torpedo"], armorPen: 1.3 },
  torpedo_guiado: { id: "torpedo_guiado", name: "Torpedo guiado", damage: 1, penetration: 0, accuracy: 0.18, families: ["torpedo"] },
  // No se eligen: la flota va con poca munición o sin ella (los cañones disparan a ráfagas cortas).
  escasa: { id: "escasa", name: "Munición escasa", damage: 0.6, penetration: 0, accuracy: -0.05, armorPen: 0.9 },
  agotada: { id: "agotada", name: "Sin munición", damage: 0.2, penetration: 0, accuracy: -0.1, armorPen: 0.6 },
};

/** Familias de armas que usan un tipo de munición. */
export const ammoFamilies = (a: AmmoType): WeaponFamily[] => a.families ?? KINETIC;
