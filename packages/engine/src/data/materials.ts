/**
 * Materiales avanzados: lo que piden, además de ferrita, silicio y helio-3,
 * las naves grandes, la munición especial y la investigación avanzada.
 *
 * - Placas de titanio (titanita + ferrita): blindaje de destructores, cruceros
 *   y naves de línea, y núcleos de la munición perforante.
 * - Componentes electrónicos (silicio + cobre): naves L y XL, munición guiada,
 *   sensores, escudos y electrónica avanzada.
 * - Imanes de neodimio (neodimio + cobre): naves XL, munición de riel, plasma y
 *   motores avanzados.
 *
 * La cantidad sale del coste en recursos: una parte de su valor se paga en
 * bienes (a su precio de referencia), redondeada.
 */
import type { Resources } from "./buildings";
import { REF_PRICE, type GoodId, type Goods } from "./goods";
import type { TechId } from "./research";
import { SHIP_CLASSES, hullClassOf } from "./ships";
import { AMMO_BY_LOT } from "./ammo";

export type MaterialId = "placas_titanio" | "componentes" | "imanes";
export const MATERIALS: readonly MaterialId[] = ["placas_titanio", "componentes", "imanes"];

const value = (c: Resources) => c.ferrita + c.silicio * 1.5 + c.helio3 * 3;
const round5 = (n: number) => (n <= 0 ? 0 : n < 10 ? Math.ceil(n) : Math.ceil(n / 5) * 5);
const part = (c: Resources, share: number, g: GoodId) => round5((value(c) * share) / REF_PRICE[g]);

/** Parte del valor de una nave que se paga en cada material, por clase de casco. */
export const SHIP_MATERIAL_SHARE: Record<"M" | "L" | "XL", Partial<Record<MaterialId, number>>> = {
  M: { placas_titanio: 0.04 },
  L: { placas_titanio: 0.04, componentes: 0.025 },
  XL: { placas_titanio: 0.04, componentes: 0.03, imanes: 0.02 },
};
/** Naves civiles, mineras y de apoyo: solo las XL piden electrónica (colonizar o comerciar no se bloquea). */
export const CIVIL_MATERIAL_SHARE: Record<"L" | "XL", Partial<Record<MaterialId, number>>> = {
  L: {},
  XL: { componentes: 0.025, imanes: 0.01 },
};

/** Bienes por lote de munición especial. */
export const AMMO_MATERIALS: Record<string, Goods> = {
  lote_perforante: { placas_titanio: 3 },
  lote_alta_velocidad: { placas_titanio: 2 },
  lote_guiada: { componentes: 4 },
  lote_tungsteno: { placas_titanio: 3, imanes: 1 },
  lote_nucleo_iridio: { placas_titanio: 5, imanes: 2 },
  lote_multiespectral: { componentes: 2 },
  lote_gamma: { componentes: 3 },
  lote_plasma_estabilizado: { imanes: 2 },
  lote_plasma_sobrecargado: { imanes: 3 },
  lote_ion_saturado: { componentes: 2, imanes: 1 },
  lote_misil_perforante: { placas_titanio: 2 },
  lote_termobarico: { componentes: 2 },
  lote_torpedo_guiado: { componentes: 5 },
  lote_torpedo_fusion: { imanes: 4, placas_titanio: 3 },
};

/** Bienes que cuesta una unidad (nave, defensa o lote de munición). */
export function unitGoodsCost(unitId: string, cost: Resources): Goods {
  const ammo = AMMO_MATERIALS[unitId];
  if (ammo || AMMO_BY_LOT[unitId]) return { ...(ammo ?? {}) };
  const c = SHIP_CLASSES[unitId];
  if (!c) return {};
  const hc = hullClassOf(c);
  if (hc === "S") return {};
  const warship = c.combatant && !c.civil && !c.mining;
  // Defensas fijas M: sin materiales; las L y XL, como una nave de guerra.
  if (c.immobile && hc === "M") return {};
  const table = warship || c.immobile ? SHIP_MATERIAL_SHARE[hc] : hc === "M" ? {} : CIVIL_MATERIAL_SHARE[hc];
  const out: Goods = {};
  for (const [g, s] of Object.entries(table) as [MaterialId, number][]) {
    const n = part(cost, s, g);
    if (n > 0) out[g] = n;
  }
  return out;
}

/**
 * Investigación avanzada: desde qué nivel pide materiales y cuáles (parte del
 * valor de su coste en recursos).
 */
export const TECH_MATERIALS: Partial<Record<TechId, { from: number; goods: Partial<Record<MaterialId, number>> }>> = {
  electronica: { from: 4, goods: { componentes: 0.04 } },
  sensores: { from: 4, goods: { componentes: 0.04 } },
  escudos: { from: 4, goods: { componentes: 0.03 } },
  ingenieria_estructural: { from: 5, goods: { placas_titanio: 0.04 } },
  materiales_compuestos: { from: 3, goods: { placas_titanio: 0.04 } },
  aleaciones_avanzadas: { from: 1, goods: { placas_titanio: 0.05 } },
  laseres: { from: 3, goods: { componentes: 0.04 } },
  canones_riel: { from: 2, goods: { placas_titanio: 0.02, imanes: 0.03 } },
  plasma: { from: 1, goods: { imanes: 0.04 } },
  ionica: { from: 1, goods: { componentes: 0.03, imanes: 0.02 } },
  torpedos: { from: 3, goods: { componentes: 0.03 } },
  motor_fusion: { from: 3, goods: { imanes: 0.03 } },
  impulso_plasma: { from: 1, goods: { imanes: 0.04 } },
  energia_fusion: { from: 3, goods: { imanes: 0.03 } },
  escudos_reactivos: { from: 1, goods: { componentes: 0.04 } },
  escudos_disipadores: { from: 1, goods: { componentes: 0.04 } },
  escudos_ionicos: { from: 1, goods: { componentes: 0.03, imanes: 0.02 } },
  escudos_planetarios: { from: 1, goods: { imanes: 0.04 } },
  navegacion_warp: { from: 1, goods: { componentes: 0.03, imanes: 0.02 } },
  salto_hiperespacial: { from: 1, goods: { componentes: 0.03, imanes: 0.03 } },
  bombardeo_orbital: { from: 1, goods: { placas_titanio: 0.03 } },
};

/** Bienes que cuesta investigar `tech` hasta `level`. */
export function researchGoodsCost(tech: TechId, level: number, cost: Resources): Goods {
  const t = TECH_MATERIALS[tech];
  if (!t || level < t.from) return {};
  const out: Goods = {};
  for (const [g, s] of Object.entries(t.goods) as [MaterialId, number][]) {
    const n = part(cost, s, g);
    if (n > 0) out[g] = n;
  }
  return out;
}

export const hasGoods = (g: Goods | undefined) => !!g && Object.values(g).some((n) => (n ?? 0) > 0);
