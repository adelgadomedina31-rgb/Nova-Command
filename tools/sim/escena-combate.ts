/**
 * Partida de muestra para ver el combate nuevo: asedio a una Ciudadela (señor
 * de la guerra) con la flota de AD, balance en el informe, defensa por flotas
 * e incursión en camino que se puede interceptar.
 * Uso: npx tsx tools/sim/escena-combate.ts salida.json
 */
import { writeFileSync } from "node:fs";
import {
  PIRATE_TIERS, addStock, advance, createGame, nestBase, rearmFleet, saveFleetGroup, sendMission, serialize, setGuard,
} from "../../packages/engine/src/index";
import { AD_FLEET } from "./asedio-ad";

const out = process.argv[2] ?? "escena-combate.json";
const now = Date.now();
const start = now - 2 * 24 * 3_600_000;
const g = createGame({ seed: 21, nowMs: start, livingWorld: true });
const p = g.planets[0]!;
Object.assign(p.buildings, {
  hangar: 8, astillero_pequeno: 8, astillero_mediano: 8, astillero_orbital: 4, centro_defensa: 6, laboratorio: 10, central_termica: 20, fabrica_municion: 8, academia: 4,
});
Object.assign(g.research, {
  ingenieria_estructural: 8, balistica: 6, propulsion_combustion: 8, motor_fusion: 6, quimica: 4, escudos: 6, sensores: 4, electronica: 6, logistica_flota: 20,
  quimica_municion: 3, laseres: 5, coheteria: 4, estado_mayor: 2, mando_escuadras: 18, intendencia: 6, canones_riel: 3,
});
p.resources = { ferrita: 3e6, silicio: 2e6, helio3: 1e6 };
addStock(p, "helix", 2e6);
Object.assign(p.ships, AD_FLEET, { destructor: 12, fragata_escolta: 12 });
Object.assign(p.defenses, { centinela: 20, bastion: 8, halcon: 4, ballesta: 4 });
const main = saveFleetGroup(g, { planetId: p.id, name: "Flota ADV", ships: AD_FLEET, flagship: "crucero_pesado" });
const guard = saveFleetGroup(g, { planetId: p.id, name: "Guardia de Tierra", ships: { destructor: 12, fragata_escolta: 12 }, flagship: "destructor" });
if (main.ok && guard.ok) setGuard(g, p.id, { groups: [guard.value.id], unassigned: true });
p.depot = { proyectil: 2e5, misil: 3e4, celda: 1e5 };
rearmFleet(g, p.id, 100);
// Una Ciudadela de señor de la guerra cerca, como la de Dagon.
const nest = g.nests[0]!;
const base = nestBase(5, "senor_guerra");
Object.assign(nest, { tier: 5, type: "senor_guerra", name: "Ciudadela de Dagon", boss: "Dagon", ships: base.ships, defenses: base.defenses, loot: base.loot, seen: true, terrainId: "abierto" });
const sent = sendMission(g, p.id, "ataque", { type: "nido", nestId: nest.id }, AD_FLEET, start, { objective: "destruccion_total", noQuarter: true });
if (!sent.ok) throw new Error(sent.reason);
advance(g, now - 60_000);
console.log(g.reports.slice(-3).map((r) => `${r.title} ${r.outcome} ${r.battle?.reason ?? ""}`).join("\n"));
// Y una incursión en camino.
const other = g.nests.find((n) => n !== nest && n.destroyedAt === null)!;
g.raids.push({ id: g.nextId++, nestId: other.id, planetId: p.id, ships: { caza_ligero: 20, fragata: 6, destructor: 2 }, launchAt: now - 3_600_000, arriveAt: now + 2 * 3_600_000, objective: "saqueo", detectedAt: now - 3_600_000, intelLevel: 6, source: other.name });
g.now = now - 30_000;
writeFileSync(out, serialize(g));
console.log("ok", out, PIRATE_TIERS[4]!.bounty);
