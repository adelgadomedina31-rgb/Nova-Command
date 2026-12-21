/**
 * Fase 10: plantillas de misión del asistente y migración v32 → v33.
 */
import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, createGame, deleteMissionTemplate, deserialize, missionTemplatesOf, saveMissionTemplate, serialize, templateShips } from "../src/index";

const T0 = Date.UTC(2026, 0, 1);

describe("plantillas de misión", () => {
  it("se guardan, se reemplazan por nombre y se borran", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    const a = saveMissionTemplate(g, { name: "Limpieza", kind: "ataque", ships: { caza_ligero: 40, fragata_escolta: 5, centinela: 3 }, doctrine: "asalto", autoTankers: true });
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.value.ships).toEqual({ caza_ligero: 40, fragata_escolta: 5 }); // las defensas no viajan
    const b = saveMissionTemplate(g, { name: "limpieza", kind: "ataque", ships: { caza_ligero: 60 } });
    expect(b.ok && b.value.id).toBe(a.value.id);
    expect(missionTemplatesOf(g)).toHaveLength(1);
    expect(saveMissionTemplate(g, { name: "Vacía", kind: "ataque", ships: {} }).ok).toBe(false);
    expect(deleteMissionTemplate(g, a.value.id)).toBe(true);
    expect(missionTemplatesOf(g)).toHaveLength(0);
  });

  it("al cargarla toma lo que hay libre y dice lo que falta", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    const r = saveMissionTemplate(g, { name: "X", kind: "ataque", ships: { caza_ligero: 40, fragata_escolta: 5 } });
    if (!r.ok) throw new Error(r.reason);
    expect(templateShips(r.value, { caza_ligero: 25, fragata_escolta: 9 })).toEqual({ ships: { caza_ligero: 25, fragata_escolta: 5 }, missing: { caza_ligero: 15 } });
  });

  it("guardado v33: viajan en la partida y una v32 se migra con la lista vacía", () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(33);
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    saveMissionTemplate(g, { name: "X", kind: "ataque", ships: { caza_ligero: 4 } });
    expect(missionTemplatesOf(deserialize(serialize(g)))).toHaveLength(1);
    const old = JSON.parse(serialize(g));
    old.schemaVersion = 32;
    delete old.missionTemplates;
    const m = deserialize(JSON.stringify(old));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(m.missionTemplates).toEqual([]);
  });
});
