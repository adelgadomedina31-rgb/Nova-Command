/**
 * Familias de armas: cómo disparan (ráfagas por disparo), cuánto siguen a un
 * blanco ágil y qué munición usan. Las naves esquivan según su tamaño: un caza
 * es difícil de acertar con un cañón pesado o un torpedo, y casi imposible de
 * fallar con una antiaérea.
 */
import type { ShipTag, Weapon } from "./ships";

export type WeaponFamily = "proyectil" | "antiaerea" | "riel" | "laser" | "plasma" | "ionico" | "misil" | "torpedo" | "bomba" | "mina";

export interface FamilyInfo {
  name: string;
  /** Cómo se llama su munición. */
  ammoName: string;
  /**
   * Disparos reales en cada disparo de la ficha: una ráfaga de cañón son
   * decenas de proyectiles, cada uno con su parte del daño.
   */
  burst: number;
  /** 0..1: cuánto de la esquiva del blanco anula (seguimiento y guiado). */
  tracking: number;
}

export const FAMILIES: Record<WeaponFamily, FamilyInfo> = {
  proyectil: { name: "Cañones", ammoName: "proyectiles", burst: 8, tracking: 0.3 },
  antiaerea: { name: "Antiaéreas", ammoName: "metralla", burst: 12, tracking: 0.85 },
  riel: { name: "Cañones de riel", ammoName: "proyectiles de riel", burst: 4, tracking: 0.2 },
  laser: { name: "Láseres", ammoName: "células de enfoque", burst: 10, tracking: 0.55 },
  plasma: { name: "Plasma", ammoName: "cargas de plasma", burst: 3, tracking: 0.1 },
  ionico: { name: "Cañones iónicos", ammoName: "células iónicas", burst: 5, tracking: 0.3 },
  misil: { name: "Misiles", ammoName: "misiles", burst: 6, tracking: 0.65 },
  torpedo: { name: "Torpedos", ammoName: "torpedos", burst: 1, tracking: 0 },
  bomba: { name: "Bombas", ammoName: "bombas", burst: 1, tracking: 0 },
  mina: { name: "Minas", ammoName: "minas", burst: 1, tracking: 0.5 },
};

export const FAMILY_IDS = Object.keys(FAMILIES) as WeaponFamily[];

/** Familia de un arma por su nombre (y su tipo de daño si el nombre no lo dice). */
export function familyOf(w: Weapon): WeaponFamily {
  const n = w.name.toLowerCase();
  if (n.includes("antiaérea")) return "antiaerea";
  if (n.includes("riel")) return "riel";
  if (n.includes("láser") || n.includes("laser")) return "laser";
  if (n.includes("plasma")) return "plasma";
  if (n.includes("iónico") || n.includes("ionico")) return "ionico";
  if (n.includes("torpedo")) return "torpedo";
  if (n.includes("misil")) return "misil";
  if (n.includes("bomba")) return "bomba";
  if (n.includes("mina")) return "mina";
  if (w.type === "termico") return "laser";
  if (w.type === "em") return "ionico";
  if (w.type === "explosivo") return "misil";
  return "proyectil";
}

/**
 * Esquiva base según el tamaño del blanco (fracción de disparos que evita si
 * el arma no lo sigue nada). Vale la mayor de sus etiquetas.
 */
export const EVASION: Record<ShipTag, number> = {
  caza: 0.6,
  ligera: 0.4,
  apoyo: 0.25,
  media: 0.22,
  grande: 0.1,
  capital: 0.04,
  defensa: 0,
};

/** Las armas que gastan munición (las minas ya están puestas). */
export const usesAmmoFamily = (f: WeaponFamily) => f !== "mina";

// ───────────── Tamaños S, M y L ─────────────

/**
 * Tamaño del arma. Las S son piezas ligeras de cadencia alta (muchos
 * proyectiles pequeños), las M las baterías principales de una fragata o un
 * destructor y las L la artillería pesada de las naves de línea: pocos
 * disparos, cada uno muy caro.
 */
export type WeaponSize = "S" | "M" | "L";

export const SIZES: Record<WeaponSize, { name: string; burst: number; charges: number }> = {
  /** burst: multiplica la ráfaga de la familia; charges: cargas de munición que gasta cada ráfaga. */
  S: { name: "ligera", burst: 1.5, charges: 1 },
  M: { name: "media", burst: 1, charges: 3 },
  L: { name: "pesada", burst: 0.5, charges: 8 },
};

/** Tamaño de un arma: el que diga su ficha o, si no, el de su nombre. */
export function sizeOf(w: Weapon): WeaponSize {
  if (w.size) return w.size;
  const n = w.name.toLowerCase();
  if (/pesad|capital|400 mm|torpedo pesado|bombas/.test(n)) return "L";
  if (/40 mm|20 mm|30 mm|antiaérea\b|micromisil|ligero|torreta|mina/.test(n) && !/láser ligero|riel ligero|torpedo ligero/.test(n)) return "S";
  return "M";
}

/** Proyectiles de una ráfaga de esta arma. */
export const burstOf = (w: Weapon) => Math.max(1, Math.round(FAMILIES[familyOf(w)].burst * SIZES[sizeOf(w)].burst));

// ───────────── Líneas de suministro ─────────────

/**
 * Munición básica por líneas: proyectiles para cañones, antiaéreas y riel;
 * misiles para misiles, torpedos y bombas; y celdas de energía (cargadores de
 * láser, plasma e iónicos), que se cargan con la energía de las baterías.
 */
export type SupplyId = "proyectil" | "misil" | "celda";
export const SUPPLY_IDS: SupplyId[] = ["proyectil", "misil", "celda"];

export const SUPPLY: Record<SupplyId, { name: string; unit: string }> = {
  proyectil: { name: "Proyectiles", unit: "cargas de proyectiles" },
  misil: { name: "Misiles", unit: "misiles" },
  celda: { name: "Celdas de energía", unit: "celdas" },
};

export function supplyOf(f: WeaponFamily): SupplyId | null {
  if (f === "mina") return null;
  if (f === "misil" || f === "torpedo" || f === "bomba") return "misil";
  if (f === "laser" || f === "plasma" || f === "ionico") return "celda";
  return "proyectil";
}

export type Supplies = Record<SupplyId, number>;
export const emptySupplies = (): Supplies => ({ proyectil: 0, misil: 0, celda: 0 });

// ───────────── Alcance ─────────────

/**
 * Alcance de un arma. Al acercarse a un planeta o a una base, primero solo
 * llegan las de largo alcance (riel, torpedos, misiles medianos y pesados y la
 * artillería L), luego las de alcance medio (láser, plasma, iónicos y cañones
 * M) y al final todas (cañones ligeros, antiaéreas, micromisiles, bombas y minas).
 */
export type WeaponRange = "largo" | "medio" | "corto";

export const RANGE_NAMES: Record<WeaponRange, string> = { largo: "largo alcance", medio: "alcance medio", corto: "corto alcance" };

export function rangeOf(w: Weapon): WeaponRange {
  const f = familyOf(w);
  const s = sizeOf(w);
  if (f === "antiaerea" || f === "mina" || f === "bomba") return "corto";
  if (f === "riel" || f === "torpedo") return "largo";
  if (f === "misil") return s === "S" ? "corto" : "largo";
  if (s === "L") return "largo";
  if (s === "S") return "corto";
  return "medio";
}

/** Alcances que disparan en cada paso de la aproximación (después, todos). */
export const APPROACH_STEPS: WeaponRange[][] = [["largo"], ["largo", "medio"]];
