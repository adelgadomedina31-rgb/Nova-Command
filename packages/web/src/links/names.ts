/**
 * Nombres de tecnologías y edificios dentro de un texto: los encuentra y dice a
 * cuál lleva cada uno. Puro: se prueba en test/enlaces.test.ts.
 *
 * Los nombres que también son palabras corrientes («Escudos», «Plasma»,
 * «Terraformación»…) solo cuentan si llevan nivel («Escudos 3») o van detrás
 * de «Investiga».
 */
import { BUILDINGS, NPC_WORLD_KINDS, TECHS, type BuildingId, type TechId } from "@nova/engine";
import type { GoToKind } from "./goto";

export interface NameLink { kind: GoToKind; id: string; text: string; name: string }
export type TextPart = string | NameLink;

const NEEDS_LEVEL = new Set<string>([
  "escudos", "laseres", "torpedos", "plasma", "ionica", "canones_riel", "balistica", "coheteria", "quimica", "terraformacion", "reprocesado",
  "electronica", "automatizacion", "escudos_reactivos", "escudos_disipadores", "escudos_ionicos", "escudos_planetarios", "bombardeo_orbital",
  "guerra_electronica", "metalurgia",
] satisfies TechId[]);

/** Otras formas de nombrarlos en los textos. `level`: solo si va con nivel. */
const ALIASES: { name: string; kind: GoToKind; id: BuildingId | TechId; level?: boolean }[] = [
  { name: "Alto Mando", kind: "edificio", id: "alto_mando" },
  { name: "Phalanx", kind: "edificio", id: "phalanx_lunar" },
  { name: "Hangar", kind: "edificio", id: "hangar", level: true },
  { name: "Academia", kind: "edificio", id: "academia", level: true },
  { name: "Comercio", kind: "tecnologia", id: "comercio", level: true },
];

/** «Puerto comercial» es también un tipo de mundo vecino. */
const WORLD_NAMES = new Set(Object.values(NPC_WORLD_KINDS).map((k) => k.name));

interface Entry { kind: GoToKind; id: string; name: string; level: boolean }
const ENTRIES = new Map<string, Entry>();
for (const a of ALIASES) ENTRIES.set(a.name, { kind: a.kind, id: a.id, name: (a.kind === "edificio" ? BUILDINGS[a.id as BuildingId] : TECHS[a.id as TechId]).name, level: !!a.level });
for (const t of Object.values(TECHS)) ENTRIES.set(t.name, { kind: "tecnologia", id: t.id, name: t.name, level: NEEDS_LEVEL.has(t.id) });
for (const b of Object.values(BUILDINGS)) ENTRIES.set(b.name, { kind: "edificio", id: b.id, name: b.name, level: WORLD_NAMES.has(b.name) });

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NAMES = [...ENTRIES.keys()].sort((a, b) => b.length - a.length).map(esc).join("|");
// «Sensores y guerra electrónica» es una rama de investigación, no la tecnología Sensores.
const RE = new RegExp(`(?<![\\p{L}\\d])(${NAMES})(?![\\p{L}])(?! y guerra)(\\s\\d+(?![\\d.,:]*\\d))?`, "gu");
const AFTER_VERB = /investiga(?:r|ción)?(?: la| el)? $/i;

const cache = new Map<string, TextPart[] | null>();

/**
 * Parte un texto en trozos y enlaces; null si no nombra nada.
 * `levelNext`: justo después del texto viene un número (el nivel, en otro nodo).
 */
export function linkParts(text: string, levelNext = false): TextPart[] | null {
  if (text.length < 5) return null;
  const key = levelNext ? `${text}\u0000` : text;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const out: TextPart[] = [];
  let from = 0;
  for (const m of text.matchAll(RE)) {
    const e = ENTRIES.get(m[1]!)!;
    const end = m.index + m[0].length;
    if (e.level && !m[2] && !(levelNext && text.slice(end) === " ") && !AFTER_VERB.test(text.slice(0, m.index))) continue;
    if (m.index > from) out.push(text.slice(from, m.index));
    out.push({ kind: e.kind, id: e.id, text: m[0], name: e.name });
    from = end;
  }
  const res = out.length === 0 ? null : from < text.length ? [...out, text.slice(from)] : out;
  if (cache.size > 3000) cache.clear(); // los textos con relojes cambian cada segundo
  cache.set(key, res);
  return res;
}
