/**
 * Simulador de economía: juega un planeta con el bot económico sin pantallas
 * y muestra el ritmo de progreso. Uso:
 *   npm run sim:economia             → 60 días a velocidad x1
 *   npm run sim:economia -- 30 5     → 30 días a velocidad x5
 */
import { BUILDINGS, TECHS, createGame, energyBalance, productionRates, runEconomyBot, usedFields, type GameSpeed, type TechId } from "../../packages/engine/src/index";

const days = Number(process.argv[2] ?? 60);
const speed = Number(process.argv[3] ?? 1) as GameSpeed;
const DAY = 86_400_000;
const t0 = Date.UTC(2026, 0, 1);
const g = createGame({ seed: 42, nowMs: t0, speed });

const checkpoints = [0.25, 0.5, 1, 2, 3, 5, 7, 14, 21, 30, 45, 60, 90, 120].filter((d) => d <= days);
if (!checkpoints.includes(days)) checkpoints.push(days);

console.log(`Simulación de economía · ${days} días · velocidad x${speed}\n`);
for (const d of checkpoints) {
  runEconomyBot(g, "p1", t0 + d * DAY);
  const p = g.planets[0]!;
  const r = productionRates(p, { speed, research: g.research });
  const e = energyBalance(p, g.research);
  const lv = (Object.entries(p.buildings) as [keyof typeof BUILDINGS, number][])
    .filter(([, n]) => n > 0)
    .map(([b, n]) => `${BUILDINGS[b].name} ${n}`)
    .join(", ");
  console.log(`Día ${d}`);
  const techs = (Object.entries(g.research) as [TechId, number][])
    .filter(([, n]) => n > 0)
    .map(([t, n]) => `${TECHS[t].name} ${n}`)
    .join(", ");
  console.log(`  ${lv}`);
  console.log(`  Investigación: ${techs || "ninguna"} · casillas ${usedFields(p)}/${p.fields}`);
  console.log(
    `  Producción/h: Fe ${Math.round(r.perHour.ferrita)} · Si ${Math.round(r.perHour.silicio)} · He3 ${Math.round(r.perHour.helio3)}` +
      ` · energía ${Math.round(e.produced)}/${Math.round(e.consumed)} · reservas fósiles ${Math.round(p.fossilReserve)}`,
  );
}
const fossil = g.log.find((e) => e.type === "reservas_fosiles_agotadas");
if (fossil) console.log(`\nReservas fósiles agotadas el día ${((fossil.at - t0) / DAY).toFixed(1)}: hace falta otra fuente de energía (eólica o hidroeléctrica).`);
