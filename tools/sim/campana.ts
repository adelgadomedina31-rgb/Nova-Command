/**
 * Simulador de campaña (fases 2 y 3): el bot juega la economía, fabrica cazas,
 * ataca nidos piratas y funda una colonia y un puesto avanzado. Muestra cuándo llega cada hito y cada batalla. Uso:
 *   npm run sim:campana              → 7 días a la velocidad del universo (x8), semilla 42
 *   npm run sim:campana -- 21 1 7    → 21 días, velocidad x1, semilla 7
 */
import { BUILDINGS, createGame, runCampaignBot, UNIVERSE_SPEED, usedFields, type GameSpeed } from "../../packages/engine/src/index";

const days = Number(process.argv[2] ?? 7);
const speed = Number(process.argv[3] ?? UNIVERSE_SPEED) as GameSpeed;
const seed = Number(process.argv[4] ?? 42);
const DAY = 86_400_000;
const t0 = Date.UTC(2026, 0, 1);
const g = createGame({ seed, nowMs: t0, speed });
const d = (at: number) => `día ${((at - t0) / DAY).toFixed(2)}`;

console.log(`Simulación de campaña · ${days} días · velocidad x${speed} · semilla ${seed}\n`);
console.log("Nidos: " + g.nests.map((n) => `${n.name} (nivel ${n.tier}, ${n.coords.galaxy}:${n.coords.system}:${n.coords.position})`).join(" · "));
// El registro guarda solo los últimos sucesos: se juega a tramos y se copia todo.
const log: typeof g.log = [];
for (let t = t0; t < t0 + days * DAY; ) {
  t = Math.min(t0 + days * DAY, t + DAY / 8);
  const last = log.length ? log[log.length - 1]!.at : -Infinity;
  runCampaignBot(g, "p1", t);
  log.push(...g.log.filter((e) => e.at > last));
}

for (const e of log) {
  if (e.type === "edificio_terminado" && (e.building === "hangar" || e.building === "laboratorio" || e.building === "astillero_pequeno"))
    console.log(`${d(e.at)}  ${BUILDINGS[e.building].name} ${e.level}`);
  if (e.type === "investigacion_terminada") console.log(`${d(e.at)}  investigación ${e.tech} ${e.level}`);
  if (e.type === "produccion_terminada") console.log(`${d(e.at)}  ${e.count} × ${e.unitId}${e.repair ? " reparadas" : ""}`);
  if (e.type === "incursion_detectada") console.log(`${d(e.at)}  ¡incursión de ${e.unknown ? "origen desconocido" : e.nestName}!`);
  if (e.type === "nido_reaparece") console.log(`${d(e.at)}  reaparece ${e.nestName}`);
  if (e.type === "colonia_fundada") console.log(`${d(e.at)}  ★ ${e.kind === "planeta" ? "colonia fundada" : e.kind === "puesto" ? "puesto avanzado fundado" : "luna ocupada"}: ${e.name}`);
  if (e.type === "yacimiento_agotado") console.log(`${d(e.at)}  yacimiento agotado en ${e.planetId}`);
  if (e.type === "batalla" && !e.title.startsWith("Incursión")) console.log(`${d(e.at)}  ${e.title}: ${e.outcome}`);
}
console.log("");
for (const r of g.reports) {
  if (!r.battle) continue;
  const b = r.battle;
  const me = r.playerSide === "atacante" ? b.atacante : b.defensor;
  const them = r.playerSide === "atacante" ? b.defensor : b.atacante;
  console.log(
    `${d(r.at)}  ${r.title}: ${r.outcome.toUpperCase()} en ${b.roundsFought} rondas · ` +
      `naves propias ${me.endShips}/${me.startShips} · enemigas ${them.endShips}/${them.startShips}` +
      (r.loot ? ` · botín ${r.loot.ferrita}/${r.loot.silicio}/${r.loot.helio3}` : "") +
      (r.bounty ? ` · recompensa ${r.bounty} cr` : ""),
  );
}
// Los informes se recortan a los últimos 40; el registro guarda todas las batallas.
const first = log.find((e) => e.type === "batalla" && e.outcome === "victoria" && !e.title.startsWith("Incursión"));
console.log(first ? `\nPrimera victoria contra piratas: ${d(first.at)}` : "\nSin victorias contra piratas todavía.");
const colony = log.find((e) => e.type === "colonia_fundada" && e.kind === "planeta");
const outpost = log.find((e) => e.type === "colonia_fundada" && e.kind === "puesto");
console.log(colony ? `Primera colonia: ${d(colony.at)}` : "Sin colonias todavía.");
console.log(outpost ? `Primer puesto avanzado: ${d(outpost.at)}` : "Sin puestos avanzados todavía.");
for (const q of g.planets.slice(1)) console.log(`  ${q.name} (${q.kind}): casillas ${usedFields(q)}/${q.fields} · ${Object.entries(q.buildings).filter(([, n]) => n > 0).map(([b, n]) => `${b} ${n}`).join(", ") || "sin edificios"}`);
const p = g.planets[0]!;
console.log(`Al final: ${JSON.stringify(p.ships)} · dañadas ${p.damaged.length} · defensas ${JSON.stringify(p.defenses)} · créditos ${Math.round(g.credits)}`);
