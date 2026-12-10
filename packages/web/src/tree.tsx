/**
 * Árbol de requisitos (botón de flujo en la esquina de cada tarjeta): todo lo
 * que hace falta para llegar a esa nave, edificio o investigación, desde la
 * base, con flechas. Cada nodo dice tu nivel y el que piden; lo que aún no
 * puedes empezar sale apagado con un candado. Al pulsar un nodo se va a su
 * tarjeta para construirlo o investigarlo.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  BUILDINGS, TECHS, directRequirements, requirementTree,
  type BuildingId, type GameState, type Planet, type TechId, type TreeKey, type TreeKind, type TreeNode,
} from "@nova/engine";
import { useGoTo } from "./common";
import { buildingArt, unitArt, unitIcon } from "./res";
import { unitName } from "./army";
import { num } from "./format";

type Subject = { kind: TreeKind; id: string };

const TreeCtx = createContext<(s: Subject) => void>(() => {});
export const useTree = () => useContext(TreeCtx);

export function TreeProvider({ game, planet, children }: { game: GameState; planet: Planet; children: ReactNode }) {
  const [subject, setSubject] = useState<Subject | null>(null);
  return (
    <TreeCtx.Provider value={setSubject}>
      {children}
      {subject && <TreeModal game={game} planet={planet} subject={subject} onSubject={setSubject} onClose={() => setSubject(null)} />}
    </TreeCtx.Provider>
  );
}

/** Botón de la esquina de la tarjeta. */
export function TreeBtn({ kind, id }: Subject) {
  const open = useTree();
  return (
    <button className="tree-btn" onClick={(e) => { e.stopPropagation(); open({ kind, id }); }} aria-label="Árbol de requisitos" title="Árbol de requisitos">
      <svg viewBox="0 0 24 24" aria-hidden>
        <rect x="2.5" y="3.5" width="6" height="5" rx="1.2" /><rect x="2.5" y="15.5" width="6" height="5" rx="1.2" /><rect x="15.5" y="9.5" width="6" height="5" rx="1.2" />
        <path d="M8.5 6h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 0 1.5 1.5h1M8.5 18h3a1.5 1.5 0 0 0 1.5-1.5v-3a1.5 1.5 0 0 1 1.5-1.5" />
      </svg>
    </button>
  );
}

type Status = "ok" | "ready" | "locked";

function nameOf(kind: TreeKind, id: string): string {
  if (kind === "edificio") return BUILDINGS[id as BuildingId]?.name ?? id;
  if (kind === "tecnologia") return TECHS[id as TechId]?.name ?? id;
  const n = unitName(id);
  return n.charAt(0).toUpperCase() + n.slice(1);
}

function levelOf(game: GameState, planet: Planet, kind: TreeKind, id: string): number {
  if (kind === "edificio") return planet.buildings[id as BuildingId] ?? 0;
  if (kind === "tecnologia") return game.research[id as TechId] ?? 0;
  return planet.ships[id] ?? planet.defenses[id] ?? 0;
}

function thumbOf(kind: TreeKind, id: string, planet: Planet): string | undefined {
  if (kind === "edificio") return buildingArt(id, planet.kind);
  if (kind === "unidad") return unitIcon(id) ?? unitArt(id);
  return undefined;
}

const W = 150, H = 60, GX = 40, GY = 14; // horizontal: columnas de izquierda a derecha
const VW = 132, VH = 70, VGX = 12, VGY = 44; // vertical (móvil): filas de arriba abajo

/** Orden dentro de cada columna para cruzar pocas flechas (baricentro, unas pasadas). */
function arrange(nodes: TreeNode[], edges: { from: TreeKey; to: TreeKey }[], cols: number): TreeNode[][] {
  const byCol: TreeNode[][] = Array.from({ length: cols }, () => []);
  for (const n of nodes) byCol[n.col]!.push(n);
  const pos = new Map<TreeKey, number>();
  const index = () => byCol.forEach((c) => c.forEach((n, i) => pos.set(n.key, i - (c.length - 1) / 2)));
  index();
  const avg = (k: TreeKey, dir: "to" | "from") => {
    const xs = edges.filter((e) => (dir === "to" ? e.from === k : e.to === k)).map((e) => pos.get(dir === "to" ? e.to : e.from) ?? 0);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : pos.get(k) ?? 0;
  };
  for (let pass = 0; pass < 4; pass++) {
    for (let c = cols - 2; c >= 0; c--) { byCol[c]!.sort((a, b) => avg(a.key, "to") - avg(b.key, "to")); index(); }
    for (let c = 1; c < cols - 1; c++) { byCol[c]!.sort((a, b) => avg(a.key, "from") - avg(b.key, "from")); index(); }
  }
  return byCol;
}

