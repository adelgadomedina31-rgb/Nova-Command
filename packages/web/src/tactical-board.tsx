/**
 * Fase 8C: pizarra táctica. Dibuja el plan del ataque (modelo en tactical.ts):
 * tus flotas a la izquierda, el objetivo por grupos a la derecha, y entre ellas
 * el fuego, la guerra electrónica, las escoltas y los flanqueos. Tocar una
 * flota abre sus órdenes para cambiarlas ahí mismo.
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { FIRE_ORDERS, FIRE_ORDER_TEXT, FLEET_STANCE_TEXT, SHIP_CLASSES, type FireOrder, type FleetStance } from "@nova/engine";
import { CAT_NAMES, type BattleCat } from "./report-summary";
import { EWAR_TEXT, type Board, type BoardFleet, type BoardLink, type EwarKind, type ZoneKey } from "./tactical";
import { compact as fmtCompact, duration, num } from "./format";

export interface BoardPatch { fireOrder?: FireOrder; stance?: FleetStance; protects?: string }

const CAT_COLORS: Record<BattleCat, string> = {
  cazas: "#7fd3ff", fragatas: "#4ea1ff", destructores: "#5b7cff", cruceros: "#8b6bff", acorazados: "#c06bff",
  titanes: "#ff6bd0", portanaves: "#ffb15a", logistica: "#4fd18b", transporte: "#9fb0c8", orbitales: "#ff8a6a", superficie: "#ffc457",
};
const EW_COLORS: Record<EwarKind, string> = { paint: "#ff6ad5", ecm: "#a98bff", web: "#57e3cf" };
const ORDER_SHORT: Record<FireOrder, string> = { equilibrado: "Equilibrado", concentrado: "Concentrado", cazar_escoltas: "Cazar escoltas", atacar_logistica: "Logística" };

/** Corta un texto a n caracteres con «…». */
const fit = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.max(1, n - 1)).trimEnd()}…` : s);
/** Punto de una curva cúbica en t. */
function bez(p: number[], t: number): [number, number] {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = p as [number, number, number, number, number, number, number, number];
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3];
}

interface Geo {
  W: number; compact: boolean;
  cardX: number; cardW: number; cardH: number; gap: number;
  enemyX: number; enemyW: number; headH: number; zoneH: number; zoneGap: number;
}
const WIDE: Geo = { W: 960, compact: false, cardX: 58, cardW: 300, cardH: 108, gap: 16, enemyX: 580, enemyW: 320, headH: 76, zoneH: 66, zoneGap: 10 };
const NARROW: Geo = { W: 430, compact: true, cardX: 26, cardW: 168, cardH: 112, gap: 12, enemyX: 236, enemyW: 158, headH: 78, zoneH: 62, zoneGap: 8 };

export function TacticalBoard(props: {
  board: Board;
  now: number;
  /** Flotas a las que puede proteger cada flota (id → [id, nombre]). */
  protectOptions: (id: string) => { id: string; name: string }[];
  showStance: boolean;
  onChange: (id: string, patch: BoardPatch) => void;
}) {
  const { board } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setNarrow((e?.contentRect.width ?? 1000) < 620));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const g = narrow ? NARROW : WIDE;
  const selected = board.fleets.find((f) => f.id === sel) ?? null;

  // Geometría vertical: las dos columnas centradas.
  const top = 24;
  const fleetsH = board.fleets.length * g.cardH + Math.max(0, board.fleets.length - 1) * g.gap;
  const enemyH = g.headH + board.enemy.zones.length * (g.zoneH + g.zoneGap) + 6;
  const bodyH = Math.max(fleetsH, enemyH);
  const flanks = board.links.some((l) => l.kind === "flanqueo");
  const H = top + bodyH + (flanks ? 56 : 24);
  const fy0 = top + (bodyH - fleetsH) / 2;
  const ey0 = top + (bodyH - enemyH) / 2;
  const cardY = (i: number) => fy0 + i * (g.cardH + g.gap);
  const zoneY = (i: number) => ey0 + g.headH + i * (g.zoneH + g.zoneGap);
  const zoneIdx = new Map(board.enemy.zones.map((z, i) => [z.key, i]));
  const fleetIdx = new Map(board.fleets.map((f, i) => [f.id, i]));
  /** Punto de llegada a un grupo enemigo (con «todo», al centro del bloque de grupos). */
  const zoneMid = (k: ZoneKey): number => {
    const i = zoneIdx.get(k);
    if (i !== undefined) return zoneY(i) + g.zoneH / 2;
    const n = board.enemy.zones.length;
    return n > 0 ? (zoneY(0) + zoneY(n - 1) + g.zoneH) / 2 : ey0 + enemyH / 2;
  };
  const enemyBottom = ey0 + enemyH;

  // Enlaces de cada flota, repartidos en vertical para que no se pisen.
  const outgoing = (f: BoardFleet) => board.links.filter((l) => l.from === f.id && l.kind !== "proteger");
  const arrivals = new Map<string, number>();
  const arrive = (k: string) => {
    const n = arrivals.get(k) ?? 0;
    arrivals.set(k, n + 1);
    return n;
  };
  const paths: { link: BoardLink; d: string; ctrl: number[] | null; color: string; fleet: BoardFleet; lx: number; ly: number }[] = [];
  board.fleets.forEach((f, i) => {
    const outs = outgoing(f);
    const cy = cardY(i) + g.cardH / 2;
    outs.forEach((l, j) => {
      const x1 = g.cardX + g.cardW;
      const y1 = cy + (j - (outs.length - 1) / 2) * 9;
      const k = arrive(l.to);
      const y2 = zoneMid(l.to as ZoneKey) + ((k % 5) - 2) * 7;
      const color = l.kind === "fuego" || l.kind === "flanqueo" ? f.color : EW_COLORS[l.kind as EwarKind];
      if (l.kind === "flanqueo") {
        const xr = g.enemyX + g.enemyW;
        const yb = enemyBottom + 22 + (k % 3) * 8;
        const d = `M ${x1} ${y1} C ${x1 + 70} ${y1}, ${g.enemyX - 30} ${yb}, ${g.enemyX + g.enemyW / 2} ${yb} S ${xr + 34} ${y2}, ${xr + 4} ${y2}`;
        paths.push({ link: l, d, ctrl: null, color, fleet: f, lx: g.enemyX + g.enemyW / 2, ly: yb });
      } else {
        const x2 = g.enemyX - 4;
        const dx = (x2 - x1) * 0.45;
        const ctrl = [x1, y1, x1 + dx, y1, x2 - dx, y2, x2, y2];
        const [lx, ly] = bez(ctrl, l.kind === "fuego" ? 0.5 : 0.36 + 0.12 * (j % 3));
        paths.push({ link: l, d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`, ctrl, color, fleet: f, lx, ly });
      }
    });
  });
  // Escoltas: arcos por la izquierda de las tarjetas.
  const guards = board.links.filter((l) => l.kind === "proteger").map((l, k) => {
    const a = fleetIdx.get(l.from)!;
    const b = fleetIdx.get(l.to)!;
    const y1 = cardY(a) + g.cardH / 2 + (a < b ? 10 : -10);
    const y2 = cardY(b) + g.cardH / 2 + (a < b ? -10 : 10);
    const bulge = g.cardX - 12 - (k % 3) * 7;
    const x = g.cardX - 2;
    return { link: l, color: board.fleets[a]!.color, d: `M ${x} ${y1} C ${x - bulge} ${y1}, ${x - bulge} ${y2}, ${x} ${y2}`, mx: x - bulge * 0.75, my: (y1 + y2) / 2 };
  });
  // Etiquetas de las líneas sin pisarse: cada una prueba varios puntos de su curva.
  const placed: { x: number; y: number; w: number }[] = [];
  const clash = (b: { x: number; y: number; w: number }) => placed.some((o) => b.x < o.x + o.w + 4 && o.x < b.x + b.w + 4 && b.y < o.y + 22 && o.y < b.y + 22);
  const labels = paths.map((p) => {
    const w = p.link.label.length * 6.6 + 16;
    const spots: [number, number][] = p.ctrl
      ? [0.5, 0.4, 0.6, 0.32, 0.68, 0.45, 0.55, 0.26, 0.74].map((t) => bez(p.ctrl!, t))
      : [0, -60, 60, -110, 110].map((dx) => [p.lx + dx, p.ly] as [number, number]);
    let box = { x: spots[0]![0] - w / 2, y: spots[0]![1] - 9, w };
    for (const [x, y] of spots) {
      const b = { x: x - w / 2, y: y - 9, w };
      if (!clash(b)) { box = b; break; }
    }
    placed.push(box);
    return { p, ...box };
  });
  const colorIds = [...new Set([...board.fleets.map((f) => f.color), ...Object.values(EW_COLORS)])];
  const markerId = (c: string) => `tb-arrow-${colorIds.indexOf(c)}`;
  const dim = (from: string, to?: string) => (sel && from !== sel && to !== sel ? 0.18 : 1);

  const pick = (id: string) => setSel(sel === id ? null : id);
  const onKey = (id: string) => (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(id);
    }
  };

  const nameChars = g.compact ? 15 : 26;
  const age = board.enemy.at !== undefined ? props.now - board.enemy.at : undefined;

  return (
    <div className={`tb ${open ? "" : "closed"}`} ref={wrap}>
      <div className="tb-head">
        <div>
          <div className="lbl">Pizarra táctica</div>
          <div className="small muted">{board.fleets.length > 0 ? "Toca una flota para cambiar sus órdenes." : "Elige naves para ver el plan."}</div>
        </div>
        <button className="btn ghost small" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Ocultar" : "Mostrar"}</button>
      </div>
      {open && (
        <>
          <svg className="tb-svg" viewBox={`0 0 ${g.W} ${H}`} role="img" aria-label="Pizarra táctica: tus flotas, el objetivo y las órdenes entre ellas">
            <defs>
              <pattern id="tb-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#1b2944" strokeWidth="0.6" />
              </pattern>
              <radialGradient id="tb-vignette" cx="50%" cy="45%" r="75%">
                <stop offset="0%" stopColor="#10203d" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#050912" stopOpacity="1" />
              </radialGradient>
              <linearGradient id="tb-enemy" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#2a0f18" />
                <stop offset="100%" stopColor="#160a12" />
              </linearGradient>
              <linearGradient id="tb-card" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#13213d" />
                <stop offset="100%" stopColor="#0b1428" />
              </linearGradient>
              <filter id="tb-glow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="3.2" result="b" />
                <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
              </filter>
              {colorIds.map((c, i) => (
                <marker key={c} id={`tb-arrow-${i}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill={c} />
                </marker>
              ))}
            </defs>
            <rect width={g.W} height={H} rx="14" fill="url(#tb-vignette)" />
            <rect width={g.W} height={H} rx="14" fill="url(#tb-grid)" opacity="0.7" />
            <text x={g.cardX} y={16} className="tb-col">TUS FLOTAS</text>
            <text x={g.enemyX} y={16} className="tb-col">OBJETIVO</text>

            {/* Enemigo */}
            <g>
              <rect x={g.enemyX} y={ey0} width={g.enemyW} height={enemyH} rx="12" fill="url(#tb-enemy)" stroke="#ff5a6e" strokeOpacity="0.55" />
              <text x={g.enemyX + 14} y={ey0 + 24} className="tb-title">{fit(board.enemy.title, g.compact ? 17 : 34)}</text>
              <text x={g.enemyX + 14} y={ey0 + 42} className="tb-sub">
                {board.enemy.known
                  ? fit(`${num(board.enemy.total)} unidades · ${fmtCompact(board.enemy.value * 1000)}${age !== undefined && age > 60_000 && !g.compact ? ` · escaneo de hace ${age < 3_600_000 ? `${Math.round(age / 60_000)} min` : duration(age)}` : ""}`, g.compact ? 26 : 46)
                  : "Sin datos del enemigo"}
              </text>
              {board.enemy.ewar.length > 0 && (
                <g transform={`translate(${g.enemyX + 14} ${ey0 + 52})`}>
                  {board.enemy.ewar.map((e, i) => (
                    <g key={e.kind} transform={`translate(${i * (g.compact ? 58 : 96)} 0)`}>
                      <rect width={g.compact ? 54 : 90} height="16" rx="8" fill={EW_COLORS[e.kind]} fillOpacity="0.16" stroke={EW_COLORS[e.kind]} strokeOpacity="0.6" />
                      <text x={g.compact ? 27 : 45} y="11.5" textAnchor="middle" className="tb-pill" fill={EW_COLORS[e.kind]}>{g.compact ? EWAR_TEXT[e.kind].verb : EWAR_TEXT[e.kind].name}</text>
                    </g>
                  ))}
                </g>
              )}
              {board.enemy.zones.map((z, i) => {
                const y = zoneY(i);
                const hit = board.fleets.filter((f) => f.target === z.key);
                return (
                  <g key={z.key} className="tb-zone">
                    <rect x={g.enemyX + 10} y={y} width={g.enemyW - 20} height={g.zoneH} rx="9" fill="#1d0c16" stroke={hit.length > 0 ? "#ff8796" : "#4a2232"} strokeOpacity={hit.length > 0 ? 0.9 : 1} />
                    <rect x={g.enemyX + 10} y={y} width="4" height={g.zoneH} rx="2" fill="#ff5a6e" />
                    <text x={g.enemyX + 24} y={y + 20} className="tb-zname">{fit(z.key === "escoltas" && g.compact ? "Escoltas" : z.name, g.compact ? 15 : 30)}</text>
                    {z.ships > 0 && <text x={g.enemyX + g.enemyW - 20} y={y + 20} textAnchor="end" className="tb-znum">{num(z.ships)}</text>}
                    <text x={g.enemyX + 24} y={y + 38} className="tb-sub">{fit(z.detail, g.compact ? 20 : 44)}</text>
                    <rect x={g.enemyX + 24} y={y + g.zoneH - 15} width={g.enemyW - 48} height="5" rx="2.5" fill="#3a1826" />
                    <rect x={g.enemyX + 24} y={y + g.zoneH - 15} width={Math.max(3, (g.enemyW - 48) * z.share)} height="5" rx="2.5" fill="#ff6b7d" />
                  </g>
                );
              })}
            </g>

            {/* Escoltas entre flotas */}
            {guards.map((p) => (
              <g key={`${p.link.from}-${p.link.to}`} opacity={dim(p.link.from, p.link.to)}>
                <path d={p.d} fill="none" stroke={p.color} strokeWidth="2.2" strokeDasharray="6 5" markerEnd={`url(#${markerId(p.color)})`} />
                <g transform={`translate(${p.mx - 9} ${p.my - 10})`}>
                  <path d="M9 0 L18 3.5 V10 C18 15 14 18.5 9 20 C4 18.5 0 15 0 10 V3.5 Z" fill="#0b1428" stroke={p.color} strokeWidth="1.6" />
                  <title>{p.link.label}</title>
                </g>
              </g>
            ))}

            {/* Fuego, flanqueos y guerra electrónica */}
            {paths.map((p, i) => {
              const ew = p.link.kind !== "fuego" && p.link.kind !== "flanqueo";
              const width = ew ? 1.8 : 2.6;
              return (
                <g key={i} opacity={dim(p.fleet.id)}>
                  <path d={p.d} fill="none" stroke={p.color} strokeOpacity={ew ? 0.35 : 0.28} strokeWidth={ew ? 5 : 6} filter="url(#tb-glow)" />
                  <path d={p.d} fill="none" stroke={p.color} strokeWidth={width} markerEnd={`url(#${markerId(p.color)})`}
                    className={ew ? `tb-ew tb-ew-${p.link.kind}` : p.link.kind === "flanqueo" ? "tb-flow tb-flank" : "tb-flow"} />
                </g>
              );
            })}
            {/* Etiquetas encima de las líneas */}
            {!g.compact && labels.map(({ p, x, y, w }, i) => {
              const ew = p.link.kind !== "fuego" && p.link.kind !== "flanqueo";
              const text = p.link.label;
              return (
                <g key={`l${i}`} transform={`translate(${x} ${y})`} opacity={dim(p.fleet.id)} className="tb-label">
                  <rect width={w} height="18" rx="9" fill="#08101f" stroke={p.color} strokeOpacity={ew ? 0.8 : 0.6} />
                  <text x={w / 2} y="12.5" textAnchor="middle" className="tb-pill" fill={ew ? p.color : "#e3e9f5"}>{text}</text>
                </g>
              );
            })}

            {/* Tus flotas */}
            {board.fleets.map((f, i) => {
              const y = cardY(i);
              const on = sel === f.id;
              const total = f.cats.reduce((a, c) => a + c.value, 0) || 1;
              let bx = 0;
              const barW = g.cardW - 28;
              const comp = f.cats.slice().sort((a, b) => b.value - a.value).slice(0, 2).map((c) => `${num(c.n)} ${c.n === 1 ? CAT_NAMES[c.cat].one : CAT_NAMES[c.cat].many.toLowerCase()}`).join(" · ");
              const ewN = f.ewar.reduce((a, e) => a + e.ships.reduce((b, s) => b + s.n, 0), 0);
              const stance = f.stance === "proteger"
                ? `Protege a ${board.fleets.find((x) => x.id === f.protects)?.name ?? "otra flota"}`
                : FLEET_STANCE_TEXT[f.stance].name;
              const chips: { text: string; color: string }[] = [{ text: ORDER_SHORT[f.fireOrder], color: f.color }];
              if (props.showStance && !g.compact) chips.push({ text: fit(stance, 24), color: "#9fb0c8" });
              if (ewN > 0 && !g.compact) chips.push({ text: `GE ×${ewN}`, color: EW_COLORS[f.ewar[0]!.kind] });
              let cx = 0;
              return (
                <g key={f.id} className={`tb-card ${on ? "on" : ""} ${f.editable ? "" : "fixed"}`} role="button" tabIndex={0}
                  aria-label={`${f.name}: ${FIRE_ORDER_TEXT[f.fireOrder].name}, ${stance}. Cambiar órdenes`} aria-pressed={on}
                  onClick={() => pick(f.id)} onKeyDown={onKey(f.id)} opacity={sel && !on ? 0.75 : 1}>
                  {on && <rect x={g.cardX - 4} y={y - 4} width={g.cardW + 8} height={g.cardH + 8} rx="15" fill="none" stroke={f.color} strokeOpacity="0.45" strokeWidth="6" filter="url(#tb-glow)" />}
                  <rect x={g.cardX} y={y} width={g.cardW} height={g.cardH} rx="12" fill="url(#tb-card)" stroke={f.color} strokeOpacity={on ? 1 : 0.55} strokeWidth={on ? 2 : 1.2} />
                  <rect x={g.cardX} y={y + 12} width="4" height={g.cardH - 24} rx="2" fill={f.color} />
                  <text x={g.cardX + 16} y={y + 23} className="tb-title">{f.flagship ? "★ " : ""}{fit(f.name, nameChars)}</text>
                  <text x={g.cardX + g.cardW - 14} y={y + 23} textAnchor="end" className="tb-znum">{num(f.total)}</text>
                  <text x={g.cardX + 16} y={y + 41} className="tb-sub">{fit(f.origin ? `${f.origin} · ${comp}` : comp, g.compact ? 24 : 46)}</text>
                  <g transform={`translate(${g.cardX + 14} ${y + 50})`}>
                    <rect width={barW} height="7" rx="3.5" fill="#1a2742" />
                    {f.cats.map((c) => {
                      const w = (barW * c.value) / total;
                      const r = <rect key={c.cat} x={bx} width={Math.max(0, w - 1)} height="7" fill={CAT_COLORS[c.cat]}><title>{`${CAT_NAMES[c.cat].many}: ${num(c.n)}`}</title></rect>;
                      bx += w;
                      return r;
                    })}
                  </g>
                  {g.compact && (
                    <text x={g.cardX + 16} y={y + g.cardH - 12} className="tb-sub small-ew">
                      {fit([props.showStance ? stance : "", ...board.links.filter((l) => l.from === f.id && (l.kind === "paint" || l.kind === "ecm" || l.kind === "web")).map((l) => l.label)].filter(Boolean).join(" · "), 27)}
                    </text>
                  )}
                  <g transform={`translate(${g.cardX + 14} ${y + g.cardH - (g.compact ? 48 : 32)})`}>
                    {chips.map((c) => {
                      const w = c.text.length * 6.4 + 18;
                      const el = (
                        <g key={c.text} transform={`translate(${cx} 0)`}>
                          <rect width={w} height="20" rx="10" fill={c.color} fillOpacity="0.14" stroke={c.color} strokeOpacity="0.55" />
                          <text x={w / 2} y="13.8" textAnchor="middle" className="tb-pill" fill={c.color === "#9fb0c8" ? "#c9d4e8" : c.color}>{c.text}</text>
                        </g>
                      );
                      cx += w + 6;
                      return el;
                    })}
                  </g>
                  {!f.editable && <text x={g.cardX + g.cardW - 14} y={y + 41} textAnchor="end" className="tb-sub">en camino</text>}
                </g>
              );
            })}
            {board.fleets.length === 0 && (
              <text x={g.cardX} y={top + bodyH / 2} className="tb-sub">Ninguna flota con naves todavía.</text>
            )}
          </svg>

          <div className="tb-legend small">
            <span><i className="tb-key fire" /> Fuego</span>
            <span><i className="tb-key flank" /> Flanqueo</span>
            <span><i className="tb-key guard" /> Protege</span>
            {(["paint", "ecm", "web"] as EwarKind[]).map((k) => (
              <span key={k}><i className="tb-key ew" style={{ background: EW_COLORS[k] }} /> {EWAR_TEXT[k].verb}</span>
            ))}
          </div>

          {selected && (
            <div className="tb-editor" style={{ ["--fc" as string]: selected.color }}>
              <div className="tb-ed-head">
                <span className="tb-dot" />
                <b>{selected.name}</b>
                {selected.origin && <span className="small muted">desde {selected.origin}</span>}
                <button className="btn ghost small" onClick={() => setSel(null)} aria-label="Cerrar órdenes">×</button>
              </div>
              {!selected.editable ? (
                <div className="small muted">Ya va en camino: sus órdenes no se pueden cambiar. Ajusta las de tus refuerzos.</div>
              ) : (
                <>
                  <div className="lbl">Orden de fuego</div>
                  <div className="tb-opts">
                    {FIRE_ORDERS.map((o) => (
                      <button key={o} className={selected.fireOrder === o ? "on" : ""} onClick={() => props.onChange(selected.id, { fireOrder: o })}>
                        <b>{FIRE_ORDER_TEXT[o].name}</b>
                        <span>{FIRE_ORDER_TEXT[o].text}</span>
                      </button>
                    ))}
                  </div>
                  {props.showStance && (
                    <>
                      <div className="lbl">Papel entre flotas</div>
                      <div className="tb-opts stance">
                        {(["asaltar", "flanquear"] as FleetStance[]).map((s) => (
                          <button key={s} className={selected.stance === s ? "on" : ""} onClick={() => props.onChange(selected.id, { stance: s, protects: undefined })}>
                            <b>{FLEET_STANCE_TEXT[s].name}</b>
                            <span>{FLEET_STANCE_TEXT[s].text}</span>
                          </button>
                        ))}
                        {props.protectOptions(selected.id).map((o) => (
                          <button key={o.id} className={selected.stance === "proteger" && selected.protects === o.id ? "on" : ""} onClick={() => props.onChange(selected.id, { stance: "proteger", protects: o.id })}>
                            <b>Proteger a {o.name}</b>
                            <span>{FLEET_STANCE_TEXT.proteger.text}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {selected.ewar.length > 0 && (
                    <div className="small muted">
                      Su guerra electrónica ({selected.ewar.map((e) => e.ships.map((s) => `${SHIP_CLASSES[s.id]?.name ?? s.id} ×${num(s.n)}`).join(", ")).join(", ")}) apunta al mismo grupo que su orden de fuego.
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {board.notes.length > 0 && (
            <ul className="tb-notes">
              {board.notes.map((n, i) => (
                <li key={i} className={`tb-note ${n.level}`} onClick={n.fleet ? () => setSel(n.fleet!) : undefined} style={n.fleet ? { cursor: "pointer" } : undefined}>
                  <span className="tb-ico" aria-hidden>{n.level === "peligro" ? "!" : n.level === "aviso" ? "•" : "✓"}</span>
                  <span>{n.text}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
