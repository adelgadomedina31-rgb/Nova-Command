/**
 * Informes ordenados: por tipo (combates, espionaje, recursos, expansión,
 * sucesos) y por día. Y dónde quedan los escombros de una batalla, para
 * reciclarlos desde el informe o desde el mapa. Puro: se prueba con vitest.
 */
import { nestVisible, type BattleReport, type GameState } from "@nova/engine";

export type ReportCat = "todos" | "combates" | "espionaje" | "recursos" | "expansion" | "sucesos";

export const REPORT_CATS: { id: ReportCat; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "combates", label: "Combates" },
  { id: "espionaje", label: "Espionaje" },
  { id: "recursos", label: "Recursos" },
  { id: "expansion", label: "Expansión" },
  { id: "sucesos", label: "Sucesos" },
];

const CAT_OF: Record<BattleReport["kind"], Exclude<ReportCat, "todos">> = {
  ataque: "combates", defensa: "combates",
  espionaje: "espionaje",
  reciclaje: "recursos", mineria: "recursos", transporte: "recursos", comercio: "recursos",
  exploracion: "expansion", colonizacion: "expansion", terraformacion: "expansion", despliegue: "expansion",
  suceso: "sucesos", escolta: "sucesos",
};

export const reportCat = (r: BattleReport): Exclude<ReportCat, "todos"> => CAT_OF[r.kind] ?? "sucesos";

/** Cuántos informes (y sin leer) hay de cada tipo. */
export function catCounts(reports: readonly BattleReport[]): Record<ReportCat, { total: number; unread: number }> {
  const out = Object.fromEntries(REPORT_CATS.map((c) => [c.id, { total: 0, unread: 0 }])) as Record<ReportCat, { total: number; unread: number }>;
  for (const r of reports) {
    for (const k of ["todos", reportCat(r)] as ReportCat[]) {
      out[k].total++;
      if (!r.read) out[k].unread++;
    }
  }
  return out;
}

const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/** Nombre del día: «Hoy», «Ayer» o la fecha. */
export function dayLabel(ms: number, now: number): string {
  if (dayKey(ms) === dayKey(now)) return "Hoy";
  if (dayKey(ms) === dayKey(now - 86_400_000)) return "Ayer";
  return new Date(ms).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
}

/** Informes de un tipo, del más nuevo al más viejo, agrupados por día. */
export function groupReports(reports: readonly BattleReport[], cat: ReportCat, now: number): { day: string; items: BattleReport[] }[] {
  const list = [...reports].filter((r) => cat === "todos" || reportCat(r) === cat).sort((a, b) => b.at - a.at || b.id - a.id);
  const out: { day: string; items: BattleReport[] }[] = [];
  for (const r of list) {
    const day = dayLabel(r.at, now);
    const last = out[out.length - 1];
    if (last && last.day === day) last.items.push(r);
    else out.push({ day, items: [r] });
  }
  return out;
}

/* ───────────── Escombros ───────────── */

/** Dónde hay escombros: la órbita de un planeta o un nido. */
export type DebrisSite = { site: "planeta"; id: string } | { site: "nido"; id: string };

/** Escombros que quedan ahora en ese sitio (null si ya no hay o no lo ves). */
export function debrisLeft(game: GameState, s: DebrisSite): { ferrita: number; silicio: number } | null {
  const d =
    s.site === "planeta"
      ? game.planets.find((p) => p.id === s.id)?.debris
      : (() => {
          const n = game.nests.find((x) => x.id === s.id);
          return n && nestVisible(game, n) ? n.debris : undefined;
        })();
  if (!d || Math.floor(d.ferrita) + Math.floor(d.silicio) <= 0) return null;
  return { ferrita: Math.floor(d.ferrita), silicio: Math.floor(d.silicio) };
}

/** Dónde dejó escombros la batalla de un informe (defensa: tu planeta; ataque a un nido: el nido). */
export function reportDebrisSite(r: BattleReport): DebrisSite | null {
  if (!r.battle || r.battle.debris.ferrita + r.battle.debris.silicio <= 0) return null;
  if (r.kind === "defensa") {
    const id = r.planetId ?? r.ammoUsed?.planetId;
    return id ? { site: "planeta", id } : null;
  }
  if (r.kind === "ataque" && r.nestId) return { site: "nido", id: r.nestId };
  return null;
}

/** Misión de reciclaje hacia ese sitio. */
export function recyclePlan(s: DebrisSite) {
  return {
    kind: "reciclaje" as const,
    target: s.site === "planeta" ? { type: "orbita" as const, planetId: s.id } : { type: "nido" as const, nestId: s.id },
  };
}
