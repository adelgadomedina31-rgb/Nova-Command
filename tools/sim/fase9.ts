/**
 * Simulador de la Fase 9: cuánto pesa la IA adaptativa y cuánto riesgo tienen
 * las rutas. Uso:
 *   npm run sim:fase9            → 200 batallas por caso
 *   npm run sim:fase9 -- 400     → 400 batallas por caso
 *
 * 1) Una incursión de un nido (nivel 3, 4 y 5, crecido ×2) contra tres flotas
 *    tuyas de igual coste que la incursión: solo cazas, mixta y solo pesadas.
 *    Se compara el nido de siempre con el mismo nido adaptado a esa flota
 *    (mismo valor: lo que va a contramedidas sale de su flota de siempre).
 * 2) Riesgo de emboscada por viaje según la seguridad, los nidos cerca y la escolta.
 */
import {
  PIRATE_TIERS, ROUTE_RISK, SHIP_CLASSES, WORLD, adaptFleet, nestBase, observe, shipsValue, simulateMany, type FleetInput,
} from "../../packages/engine/src/index";

const runs = Number(process.argv[2] ?? 200);
type G = Record<string, number>;
const pil = { level: 2, stars: 0 };
const com = { level: 3, stars: 0 };
const fleet = (name: string, g: G): FleetInput => ({
  name, commander: com, doctrine: "asalto", groups: Object.entries(g).filter(([, n]) => n > 0).map(([classId, count]) => ({ classId, count, pilots: pil })),
});
const scaleTo = (g: G, value: number): G => {
  const k = value / shipsValue(g);
  return Object.fromEntries(Object.entries(g).map(([id, n]) => [id, Math.max(1, Math.round(n * k))]));
};

const PLAYER: Record<string, G> = {
  "solo cazas": { interceptor: 60, caza_ligero: 40, caza_bombardero: 20 },
  mixta: { interceptor: 20, fragata_escolta: 6, destructor: 4, crucero: 2, crucero_batalla: 1 },
  "solo pesadas": { crucero_batalla: 2, acorazado: 2 },
};

console.log(`Fase 9 · IA adaptativa · ${runs} batallas por caso · incursión (la mitad del nido) contra tu flota de igual coste, espacio abierto\n`);
console.log("| Nido | Tu flota | Ganas contra el nido de siempre | Ganas contra el nido adaptado | Naves que te quedan (siempre → adaptado) |");
console.log("|---|---|---|---|---|");
for (const tier of [3, 4, 5]) {
  const base = nestBase(tier, "saqueadores").ships;
  const grown: G = Object.fromEntries(Object.entries(base).map(([id, n]) => [id, Math.ceil(n * 2)]));
  const raid: G = Object.fromEntries(Object.entries(grown).map(([id, n]) => [id, Math.floor(n / 2)]).filter(([, n]) => (n as number) > 0));
  for (const [name, comp] of Object.entries(PLAYER)) {
    const mine = scaleTo(comp, shipsValue(raid));
    const adapted = adaptFleet(raid, observe(undefined, mine, 0), tier);
    const vs = (enemy: G) => simulateMany({
      attacker: { name: "Piratas", fleets: [fleet("Piratas", enemy)] },
      defender: { name: "Tú", fleets: [fleet("Tú", mine)] },
      terrainId: "abierto", noQuarter: true,
    }, runs);
    const a = vs(raid);
    const b = vs(adapted);
    const pct = (x: number) => `${Math.round(x * 100)} %`;
    console.log(`| ${PIRATE_TIERS[tier - 1]!.name} (${tier}) | ${name} | ${pct(a.defenderWins)} | ${pct(b.defenderWins)} | ${pct(a.avgDefenderShipsLeft)} → ${pct(b.avgDefenderShipsLeft)} |`);
  }
}

console.log("\nFase 9 · riesgo de emboscada por viaje (ruta o transporte)\n");
console.log("| Seguridad del tramo | Sin nidos cerca | 1 nido cerca | 3 nidos cerca | Con 2 fragatas de escolta (sin nidos) | Con 6 (sin nidos) |");
console.log("|---|---|---|---|---|---|");
for (const sec of ["alta", "baja", "sin_ley"] as const) {
  const base = WORLD.convoyAmbush[sec];
  const r = (nests: number, escort: number) => {
    const e = escort <= 0 ? 1 : Math.max(ROUTE_RISK.escortFloor, 1 / (1 + escort / ROUTE_RISK.escortHalf));
    return `${(Math.min(ROUTE_RISK.max, base * (1 + ROUTE_RISK.perNest * Math.min(ROUTE_RISK.maxNests, nests)) * e) * 100).toLocaleString("es-ES", { maximumFractionDigits: 1 })} %`;
  };
  console.log(`| ${sec.replace("_", " ")} | ${r(0, 0)} | ${r(1, 0)} | ${r(3, 0)} | ${r(0, 2 * SHIP_CLASSES.fragata_escolta!.sizePoints)} | ${r(0, 6 * SHIP_CLASSES.fragata_escolta!.sizePoints)} |`);
}
