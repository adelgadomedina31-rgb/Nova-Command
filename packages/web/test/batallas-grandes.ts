/**
 * Batallas grandes de late game para probar el informe de batalla (y para las
 * capturas): flotas de cientos de naves, grupos de flotas y un asedio.
 */
import {
  resolveBattle, groups, rowsFor, formationById, fleetSupplyCapacity, defenseFleets, SHIP_CLASSES, SIEGE, SIEGE_LAYERS,
  type BattleInput, type BattleReport, type FleetInput,
} from "@nova/engine";

const fl = (name: string, ships: Record<string, number>, crew: number, cmd: number, form: string, doctrine: FleetInput["doctrine"] = "asalto"): FleetInput => ({
  name, commander: { level: cmd, stars: 0 }, doctrine, groups: groups(ships, [], crew), supply: fleetSupplyCapacity(ships),
  rows: rowsFor(formationById(undefined, form), Object.keys(ships), SHIP_CLASSES), fuel: 50000,
});
const x = (ships: Record<string, number>, k: number) => Object.fromEntries(Object.entries(ships).map(([id, n]) => [id, Math.round(n * k)]));

export interface BigBattle { id: string; title: string; kind: BattleReport["kind"]; side: "atacante" | "defensor"; input: Omit<BattleInput, "seed">; formations: { atacante?: string; defensor?: string } }

export const BIG_BATTLES: BigBattle[] = [
  {
    id: "tres_contra_uno", title: "Ataque a la Gran Armada de Dagon", kind: "ataque", side: "atacante", formations: { atacante: "Pantalla de escoltas", defensor: "Línea cerrada" },
    input: {
      attacker: { name: "Tú", fleets: [
        fl("1.ª Flota · Vanguardia", { crucero_batalla: 2, crucero: 6, destructor: 10, fragata_escolta: 10, fragata: 8, interceptor: 40 }, 4, 5, "pantalla"),
        fl("2.ª Flota · Línea", { acorazado: 3, crucero_pesado: 6, crucero: 4, destructor: 6, fragata_escolta: 4, nodriza_reparacion: 1 }, 4, 5, "pantalla"),
        fl("3.ª Flota · Portanaves", { portanaves: 1, dreadnought: 1, crucero: 4, fragata_escolta: 6, caza_ligero: 30, nave_suministro_media: 2 }, 4, 5, "pantalla"),
      ] },
      defender: { name: "Señor de la guerra Dagon", fleets: [fl("Gran Armada de Dagon", { titan: 1, dreadnought: 2, acorazado: 5, crucero_batalla: 4, crucero: 10, destructor: 12, fragata: 14, caza_ligero: 60, interceptor: 30 }, 3, 5, "linea_cerrada", "defensa")] },
      terrainId: "abierto", noQuarter: true,
    },
  },
  {
    id: "coalicion", title: "Defensa contra la Alianza Krell–Oru", kind: "defensa", side: "defensor", formations: { atacante: "Enjambre", defensor: "Artillería" },
    input: {
      attacker: { name: "Alianza Krell–Oru", fleets: [
        fl("Krell · Puño de Hierro", { dreadnought: 2, acorazado: 4, crucero_batalla: 3, crucero: 8, destructor: 10, fragata: 12, caza_bombardero: 30, caza_ligero: 40 }, 4, 5, "enjambre"),
        fl("Oru · Marea Roja", { portanaves: 2, acorazado: 2, crucero: 8, destructor: 8, fragata_escolta: 10, interceptor: 50, nave_taller: 2 }, 4, 5, "enjambre"),
      ] },
      defender: { name: "Tú", fleets: [
        fl("1.ª Flota · Escudo", { acorazado: 3, crucero_pesado: 6, crucero: 6, destructor: 8, fragata_escolta: 12, interceptor: 40, nodriza_reparacion: 1 }, 4, 6, "artilleria", "defensa"),
        fl("2.ª Flota · Lanza", { titan: 1, crucero_batalla: 4, crucero: 6, destructor: 6, fragata: 8 }, 4, 6, "artilleria", "defensa"),
        fl("3.ª Flota · Reserva", { crucero: 4, destructor: 6, fragata_escolta: 8, caza_ligero: 30, nave_suministro_media: 2 }, 3, 4, "artilleria", "defensa"),
      ] },
      terrainId: "nebulosa",
    },
  },
  {
    id: "asedio", title: "Asedio al Bastión Kor", kind: "ataque", side: "atacante", formations: { atacante: "Enjambre" },
    input: {
      attacker: { name: "Tú", fleets: [fl("Martillo de Sol", { dreadnought: 1, acorazado: 3, crucero_batalla: 2, crucero: 10, destructor: 16, fragata: 20, fragata_escolta: 10, caza_bombardero: 40, interceptor: 30, nave_suministro_media: 2 }, 4, 5, "enjambre")] },
      defender: { name: "Bastión Kor", fleets: [
        { ...fl("Guardia de Kor", { acorazado: 2, crucero: 8, destructor: 10, fragata_escolta: 10, interceptor: 40 }, 4, 6, "martillo", "defensa"), layer: 0 },
        ...defenseFleets({ tridente: 6, ballesta: 12, alabarda: 8, martillo: 10, aurora: 14, tormenta_acero: 12, bastion: 20, lanza: 30 }, { level: 5, stars: 0 }, "defensa", 4, undefined, undefined, undefined),
      ] },
      terrainId: "abierto", siege: true, approach: SIEGE.approach, maxRounds: SIEGE.maxRounds, layerNames: SIEGE_LAYERS,
    },
  },
  {
    id: "duelo", title: "Batalla contra la Armada Vex", kind: "ataque", side: "atacante", formations: { atacante: "Martillo", defensor: "Enjambre" },
    input: {
      attacker: { name: "Tú", fleets: [fl("Martillo de Sol", { titan: 1, dreadnought: 2, acorazado: 4, crucero_batalla: 4, crucero_pesado: 8, crucero: 10, destructor: 14, fragata_escolta: 12, fragata: 10, interceptor: 48, caza_ligero: 36, nodriza_reparacion: 2, nave_suministro_media: 3 }, 4, 6, "martillo")] },
      defender: { name: "Hegemonía Vex", fleets: [fl("Armada Vex", { portanaves: 2, dreadnought: 3, acorazado: 6, crucero_batalla: 3, crucero: 12, destructor: 14, fragata: 16, caza_ligero: 80, caza_bombardero: 30, nave_taller: 2 }, 4, 6, "enjambre", "defensa")] },
      terrainId: "abierto", noQuarter: true,
    },
  },
];

