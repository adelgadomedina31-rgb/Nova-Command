import { describe, expect, it } from "vitest";
import { resolveBattle, type BattleReport, type FleetInput } from "@nova/engine";
import { battleSummary } from "../src/report-summary";

const pil = { level: 3, stars: 0 };
const com = { level: 3, stars: 0 };
const fleet = (name: string, g: Record<string, number>, extra: Partial<FleetInput> = {}): FleetInput =>
  ({ name, commander: com, doctrine: "asalto", groups: Object.entries(g).map(([classId, count]) => ({ classId, count, pilots: pil })), ...extra }) as FleetInput;

function report(seed: number): BattleReport {
  const battle = resolveBattle({
    seed, maxRounds: 6, terrainId: "abierto",
    attacker: { name: "Tú", fleets: [
      fleet("1ª Flota", { destructor: 10, fragata_faro: 6, destructor_bruma: 4, fragata_cerrojo: 4 }, { fireOrder: "concentrado" }),
      fleet("2ª Flota", { fragata_escolta: 8 }, { stance: "proteger", protects: 0 }),
    ] },
    defender: { name: "Piratas", fleets: [fleet("Piratas", { destructor: 8, fragata: 10 }, { flagship: "destructor" })] },
  } as never);
  return { id: 1, at: 0, kind: "ataque", title: "x", playerSide: "atacante", battle, outcome: "victoria", read: false, fleetNames: ["1ª Flota", "2ª Flota"] } as BattleReport;
}

describe("informe de batalla: Fase 8", () => {
  it("cuenta la guerra electrónica y lo que aportó cada flota", () => {
    const r = report(3);
    const s = battleSummary(r)!;
    expect(r.battle!.atacante.ewar).toBeDefined();
    expect(r.battle!.defensor.ewar).toBeUndefined();
    // Cada flota del jugador lleva su aporte.
    expect(s.me.fleets).toHaveLength(2);
    expect(s.me.fleets[0]!.dealt).toBeGreaterThan(0);
    // La interferencia sale en el cara a cara cuando hizo fallar disparos.
    if ((r.battle!.atacante.ewar!.jamMisses ?? 0) > 0) expect(s.versus.some((v) => v.label === "Fallos por interferencia")).toBe(true);
    if ((r.battle!.atacante.ewar!.paintedKilled ?? 0) > 0) expect(s.versus.some((v) => v.label === "Marcadas y hundidas")).toBe(true);
  });

  it("perder la insignia enemiga aparece como momento clave", () => {
    let seen = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const r = report(seed);
      const lostAt = r.battle!.defensor.flagshipLostRound;
      if (lostAt == null) continue;
      const s = battleSummary(r)!;
      expect(s.moments.some((m) => /insignia/.test(m.text)) || s.reasons.some((x) => /insignia/.test(x.title))).toBe(true);
      seen++;
    }
    expect(seen).toBeGreaterThan(0);
  });
});
