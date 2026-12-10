/**
 * Árbol de requisitos de una nave, defensa, edificio o investigación: todo lo
 * que hay que tener antes, hasta la base, como un grafo por columnas (la
 * primera columna son las cosas sin requisitos; la última, lo que se pide).
 * También dice qué desbloquea directamente.
 */
import { BUILDINGS, type BuildingId } from "../data/buildings";
import { TECHS, type TechId } from "../data/research";
import { PRODUCTION, PRODUCTION_BY_ID } from "../data/production";
import { SHIP_CLASSES } from "../data/ships";

export type TreeKind = "edificio" | "tecnologia" | "unidad";
export type TreeKey = `${TreeKind}:${string}`;

export interface TreeEdge {
  /** Lo que hace falta. */
  from: TreeKey;
  /** Lo que lo pide. */
  to: TreeKey;
  /** Nivel que hace falta de `from`. */
  need: number;
}

export interface TreeNode {
  key: TreeKey;
  kind: TreeKind;
  id: string;
  /** Columna: 0 = base (sin requisitos dentro del árbol); la raíz va en la última. */
  col: number;
  /** Nivel más alto que piden de este nodo dentro del árbol (0 en la raíz). */
  need: number;
}

export interface RequirementTree {
  root: TreeKey;
  nodes: TreeNode[];
  edges: TreeEdge[];
  cols: number;
  /** Lo que pide directamente la raíz (lo que desbloquea), con el nivel. */
  unlocks: { kind: TreeKind; id: string; need: number }[];
}

const key = (kind: TreeKind, id: string): TreeKey => `${kind}:${id}`;

/** Requisitos directos de algo, como pares (lo que hace falta, nivel). */
export function directRequirements(kind: TreeKind, id: string): { kind: TreeKind; id: string; need: number }[] {
  const out: { kind: TreeKind; id: string; need: number }[] = [];
  if (kind === "edificio") {
    const d = BUILDINGS[id as BuildingId];
    if (!d) return out;
    for (const [b, n] of Object.entries(d.requires ?? {})) out.push({ kind: "edificio", id: b, need: n as number });
    for (const [t, n] of Object.entries(d.requiresTech ?? {})) out.push({ kind: "tecnologia", id: t, need: n as number });
  } else if (kind === "tecnologia") {
    const d = TECHS[id as TechId];
    if (!d) return out;
    if (d.lab > 0) out.push({ kind: "edificio", id: "laboratorio", need: d.lab });
    for (const [t, n] of Object.entries(d.requires ?? {})) out.push({ kind: "tecnologia", id: t, need: n as number });
  } else {
    const d = PRODUCTION_BY_ID[id] ?? PRODUCTION_BY_ID[SHIP_CLASSES[id]?.variantOf ?? ""];
    if (!d) return out;
    out.push({ kind: "edificio", id: d.facility, need: d.level });
    for (const [t, n] of Object.entries(d.tech)) out.push({ kind: "tecnologia", id: t, need: n as number });
  }
  return out;
}

/** Qué piden directamente este edificio o tecnología (edificios, tecnologías y unidades base). */
export function directUnlocks(kind: TreeKind, id: string): { kind: TreeKind; id: string; need: number }[] {
  if (kind === "unidad") return [];
  const out: { kind: TreeKind; id: string; need: number }[] = [];
  const hit = (k: TreeKind, x: string) => directRequirements(k, x).find((r) => r.kind === kind && r.id === id);
  for (const b of Object.keys(BUILDINGS)) {
    const r = hit("edificio", b);
    if (r) out.push({ kind: "edificio", id: b, need: r.need });
  }
  for (const t of Object.keys(TECHS)) {
    const r = hit("tecnologia", t);
    if (r) out.push({ kind: "tecnologia", id: t, need: r.need });
  }
  for (const d of PRODUCTION) {
    if (SHIP_CLASSES[d.id]?.variantOf) continue;
    const r = hit("unidad", d.id);
    if (r) out.push({ kind: "unidad", id: d.id, need: r.need });
  }
  return out.sort((a, b) => a.need - b.need);
}

/** Todo lo que hace falta para llegar a algo, ordenado por columnas. */
export function requirementTree(kind: TreeKind, id: string): RequirementTree {
  const root = key(kind, id);
  const edges: TreeEdge[] = [];
  const seen = new Map<TreeKey, { kind: TreeKind; id: string }>([[root, { kind, id }]]);
  const stack: TreeKey[] = [root];
  while (stack.length) {
    const k = stack.pop()!;
    const n = seen.get(k)!;
    for (const r of directRequirements(n.kind, n.id)) {
      const rk = key(r.kind, r.id);
      if (rk === k) continue;
      edges.push({ from: rk, to: k, need: r.need });
      if (!seen.has(rk)) {
        seen.set(rk, { kind: r.kind, id: r.id });
        stack.push(rk);
      }
    }
  }
  // Profundidad = camino más largo hasta la raíz: así cada flecha va hacia la derecha.
  const depth = new Map<TreeKey, number>([[root, 0]]);
  for (let pass = 0; pass < seen.size; pass++) {
    let changed = false;
    for (const e of edges) {
      const d = (depth.get(e.to) ?? 0) + 1;
      if (d > (depth.get(e.from) ?? -1) && d <= seen.size) {
        depth.set(e.from, d);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const maxDepth = Math.max(0, ...depth.values());
  const need = new Map<TreeKey, number>();
  for (const e of edges) need.set(e.from, Math.max(need.get(e.from) ?? 0, e.need));
  const nodes: TreeNode[] = [...seen].map(([k, v]) => ({ key: k, kind: v.kind, id: v.id, col: maxDepth - (depth.get(k) ?? 0), need: need.get(k) ?? 0 }));
  return { root, nodes, edges, cols: maxDepth + 1, unlocks: directUnlocks(kind, id) };
}
