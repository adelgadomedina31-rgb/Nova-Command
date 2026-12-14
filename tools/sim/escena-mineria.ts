/**
 * Partida de muestra para ver la minería por cúmulos: cúmulos del sistema
 * natal (uno prospectado), una flota minera extrayendo por prioridades, otra
 * de camino a un cúmulo sin escanear, y un destructor que espera placas.
 * Uso: npx tsx tools/sim/escena-mineria.ts salida.json
 */
import { writeFileSync } from "node:fs";
import {
  addStock, advance, clusterKey, createGame, defaultOrder, clusterAt, enqueueProduction, markScanned, sendMission, serialize, systemClusters,
} from "../../packages/engine/src/index";

const out = process.argv[2] ?? "escena-mineria.json";
const now = Date.now();
const start = now - 32 * 60_000;
const g = createGame({ seed: 21, nowMs: start, livingWorld: true });
const p = g.planets[0]!;
Object.assign(p.buildings, {
  hangar: 8, astillero_pequeno: 8, astillero_mediano: 6, centro_defensa: 4, laboratorio: 8, central_termica: 20, fabrica_municion: 4, refineria: 4, fundicion: 4, laminadora: 4,
});
Object.assign(g.research, {
  ingenieria_estructural: 6, balistica: 4, propulsion_combustion: 6, motor_fusion: 3, quimica: 3, escudos: 3, sensores: 3, electronica: 3,
  mineria_espacial: 4, mineria_profunda: 3, laseres_extraccion: 2, materiales_compuestos: 3, refinado: 2, laseres: 2,
});
p.resources = { ferrita: 2e6, silicio: 1.5e6, helio3: 5e5 };
addStock(p, "helix", 1e6);
p.goods = { ...p.goods, placas_titanio: 30, componentes: 120, cobre: 900, titanita: 0 };
p.industry = { lines: { f_lingote_titanio: 100, f_aleacion_bruta: 50, l_placas_titanio: 100 } };
Object.assign(p.ships, { barcaza_minera: 6, nave_minera: 10, minero_profundidad: 2, carguero_pesado: 4, sonda_minera: 3, sonda: 2, fragata: 6, destructor: 2 });
const home = p.coords;
// Un cúmulo cercano con titanita y neodimio, prospectado, con una flota trabajando por prioridades.
let rich = { system: home.system, slot: 0 };
for (let d = 1; d < 80; d++) {
  const s = home.system + d;
  const hit = systemClusters(g, { galaxy: home.galaxy, system: s }).find((c) => c.asteroids.some((x) => x.ore === "neodimio") && c.asteroids.some((x) => x.ore === "titanita"));
  if (hit) { rich = { system: s, slot: hit.slot }; break; }
}
const rc = { ...home, system: rich.system };
g.explored.push(`${home.galaxy}:${rich.system}`);
const cl = systemClusters(g, rc);
markScanned(g, clusterKey(home, 0), start);
markScanned(g, clusterKey(rc, rich.slot), start);
const v0 = clusterAt(g, rc, rich.slot);
const order = defaultOrder(v0);
const a = sendMission(g, p.id, "mineria", { type: "cumulo", coords: rc, slot: rich.slot }, { barcaza_minera: 4, minero_profundidad: 2, carguero_pesado: 4, fragata: 4 }, start, { stance: "combatir", miningOrder: order, fleetName: "Mineros del Alba" });
if (!a.ok) throw new Error(a.reason);
console.log("travel min", (a.value.arriveAt - start) / 60000);
a.value.mining!.pirateAt = null;
// Otro cúmulo, de otro sistema cercano y sin escanear: una flota va de camino.
g.explored.push(`${home.galaxy}:${home.system + 1}`);
const b = sendMission(g, p.id, "mineria", { type: "cumulo", coords: { ...home, system: home.system + 1 }, slot: 0 }, { nave_minera: 6 }, now - 5 * 60_000, { stance: "huir" });
if (!b.ok) throw new Error(b.reason);
// Un destructor que espera placas de titanio.
const dq = enqueueProduction(g, p.id, "destructor", 2, start, { wait: true });
if (!dq.ok) throw new Error(dq.reason);
advance(g, now - 60_000);
const m = g.missions.find((x) => x.id === a.value.id);
console.log("rich", rich, "clusters", cl.length, "mining", m?.phase, m?.mining?.cluster?.order, "reports", g.reports.map((r) => r.title).slice(-4));
g.now = now - 30_000;
writeFileSync(out, serialize(g));
