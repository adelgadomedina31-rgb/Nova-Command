/**
 * Qué naves 3D representan a cada cosa del mapa. Puro: el dibujo está en
 * ship-model.tsx y los archivos en src/modelos (se preparan con
 * tools/modelos/convertir.py). Para añadir una nave: su archivo ahí, su id
 * aquí y en qué clase o suceso sale.
 */
import type { MissionKind, WorldEventKind } from "@nova/engine";
import { battleCat, type BattleCat } from "../report-summary";

export type ModelId = "caza" | "fragata" | "destructor" | "crucero" | "acorazado" | "arion" | "hyperion" | "pirata" | "estacion";

/** Tamaño de unas respecto a otras dentro de la escuadra: un caza no abulta como un acorazado. */
export const HULL_SIZE: Record<ModelId, number> = { acorazado: 1.15, crucero: 1.05, destructor: 0.9, fragata: 0.82, caza: 0.66, arion: 1, hyperion: 1, pirata: 1.05, estacion: 1 };

/** Las clases de guerra, de mayor a menor, y su modelo. */
const WAR: [BattleCat, ModelId][] = [
  ["titanes", "acorazado"], ["portanaves", "acorazado"], ["acorazados", "acorazado"], ["cruceros", "crucero"], ["destructores", "destructor"], ["fragatas", "fragata"], ["cazas", "caza"],
];
const MISSION: Partial<Record<MissionKind, ModelId>> = {
  transporte: "arion", comercio: "arion", colonizacion: "arion", puesto: "arion", terraformacion: "arion",
  mineria: "hyperion", reciclaje: "hyperion",
  // Una sonda no tiene modelo: va como un caza suelto.
  exploracion: "caza", espionaje: "caza",
};
const EVENT: Partial<Record<WorldEventKind, ModelId>> = {
  mercante: "arion", mercader: "arion", colonos: "arion", mineros: "hyperion",
  botin_pirata: "pirata", bloqueo: "pirata", jefe_elite: "pirata", gran_incursion: "pirata",
};

type Ships = Record<string, number> | undefined;

/**
 * La formación con la que se dibuja una flota: una, tres o cinco naves. Manda
 * la más grande que lleva (o `lead`: el carguero de un convoy, el crucero de una
 * banda) y los cazas, si hay, van a los lados.
 */
export function formation(ships: Ships, lead?: ModelId): ModelId[] {
  const ids = Object.entries(ships ?? {}).filter(([, n]) => n > 0);
  const total = ids.reduce((a, [, n]) => a + n, 0);
  const cats = new Set(ids.map(([id]) => battleCat(id)));
  const war = [...new Set(WAR.filter(([c]) => cats.has(c)).map(([, m]) => m))];
  const head = lead ?? war[0] ?? "arion";
  const rest = lead ? war : war.slice(1);
  const wing = rest.includes("caza") ? "caza" : rest[0] ?? head;
  if (total <= 1) return [head];
  if (total < 30) return [head, wing, wing];
  const second = rest[0] ?? head;
  return [head, second, second, wing, wing];
}

/** Lo que se dibuja cuando no se sabe qué naves van: siempre igual, para no dar pistas. */
export const UNKNOWN_PIRATES: ModelId[] = ["pirata", "caza", "caza"];
export const UNKNOWN_FLEET: ModelId[] = ["caza", "caza", "caza"];

export const missionHulls = (kind: MissionKind, ships: Ships) => formation(ships, MISSION[kind]);
/** Un suceso sin nave propia (una batalla, un pecio) no lleva modelo; una patrulla, sus naves. `ships`: solo si ves qué lleva. */
export function eventHulls(kind: WorldEventKind, ships: Ships): ModelId[] | undefined {
  const lead = EVENT[kind];
  if (ships && (lead || kind === "patrulla")) return formation(ships, lead);
  return lead ? [lead] : kind === "patrulla" ? UNKNOWN_FLEET : undefined;
}
