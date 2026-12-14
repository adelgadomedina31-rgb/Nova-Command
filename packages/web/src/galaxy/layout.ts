/**
 * Disposición del mapa por cúmulos estelares (Galaxia → región → cúmulo → sistema).
 *
 * El motor agrupa cada 10 sistemas en un cúmulo (su «constelación») y da a cada
 * sistema una posición 3D, pero los cúmulos pueden caer unos encima de otros y
 * las estrellas quedar pegadas. Aquí se reparten solo para dibujar: los cúmulos
 * se separan para que sus discos no se toquen y, dentro de cada uno, las
 * estrellas guardan una distancia mínima. Es puro y determinista (mismas
 * entradas, mismo mapa) y no cambia nada del juego: coordenadas, distancias y
 * tiempos de vuelo siguen saliendo del motor.
 */
import { constellationName, type StarSystem } from "@nova/engine";
import type { Vec3 } from "./model";

/** Distancia mínima entre dos estrellas del mismo cúmulo (unidades del mapa). */
export const MIN_STAR_GAP = 11;
/** Hueco mínimo entre los bordes de dos cúmulos. */
export const CLUSTER_MARGIN = 18;

export interface ClusterInfo {
  id: number;
  name: string;
  center: Vec3;
  /** Radio del disco que ocupa el cúmulo en el plano. */
  radius: number;
  systems: number[];
}

export interface RegionLayout {
  pos: Map<number, Vec3>;
  clusters: ClusterInfo[];
  clusterOf: Map<number, number>;
  /** Distancia máxima de una estrella al centro (para encuadrar la cámara). */
  extent: number;
}

const SPREAD: Vec3 = [1.75, 0.7, 1.75];

/** Separa pares de puntos más cercanos que `gap(i, j)` (en el plano o en 3D). Determinista. */
function relax(pts: Vec3[], gap: (i: number, j: number) => number, rounds: number, flat: boolean) {
  for (let r = 0; r < rounds; r++) {
    let moved = false;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i]!, b = pts[j]!;
        let dx = b[0] - a[0], dy = flat ? 0 : b[1] - a[1], dz = b[2] - a[2];
        let d = Math.hypot(dx, dy, dz);
        const need = gap(i, j);
        if (d >= need) continue;
        if (d < 1e-6) {
          // Puntos encima: se separan en una dirección fija según el par.
          const ang = (i * 7 + j * 13) * 0.61;
          dx = Math.cos(ang);
          dz = Math.sin(ang);
          dy = 0;
          d = 1;
        }
        const push = (need - d) / 2 / d;
        a[0] -= dx * push; a[2] -= dz * push;
        b[0] += dx * push; b[2] += dz * push;
        if (!flat) { a[1] -= dy * push; b[1] += dy * push; }
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/** Reparte una región: cúmulos separados y estrellas que no se tapan. */
export function layoutRegion(seed: number, systems: StarSystem[]): RegionLayout {
  const groups = new Map<number, StarSystem[]>();
  for (const s of systems) {
    const g = groups.get(s.constellation);
    if (g) g.push(s);
    else groups.set(s.constellation, [s]);
  }
  const ids = [...groups.keys()].sort((a, b) => a - b);

  // 1) Dentro de cada cúmulo: separación desde su centro, ensanchada y sin estrellas pegadas.
  const local = new Map<number, { centroid: Vec3; offs: Vec3[]; radius: number }>();
  for (const id of ids) {
    const list = groups.get(id)!;
    const centroid: Vec3 = [0, 0, 0];
    for (const s of list) for (let k = 0; k < 3; k++) centroid[k] = centroid[k]! + s.xyz[k]! / list.length;
    const offs = list.map((s) => [0, 1, 2].map((k) => (s.xyz[k]! - centroid[k]!) * SPREAD[k]!) as Vec3);
    relax(offs, () => MIN_STAR_GAP, 300, true);
    let radius = 0;
    for (const o of offs) radius = Math.max(radius, Math.hypot(o[0], o[2]));
    local.set(id, { centroid, offs, radius: radius + 6 });
  }

  // 2) Los cúmulos: desde donde los pone el motor, separados hasta que sus discos no se tocan.
  const centers = ids.map((id) => {
    const c = local.get(id)!.centroid;
    return [c[0] * 1.9, c[1] * 0.6, c[2] * 1.9] as Vec3;
  });
  const radii = ids.map((id) => local.get(id)!.radius);
  relax(centers, (i, j) => radii[i]! + radii[j]! + CLUSTER_MARGIN, 600, true);

  // 3) Todo junto, centrado en el origen.
  const mean: Vec3 = [0, 0, 0];
  for (const c of centers) for (let k = 0; k < 3; k++) mean[k] = mean[k]! + c[k]! / Math.max(1, centers.length);
  const pos = new Map<number, Vec3>();
  const clusterOf = new Map<number, number>();
  const clusters: ClusterInfo[] = [];
  let extent = 0;
  ids.forEach((id, i) => {
    const c: Vec3 = [centers[i]![0] - mean[0], centers[i]![1] - mean[1], centers[i]![2] - mean[2]];
    const list = groups.get(id)!;
    const { offs, radius } = local.get(id)!;
    list.forEach((s, k) => {
      const o = offs[k]!;
      const p: Vec3 = [round(c[0] + o[0]), round(c[1] + o[1]), round(c[2] + o[2])];
      pos.set(s.system, p);
      clusterOf.set(s.system, id);
      extent = Math.max(extent, Math.hypot(p[0], p[2]));
    });
    clusters.push({ id, name: constellationName(seed, list[0]!.galaxy, id), center: c, radius, systems: list.map((s) => s.system) });
  });
  return { pos, clusters, clusterOf, extent };
}

const round = (x: number) => Math.round(x * 100) / 100;

/**
 * Líneas de cada cúmulo: el árbol más corto que une sus estrellas (Prim), para
 * que se lea como un grupo sin cruces largos. Pares de sistemas.
 */
export function clusterLinks(layout: RegionLayout): [number, number][] {
  const out: [number, number][] = [];
  for (const c of layout.clusters) {
    const ids = c.systems;
    if (ids.length < 2) continue;
    const inTree = new Set([ids[0]!]);
    while (inTree.size < ids.length) {
      let best: [number, number] | null = null;
      let bestD = Infinity;
      for (const a of inTree) {
        const pa = layout.pos.get(a)!;
        for (const b of ids) {
          if (inTree.has(b)) continue;
          const pb = layout.pos.get(b)!;
          const d = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
          if (d < bestD) { bestD = d; best = [a, b]; }
        }
      }
      out.push(best!);
      inTree.add(best![1]);
    }
  }
  return out;
}
