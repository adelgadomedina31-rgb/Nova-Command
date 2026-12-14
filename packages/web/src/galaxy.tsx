/**
 * Pestaña Galaxia (fase 3): mapa 3D de una región (100 sistemas), navegación
 * por galaxias y regiones, y el panel de un sistema con sus planetas, lunas y
 * asteroides y las acciones Explorar, Colonizar, Puesto avanzado y Terraformar.
 * El mapa es un lienzo 2D con proyección en perspectiva: arrastrar gira,
 * la rueda o el pellizco acercan y un toque elige un sistema.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  GALAXIES, MOON_TYPES, PLANET_TYPES, SETTLEMENT_NAMES, SYSTEMS_PER_GALAXY, colonyCheck, colonyCount, colonyLimit, constellationName,
  distance, habitability, isExplored, outpostCheck, outpostCount, ownerOf, region, regionOf, regionSystems, terraformCheck, moonSize, MOON_SIZE_NAMES,
  type Body, type GameState, type MissionKind, type MoonType, type Planet, type PlanetType, type Security, type StarSystem,
  NPC_WORLD_KINDS, WORLD_EVENTS, eventRoles, eventTarget, nestSignal, nestVisible, PIRATE_TIERS,
  DIPLO_STATUS, diploStatus,
  homePlanet,
} from "@nova/engine";
import { EV_ICON } from "./universe";
import { MissionComposer, type Plan } from "./military";
import type { Act } from "./common";
import { num } from "./format";
import { ResIcon } from "./res";
import { ClusterList } from "./asteroids-ui";

const REGIONS_PER_GALAXY = regionOf(SYSTEMS_PER_GALAXY);
export const SECURITY_TEXT: Record<Security, string> = { alta: "seguridad alta", baja: "seguridad baja", sin_ley: "sin ley" };
const RES_SHORT = { ferrita: "Fe", silicio: "Si", helio3: "He3" } as const;

export function bodyTypeName(type: string): string {
  if (type === "asteroide") return "Asteroide grande";
  if (type in PLANET_TYPES) return PLANET_TYPES[type as PlanetType].name;
  if (type in MOON_TYPES) return MOON_TYPES[type as MoonType].name;
  return type;
}

export function bonusParts(bonus: Partial<Record<keyof typeof RES_SHORT, number>>): [keyof typeof RES_SHORT, number][] {
  return (Object.keys(RES_SHORT) as (keyof typeof RES_SHORT)[])
    .filter((r) => (bonus[r] ?? 0) > 0)
    .map((r) => [r, Math.round((bonus[r] ?? 0) * 100)]);
}

export function GalaxyView({ game, planet, act, focus }: { game: GameState; planet: Planet; act: Act; focus?: { galaxy: number; system: number } | null }) {
  const home = homePlanet(game).coords;
  const start = focus ?? planet.coords;
  const [gal, setGal] = useState(start.galaxy);
  const [reg, setReg] = useState(regionOf(start.system));
  const [sel, setSel] = useState(start.system);
  const [plan, setPlan] = useState<Plan | null>(null);
  const info = region(game.seed, gal, reg, home);
  const systems = useMemo(() => regionSystems(game.seed, gal, reg, home), [game.seed, gal, reg, home]);
  const selected = systems.find((s) => s.system === sel) ?? null;

  const go = (g: number, r: number) => {
    setGal(g);
    setReg(r);
    setSel(-1);
    setPlan(null);
  };
  const step = (d: number) => {
    let g = gal;
    let r = reg + d;
    if (r < 1) { g = gal === 1 ? GALAXIES : gal - 1; r = REGIONS_PER_GALAXY; }
    if (r > REGIONS_PER_GALAXY) { g = gal === GALAXIES ? 1 : gal + 1; r = 1; }
    go(g, r);
  };

  return (
    <>
      <section className="panel galaxy-head">
        <div className="row nomt">
          <button className="btn small" onClick={() => step(-1)} aria-label="Región anterior">◀</button>
          <div className="region-name">
            <div className="lbl">Galaxia {gal} · región {reg} de {REGIONS_PER_GALAXY}</div>
            <div className="card-title">
              {info.name} <span className={`chip sec-${info.security}`}>{SECURITY_TEXT[info.security]}</span>
            </div>
          </div>
          <button className="btn small" onClick={() => step(1)} aria-label="Región siguiente">▶</button>
          <select className="sel" value={gal} onChange={(e) => go(Number(e.target.value), 1)} aria-label="Galaxia">
            {Array.from({ length: GALAXIES }, (_, i) => (
              <option key={i} value={i + 1}>Galaxia {i + 1}</option>
            ))}
          </select>
          {(gal !== home.galaxy || reg !== regionOf(home.system)) && (
            <button className="btn ghost small" onClick={() => { go(home.galaxy, regionOf(home.system)); setSel(home.system); }}>Ir a casa</button>
          )}
        </div>
        <div className="small muted">
          Sistemas {info.firstSystem}–{info.lastSystem} · colonias {colonyCount(game)}/{colonyLimit(game)} · puestos avanzados {outpostCount(game)} ·
          {" "}{game.explored.length} {game.explored.length === 1 ? "sistema explorado" : "sistemas explorados"}
        </div>
      </section>

      <StarMap game={game} systems={systems} selected={sel} onSelect={(s) => { setSel(s); setPlan(null); }} />

      {plan && <MissionComposer key={JSON.stringify(plan)} game={game} planet={planet} plan={plan} act={act} onClose={() => setPlan(null)} />}

      {selected ? (
        <SystemPanel game={game} planet={planet} sys={selected} onPlan={setPlan} />
      ) : (
        <section className="panel small muted">Toca una estrella del mapa para ver su sistema.</section>
      )}
    </>
  );
}

/* ───────────── Mapa 3D ───────────── */

