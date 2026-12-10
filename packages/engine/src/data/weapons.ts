/**
 * Familias de armas: cómo disparan (ráfagas por disparo), cuánto siguen a un
 * blanco ágil y qué munición usan. Las naves esquivan según su tamaño: un caza
 * es difícil de acertar con un cañón pesado o un torpedo, y casi imposible de
 * fallar con un arma S. "Antiaérea" no es un arma sino un papel: lo hacen las
 * armas S (cañones rotativos, cañones ligeros, láseres de pulso y micromisiles).
 */
import type { ShipTag, Weapon } from "./ships";

export type WeaponFamily = "proyectil" | "rotativo" | "riel" | "laser" | "plasma" | "ionico" | "misil" | "torpedo" | "bomba" | "mina";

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
  rotativo: { name: "Cañones rotativos", ammoName: "metralla", burst: 12, tracking: 0.6 },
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
  if (n.includes("rotativ")) return "rotativo";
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

export const SIZES: Record<WeaponSize, { name: string; burst: number; charges: number; tracking: number; role: string }> = {
  /**
   * burst: multiplica la ráfaga de la familia; charges: cargas de munición que gasta cada ráfaga;
   * tracking: seguimiento que suma (las S giran rápido y siguen a los cazas; las L, mal).
   */
  S: { name: "ligera", burst: 1.5, charges: 1, tracking: 0.3, role: "antiaérea: cazas, misiles y naves ligeras" },
  M: { name: "media", burst: 1, charges: 3, tracking: 0, role: "batería principal: fragatas, destructores y cruceros" },
  L: { name: "pesada", burst: 0.5, charges: 8, tracking: -0.1, role: "artillería pesada: naves de línea, capitales y defensas" },
};

/** Tamaño de un arma: el que diga su ficha o, si no, el de su nombre. */
export function sizeOf(w: Weapon): WeaponSize {
  if (w.size) return w.size;
  const n = w.name.toLowerCase();
  if (/pesad|capital|400 mm|torpedo pesado|bombas/.test(n)) return "L";
  if (/40 mm|20 mm|30 mm|rotativo|micromisil|ligero|torreta|mina/.test(n) && !/láser ligero|riel ligero|torpedo ligero/.test(n)) return "S";
  return "M";
}

/** Cuánto sigue un arma a un blanco ágil (0..0,95): la familia más el tamaño. */
export const trackingOf = (w: Weapon) => Math.max(0, Math.min(0.95, FAMILIES[familyOf(w)].tracking + SIZES[sizeOf(w)].tracking));

/**
 * Antiaérea: toda arma S de tiro directo o guiado (cañones rotativos y ligeros,
 * láseres de pulso, micromisiles). Prefieren a los cazas.
 */
export function isAntiFighter(w: Weapon): boolean {
  const f = familyOf(w);
  return sizeOf(w) === "S" && f !== "torpedo" && f !== "bomba" && f !== "mina";
}

/** Defensa de punto: los cañones rotativos (de cualquier tamaño) y los láseres S derriban misiles en vuelo. */
export function isPointDefense(w: Weapon): boolean {
  const f = familyOf(w);
  return f === "rotativo" || (f === "laser" && sizeOf(w) === "S");
}

/** Proyectiles de una ráfaga de esta arma. */
export const burstOf = (w: Weapon) => Math.max(1, Math.round(FAMILIES[familyOf(w)].burst * SIZES[sizeOf(w)].burst));

// ───────────── Líneas de suministro ─────────────

/**
 * Munición básica por líneas: proyectiles para cañones, cañones rotativos y riel;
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
 * M) y al final todas (las armas S, bombas y minas).
 */
export type WeaponRange = "largo" | "medio" | "corto";

export const RANGE_NAMES: Record<WeaponRange, string> = { largo: "largo alcance", medio: "alcance medio", corto: "corto alcance" };

export function rangeOf(w: Weapon): WeaponRange {
  const f = familyOf(w);
  const s = sizeOf(w);
  if (f === "rotativo" || f === "mina" || f === "bomba") return "corto";
  if (f === "riel" || f === "torpedo") return "largo";
  if (f === "misil") return s === "S" ? "corto" : "largo";
  if (s === "L") return "largo";
  if (s === "S") return "corto";
  return "medio";
}

/** Alcances que disparan en cada paso de la aproximación (después, todos). */
export const APPROACH_STEPS: WeaponRange[][] = [["largo"], ["largo", "medio"]];

// ───────────── Penetración de blindaje ─────────────

/** Penetración por familia y tamaño cuando el nombre no dice el calibre (mm equivalentes). */
export const PEN_TABLE: Record<WeaponFamily, Record<WeaponSize, number>> = {
  proyectil: { S: 12, M: 45, L: 120 },
  rotativo: { S: 8, M: 16, L: 30 },
  riel: { S: 35, M: 75, L: 140 },
  laser: { S: 14, M: 40, L: 85 },
  plasma: { S: 30, M: 70, L: 125 },
  ionico: { S: 10, M: 30, L: 60 },
  misil: { S: 20, M: 50, L: 95 },
  torpedo: { S: 60, M: 85, L: 140 },
  bomba: { S: 60, M: 90, L: 130 },
  mina: { S: 40, M: 40, L: 40 },
};

/**
 * Penetración de blindaje de un arma: la de su ficha; si no, la de su calibre
 * (un cañón de 20 mm perfora 8, uno de 120 mm 48, uno de 400 mm 160) o la de
 * su familia y tamaño. Las piezas "pesadas" o "capitales" perforan más.
 */
export function penOf(w: Weapon): number {
  if (w.pen !== undefined) return w.pen;
  const n = w.name.toLowerCase();
  const mm = /(\d+)\s*mm/.exec(n);
  if (mm) return Math.round(Number(mm[1]) * 0.4);
  let p = PEN_TABLE[familyOf(w)][sizeOf(w)];
  if (/capital|lanza de plasma/.test(n)) p *= 1.45;
  else if (/pesad/.test(n) && sizeOf(w) !== "L") p *= 1.25;
  return Math.round(p);
}

/**
 * Parte del daño que llega al casco según penetración y blindaje: entero si
 * perfora; si no, cae con el cuadrado de la proporción (un 20 mm contra un
 * crucero pesado hace un 5 %: rebota casi todo).
 */
export const ARMOR_RULES = { exponent: 1.5, floor: 0.03 };
export function armorFactor(pen: number, armor: number): number {
  if (armor <= 0 || pen >= armor) return 1;
  return Math.max(ARMOR_RULES.floor, Math.pow(pen / armor, ARMOR_RULES.exponent));
}
