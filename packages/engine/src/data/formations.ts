/**
 * Formaciones de flota: en qué fila va cada clase de casco. La vanguardia
 * recibe más fuego y pega un poco más; la retaguardia está a cubierto mientras
 * aguanten las filas de delante, pero desde allí no llegan las armas de corto
 * alcance (las armas S: cañones ligeros y rotativos, láseres de pulso, micromisiles).
 */
import { hullClassOf, type HullClass, type ShipClass } from "./ships";

export type Row = "vanguardia" | "linea" | "retaguardia";
export const ROW_IDS: Row[] = ["vanguardia", "linea", "retaguardia"];

export const ROWS: Record<Row, { name: string; text: string; exposure: number; damage: number }> = {
  vanguardia: { name: "Vanguardia", text: "Recibe más fuego (×1,6) y pega un 10 % más.", exposure: 1.6, damage: 1.1 },
  linea: { name: "Línea", text: "Fila normal.", exposure: 1, damage: 1 },
  retaguardia: {
    name: "Retaguardia",
    text: "Casi a cubierto (×0,35) mientras aguanten las filas de delante, pero sus armas de corto alcance no llegan.",
    exposure: 0.35, damage: 1,
  },
};

/** Huecos de una formación: cada clase de casco de combate y las naves de apoyo. */
export type FormationSlot = HullClass | "apoyo";
export const FORMATION_SLOTS: FormationSlot[] = ["S", "M", "L", "XL", "apoyo"];
export const SLOT_NAMES: Record<FormationSlot, string> = {
  S: "Cazas y fragatas (S)", M: "Destructores y cruceros (M)", L: "Naves de línea (L)", XL: "Capitales (XL)", apoyo: "Apoyo (cargueros, mineras, logística, reparación)",
};

export interface Formation {
  id: string;
  name: string;
  rows: Record<FormationSlot, Row>;
  /** Hecha por el jugador (las de serie se pueden editar y restaurar). */
  custom?: boolean;
}

export const DEFAULT_FORMATIONS: Formation[] = [
  { id: "linea_cerrada", name: "Línea cerrada", rows: { S: "linea", M: "linea", L: "linea", XL: "linea", apoyo: "retaguardia" } },
  { id: "pantalla", name: "Pantalla de escoltas", rows: { S: "vanguardia", M: "linea", L: "linea", XL: "linea", apoyo: "retaguardia" } },
  { id: "artilleria", name: "Artillería", rows: { S: "vanguardia", M: "vanguardia", L: "retaguardia", XL: "retaguardia", apoyo: "retaguardia" } },
  { id: "martillo", name: "Martillo", rows: { S: "linea", M: "linea", L: "vanguardia", XL: "vanguardia", apoyo: "retaguardia" } },
  { id: "enjambre", name: "Enjambre", rows: { S: "vanguardia", M: "vanguardia", L: "linea", XL: "linea", apoyo: "retaguardia" } },
];

export const FORMATION_TEXT: Record<string, string> = {
  linea_cerrada: "Todas las naves de combate en una sola línea. Equilibrada.",
  pantalla: "Cazas y fragatas delante absorben el fuego mientras las naves grandes disparan.",
  artilleria: "Las naves de línea y capitales disparan de lejos protegidas por una cortina de escoltas.",
  martillo: "Las naves pesadas delante: aguantan y golpean primero; las escoltas cubren los flancos.",
  enjambre: "Todo lo ligero y medio al frente para abrumar al enemigo.",
};

export const slotOf = (c: ShipClass): FormationSlot => (!c.combatant || c.civil || c.mining ? "apoyo" : hullClassOf(c));

/** Fila de cada clase según una formación. */
export function rowsFor(f: Formation | undefined, classIds: string[], classes: Record<string, ShipClass>): Record<string, Row> {
  const out: Record<string, Row> = {};
  if (!f) return out;
  for (const id of classIds) {
    const c = classes[id];
    if (c && !c.immobile) out[id] = f.rows[slotOf(c)];
  }
  return out;
}
