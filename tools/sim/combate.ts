/**
 * Simulador de combate (Monte Carlo). Uso:
 *   npm run sim:combate            → todos los escenarios, 500 batallas cada uno
 *   npm run sim:combate -- 2000    → con otro número de batallas
 *   npm run sim:combate -- 1 veteranos_asteroides   → una batalla con detalle ronda a ronda
 */
import { resolveBattle, simulateMany } from "../../packages/engine/src/index";
import { ESCENARIOS } from "./escenarios";

const runs = Number(process.argv[2] ?? 500);
const only = process.argv[3];
const pct = (x: number) => `${Math.round(x * 100)} %`;

for (const e of ESCENARIOS) {
  if (only && e.id !== only) continue;
  console.log(`\n▶ ${e.titulo}\n  Esperado: ${e.esperado}`);
  if (runs === 1) {
    const r = resolveBattle({ ...e.input, seed: 1 });
    console.log(`  Puntos: atacante ${r.atacante.startPoints} · defensor ${r.defensor.startPoints}`);
    for (const s of r.rounds) {
      console.log(
        `  Ronda ${s.round}: atacante ${s.atacante.ships} naves (${s.atacante.points} pts, moral ${s.atacante.morale}) · ` +
          `defensor ${s.defensor.ships} naves (${s.defensor.points} pts, moral ${s.defensor.morale})`,
      );
    }
    console.log(`  Resultado: ${r.winner} · ${r.reason}`);
    console.log(`  Escombros: ${r.debris.ferrita} Fe · ${r.debris.silicio} Si`);
    console.log("  Atacante:", JSON.stringify(r.atacante.byClass));
    console.log("  Defensor:", JSON.stringify(r.defensor.byClass));
    continue;
  }
  const s = simulateMany(e.input, runs);
  console.log(
    `  Atacante gana ${pct(s.attackerWins)} · defensor gana ${pct(s.defenderWins)} · empate ${pct(s.draws)} · ` +
      `rondas medias ${s.avgRounds.toFixed(1)}`,
  );
  console.log(
    `  Naves que quedan: atacante ${pct(s.avgAttackerShipsLeft)} · defensor ${pct(s.avgDefenderShipsLeft)}`,
  );
}
