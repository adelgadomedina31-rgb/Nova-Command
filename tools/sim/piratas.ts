/**
 * Simulador de la frecuencia de los ataques piratas a tus mundos.
 *   npm run sim:piratas        → 3 partidas de 25 días reales
 *   npm run sim:piratas -- 10  → 10 partidas
 * No se juegan las batallas: cada flota se cuenta al salir y vuelve a su nido.
 * Cuenta oleadas (una gran incursión de varios nidos es una sola) desde el día 10.
 */
import { SHIP_CLASSES, UNIVERSE_SPEED, advance, createGame } from "../../packages/engine/src/index";

const games = Number(process.argv[2] ?? 3);
const DAYS = 25;
const FROM = 10;
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 1);
const gaps: number[] = [];
const sizes: number[] = [];
let waves = 0, fleets = 0, multi = 0;
for (let seed = 1; seed <= games; seed++) {
  const g = createGame({ seed, nowMs: T0, speed: UNIVERSE_SPEED, livingWorld: true });
  const seen = new Map<number, { wave: string; at: number }>();
  // Pasos de 10 minutos: menos que cualquier viaje, así ninguna flota llega a combatir.
  for (let k = 1; k <= DAYS * 144; k++) {
    // Una flota defensiva de imperio medio: da la medida de las flotas piratas.
    Object.assign(g.planets[0]!.ships, { interceptor: 40, fragata_escolta: 10, destructor: 10, crucero: 6 });
    advance(g, T0 + k * 600_000);
    const out = g.raids;
    g.raids = [];
    for (const r of out) {
      const nest = g.nests.find((n) => n.id === r.nestId);
      if (nest) for (const [id, n] of Object.entries(r.ships)) nest.ships[id] = (nest.ships[id] ?? 0) + n;
      if (r.civId || seen.has(r.id) || r.launchAt < T0 + FROM * DAY) continue;
      seen.set(r.id, { wave: r.grandId != null ? `g${r.grandId}` : `r${r.id}`, at: r.arriveAt });
      sizes.push(Object.entries(r.ships).reduce((a, [id, n]) => a + (SHIP_CLASSES[id]?.combatant ? n : 0), 0));
    }
  }
  const by = new Map<string, number[]>();
  for (const x of seen.values()) by.set(x.wave, [...(by.get(x.wave) ?? []), x.at]);
  const at = [...by.values()].map((v) => Math.min(...v)).sort((a, b) => a - b);
  for (let i = 1; i < at.length; i++) gaps.push((at[i]! - at[i - 1]!) / 3_600_000);
  waves += by.size;
  fleets += seen.size;
  multi += [...by.values()].filter((v) => v.length > 1).length;
}
const days = games * (DAYS - FROM);
gaps.sort((a, b) => a - b);
const n = (x: number | undefined) => (x ?? 0).toLocaleString("es", { maximumFractionDigits: 2 });
console.log(`${games} partidas, ${days} días reales observados`);
console.log(`Oleadas por día: ${n(waves / days)} · flotas por día: ${n(fleets / days)} · grandes incursiones: ${multi}`);
console.log(`Horas entre oleadas: mínimo ${n(gaps[0])}, mediana ${n(gaps[gaps.length >> 1])}, máximo ${n(gaps[gaps.length - 1])}`);
console.log(`Naves de combate por flota: media ${n(sizes.reduce((a, b) => a + b, 0) / Math.max(1, sizes.length))}`);
