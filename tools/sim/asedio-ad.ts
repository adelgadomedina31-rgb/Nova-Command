/**
 * Asedio de AD a una Ciudadela pirata (señor de la guerra, nivel 5) del 9 dic:
 * su flota muy superior quedó en empate tras 52 rondas sin munición.
 * Uso: npx tsx tools/sim/asedio-ad.ts [terreno] [semillas]
 */
import {
  resolveBattle, fleetSupplyCapacity, rowsFor, formationById, defenseFleets, groups, SHIP_CLASSES, SIEGE, SIEGE_LAYERS,
  type FleetInput, type SideInput,
} from "../../packages/engine/src/index";

const terrain = process.argv[2] ?? "abierto";
const seeds = Number(process.argv[3] ?? 5);

export const AD_FLEET: Record<string, number> = {
  crucero: 15, destructor_lebrel: 7, destructor: 2, crucero_vigia: 1, destructor_daga: 1, crucero_pesado: 8, crucero_pesado_templario: 2, crucero_paladin: 1,
  fragata: 4, fragata_lince: 4, fragata_escolta: 6, caza_ligero: 13, caza_bombardero: 5,
  proyector_escudos: 3, nave_taller: 2, cisterna: 3, nave_suministro_media: 2, nodriza_reparacion: 3, mercante_armado: 4, carguero_pesado: 3,
};
export const CIUDADELA_SHIPS: Record<string, number> = { caza_ligero: 33, interceptor: 18, fragata: 11, fragata_escolta: 7, destructor: 6, crucero: 2 };
export const CIUDADELA_DEF: Record<string, number> = { centinela: 18, enjambre: 13, avispa: 13, bastion: 9, halcon: 4, abrojo: 44, egida: 2 };

export function adSide(): SideInput {
  const ships = Object.fromEntries(Object.entries(AD_FLEET).filter(([id]) => SHIP_CLASSES[id]));
  const f: FleetInput = {
    name: "Flota ADV", commander: { level: 2, stars: 0 }, doctrine: "asalto", groups: groups(ships, [], 2),
    supply: fleetSupplyCapacity(ships), rows: rowsFor(formationById(undefined, "artilleria"), Object.keys(ships), SHIP_CLASSES),
  };
  return { name: "Tierra", fleets: [f] };
}

export function ciudadelaSide(): SideInput {
  const fleets: FleetInput[] = [{
    name: "Piratas", commander: { level: 4, stars: 0 }, doctrine: "defensa", groups: groups(CIUDADELA_SHIPS, [], 3), layer: 0,
    rows: rowsFor(formationById(undefined, "martillo"), Object.keys(CIUDADELA_SHIPS), SHIP_CLASSES),
  }, ...defenseFleets(CIUDADELA_DEF, { level: 4, stars: 0 }, "defensa", 3, undefined, undefined, undefined)];
  return { name: "Ciudadela de Dagon", fleets };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const missing = Object.keys(AD_FLEET).filter((id) => !SHIP_CLASSES[id]);
  if (missing.length) console.log("Clases que no existen:", missing.join(", "));
  for (let s = 1; s <= seeds; s++) {
    const r = resolveBattle({
      attacker: adSide(), defender: ciudadelaSide(), terrainId: terrain, seed: s, siege: true, approach: SIEGE.approach, maxRounds: SIEGE.maxRounds,
      layerNames: SIEGE_LAYERS, noQuarter: true,
    });
    const lost = (side: typeof r.atacante) => Object.entries(side.byClass).filter(([, c]) => c.destroyed + c.lostInRetreat + c.disabled > 0).map(([id, c]) => `${id}:${c.destroyed + c.lostInRetreat}${c.disabled ? `+${c.disabled}inut` : ""}`).join(" ");
    console.log(`#${s} ${r.winner} en ${r.roundsFought} rondas · ${r.reason}`);
    console.log(`   munición gastada ${JSON.stringify(r.atacante.supplyUsed)} · pérdidas ${lost(r.atacante)}`);
    console.log(`   defensor: ${lost(r.defensor)}`);
    if (s === 1) for (const x of r.rounds) console.log(`   r${x.round} ${x.phase ?? ""} att ${x.atacante.ships}/${x.atacante.points} dmg ${x.fire?.atacante.damage} · def ${x.defensor.ships}/${x.defensor.points} dmg ${x.fire?.defensor.damage}`);
  }
}
