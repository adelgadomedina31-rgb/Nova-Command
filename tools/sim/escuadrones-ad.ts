/** Caso de AD (hilo de escuadrones): su flota mixta contra un enjambre de 1.500 cazas. */
import { resolveBattle } from "../../packages/engine/src/index";
const pil = { level: 3, stars: 0 }, com = { level: 5, stars: 0 };
type G = Record<string, number>;
const fleet = (name: string, g: G, extra: any = {}) => ({ name, commander: com, doctrine: "asalto" as const, groups: Object.entries(g).filter(([, n]) => n > 0).map(([classId, count]) => ({ classId, count, pilots: pil })), ...extra });
export const AD: G = { interceptor: 150, fragata_escolta: 20, crucero_pesado: 5, crucero_pesado_pretor: 5, crucero_pesado_templario: 5, destructor: 10, destructor_bruma: 5, destructor_red: 5 };
export const ENJ: G = { caza_ligero: 1500, fragata_escolta: 20, crucero: 3 };
const terrain = process.argv[2] ?? "abierto";
const runs = Number(process.argv[3] ?? 100);
const mode = process.argv[4] ?? "ataca";
const extra = process.argv[5] ? JSON.parse(process.argv[5]) : {};
const nq = process.argv.includes("nq");
const mine = { name: "AD", fleets: [fleet("AD", AD, extra)] };
const them = { name: "Enjambre", fleets: [fleet("Enj", ENJ)] };
const agg: Record<string, Record<string, number>> = { AD: {}, Enj: {} };
const win: Record<string, number> = {};
let rounds = 0;
for (let s = 1; s <= runs; s++) {
  const r = resolveBattle({ attacker: mode === "ataca" ? mine : them, defender: mode === "ataca" ? them : mine, terrainId: terrain, seed: s, noQuarter: nq } as any);
  const me = mode === "ataca" ? "atacante" : "defensor";
  const w = r.winner === "empate" ? "empate" : r.winner === me ? "AD gana" : "AD pierde";
  win[w] = (win[w] ?? 0) + 1;
  rounds += r.roundsFought;
  for (const [k, side] of [["AD", r[me]], ["Enj", r[me === "atacante" ? "defensor" : "atacante"]]] as const)
    for (const [c, l] of Object.entries(side.byClass)) agg[k]![c] = (agg[k]![c] ?? 0) + l.destroyed + l.disabled + l.lostInRetreat;
}
console.log(`${terrain} AD ${mode}${nq ? " sin cuartel" : ""}`, JSON.stringify(win), "rondas", (rounds / runs).toFixed(1));
for (const k of ["AD", "Enj"] as const) {
  const g = k === "AD" ? AD : ENJ;
  console.log(" ", k, Object.entries(g).map(([c, n]) => `${c} ${((agg[k]![c] ?? 0) / runs / n * 100).toFixed(0)}%`).join(" · "));
}
