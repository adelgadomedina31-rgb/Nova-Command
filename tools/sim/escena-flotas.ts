/**
 * Partida de muestra para ver las flotas organizadas, la munición mezclada y
 * Movimientos: escribe el JSON de la partida en la ruta que se pase.
 * Uso: npx tsx tools/sim/escena-flotas.ts salida.json
 */
import { writeFileSync } from "node:fs";
import { advance, createGame, recruitOfficer, saveFleetGroup, sendFleets, sendMission, serialize } from "../../packages/engine/src/index";

const now = Date.now();
const start = now - 3 * 24 * 3_600_000;
const g = createGame({ seed: 11, nowMs: start, livingWorld: true });
const p = g.planets[0]!;
Object.assign(p.buildings, {
  hangar: 6, astillero_pequeno: 6, astillero_mediano: 3, centro_defensa: 4, laboratorio: 8, central_termica: 18, fabrica_municion: 6, academia: 4,
});
Object.assign(g.research, {
  ingenieria_estructural: 4, balistica: 5, propulsion_combustion: 5, quimica: 4, escudos: 3, sensores: 4, electronica: 4, logistica_flota: 3,
  quimica_municion: 3, laseres: 3, coheteria: 4, mineria_espacial: 3, estado_mayor: 1, mando_escuadras: 1, intendencia: 1,
});
p.resources = { ferrita: 2e6, silicio: 2e6, helio3: 1e6 };
p.goods = { ...p.goods, helix: 5e5 };
Object.assign(p.ships, {
  fragata: 24, destructor: 10, crucero: 4, caza_ligero: 40, interceptor: 12, carguero_ligero: 8, carguero_pesado: 4,
  nave_suministro: 3, cisterna_ligera: 2, sonda: 8, nave_minera: 12, barcaza_minera: 3,
});
Object.assign(p.ammo, { perforante: 900, expansiva: 600, explosiva: 400, fragmentacion: 500, infrarrojo: 400, misil_enjambre: 300 });
recruitOfficer(g, "p1", start);
recruitOfficer(g, "p1", start);
advance(g, now - 30_000);
for (const n of g.nests.slice(0, 3)) {
  n.seen = true;
  n.intel = { at: g.now, ships: { ...n.ships }, defenses: { ...n.defenses }, loot: { ...n.loot } };
}
p.depot = { proyectil: 20000, misil: 5000, celda: 8000 };
saveFleetGroup(g, { planetId: "p1", name: "Martillo de Orión", flagship: "crucero", ships: { crucero: 2, destructor: 5, fragata: 10, carguero_ligero: 2, nave_suministro: 1 }, doctrine: "asalto" });
saveFleetGroup(g, { planetId: "p1", name: "Avispas", flagship: "destructor", ships: { destructor: 1, caza_ligero: 36, interceptor: 12 }, doctrine: "flanqueo" });
saveFleetGroup(g, { planetId: "p1", name: "Convoy minero", flagship: "barcaza_minera", ships: { barcaza_minera: 2, nave_minera: 10, carguero_pesado: 3, fragata: 4 } });
const out = process.argv[2] ?? "partida.json";
// Dos flotas atacan juntas un nido y otra flota va de camino a otro; mineros extrayendo.
const nestA = g.nests[1]!;
const r = sendFleets(g, "p1", "ataque", { type: "nido", nestId: nestA.id }, [
  { ships: { crucero: 1, destructor: 3, fragata: 6 }, orders: { fleetName: "Lanza", flagship: "crucero", objective: "saqueo", officerId: g.officers[0]?.id, ammoLoads: { perforante: 150, expansiva: 120 } } },
  { ships: { fragata: 6, caza_ligero: 12 }, orders: { fleetName: "Escudo", objective: "saqueo", ammoLoads: { fragmentacion: 100 } } },
], g.now, "juntas");
if (!r.ok) console.error("ataque conjunto:", r.reason);
const rock = g.planets[0]!;
void rock;
writeFileSync(out, serialize(g));
console.log("ok", out, g.missions.length, "misiones");