/** Una flota enorme de verdad (miles de naves por bando) para comprobar que el informe escala. */
export const HUGE: BigBattle = {
  id: "enorme", title: "Choque de armadas en Vharos", kind: "ataque", side: "atacante", formations: { atacante: "Pantalla de escoltas" },
  input: {
    attacker: { name: "Tú", fleets: [1, 2, 3, 4].map((i) => fl(`${i}.ª Flota`, x({ titan: 1, dreadnought: 2, acorazado: 4, crucero_batalla: 4, crucero: 16, destructor: 30, fragata_escolta: 40, fragata: 40, interceptor: 200, caza_ligero: 150, nodriza_reparacion: 2, nave_suministro_media: 4 }, 1), 4, 6, "pantalla")) },
    defender: { name: "Imperio Saar", fleets: [1, 2, 3].map((i) => fl(`Saar ${i}`, { titan: 1, portanaves: 2, dreadnought: 3, acorazado: 6, crucero: 24, destructor: 40, fragata: 60, caza_ligero: 300, caza_bombardero: 100 }, 4, 6, "enjambre", "defensa")) },
    terrainId: "abierto", noQuarter: true,
  },
};

export function bigReport(b: BigBattle, id: number, at: number, seed = 1): BattleReport {
  const battle = resolveBattle({ ...b.input, seed });
  const me = b.side;
  const outcome = battle.winner === me ? "victoria" : battle.winner === "empate" ? "empate" : "derrota";
  const myFleets = (me === "atacante" ? b.input.attacker : b.input.defender).fleets.map((f) => f.name);
  return {
    id, at, kind: b.kind, title: b.title, playerSide: me, battle, outcome, formations: b.formations, read: false,
    ...(myFleets.length > 1 ? { fleetNames: myFleets } : {}),
  } as BattleReport;
}