type View = { yaw: number; pitch: number; zoom: number };

function StarMap({ game, systems, selected, onSelect }: { game: GameState; systems: StarSystem[]; selected: number; onSelect: (s: number) => void }) {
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
  const inRegion = new Set(systems.map((s) => s.system));
  const marks = new Map<number, { nest?: boolean; signal?: boolean; world?: boolean; event?: boolean }>();
  const markAt = (sys: number) => (marks.get(sys) ?? marks.set(sys, {}).get(sys))!;
  for (const n of game.nests) {
    if (n.coords.galaxy !== gal || !inRegion.has(n.coords.system) || n.destroyedAt !== null || n.gone) continue;
    if (nestVisible(game, n)) markAt(n.coords.system).nest = true;
    else if (nestSignal(game, n)) markAt(n.coords.system).signal = true;
  }
  for (const w of game.world?.worlds ?? []) if (w.coords.galaxy === gal && inRegion.has(w.coords.system)) markAt(w.coords.system).world = true;
  const liveEvents = (game.world?.events ?? []).filter((e) => !e.done && e.coords.galaxy === gal);
  for (const e of liveEvents) if (inRegion.has(e.coords.system) && e.kind !== "senales") markAt(e.coords.system).event = true;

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

/* ───────────── Panel del sistema ───────────── */

function SystemPanel({ game, planet, sys, onPlan }: { game: GameState; planet: Planet; sys: StarSystem; onPlan: (p: Plan) => void }) {
  const explored = isExplored(game, sys);
  const c = { galaxy: sys.galaxy, system: sys.system, position: 1 };
  const dist = distance(planet.coords, c);
  const probing = game.missions.some((m) => m.kind === "exploracion" && m.target.type === "sistema" && m.target.coords.galaxy === sys.galaxy && m.target.coords.system === sys.system);
  const planets = sys.bodies.filter((b) => b.kind !== "luna").sort((a, b) => a.position - b.position);
  return (
    <section className="panel">
      <div className="card-head">
        <div>
          <div className="lbl">Sistema [{sys.galaxy}:{sys.system}] · constelación {constellationName(game.seed, sys.galaxy, sys.constellation)}</div>
          <h2 className="reph">
            <span className="star-dot" style={{ background: sys.star.color, boxShadow: `0 0 10px ${sys.star.color}` }} /> {sys.name}
          </h2>
        </div>
        <span className="chip">{sys.star.name}</span>
      </div>
      <div className="small muted">Distancia desde {planet.name}: {num(dist)}</div>
      <SystemLife game={game} sys={sys} onPlan={onPlan} />
      <ClusterList game={game} sys={sys} explored={explored} onPlan={onPlan} />
      {!explored ? (
        <>
          <div className="small">
            Sin explorar. Envía una sonda para ver sus planetas, lunas y asteroides; después podrás colonizarlo.
          </div>
          {probing ? (
            <div className="small effect">Una sonda va de camino.</div>
          ) : (
            <button className="btn pri" onClick={() => onPlan({ kind: "exploracion", target: { type: "sistema", coords: c } })}>Explorar con una sonda</button>
          )}
        </>
      ) : (
        <div className="bodies">
          {planets.map((b) => (
            <BodyRow key={b.id} game={game} sys={sys} body={b} moons={sys.bodies.filter((m) => m.parent === b.id)} onPlan={onPlan} />
          ))}
        </div>
      )}
    </section>
  );
}

/** Lo que hay en un sistema además de sus cuerpos: nidos, mundos NPC y sucesos. */
function SystemLife({ game, sys, onPlan }: { game: GameState; sys: StarSystem; onPlan: (p: Plan) => void }) {
  const here = (c: { galaxy: number; system: number }) => c.galaxy === sys.galaxy && c.system === sys.system;
  const nests = game.nests.filter((n) => here(n.coords) && !n.gone && n.destroyedAt === null);
  const worlds = (game.world?.worlds ?? []).filter((w) => here(w.coords));
  const events = (game.world?.events ?? []).filter((e) => !e.done && (here(e.coords) || (e.way && here(e.way)) || (e.from && here(e.from))));
  if (nests.length + worlds.length + events.length === 0) return null;
  return (
    <div className="uv-life">
      {nests.map((n) =>
        nestVisible(game, n) ? (
          <div key={n.id} className="uv-life-row bad">
            <span className="uv-life-ico">{EV_ICON.botin_pirata}</span>
            <span><b>{n.name}</b> <span className="small muted">{PIRATE_TIERS[n.tier - 1]!.name} · posición {n.coords.position}</span></span>
            <span className="row nomt">
              <button className="btn small" onClick={() => onPlan({ kind: "espionaje", target: { type: "nido", nestId: n.id } })}>Espiar</button>
              <button className="btn small pri" onClick={() => onPlan({ kind: "ataque", target: { type: "nido", nestId: n.id } })}>Atacar</button>
            </span>
          </div>
        ) : nestSignal(game, n) ? (
          <div key={n.id} className="uv-life-row warn">
            <span className="uv-life-ico">{EV_ICON.senales}</span>
            <span><b>Señal pirata sin confirmar</b> <span className="small muted">explora el sistema para saber qué es</span></span>
            <span />
          </div>
        ) : null,
      )}
      {worlds.map((w) => (
        <div key={w.id} className="uv-life-row good">
          <span className="uv-life-ico"><span className={`uv-globe k-${w.kind}`} /></span>
          <span><b>{w.name}</b> <span className="small muted">{NPC_WORLD_KINDS[w.kind].name} de {w.group} · nivel {w.level} · posición {w.coords.position}</span></span>
          <span className="row nomt">
            {(() => {
              const c = (game.world?.diplomacy?.civs ?? []).find((x) => x.name === w.group);
              const st = c ? DIPLO_STATUS[diploStatus(c)] : null;
              return st ? <span className={`chip dp-st t-${st.tone}`}>{st.name}</span> : null;
            })()}
            <button className="btn small" onClick={() => onPlan({ kind: "espionaje", target: { type: "mundo", worldId: w.id } })}>Espiar</button>
            <button className="btn small danger" onClick={() => onPlan({ kind: "ataque", target: { type: "mundo", worldId: w.id } })}>Atacar</button>
          </span>
        </div>
      ))}
      {events.map((e) => (
        <div key={e.id} className="uv-life-row gold">
          <span className="uv-life-ico">{EV_ICON[e.kind]}</span>
          <span><b>{e.title}</b> <span className="small muted">{WORLD_EVENTS[e.kind].name}</span></span>
          <span className="row nomt">
            {eventRoles(e).filter((r) => r.at.system === sys.system).map((r) => (
              <button key={r.role} className="btn small" disabled={game.now > r.by} onClick={() => onPlan({ kind: r.kind, target: eventTarget(e, r.role) })}>{r.label}</button>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

function BodyRow(props: { game: GameState; sys: StarSystem; body: Body; moons: Body[]; onPlan: (p: Plan) => void }) {
  const { game, sys, body, moons, onPlan } = props;
  return (
    <div className="body-group">
      <BodyLine game={game} sys={sys} body={body} onPlan={onPlan} />
      {moons.map((m) => (
        <BodyLine key={m.id} game={game} sys={sys} body={m} onPlan={onPlan} moon />
      ))}
    </div>
  );
}

function BodyLine({ game, sys, body, onPlan, moon }: { game: GameState; sys: StarSystem; body: Body; onPlan: (p: Plan) => void; moon?: boolean }) {
  const coords = { galaxy: sys.galaxy, system: sys.system, position: body.position };
  const owner = ownerOf(game, coords, body.id);
  const hab = body.kind === "planeta" ? habitability(game, coords, body) : null;
  const terraformed = hab !== null && hab !== body.habitability;
  const plan = (kind: MissionKind) => onPlan({ kind, target: { type: "cuerpo", coords, body: body.id } });
  const actions: { kind: MissionKind; label: string; pri?: boolean }[] = [];
  let why = "";
  if (!owner) {
    if (body.kind === "planeta") {
      const col = colonyCheck(game, coords, body.id);
      if (col.ok) actions.push({ kind: "colonizacion", label: "Colonizar", pri: true });
      else why = col.reason;
      if (outpostCheck(game, coords, body.id).ok) actions.push({ kind: "puesto", label: "Puesto avanzado" });
      if (terraformCheck(game, coords, body.id).ok) actions.push({ kind: "terraformacion", label: "Terraformar" });
    } else {
      const o = outpostCheck(game, coords, body.id);
      if (o.ok) actions.push({ kind: "puesto", label: o.kind === "luna" ? "Ocupar la luna" : "Puesto avanzado", pri: o.kind === "luna" });
    }
  }
  // De un planeta solo se recoge el helio-3 de un gigante gaseoso; la mena, de los cúmulos.
  if (!owner && body.kind === "planeta" && body.type === "gaseoso") actions.push({ kind: "mineria", label: "Recoger helio-3" });
  const mining = game.missions.some((m) => m.kind === "mineria" && m.target.type === "cuerpo" && m.target.body === body.id && m.target.coords.system === sys.system && m.target.coords.galaxy === sys.galaxy);
  const terraforming = game.missions.some((m) => m.kind === "terraformacion" && m.target.type === "cuerpo" && m.target.body === body.id && m.target.coords.system === sys.system && m.target.coords.galaxy === sys.galaxy);
  const enRoute = game.missions.some((m) => (m.kind === "colonizacion" || m.kind === "puesto") && m.target.type === "cuerpo" && m.target.body === body.id && m.target.coords.system === sys.system && m.target.coords.galaxy === sys.galaxy);
  return (
    <div className={`body-line ${moon ? "moon" : ""} ${owner ? "owned" : ""}`}>
      <div className="body-main">
        <span className={`body-dot t-${body.type}`} aria-hidden />
        <div className="body-text">
          <div>
            <b>{moon ? "" : `${body.position}. `}{owner?.name ?? body.name}</b>
            {owner && <span className="chip own-chip">{owner.id === game.homeId ? "Planeta natal" : SETTLEMENT_NAMES[owner.kind]}</span>}
          </div>
          <div className="small muted">
            {bodyTypeName(body.type)}{body.kind === "luna" ? ` ${MOON_SIZE_NAMES[owner?.size ?? moonSize(game.seed, sys.galaxy, sys.system, body.id)]}` : ` · ${body.fields} ${body.fields === 1 ? "casilla" : "casillas"}`}
            {hab !== null && <> · habitabilidad <span className={hab >= 60 ? "good" : ""}>{hab}</span>{terraformed && " (terraformado)"}</>}
            {bonusParts(body.bonus).map(([r, pct]) => (
              <span key={r} className="bonus"> · +{pct} % <ResIcon r={r} size={14} /></span>
            ))}
          </div>
          {terraforming && <div className="small effect">Terraformadora en órbita</div>}
          {mining && <div className="small effect">Flota minera trabajando aquí</div>}
          {enRoute && <div className="small effect">Colonizadora de camino</div>}
          {!owner && actions.length === 0 && why && body.kind === "planeta" && <div className="small muted">{why}</div>}
        </div>
      </div>
      {actions.length > 0 && !enRoute && (
        <div className="body-actions">
          {actions.map((a) => (
            <button key={a.kind} className={`btn small ${a.pri ? "pri" : ""}`} onClick={() => plan(a.kind)}>{a.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
