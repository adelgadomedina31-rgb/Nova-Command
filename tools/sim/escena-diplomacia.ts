/**
 * Partida de muestra para ver la Diplomacia: Embajada 4, civilizaciones que ya
 * llevan días pensando, un trueque en marcha y una guerra. Escribe el JSON de
 * la partida en la ruta que se pase.
 * Uso: npx tsx tools/sim/escena-diplomacia.ts salida.json
 */
import { writeFileSync } from "node:fs";
import { advance, createDeal, createGame, declareWar, diplomacyOf, serialize } from "../../packages/engine/src/index";

const now = Date.now();
const start = now - 9 * 24 * 3_600_000;
const g = createGame({ seed: 11, nowMs: start, livingWorld: true });
const p = g.planets[0]!;
Object.assign(p.buildings, {
  hangar: 6, astillero_pequeno: 6, astillero_mediano: 3, centro_defensa: 4, laboratorio: 8, central_termica: 18, embajada: 4,
  mina_ferrita: 16, mina_silicio: 14, extractor_helio3: 10, almacen_ferrita: 9, almacen_silicio: 9, tanque_helio3: 8,
});
Object.assign(g.research, { ingenieria_estructural: 4, balistica: 5, propulsion_combustion: 5, escudos: 3, sensores: 4, electronica: 4, logistica_flota: 3 });
p.resources = { ferrita: 2e6, silicio: 2e6, helio3: 1e6 };
p.goods = { ...p.goods, helix: 5e5 };
Object.assign(p.ships, { fragata: 40, destructor: 16, crucero: 8, caza_ligero: 40, carguero_pesado: 6, nave_taller: 2, proyector_escudos: 2, sonda: 8 });
p.defenses = { ...p.defenses, centinela: 40, avispa: 20 };
advance(g, now - 60_000);
const d = diplomacyOf(g);
const friend = d.civs.find((c) => !c.war && !c.gone && c.attitude > 10);
if (friend) console.log("trueque:", JSON.stringify(createDeal(g, friend.id, "p1", "ferrita", "silicio", 4000, g.now)).slice(0, 120));
const foe = d.civs.find((c) => c.temper === "expansionista" && !c.war && !c.gone);
if (foe) declareWar(g, foe.id, g.now);
const out = process.argv[2] ?? "partida.json";
writeFileSync(out, serialize(g));
console.log("ok", out, d.civs.map((c) => `${c.name} ${Math.round(c.attitude)}${c.war ? " guerra" : ""}`).join(" · "), "npcWars", d.npcWars?.length);
