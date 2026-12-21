/**
 * Pestaña Galaxia. U2: vista táctica 3D a pantalla completa (estilo EVE) con
 * barra flotante (región, buscador, centrar en casa, cámara 3D o cenital,
 * filtros y calidad) y un panel de cristal con el sistema elegido (en móvil,
 * un cajón que sube desde abajo). La escena 3D se carga aparte y solo al
 * abrir esta pestaña. Con doble clic se entra en un sistema (galaxy/system-view.ts)
 * y se ve cada planeta, luna, puesto y flota en su sitio; si el navegador no puede dibujar en 3D se usa el mapa
 * 2D de siempre (galaxy/map2d.tsx). Todo lo que se ve sale del motor.
 */
import { Component, Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft, Box, ChevronLeft, ChevronRight, Crosshair, Gauge, House, Orbit, Minus, Plus, Search, X, ZoomIn,
} from "lucide-react";
import {
  GALAXIES, MOON_TYPES, PLANET_TYPES, SETTLEMENT_NAMES, SYSTEMS_PER_GALAXY, colonyCheck, colonyCount, constellationName, BIOMES, COMMAND, commandCapacity, commandUsed,
  distance, habitability, isExplored, outpostCheck, outpostCount, settleCaps, settleUsed, ownerOf, region, regionOf, regionSystems, terraformCheck, moonSize, MOON_SIZE_NAMES,
  type Body, type GameState, type MissionKind, type MoonType, type Planet, type PlanetType, type Security, type StarSystem,
  NPC_WORLD_KINDS, WORLD_EVENTS, eventRoles, eventTarget, nestSignal, nestVisible, PIRATE_TIERS,
  DIPLO_STATUS, diploStatus,
  homePlanet, natalReserved, natalSlotAt,
} from "@nova/engine";
import { eventReachable, eventShipsKnown, seenFleet, seenNest, seenWorld } from "@nova/engine";
import { PowerTag } from "./galaxy/power-tag";
import { EV_ICON } from "./universe";
import { MissionComposer, type Plan } from "./military";
import type { Act } from "./common";
import type { Tab } from "./nav";
import { dec, num } from "./format";
import { ResIcon } from "./res";
import { ClusterList } from "./asteroids-ui";
import { StarMap2D } from "./galaxy/map2d";
import { SystemOverview } from "./galaxy/overview-ui";
import { overviewRows, readListOpen, saveListOpen } from "./galaxy/overview";
import { layoutRegion } from "./galaxy/layout";
import { regionObjects, refKey, systemBadges, type MapRef } from "./galaxy/objects";
import { FleetGlyph, SystemBadges, SystemLabels, WreckIcon } from "./galaxy/system-ui";
import { systemView } from "./galaxy/system-view";
import { UniverseMap } from "./galaxy/universe-map";
import { MapCard } from "./galaxy/mapcard";
import { bodyOptions, bodyTypeName, bonusParts } from "./galaxy/bodies";
import { FleetModal, type FleetRef } from "./fleetmodal";
import { FILTERS, hasWebGL, regionFlights, readQuality, saveQuality, searchSystems, type CameraMode, type FilterId, type Quality, type SearchHit } from "./galaxy/model";

const GalaxyScene = lazy(() => import("./galaxy/scene"));

const REGIONS_PER_GALAXY = regionOf(SYSTEMS_PER_GALAXY);
export const SECURITY_TEXT: Record<Security, string> = { alta: "seguridad alta", baja: "seguridad baja", sin_ley: "sin ley" };
/** De quién es cada flota, por su color. */
const FleetLegend = () => (
  <>
    <span><FleetGlyph side="propio" /> Tuyas</span>
    <span><FleetGlyph side="aliado" /> Aliadas</span>
    <span><FleetGlyph side="pirata" /> Piratas</span>
    <span><FleetGlyph side="jugador" /> Enemigas</span>
  </>
);

