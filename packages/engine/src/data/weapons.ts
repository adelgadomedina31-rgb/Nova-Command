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
  proyectil: { name: "Cañones", ammoName: "proyectiles", burst: 12, tracking: 0.3 },
  antiaerea: { name: "Antiaéreas", ammoName: "metralla", burst: 24, tracking: 0.85 },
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
