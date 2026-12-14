/**
 * Mapa 2D de respaldo de la Galaxia (el de antes de la U2): lienzo con
 * perspectiva hecha a mano. Se usa si el navegador no puede dibujar en 3D.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { WORLD_EVENTS, homePlanet, isExplored, type GameState, type StarSystem } from "@nova/engine";
import { regionMarks } from "./model";

type View = { yaw: number; pitch: number; zoom: number };

export function StarMap2D({ game, systems, selected, onSelect }: { game: GameState; systems: StarSystem[]; selected: number; onSelect: (s: number) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ yaw: 0.6, pitch: 0.55, zoom: 1 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef({ moved: 0, pinch: 0 });
  const projected = useRef<{ s: number; x: number; y: number }[]>([]);
  const [size, setSize] = useState({ w: 600, h: 380 });
  const [, redraw] = useState(0);

  const center = useMemo(() => {
    const c = [0, 0, 0];
    for (const s of systems) for (let i = 0; i < 3; i++) c[i]! += s.xyz[i]! / systems.length;
    return c as [number, number, number];
  }, [systems]);

  const owned = useMemo(() => new Set(game.planets.filter((p) => p.coords.galaxy === systems[0]?.galaxy).map((p) => p.coords.system)), [game.planets, game.planets.length, systems]);
  const homeSys = homePlanet(game).coords;
  // Universo vivo: nidos que conoces, señales, mundos NPC y sucesos de esta región.
  const gal = systems[0]?.galaxy ?? homeSys.galaxy;
  const marks = regionMarks(game, systems);
  const liveEvents = (game.world?.events ?? []).filter((e) => !e.done && e.coords.galaxy === gal);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      setSize({ w, h: Math.round(Math.min(460, Math.max(300, w * 0.62))) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = view.current;
      v.zoom = Math.min(4, Math.max(0.5, v.zoom * (e.deltaY > 0 ? 0.9 : 1.1)));
      redraw((n) => n + 1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Dibujo
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = Math.round(size.w * dpr);
    el.height = Math.round(size.h * dpr);
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    const { yaw, pitch, zoom } = view.current;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const D = 320;
    const f = (Math.min(size.w, size.h * 1.5) / 230) * D * zoom;
    const project = (p: [number, number, number]) => {
      const x0 = p[0] - center[0], y0 = p[1] - center[1], z0 = p[2] - center[2];
      const x1 = x0 * cy - z0 * sy;
      const z1 = x0 * sy + z0 * cy;
      const y2 = y0 * cp - z1 * sp;
      const z2 = y0 * sp + z1 * cp;
      const k = f / (z2 + D);
      return { x: size.w / 2 + x1 * k, y: size.h / 2 - y2 * k, z: z2, k };
    };
    const pts = systems.map((s) => ({ s, ...project(s.xyz) }));

    // Constelaciones: une los sistemas de cada grupo de 10 en orden.
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(78,161,255,0.13)";
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!;
      if (a.s.constellation !== b.s.constellation) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    const order = [...pts].sort((a, b) => b.z - a.z);
    for (const p of order) {
      const explored = isExplored(game, p.s);
      const r = Math.max(1.6, Math.min(6, 2.6 * (p.k / (f / D))));
      const depth = Math.max(0.35, Math.min(1, 1 - p.z / 400));
      ctx.globalAlpha = explored ? depth : depth * 0.55;
      ctx.fillStyle = p.s.star.color;
      ctx.shadowColor = p.s.star.color;
      ctx.shadowBlur = explored ? 10 : 4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      const isHome = p.s.galaxy === homeSys.galaxy && p.s.system === homeSys.system;
      if (owned.has(p.s.system)) {
        ctx.strokeStyle = isHome ? "#4ea1ff" : "#4fd18b";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (p.s.system === selected) {
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (p.s.system === selected || owned.has(p.s.system)) {
        ctx.font = "11px Inter, system-ui, sans-serif";
        ctx.fillStyle = p.s.system === selected ? "#fff" : "#b9c6e0";
        ctx.fillText(`${p.s.name} [${p.s.system}]`, p.x + r + 11, p.y - r - 5);
      }
    }
    // Marcas del universo vivo (sobre cada estrella) y tráfico NPC en ruta.
    const bySys = new Map(pts.map((p) => [p.s.system, p]));
    const pulse = (Date.now() % 2000) / 2000;
    for (const e of liveEvents) {
      if (!e.from || e.departAt == null || e.arriveAt == null || e.departAt > game.now) continue;
      const a = bySys.get(e.from.system);
      const b = bySys.get(e.coords.system);
      if (!a || !b) continue;
      const side = WORLD_EVENTS[e.kind].side;
      const col = side === "enemiga" ? "255,107,107" : side === "amiga" ? "79,209,139" : "255,196,87";
      ctx.strokeStyle = `rgba(${col},0.45)`;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const k = Math.max(0, Math.min(1, (game.now - e.departAt) / Math.max(1, e.arriveAt - e.departAt)));
      ctx.fillStyle = `rgb(${col})`;
      ctx.shadowColor = `rgb(${col})`;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    for (const [sys, m] of marks) {
      const p = bySys.get(sys);
      if (!p) continue;
      let dx = 7;
      const glyph = (color: string, draw: () => void) => {
        ctx.save();
        ctx.translate(p.x + dx, p.y + 7);
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        draw();
        ctx.restore();
        dx += 9;
      };
      if (m.nest) glyph("#ff6b6b", () => { ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(4, 3); ctx.lineTo(-4, 3); ctx.closePath(); ctx.fill(); });
      if (m.signal) glyph("#ff9b6b", () => { ctx.font = "bold 10px Inter, system-ui, sans-serif"; ctx.fillText("?", -3, 4); });
      if (m.world) glyph("#4fd18b", () => { ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(4, 0); ctx.lineTo(0, 4); ctx.lineTo(-4, 0); ctx.closePath(); ctx.fill(); });
      if (m.event) glyph("#ffc457", () => {
        ctx.globalAlpha = 1 - pulse;
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(0, 0, 2 + pulse * 5, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(0, 0, 2.2, 0, Math.PI * 2); ctx.fill();
      });
    }
    projected.current = pts.map((p) => ({ s: p.s.system, x: p.x, y: p.y }));
  });

  const local = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pinchDist = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  return (
    <div className="starmap" ref={wrap}>
      <canvas
        ref={canvas}
        style={{ width: size.w, height: size.h }}
        onPointerDown={(e) => {
          canvas.current?.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, local(e));
          drag.current = { moved: 0, pinch: pinchDist() };
        }}
        onPointerMove={(e) => {
          const prev = pointers.current.get(e.pointerId);
          if (!prev) return;
          const now = local(e);
          pointers.current.set(e.pointerId, now);
          const v = view.current;
          if (pointers.current.size >= 2) {
            const d = pinchDist();
            if (drag.current.pinch > 0) v.zoom = Math.min(4, Math.max(0.5, v.zoom * (d / drag.current.pinch)));
            drag.current.pinch = d;
            drag.current.moved += 10;
          } else {
            const dx = now.x - prev.x, dy = now.y - prev.y;
            drag.current.moved += Math.abs(dx) + Math.abs(dy);
            v.yaw += dx * 0.008;
            v.pitch = Math.max(-1.45, Math.min(1.45, v.pitch + dy * 0.008));
          }
          redraw((n) => n + 1);
        }}
        onPointerUp={(e) => {
          const p = local(e);
          pointers.current.delete(e.pointerId);
          if (drag.current.moved > 6 || pointers.current.size > 0) return;
          let best: { s: number; d: number } | null = null;
          for (const q of projected.current) {
            const d = Math.hypot(q.x - p.x, q.y - p.y);
            if (d < 22 && (!best || d < best.d)) best = { s: q.s, d };
          }
          if (best) onSelect(best.s);
        }}
        onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
      />
      <div className="map-legend small muted">
        <span><i className="lg home" /> Tu planeta natal</span>
        <span><i className="lg own" /> Colonias y puestos</span>
        <span><i className="lg dim" /> Sin explorar</span>
        <span><i className="lg mk nest" /> Nido pirata</span>
        <span><i className="lg mk signal">?</i> Señal</span>
        <span><i className="lg mk world" /> Mundo NPC</span>
        <span><i className="lg mk event" /> Suceso</span>
        <span>Arrastra para girar · rueda o pellizco para acercar</span>
      </div>
      <div className="map-zoom">
        <button className="btn small" aria-label="Acercar" onClick={() => { view.current.zoom = Math.min(4, view.current.zoom * 1.25); redraw((n) => n + 1); }}>＋</button>
        <button className="btn small" aria-label="Alejar" onClick={() => { view.current.zoom = Math.max(0.5, view.current.zoom / 1.25); redraw((n) => n + 1); }}>－</button>
      </div>
    </div>
  );
}
