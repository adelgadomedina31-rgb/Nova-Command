/**
 * Lo que enseñan las fichas de flota del mapa, sin React: qué naves de las
 * atracadas son de verdad una flota, su reparto por clases y qué se sabe de
 * una incursión con cada nivel de Sensores. Se prueba en test/ficha-flota.test.ts.
 */
import { EMBASSY, dockedShips, embassyLevel, guardEligible, type GameState, type NpcWorld, type Planet } from "@nova/engine";
import { SHIP_CAT_ORDER, DEFENSE_CAT_ORDER, battleCat, unitValue, type BattleCat } from "../report-summary";

export type Ships = Record<string, number>;

export const countShips = (ships: Ships | undefined) => Object.values(ships ?? {}).reduce((a, n) => a + (n > 0 ? n : 0), 0);

/** Las naves atracadas, separadas: la flota que puede defender y las civiles (mineras, cargueros, sondas…). */
export function dockedFleet(p: Planet): { fleet: Ships; civil: number } {
  const fleet: Ships = {};
  let civil = 0;
  for (const [id, n] of Object.entries(dockedShips(p))) {
    if (guardEligible(id)) fleet[id] = n;
    else civil += n;
  }
  return { fleet, civil };
}

export interface FleetCat {
  cat: BattleCat;
  n: number;
  /** Parte del valor de la flota, 0–1. */
  share: number;
  /** De más valor a menos. */
  classes: { id: string; n: number }[];
}

/** Una flota (o unas defensas) por clases, en el orden del informe de batalla. */
export function fleetCats(ships: Ships): FleetCat[] {
  const by = new Map<BattleCat, { id: string; n: number }[]>();
  for (const [id, n] of Object.entries(ships)) {
    if (n <= 0) continue;
    const c = battleCat(id);
    by.set(c, [...(by.get(c) ?? []), { id, n }]);
  }
  const worth = (l: { id: string; n: number }[]) => l.reduce((a, x) => a + unitValue(x.id) * x.n, 0);
  const total = [...by.values()].reduce((a, l) => a + worth(l), 0);
  return [...SHIP_CAT_ORDER, ...DEFENSE_CAT_ORDER].flatMap((cat) => {
    const l = by.get(cat);
    if (!l) return [];
    return [{ cat, n: l.reduce((a, x) => a + x.n, 0), share: total > 0 ? worth(l) / total : 0, classes: [...l].sort((a, b) => unitValue(b.id) * b.n - unitValue(a.id) * a.n) }];
  });
}

/** Lo que cada nivel de Sensores revela de una incursión. */
export const RAID_STEPS: { level: number; text: string }[] = [
  { level: 0, text: "Hora de llegada y objetivo" },
  { level: 2, text: "Tamaño, distancia y fuerza aproximadas" },
  { level: 4, text: "Naves, clases y fuerza exacta" },
  { level: 6, text: "Quién ataca, desde dónde y qué busca" },
];

/** La guarnición de un mundo NPC, si la conoces: por la Embajada (al día) o por tu última sonda. */
export function worldIntel(game: GameState, w: NpcWorld): { ships: Ships; defenses: Ships; at: number | null } | null {
  if (embassyLevel(game) >= EMBASSY.intelLevel) return { ships: w.ships, defenses: w.defenses, at: null };
  return w.intel ?? null;
}