function TreeModal({ game, planet, subject, onSubject, onClose }: { game: GameState; planet: Planet; subject: Subject; onSubject: (s: Subject) => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const goTo = useGoTo();
  const [vertical, setVertical] = useState(() => window.innerWidth < 700);
  useEffect(() => {
    const r = () => setVertical(window.innerWidth < 700);
    window.addEventListener("resize", r);
    return () => window.removeEventListener("resize", r);
  }, []);
  const tree = useMemo(() => requirementTree(subject.kind, subject.id), [subject.kind, subject.id]);
  // Para dibujar: sin flechas redundantes (si A lleva a B por otro camino, la flecha directa sobra).
  const lines = useMemo(() => {
    const parents = new Map<TreeKey, TreeKey[]>();
    for (const e of tree.edges) parents.set(e.from, [...(parents.get(e.from) ?? []), e.to]);
    const reach = (from: TreeKey, target: TreeKey, skip: TreeKey): boolean => {
      const seen = new Set<TreeKey>();
      const stack = (parents.get(from) ?? []).filter((k) => k !== skip);
      while (stack.length) {
        const k = stack.pop()!;
        if (k === target) return true;
        if (seen.has(k)) continue;
        seen.add(k);
        stack.push(...(parents.get(k) ?? []));
      }
      return false;
    };
    return tree.edges.filter((e) => !reach(e.from, e.to, e.to));
  }, [tree]);
  const cols = useMemo(() => arrange(tree.nodes, lines, tree.cols), [tree, lines]);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Empieza mirando la raíz (a la derecha, o abajo en el móvil).
    el.scrollLeft = vertical ? (el.scrollWidth - el.clientWidth) / 2 : el.scrollWidth;
    el.scrollTop = vertical ? el.scrollHeight : (el.scrollHeight - el.clientHeight) / 2;
  }, [tree, vertical]);

  const have = (n: { kind: TreeKind; id: string }) => levelOf(game, planet, n.kind, n.id);
  const reqsMet = (kind: TreeKind, id: string) => directRequirements(kind, id).every((r) => have(r) >= r.need);
  // Lo que aún hace falta: se baja desde la raíz solo por lo que no tienes (lo que cuelga de algo ya hecho sobra).
  const needed = useMemo(() => {
    const out = new Set<TreeKey>([tree.root]);
    const stack: TreeKey[] = [tree.root];
    const nodeBy = new Map(tree.nodes.map((n) => [n.key, n]));
    while (stack.length) {
      const k = stack.pop()!;
      for (const e of tree.edges) {
        if (e.to !== k || out.has(e.from)) continue;
        const n = nodeBy.get(e.from)!;
        if (levelOf(game, planet, n.kind, n.id) >= e.need) continue;
        out.add(e.from);
        stack.push(e.from);
      }
    }
    return out;
  }, [tree, game, planet, game.now]);
  const status = (n: TreeNode): Status => {
    if (n.key === tree.root) return reqsMet(n.kind, n.id) ? "ok" : "locked";
    if (have(n) >= n.need || !needed.has(n.key)) return "ok";
    return reqsMet(n.kind, n.id) ? "ready" : "locked";
  };

  // Posiciones.
  const tall = Math.max(...cols.map((c) => c.length));
  const xy = new Map<TreeKey, { x: number; y: number }>();
  cols.forEach((c, ci) =>
    c.forEach((n, i) => {
      if (vertical) {
        const off = ((tall - c.length) * (VW + VGX)) / 2;
        xy.set(n.key, { x: off + i * (VW + VGX), y: ci * (VH + VGY) });
      } else {
        const off = ((tall - c.length) * (H + GY)) / 2;
        xy.set(n.key, { x: ci * (W + GX), y: off + i * (H + GY) });
      }
    }),
  );
  const nw = vertical ? VW : W, nh = vertical ? VH : H;
  const width = vertical ? tall * (VW + VGX) - VGX : tree.cols * (W + GX) - GX;
  const height = vertical ? tree.cols * (VH + VGY) - VGY : tall * (H + GY) - GY;
  const byKey = new Map(tree.nodes.map((n) => [n.key, n]));
  const missing = tree.nodes.filter((n) => n.key !== tree.root && needed.has(n.key));
  const open = (kind: TreeKind, id: string) => {
    if (kind === "unidad") return onSubject({ kind, id });
    if (!goTo) return;
    onClose();
    goTo(kind, id);
  };

  return (
    <div className="modal-scrim" onClick={onClose}>
      <section className="modal tree-modal" role="dialog" aria-modal="true" aria-label="Árbol de requisitos" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <div>
            <div className="lbl">Árbol de requisitos</div>
            <h2 className="reph">{nameOf(subject.kind, subject.id)}</h2>
          </div>
          <button className="btn ghost small" onClick={onClose}>Cerrar</button>
        </div>
        <div className="tree-legend small">
          <span><i className="tl ok" /> Ya lo tienes</span>
          <span><i className="tl ready" /> Puedes empezarlo</span>
          <span><i className="tl locked" /> Bloqueado</span>
          <span className="muted">{missing.length ? `Te faltan ${missing.length} ${missing.length === 1 ? "paso" : "pasos"}.` : "Tienes todo lo necesario."} Pulsa un nodo para ir a su tarjeta.</span>
        </div>
        <div className="tree-scroll" ref={scrollRef}>
          <div className="tree-canvas" style={{ width, height }}>
            <svg className="tree-lines" width={width} height={height} aria-hidden>
              {lines.map((e, i) => {
                const a = xy.get(e.from)!, b = xy.get(e.to)!;
                const from = byKey.get(e.from)!;
                const ok = have(from) >= e.need || !needed.has(e.to) || !needed.has(e.from);
                const d = vertical
                  ? `M${a.x + nw / 2},${a.y + nh} C${a.x + nw / 2},${a.y + nh + VGY / 1.4} ${b.x + nw / 2},${b.y - VGY / 1.4} ${b.x + nw / 2},${b.y}`
                  : `M${a.x + nw},${a.y + nh / 2} C${a.x + nw + GX / 1.4},${a.y + nh / 2} ${b.x - GX / 1.4},${b.y + nh / 2} ${b.x},${b.y + nh / 2}`;
                return <path key={i} d={d} className={ok ? "ok" : "no"} />;
              })}
            </svg>
            {tree.nodes.map((n) => {
              const p = xy.get(n.key)!;
              const st = status(n);
              const lv = have(n);
              const isRoot = n.key === tree.root;
              const thumb = thumbOf(n.kind, n.id, planet);
              return (
                <button
                  key={n.key}
                  className={`tree-node ${st} ${isRoot ? "root" : ""} k-${n.kind}`}
                  style={{ left: p.x, top: p.y, width: nw, height: nh }}
                  onClick={() => (isRoot ? onClose() : open(n.kind, n.id))}
                  title={isRoot ? "Lo que buscas" : n.kind === "unidad" ? "Ver su árbol" : "Ir a su tarjeta"}
                >
                  <span className="tn-ico">{thumb ? <img src={thumb} alt="" draggable={false} /> : <span aria-hidden>{n.kind === "tecnologia" ? "⚛" : n.kind === "edificio" ? "▦" : "▲"}</span>}</span>
                  <span className="tn-txt">
                    <span className="tn-name">{nameOf(n.kind, n.id)}</span>
                    <span className="tn-lvl mono">
                      {st === "locked" && <span aria-hidden>🔒 </span>}
                      {isRoot ? (n.kind === "unidad" ? `tienes ${num(lv)}` : `Nv ${lv}`) : lv < n.need && !needed.has(n.key) ? `Nv ${lv} · cubierto` : `Nv ${lv} / ${n.need}`}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        {tree.unlocks.length > 0 && (
          <div className="tree-unlocks">
            <div className="lbl">Desbloquea</div>
            <div className="tree-chips">
              {tree.unlocks.map((u) => {
                const st: Status = have(u) > 0 && u.kind !== "unidad" ? "ok" : reqsMet(u.kind, u.id) ? "ready" : "locked";
                return (
                  <button key={`${u.kind}:${u.id}`} className={`tree-chip ${st}`} onClick={() => onSubject({ kind: u.kind, id: u.id })} title="Ver su árbol">
                    {nameOf(u.kind, u.id)} <span className="muted mono">con nv {u.need}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