export function GalaxyView({ game, planet, act, focus, onOpen }: { game: GameState; planet: Planet; act: Act; focus?: { galaxy: number; system: number } | null; onOpen: (planetId: string, tab: Tab) => void }) {
  const home = homePlanet(game).coords;
  const start = focus ?? planet.coords;
  const [gal, setGal] = useState(start.galaxy);
  const [reg, setReg] = useState(regionOf(start.system));
  const [sel, setSel] = useState(focus ? focus.system : -1);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [filters, setFilters] = useState<ReadonlySet<FilterId>>(new Set());
  const [mode, setMode] = useState<CameraMode>("libre");
  const [quality, setQualityState] = useState<Quality>(readQuality);
  const [fly, setFly] = useState<{ system: number; n: number; cluster?: number | null } | null>(focus ? { system: focus.system, n: 1 } : null);
  const [cluster, setCluster] = useState<number | null>(null);
  const [pick, setPick] = useState<MapRef | null>(null);
  const [detail, setDetail] = useState<FleetRef | null>(null);
  const [zoom, setZoom] = useState<{ dir: 1 | -1; n: number } | null>(null);
  const [atlas, setAtlas] = useState(false);
  const [webgl] = useState(hasWebGL);
  const [failed3d, setFailed3d] = useState(false);
  const info = region(game.seed, gal, reg, home);
  const systems = useMemo(() => regionSystems(game.seed, gal, reg, home), [game.seed, gal, reg, home]);
  const layout = useMemo(() => layoutRegion(game.seed, systems), [game.seed, systems]);
  const shown = useMemo(() => (cluster === null ? systems : systems.filter((s) => s.constellation === cluster)), [systems, cluster]);
  const objects = regionObjects(game, shown);
  const badges = systemBadges(objects);
  const flights = regionFlights(game, shown);
  const tick = Math.floor(game.now / 10_000);
  const rows = useMemo(() => overviewRows(game, shown, planet.coords), [game, shown, planet.coords.galaxy, planet.coords.system, tick, game.explored.length, game.missions.length, game.planets.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const selected = systems.find((s) => s.system === sel) ?? null;
  const stage = useStageHeight();
  const labelLayer = useRef<HTMLDivElement>(null);
  const sysLabels = useRef<HTMLDivElement>(null);
  // Sistema abierto por dentro, y el velo que tapa el cambio de escena.
  const [inside, setInside] = useState<number | null>(null);
  const [veil, setVeil] = useState(false);
  const [hoverNode, setHoverNode] = useState<string | null>(null);
  const travel = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(travel.current), []);
  const insideSys = inside === null ? null : systems.find((s) => s.system === inside) ?? null;
  const view = insideSys && systemView(game, insideSys);
  const [hover, setHover] = useState(-1);
  const [listOpen, setListOpen] = useState(readListOpen);
  const hud = useRef<HTMLDivElement>(null);
  const [hudH, setHudH] = useState(110);
  useLayoutEffect(() => {
    const el = hud.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHudH(Math.round(el.getBoundingClientRect().height)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const toggleList = () => setListOpen((o) => {
    saveListOpen(!o);
    return !o;
  });
  const ownedHere = useMemo(() => new Set(game.planets.filter((p) => p.coords.galaxy === gal).map((p) => p.coords.system)), [game.planets, game.planets.length, gal]);
  // Siempre con nombre: natal, colonias, el elegido, el que señalas y donde hay flotas, escombros o vuelos.
  const busy = new Set<number>([...badges.keys(), ...flights.flatMap((f) => [f.from, f.to])]);
  const always = (s: number) => s === sel || s === hover || ownedHere.has(s) || busy.has(s);

  const use3d = webgl && !failed3d;
  const flyTo = (system: number) => setFly((f) => ({ system, n: (f?.n ?? 0) + 1 }));
  const enter = (system: number) => {
    if (!use3d) return;
    setPlan(null);
    setPick(null);
    flyTo(system);
    setVeil(true);
    clearTimeout(travel.current);
    travel.current = setTimeout(() => {
      setInside(system);
      setHoverNode(null);
      // En el móvil el panel taparía medio sistema: se abre tocando la estrella.
      setSel(window.innerWidth <= 860 ? -1 : system);
      setVeil(false);
    }, 480);
  };
  const leave = () => {
    if (inside === null) return;
    const system = inside;
    setPick(null);
    setVeil(true);
    clearTimeout(travel.current);
    travel.current = setTimeout(() => {
      setInside(null);
      setSel(system);
      flyTo(system);
      setVeil(false);
    }, 260);
  };
  const setQuality = (q: Quality) => {
    setQualityState(q);
    saveQuality(q);
  };
  const closeInside = () => {
    clearTimeout(travel.current);
    setInside(null);
    setVeil(false);
  };
  const go = (g: number, r: number) => {
    setGal(g);
    setReg(r);
    setSel(-1);
    setPlan(null);
    setPick(null);
    setCluster(null);
    closeInside();
  };
  const focusCluster = (c: number | null) => {
    setCluster(c);
    setPick(null);
    if (c !== null && sel > 0 && layout.clusterOf.get(sel) !== c) setSel(-1);
    setFly((f) => ({ system: -1, cluster: c, n: (f?.n ?? 0) + 1 }));
  };
  const step = (d: number) => {
    let g = gal;
    let r = reg + d;
    if (r < 1) { g = gal === 1 ? GALAXIES : gal - 1; r = REGIONS_PER_GALAXY; }
    if (r > REGIONS_PER_GALAXY) { g = gal === GALAXIES ? 1 : gal + 1; r = 1; }
    go(g, r);
  };
  const jumpTo = (g: number, system: number) => {
    const r = regionOf(system);
    if (g !== gal || r !== reg) go(g, r);
    else if (cluster !== null && layout.clusterOf.get(system) !== cluster) setCluster(null);
    closeInside();
    setSel(system);
    setPick(null);
    setPlan(null);
    // Tras cambiar de región la cámara vuelve a la vista general; el vuelo va después.
    setTimeout(() => flyTo(system), g !== gal || r !== reg ? 450 : 0);
  };
  const goHome = () => jumpTo(home.galaxy, home.system);
  const toggleFilter = (f: FilterId) => setFilters((cur) => {
    const next = new Set(cur);
    if (next.has(f)) next.delete(f);
    else next.add(f);
    return next;
  });

  // Escape: primero cierra la ficha y después sale del sistema.
  useEffect(() => {
    if (inside === null || plan || detail || atlas) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (pick) setPick(null);
      else leave();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  return (
    <>
      <section className={`galaxy-stage ${view ? "is-inside" : ""} ${use3d ? "is-3d" : "is-2d"} ${listOpen ? "ov-open" : "ov-closed"}`} ref={stage.ref} style={{ height: stage.height, ["--hud-h" as string]: `${hudH}px` }}>
        {use3d ? (
          <SceneBoundary onError={() => setFailed3d(true)}>
            <Suspense fallback={<div className="g3-loading">Cargando la galaxia…</div>}>
              <GalaxyScene
                game={game}
                systems={shown}
                layout={layout}
                cluster={cluster}
                objects={objects}
                picked={pick ? refKey(pick) : null}
                flights={flights}
                onPick={(ref, s) => { setPick(ref); setSel(s); setPlan(null); }}
                selected={sel}
                onSelect={(s) => { if (s === sel && !pick) enter(s); else { setSel(s); setPick(null); setPlan(null); } }}
                onFly={enter}
                inside={insideSys && view ? { sys: insideSys, view } : null}
                sysLabels={sysLabels}
                onHoverNode={setHoverNode}
                onPickNode={(ref) => { setPick(ref); setPlan(null); }}
                onStar={() => { setPick(null); setSel(inside ?? -1); }}
                filters={filters}
                mode={mode}
                quality={quality}
                onSlow={() => setQualityState("ligera")}
                fly={fly}
                zoom={zoom}
                onHover={setHover}
                labels={labelLayer}
                drawerOpen={!!selected || !!pick}
                listOpen={listOpen}
              />
            </Suspense>
          </SceneBoundary>
        ) : null}
        {use3d && <div className={`g3-veil ${veil ? "on" : ""}`} aria-hidden />}
        {view && <SystemLabels game={game} view={view} layer={sysLabels} picked={pick ? refKey(pick) : null} hover={hoverNode} onPick={(r) => { setPick(r); setPlan(null); }} />}
        {use3d && !view && (
          <div className="g3-labels" ref={labelLayer}>
            {cluster === null && layout.clusters.map((c) => (
              <button key={`c${c.id}`} data-cl={c.id} className="g3-cl" onClick={() => focusCluster(c.id)} title="Ver solo este cúmulo">
                Cúmulo {c.name}
              </button>
            ))}
            {rows.map((r) => (
              <div key={r.system} data-sys={r.system} data-always={always(r.system) ? "1" : "0"} className={`g3-label ${r.system === sel ? "sel" : ""} ${r.system === home.system && gal === home.galaxy ? "home" : ownedHere.has(r.system) ? "own" : ""} ${r.state !== "explorado" ? "unx" : ""}`}>
                <span className="g3-name">{r.name} <span className="mono">{r.system}</span></span>
                {badges.has(r.system) && (
                  <SystemBadges game={game} list={badges.get(r.system)!} onPick={(b) => {
                    if (b.kind === "flota" && b.side === "propio") return enter(r.system);
                    setPick(b.refs[0]!);
                    setSel(r.system);
                    setPlan(null);
                  }} />
                )}
                {(r.planets !== null || r.system === sel || r.system === hover) && <span className="g3-sub">{r.planets === null ? "Sin explorar" : `${r.planets} ${r.planets === 1 ? "planeta" : "planetas"}${r.moons ? ` · ${r.moons} ${r.moons === 1 ? "luna" : "lunas"}` : ""}${(r.bestHab ?? 0) >= 60 ? " · habitable" : ""}`}</span>}
              </div>
            ))}
          </div>
        )}
        {!use3d && (
          <div className="g2-wrap"><StarMap2D game={game} systems={systems} selected={sel} onSelect={(s) => { setSel(s); setPlan(null); }} /></div>
        )}

        <div className="g3-hud" ref={hud}>
          {insideSys ? (
            <div className="g3-bar glass">
              <button className="btn small" onClick={leave}><ArrowLeft size={15} className="ico-l" /> Volver<span className="hide-sm"> a la región</span></button>
              <div className="g3-region">
                <div className="lbl">Dentro del sistema [{gal}:{insideSys.system}] · {insideSys.star.name.toLowerCase()}</div>
                <div className="g3-region-name">
                  <span className="star-dot" style={{ background: insideSys.star.color, boxShadow: `0 0 10px ${insideSys.star.color}` }} /> {insideSys.name}
                  {view && !view.explored && <span className="chip">Sin explorar</span>}
                </div>
              </div>
              {sel !== inside && <button className="btn small ghost" onClick={() => { setPick(null); setSel(insideSys.system); }}>Lista<span className="hide-sm"> del sistema</span></button>}
            </div>
          ) : (
            <div className="g3-bar glass">
              <button className="icon-btn" onClick={() => step(-1)} aria-label="Región anterior"><ChevronLeft size={18} /></button>
              <div className="g3-region">
                <div className="lbl">Galaxia {gal} · región {reg}/{REGIONS_PER_GALAXY} · sistemas {info.firstSystem}–{info.lastSystem}</div>
                <div className="g3-region-name">{info.name} <span className={`chip sec-${info.security}`}>{SECURITY_TEXT[info.security]}</span></div>
              </div>
              <button className="icon-btn" onClick={() => step(1)} aria-label="Región siguiente"><ChevronRight size={18} /></button>
              <select className="sel" value={gal} onChange={(e) => go(Number(e.target.value), 1)} aria-label="Galaxia">
                {Array.from({ length: GALAXIES }, (_, i) => (
                  <option key={i} value={i + 1}>Galaxia {i + 1}</option>
                ))}
              </select>
            </div>
          )}
          {!insideSys && (
            <div className="g3-bar glass g3-tools">
              <SystemSearch game={game} galaxy={gal} onPick={(h) => jumpTo(h.galaxy, h.system)} />
              <select className="sel g3-cl-sel" value={cluster ?? ""} onChange={(e) => focusCluster(e.target.value === "" ? null : Number(e.target.value))} aria-label="Cúmulo estelar">
                <option value="">Todos los cúmulos</option>
                {layout.clusters.map((c) => (
                  <option key={c.id} value={c.id}>Cúmulo {c.name}</option>
                ))}
              </select>
              <button className="btn small ghost" onClick={() => setAtlas(true)} title="Mapa del universo: sistemas de jugadores, libres, de NPC y de frontera" aria-label="Mapa del universo"><Orbit size={15} className="ico-l" /><span className="hide-sm"> Universo</span></button>
              <button className="btn small ghost" onClick={goHome} title="Centrar en tu planeta natal"><House size={15} className="ico-l" /><span className="hide-sm"> Casa</span></button>
              {use3d && (
                <button className={`btn small ghost ${mode === "cenital" ? "on" : ""}`} onClick={() => setMode(mode === "libre" ? "cenital" : "libre")} title="Cámara 3D libre o táctica cenital">
                  {mode === "libre" ? <><Box size={15} className="ico-l" /><span className="hide-sm"> 3D libre</span></> : <><Crosshair size={15} className="ico-l" /><span className="hide-sm"> Cenital</span></>}
                </button>
              )}
              {use3d && (
                <button className="btn small ghost" onClick={() => setQuality(quality === "alta" ? "ligera" : "alta")} title="Calidad gráfica (ligera ahorra batería en móvil)">
                  <Gauge size={15} className="ico-l" /><span className="hide-sm"> {quality === "alta" ? "Alta" : "Ligera"}</span>
                </button>
              )}
              <div className="g3-filters" role="group" aria-label="Filtros">
                {FILTERS.map((f) => (
                  <button key={f.id} className={`chip-btn ${filters.has(f.id) ? "on" : ""}`} onClick={() => toggleFilter(f.id)} title={f.hint} aria-pressed={filters.has(f.id)}>{f.label}</button>
                ))}
              </div>
            </div>
          )}
        </div>

        {use3d && (
          <div className="g3-zoom">
            <button className="icon-btn glass" aria-label="Acercar" onClick={() => setZoom((z) => ({ dir: 1, n: (z?.n ?? 0) + 1 }))}><Plus size={18} /></button>
            <button className="icon-btn glass" aria-label="Alejar" onClick={() => setZoom((z) => ({ dir: -1, n: (z?.n ?? 0) + 1 }))}><Minus size={18} /></button>
          </div>
        )}

        {view ? (
          <div className="g3-legend glass small">
            <span><i className="lg home" /> Capital</span>
            <span><i className="lg own" /> Colonia</span>
            <span><i className="lg post" /> Puesto</span>
            <span><i className="lg moon" /> Luna</span>
            <span><i className="lg npc" /> Mundo NPC</span>
            <FleetLegend />
            <span><WreckIcon /> Escombros</span>
            <span className="hide-sm g3-help">Toca un planeta, una luna o una flota para ver su ficha · Escape: volver</span>
          </div>
        ) : (
          <div className="g3-legend glass small">
            <span><i className="lg home" /> Natal</span>
            <span><i className="lg own" /> Colonias</span>
            <span><i className="lg mk nest" /> Nido</span>
            <span><i className="lg mk signal">?</i> Señal</span>
            <span><i className="lg mk world" /> Mundo NPC</span>
            <span><i className="lg mk event" /> Suceso</span>
            <span><i className="lg mk battle" /> Batalla</span>
            <FleetLegend />
            <span><WreckIcon /> Escombros</span>
            <span className="hide-sm g3-help">{use3d ? "Arrastra: girar · botón derecho o WASD: desplazar · rueda: zoom · doble clic: entrar en el sistema" : "Arrastra para girar · rueda o pellizco para acercar"}</span>
          </div>
        )}

        <div className="g3-stats small muted glass">
          {(() => {
            const caps = settleCaps(game);
            const used = settleUsed(game);
            return caps ? <>Colonias {used.colonias}/{caps.colonias} · puestos y lunas {used.puestos}/{caps.puestos} ·</> : <>Colonias {colonyCount(game)} · puestos {outpostCount(game)} ·</>;
          })()} mando {dec(commandUsed(game))}/{dec(commandCapacity(game))} · {game.explored.length} {game.explored.length === 1 ? "sistema explorado" : "sistemas explorados"}
        </div>

        {!view && <SystemOverview
          game={game}
          galaxy={gal}
          regionSystems={shown}
          scopeName={cluster === null ? "Esta región" : `Cúmulo ${layout.clusters.find((c) => c.id === cluster)?.name ?? ""}`}
          from={planet.coords}
          selected={sel >= 0 ? { galaxy: gal, system: sel } : null}
          open={listOpen}
          onToggle={toggleList}
          onPick={(g, s) => jumpTo(g, s)}
          onHover={setHover}
          onProbe={(g, s) => setPlan({ kind: "exploracion", target: { type: "sistema", coords: { galaxy: g, system: s, position: 1 } } })}
        />}

        {pick && (
          <MapCard
            key={refKey(pick)}
            game={game}
            at={pick}
            others={view ? objects.filter((o) => o.system === inside && o.kind !== "mundo") : objects.filter((o) => o.system === sel && (o.side !== "propio" || o.kind === "puesto"))}
            inside={!!view}
            onPick={setPick}
            onOpen={onOpen}
            onClose={() => setPick(null)}
            onPlan={(p) => { setPlan(p); setPick(null); }}
            onDetail={(f) => setDetail(f)}
          />
        )}

        {selected && !pick && (
          <aside className="g3-drawer glass" aria-label={`Sistema ${selected.name}`}>
            <SystemPanel game={game} planet={planet} sys={selected} onPlan={setPlan} onClose={() => { setSel(-1); setPick(null); }} onEnter={use3d && !view ? () => enter(selected.system) : undefined} onPick={view ? setPick : undefined} flat />
          </aside>
        )}
      </section>

      {atlas && <UniverseMap game={game} galaxy={gal} regionId={reg} onClose={() => setAtlas(false)} onGo={(g, s) => { setAtlas(false); jumpTo(g, s); }} />}
      {detail && <FleetModal game={game} planet={planet} act={act} at={detail} onClose={() => setDetail(null)} />}
      {plan && <MissionComposer key={JSON.stringify(plan)} game={game} planet={planet} plan={plan} act={act} onClose={() => setPlan(null)} />}
    </>
  );
}

/** Alto del escenario: del borde superior hasta el final de la pantalla (sin scroll vertical). */
function useStageHeight() {
  const ref = useRef<HTMLElement>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const bottomPad = window.innerWidth <= 860 ? 10 : 16;
      setHeight(Math.max(420, Math.round(window.innerHeight - top - bottomPad)));
    };
    measure();
    window.addEventListener("resize", measure);
    const ro = new ResizeObserver(measure);
    const head = document.querySelector("header.top");
    if (head) ro.observe(head);
    return () => {
      window.removeEventListener("resize", measure);
      ro.disconnect();
    };
  }, []);
  return { ref, height };
}

/** Si la escena 3D falla (GPU sin soporte, contexto perdido…), se vuelve al mapa 2D. */
class SceneBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function SystemSearch({ game, galaxy, onPick }: { game: GameState; galaxy: number; onPick: (h: SearchHit) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const hits = useMemo(() => (q.trim().length >= 1 ? searchSystems(game, galaxy, q) : []), [game.seed, galaxy, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (h: SearchHit) => {
    onPick(h);
    setQ("");
    setOpen(false);
  };
  useEffect(() => setOpen(hits.length > 0), [hits]);
  return (
    <div className="g3-search">
      <Search size={15} className="g3-search-ico" aria-hidden />
      <input
        className="inp"
        value={q}
        placeholder="Sistema o 4:274"
        aria-label="Buscar sistema por nombre o coordenadas"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && hits[0]) pick(hits[0]);
          if (e.key === "Escape") { setQ(""); setOpen(false); }
        }}
      />
      {open && (
        <ul className="g3-hits glass" role="listbox">
          {hits.map((h) => (
            <li key={`${h.galaxy}:${h.system}`}>
              <button onClick={() => pick(h)}>{h.label}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ───────────── Panel del sistema ───────────── */

function SystemPanel({ game, planet, sys, onPlan, onClose, onEnter, onPick, flat }: { game: GameState; planet: Planet; sys: StarSystem; onPlan: (p: Plan) => void; onClose?: () => void; onEnter?: () => void; onPick?: (r: MapRef) => void; flat?: boolean }) {
  const explored = isExplored(game, sys);
  const c = { galaxy: sys.galaxy, system: sys.system, position: 1 };
  const dist = distance(planet.coords, c);
  const probing = game.missions.some((m) => m.kind === "exploracion" && m.target.type === "sistema" && m.target.coords.galaxy === sys.galaxy && m.target.coords.system === sys.system);
  const planets = sys.bodies.filter((b) => b.kind !== "luna").sort((a, b) => a.position - b.position);
  const slot = natalSlotAt(game.seed, sys);
  const reserved = !!slot && natalReserved(game, sys, slot.position);
  const bodies = !explored ? (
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
        <BodyRow key={b.id} game={game} sys={sys} body={b} moons={sys.bodies.filter((m) => m.parent === b.id)} onPlan={onPlan} onPick={onPick} />
      ))}
    </div>
  );
  return (
    <section className={flat ? "g3-sys" : "panel"}>
      <div className="card-head">
        <div>
          <div className="lbl">Sistema [{sys.galaxy}:{sys.system}] · constelación {constellationName(game.seed, sys.galaxy, sys.constellation)}</div>
          <h2 className="reph">
            <span className="star-dot" style={{ background: sys.star.color, boxShadow: `0 0 10px ${sys.star.color}` }} /> {sys.name}
          </h2>
        </div>
        <div className="g3-sys-actions">
          <span className="chip">{sys.star.name}</span>
          {onClose && <button className="icon-btn" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>}
        </div>
      </div>
      {onEnter && <button className="btn pri" onClick={onEnter}><ZoomIn size={16} className="ico-l" /> Entrar al sistema</button>}
      <div className="small muted">Distancia desde {planet.name}: {num(dist)}</div>
      {reserved && <div className="small natal-note">Sistema natal reservado: aquí empezará otro jugador. Su planeta natal no se puede colonizar; el resto del sistema, sí.</div>}
      {/* Dentro del sistema la lista sigue al dibujo: primero los mundos. */}
      {onPick && bodies}
      <SystemLife game={game} sys={sys} onPlan={onPlan} />
      <ClusterList game={game} sys={sys} explored={explored} onPlan={onPlan} />
      {!onPick && bodies}
    </section>
  );
}

/** Lo que hay en un sistema además de sus cuerpos: nidos, mundos NPC y sucesos. */
function SystemLife({ game, sys, onPlan }: { game: GameState; sys: StarSystem; onPlan: (p: Plan) => void }) {
  const here = (c: { galaxy: number; system: number }) => c.galaxy === sys.galaxy && c.system === sys.system;
  const nests = game.nests.filter((n) => here(n.coords) && !n.gone && n.destroyedAt === null);
  const worlds = (game.world?.worlds ?? []).filter((w) => here(w.coords));
  const events = (game.world?.events ?? []).filter((e) => !e.done && eventReachable(game, e) && (here(e.coords) || (e.way && here(e.way)) || (e.from && here(e.from))));
  if (nests.length + worlds.length + events.length === 0) return null;
  return (
    <div className="uv-life">
      {nests.map((n) =>
        nestVisible(game, n) ? (
          <div key={n.id} className="uv-life-row bad">
            <span className="uv-life-ico">{EV_ICON.botin_pirata}</span>
            <span><b>{n.name}</b> <span className="small muted">{PIRATE_TIERS[n.tier - 1]!.name} · posición {n.coords.position}</span><PowerTag p={seenNest(game, n)} unknown="espíalo para medirlo" /></span>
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
          <span><b>{w.name}</b> <span className="small muted">{NPC_WORLD_KINDS[w.kind].name} de {w.group} · nivel {w.level} · posición {w.coords.position}</span><PowerTag p={seenWorld(game, w)} /></span>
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
          <span><b>{e.title}</b> <span className="small muted">{WORLD_EVENTS[e.kind].name}</span>{eventShipsKnown(e, game) && <PowerTag p={seenFleet(game, eventShipsKnown(e, game)!)} />}</span>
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

function BodyRow(props: { game: GameState; sys: StarSystem; body: Body; moons: Body[]; onPlan: (p: Plan) => void; onPick?: (r: MapRef) => void }) {
  const { game, sys, body, moons, onPlan, onPick } = props;
  return (
    <div className="body-group">
      <BodyLine game={game} sys={sys} body={body} onPlan={onPlan} onPick={onPick} />
      {moons.map((m) => (
        <BodyLine key={m.id} game={game} sys={sys} body={m} onPlan={onPlan} onPick={onPick} moon />
      ))}
    </div>
  );
}

function BodyLine({ game, sys, body, onPlan, onPick, moon }: { game: GameState; sys: StarSystem; body: Body; onPlan: (p: Plan) => void; onPick?: (r: MapRef) => void; moon?: boolean }) {
  const coords = { galaxy: sys.galaxy, system: sys.system, position: body.position };
  const owner = ownerOf(game, coords, body.id);
  const hab = body.kind === "planeta" ? habitability(game, coords, body) : null;
  const terraformed = hab !== null && hab !== body.habitability;
  const biome = body.kind === "planeta" ? (owner?.biome ?? body.biome) : undefined;
  const plan = (kind: MissionKind) => onPlan({ kind, target: { type: "cuerpo", coords, body: body.id } });
  const name = `${moon ? "" : `${body.position}. `}${owner?.name ?? body.name}`;
  const { actions, why, mining, terraforming, enRoute } = bodyOptions(game, sys, body);
  return (
    <div className={`body-line ${moon ? "moon" : ""} ${owner ? "owned" : ""}`}>
      <div className="body-main">
        <span className={`body-dot t-${body.type}`} aria-hidden />
        <div className="body-text">
          <div>
            {onPick
              ? <button className="body-pick" onClick={() => onPick({ type: "cuerpo", galaxy: sys.galaxy, system: sys.system, id: body.id })}>{name}</button>
              : <b>{name}</b>}
            {owner && <span className="chip own-chip">{owner.id === game.homeId ? "Capital" : SETTLEMENT_NAMES[owner.kind]}</span>}
            {biome && <span className={`chip biome-chip b-${biome}`} title={BIOMES[biome].description}>{BIOMES[biome].name}</span>}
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
          {enRoute && <div className="small effect">Nave de asentamiento de camino</div>}
          {!owner && actions.length === 0 && why && body.kind === "planeta" && <div className="small muted">{why}</div>}
          {!owner && !enRoute && actions.some((a) => a.kind === "colonizacion") && commandUsed(game) + COMMAND.cost.planeta > commandCapacity(game) && (
            <div className="small warn">Como colonia te pasarías de tu capacidad de mando: sube el Alto Mando de la capital para no perder producción.</div>
          )}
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
