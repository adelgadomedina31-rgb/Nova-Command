import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BUILDINGS, SHIP_CLASSES, TECHS, advance, fleetLimits, buildCost, buildTimeMs, buildingLock, canBuild, canResearch, cancelLastBuild,
  cancelLastResearch, capacities, createGame, deserialize, energyBalance, enqueueBuild, enqueueResearch, nextLevel,
  nextResearchLevel, population, productionRates, researchCost, researchTimeMs, saveGame, serialize, storageCapacity,
  techLock, usedFields, UNIVERSE_SPEED, COLONIES, SETTLEMENT_NAMES, findBody, habitability, placementLock, region, regionOf,
  systemAt, type BuildingId, type GameEvent, type GameState, type Planet, type Resources, type TechBranch, type TechId,
} from "@nova/engine";
import { BrowserStorage } from "./storage";
import { clock, duration, num, signed } from "./format";
import { CostLine, QueueRow, type Act } from "./common";
import { FleetView, Movements, ProductionQueues, RaidBanner, ReportsView, ShipyardView } from "./military";
import { GalaxyView, SECURITY_TEXT, bodyTypeName, bonusParts } from "./galaxy";
import { BUILDING_ART, BUILDING_RES, ResIcon } from "./res";

const SLOT = "principal";
const SLOT_KEY = `nova-command/partida/${SLOT}`;
const storage = new BrowserStorage();

type Tab = "planeta" | "investigacion" | "astillero" | "flotas" | "galaxia" | "movimientos" | "informes" | "registro";

export function App() {
  const [boot, setBoot] = useState<{ game: GameState | null; offline: GameEvent[]; away: number } | null>(null);

  useEffect(() => {
    (async () => {
      const json = await storage.load(SLOT_KEY);
      if (!json) return setBoot({ game: null, offline: [], away: 0 });
      try {
        const g = deserialize(json);
        const before = g.now;
        const now = Date.now();
        advance(g, now);
        setBoot({ game: g, offline: g.log.filter((e) => e.at > before), away: now - before });
      } catch {
        setBoot({ game: null, offline: [], away: 0 });
      }
    })();
  }, []);

  if (!boot) return <div className="loading">Cargando…</div>;
  if (!boot.game)
    return (
      <NewGame
        onStart={(g) => {
          void saveGame(storage, SLOT, g);
          setBoot({ game: g, offline: [], away: 0 });
        }}
      />
    );
  return (
    <Game
      key={boot.game.createdAt}
      initial={boot.game}
      offline={boot.offline}
      away={boot.away}
      onReset={async () => {
        await storage.remove(SLOT_KEY);
        setBoot({ game: null, offline: [], away: 0 });
      }}
    />
  );
}

/* ───────────── Nueva partida ───────────── */

function NewGame({ onStart }: { onStart: (g: GameState) => void }) {
  const [name, setName] = useState("Comandante");
  const [planet, setPlanet] = useState("Nova Prime");
  return (
    <div className="newgame">
      <div className="newgame-card">
        <div className="brand big">NOVA COMMAND</div>
        <p className="muted">
          Todos empiezan igual: un planeta natal con minas básicas y una central térmica. El tiempo es real y sigue
          corriendo aunque cierres el juego.
        </p>
        <label className="field">
          <span>Tu nombre</span>
          <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>Nombre del planeta natal</span>
          <input value={planet} maxLength={24} onChange={(e) => setPlanet(e.target.value)} />
        </label>
        <p className="small muted">Universo de velocidad x{UNIVERSE_SPEED}: la misma para todos, como en OGame.</p>
        <button
          className="btn pri wide"
          onClick={() =>
            onStart(
              createGame({
                seed: Math.floor(Math.random() * 2 ** 31),
                nowMs: Date.now(),
                playerName: name.trim() || "Comandante",
                planetName: planet.trim() || "Nova Prime",
              }),
            )
          }
        >
          Empezar
        </button>
        {!storage.persistent && <p className="warn">Este navegador no deja guardar: la partida se perderá al cerrar.</p>}
      </div>
    </div>
  );
}

/* ───────────── Partida ───────────── */

function Game(props: { initial: GameState; offline: GameEvent[]; away: number; onReset: () => void }) {
  const gameRef = useRef(props.initial);
  const [, setTick] = useState(0);
  const [tab, setTab] = useState<Tab>("planeta");
  const [planetId, setPlanetId] = useState(props.initial.planets[0]!.id);
  const [offline, setOffline] = useState(props.offline.length > 0 || props.away > 60_000 ? props.offline : null);
  const [toast, setToast] = useState<string | null>(null);
  const rerender = useCallback(() => setTick((t) => t + 1), []);

  const save = useCallback(() => void saveGame(storage, SLOT, gameRef.current), []);

  useEffect(() => {
    const id = window.setInterval(() => {
      advance(gameRef.current, Date.now());
      rerender();
    }, 1000);
    const autosave = window.setInterval(save, 15_000);
    const onHide = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", save);
    return () => {
      window.clearInterval(id);
      window.clearInterval(autosave);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", save);
    };
  }, [rerender, save]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(id);
  }, [toast]);

  const act = (fn: (g: GameState, now: number) => { ok: boolean; reason?: string } | boolean) => {
    const r = fn(gameRef.current, Date.now());
    if (typeof r === "object" && !r.ok && r.reason) setToast(r.reason);
    save();
    rerender();
  };

  const g = gameRef.current;
  const planet = g.planets.find((p) => p.id === planetId) ?? g.planets[0]!;
  const unread = g.reports.filter((r) => !r.read).length;

  return (
    <div className="app">
      <header className="top">
        <div className="brand">NOVA COMMAND</div>
        <nav className="tabs">
          <button className={tab === "planeta" ? "on" : ""} onClick={() => setTab("planeta")}>Planeta</button>
          <button className={tab === "investigacion" ? "on" : ""} onClick={() => setTab("investigacion")}>
            Investigación{g.researchQueue.length > 0 && <span className="dot" />}
          </button>
          <button className={tab === "astillero" ? "on" : ""} onClick={() => setTab("astillero")}>
            Astillero{Object.values(planet.production).some((q) => q.length > 0) && <span className="dot" />}
          </button>
          <button className={tab === "flotas" ? "on" : ""} onClick={() => setTab("flotas")}>
            Flotas{g.raids.length > 0 ? <span className="dot bad-dot" /> : g.missions.length > 0 && <span className="dot" />}
          </button>
          <button className={tab === "galaxia" ? "on" : ""} onClick={() => setTab("galaxia")}>Galaxia</button>
          <button className={tab === "movimientos" ? "on" : ""} onClick={() => setTab("movimientos")}>
            Movimientos{g.missions.length > 0 && <span className="count">{g.missions.length}</span>}
          </button>
          <button className={tab === "informes" ? "on" : ""} onClick={() => setTab("informes")}>
            Informes{unread > 0 && <span className="count">{unread}</span>}
          </button>
          <button className={tab === "registro" ? "on" : ""} onClick={() => setTab("registro")}>Registro</button>
          <button disabled title="Llega en la fase 5">Mercado</button>
        </nav>
        <div className="who">
          <PlanetSwitcher game={g} value={planet.id} onChange={setPlanetId} />
          <span className="muted hide-sm">{g.player.name}</span>
          <span className="chip">Universo x{g.speed}</span>
        </div>
      </header>

      <ResourceBar game={g} planet={planet} />
      <RaidBanner game={g} planet={planet} />

      {offline && (
        <div className="banner">
          <div>
            <b>Mientras no estabas ({duration(props.away)})</b>
            {offline.length === 0 ? (
              <span> tus minas siguieron produciendo.</span>
            ) : (
              <ul>
                {offline.slice(-8).map((e, i) => (
                  <li key={i}>{describe(e)}</li>
                ))}
              </ul>
            )}
          </div>
          <button className="btn ghost" onClick={() => setOffline(null)}>Entendido</button>
        </div>
      )}

      <main className="layout">
        <div className="content">
          {tab === "planeta" && <PlanetView game={g} planet={planet} act={act} />}
          {tab === "investigacion" && <ResearchView game={g} planet={planet} act={act} />}
          {tab === "astillero" && <ShipyardView game={g} planet={planet} act={act} />}
          {tab === "flotas" && <FleetView game={g} planet={planet} act={act} />}
          {tab === "galaxia" && <GalaxyView key={planet.id} game={g} planet={planet} act={act} />}
          {tab === "movimientos" && <Movements game={g} planet={planet} act={act} all />}
          {tab === "informes" && <ReportsView game={g} rerender={() => { save(); rerender(); }} />}
          {tab === "registro" && <LogView game={g} onReset={props.onReset} />}
        </div>
        <aside className="side">
          {tab !== "movimientos" && <Movements game={g} planet={planet} act={act} />}
          <ProductionQueues game={g} planet={planet} act={act} />
          <BuildQueue game={g} planet={planet} act={act} />
          <ResearchQueue game={g} act={act} />
        </aside>
      </main>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

/* ───────────── Selector de planeta ───────────── */

function PlanetSwitcher({ game, value, onChange }: { game: GameState; value: string; onChange: (id: string) => void }) {
  if (game.planets.length <= 1) return null;
  const label = (p: Planet) =>
    `${p.name} [${p.coords.galaxy}:${p.coords.system}:${p.coords.position}]${p.id === game.planets[0]!.id ? "" : ` · ${SETTLEMENT_NAMES[p.kind].toLowerCase()}`}`;
  return (
    <select className="sel planet-sel" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Planeta">
      {game.planets.map((p) => (
        <option key={p.id} value={p.id}>{label(p)}</option>
      ))}
    </select>
  );
}

/* ───────────── Recursos ───────────── */

function ResourceBar({ game, planet }: { game: GameState; planet: Planet }) {
  const ctx = { speed: game.speed, research: game.research };
  const rates = productionRates(planet, ctx);
  const cap = capacities(planet);
  const e = rates.energy;
  const items: { k: keyof Resources; label: string; cls: string }[] = [
    { k: "ferrita", label: "Ferrita", cls: "fe" },
    { k: "silicio", label: "Silicio", cls: "si" },
    { k: "helio3", label: "Helio-3", cls: "he" },
  ];
  return (
    <div className="resbar">
      {items.map(({ k, label, cls }) => {
        const full = planet.resources[k] >= cap[k];
        return (
          <div key={k} className={`res ${cls}`}>
            <ResIcon r={k} size={44} />
            <div className="res-txt">
              <div className="lbl">{label}</div>
              <div className={`val ${full ? "bad" : ""}`}>{num(planet.resources[k])}</div>
              <div className="sub">
                {signed(rates.perHour[k])}/h · cap {num(cap[k])}
              </div>
            </div>
          </div>
        );
      })}
      <div className={`res en ${e.ratio < 1 ? "alert" : ""}`}>
        <Glyph kind="energia" />
        <div className="res-txt">
        <div className="lbl">Energía</div>
        <div className={`val ${e.ratio < 1 ? "bad" : ""}`}>
          {num(e.produced - e.consumed)}
        </div>
        <div className="sub">
          {num(e.consumed)} usada / {num(e.produced)} producida{e.ratio < 1 ? ` · rinde ${Math.round(e.ratio * 100)} %` : ""}
        </div>
        </div>
      </div>
      <div className="res cr">
        <Glyph kind="creditos" />
        <div className="res-txt">
          <div className="lbl">Créditos</div>
          <div className="val">{num(game.credits)}</div>
          <div className="sub">recompensas por piratas</div>
        </div>
      </div>
      <div className="res po">
        <Glyph kind="poblacion" />
        <div className="res-txt">
          <div className="lbl">Población</div>
          <div className="val">{num(population(planet))}</div>
          <div className="sub">solo informativa</div>
        </div>
      </div>
    </div>
  );
}

/** Iconos provisionales (vectoriales) para lo que aún no tiene arte. */
function Glyph({ kind }: { kind: "energia" | "creditos" | "poblacion" }) {
  const path = {
    energia: <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z" fill="currentColor" />,
    creditos: (
      <>
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M15 8.5a4 4 0 1 0 0 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
    poblacion: (
      <>
        <circle cx="9" cy="8" r="3.2" fill="currentColor" />
        <circle cx="16.5" cy="9" r="2.6" fill="currentColor" opacity="0.7" />
        <path d="M3 20c0-4 2.7-6.5 6-6.5s6 2.5 6 6.5z" fill="currentColor" />
        <path d="M14 20c0-2.6-.6-4.3-1.6-5.4.9-.6 2-.9 3.1-.9 2.7 0 4.5 2.2 4.5 6.3z" fill="currentColor" opacity="0.7" />
      </>
    ),
  }[kind];
  return (
    <span className={`glyph g-${kind}`} aria-hidden>
      <svg viewBox="0 0 24 24" width="26" height="26">{path}</svg>
    </span>
  );
}

/* ───────────── Planeta ───────────── */

const CATEGORIES: { id: string; label: string; buildings: BuildingId[]; soon?: { name: string; phase: number; text: string }[] }[] = [
  { id: "extraccion", label: "Extracción", buildings: ["mina_ferrita", "mina_silicio", "extractor_helio3"] },
  { id: "energia", label: "Energía", buildings: ["central_termica", "parque_eolico", "represa_hidro"] },
  {
    id: "industria", label: "Industria", buildings: ["fabrica_robots", "hangar", "astillero_pequeno", "astillero_mediano", "base_lunar"],
    soon: [{ name: "Destructores y cruceros", phase: 4, text: "Saldrán del Astillero mediano" }],
  },
  { id: "logistica", label: "Logística", buildings: ["almacen_ferrita", "almacen_silicio", "tanque_helio3"] },
  {
    id: "ciencia", label: "Ciencia", buildings: ["laboratorio"],
    soon: [{ name: "Academia espacial", phase: 4, text: "Pilotos y oficiales" }],
  },
  {
    id: "defensa", label: "Defensa", buildings: ["centro_defensa"],
    soon: [{ name: "Defensas pesadas", phase: 4, text: "Cañones de riel y escudo planetario" }],
  },
];

const TRAIT_NAMES: Record<string, string> = { atmosfera: "Atmósfera", agua: "Agua líquida" };

function PlanetView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const [cat, setCat] = useState("extraccion");
  const used = usedFields(planet);
  // Solo las categorías con algo que se pueda construir en este tipo de asentamiento.
  const cats = CATEGORIES.map((c) => ({ ...c, buildings: c.buildings.filter((b) => !placementLock(planet, b)) })).filter(
    (c) => c.buildings.length > 0,
  );
  const category = cats.find((c) => c.id === cat) ?? cats[0]!;
  const home = game.planets[0]!;
  const body = findBody(systemAt(game, planet.coords), planet.body);
  const hab = body && planet.kind === "planeta" ? habitability(game, planet.coords, body) : null;
  const sec = region(game.seed, planet.coords.galaxy, regionOf(planet.coords.system), home.coords).security;
  const kindText = planet.id === home.id ? "Planeta natal" : SETTLEMENT_NAMES[planet.kind];
  const deposit = planet.kind === "puesto" && body ? COLONIES.outpostDeposit[body.kind] : 0;
  return (
    <>
      <section className="planet-card">
        <div className="planet-visual" aria-hidden>
          <div className={`planet-sphere t-${planet.bodyType} k-${planet.kind}`} />
        </div>
        <div className="planet-info">
          <h1>{planet.name}</h1>
          <div className="muted">
            {kindText} · [{planet.coords.galaxy}:{planet.coords.system}:{planet.coords.position}] · {bodyTypeName(planet.bodyType).toLowerCase()} · {SECURITY_TEXT[sec]}
            {hab !== null && ` · habitabilidad ${hab}`}
          </div>
          <div className="lbl mt">
            Casillas {used} / {planet.fields}
            {planet.kind === "planeta" && planet.id !== home.id && planet.fields < planet.maxFields && ` (crece hasta ${planet.maxFields} con los edificios)`}
            {planet.kind === "luna" && " (la Base lunar da 3 más por nivel)"}
          </div>
          <div className="bar"><span style={{ width: `${(100 * used) / Math.max(1, planet.fields)}%` }} /></div>
          {planet.deposit !== null && (
            <>
              <div className="lbl mt">Yacimiento {num(planet.deposit)} / {num(deposit)}{planet.deposit <= 0 ? " · agotado" : ""}</div>
              <div className="bar dep"><span style={{ width: `${(100 * planet.deposit) / Math.max(1, deposit)}%` }} /></div>
            </>
          )}
          <div className="traits">
            {planet.traits.map((t) => (
              <span key={t} className="chip">{TRAIT_NAMES[t] ?? t}</span>
            ))}
            {bonusParts(planet.bonus).map(([r, pct]) => (
              <span key={r} className="chip good-chip">+{pct} % <ResIcon r={r} size={14} /></span>
            ))}
            {planet.kind === "puesto" && <span className="chip">Solo extracción, almacenes, energía y defensas</span>}
          </div>
        </div>
      </section>

      <div className="subtabs">
        {cats.map((c) => (
          <button key={c.id} className={category.id === c.id ? "on" : ""} onClick={() => setCat(c.id)}>
            {c.label}
          </button>
        ))}
      </div>

      <div className="cards">
        {category.buildings.map((b) => (
          <BuildingCard key={b} id={b} game={game} planet={planet} act={act} />
        ))}
        {planet.kind === "planeta" && category.soon?.map((s) => (
          <div key={s.name} className="card soon">
            <div className="card-title">{s.name}</div>
            <div className="muted small">{s.text}</div>
            <div className="small">Llega en la fase {s.phase}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function effectLine(game: GameState, planet: Planet, id: BuildingId): string {
  const d = BUILDINGS[id];
  const ctx = { speed: game.speed, research: game.research };
  const lvl = planet.buildings[id];
  const next: Planet = { ...planet, buildings: { ...planet.buildings, [id]: nextLevel(planet, id) } };
  if (d.produces) {
    const a = productionRates(planet, ctx).perHour[d.produces.resource];
    const b = productionRates(next, ctx).perHour[d.produces.resource];
    const e = energyBalance(next, game.research).consumed - energyBalance(planet, game.research).consumed;
    return `${signed(b - a)}/h · ${signed(-e)} energía`;
  }
  if (d.energyOut) {
    const e = energyBalance(next, game.research).produced - energyBalance(planet, game.research).produced;
    return `${signed(e)} energía`;
  }
  if (d.stores) return `Capacidad ${num(storageCapacity(lvl))} → ${num(storageCapacity(lvl + 1))}`;
  if (id === "fabrica_robots") return `Obras ${10 * (lvl + 1)} % más rápidas · ${signed(-(energyBalance(next).consumed - energyBalance(planet).consumed))} energía`;
  const en = () => signed(-(energyBalance(next).consumed - energyBalance(planet).consumed));
  if (id === "hangar") return `Escuadrones de ${fleetLimits(next).squadron} cazas · cazas más rápidos · ${en()} energía`;
  if (id === "astillero_pequeno") return `Naves más rápidas · más puestos de flota · ${en()} energía`;
  if (id === "astillero_mediano") return `Terraformadoras (y en la fase 4, destructores y cruceros) · ${en()} energía`;
  if (id === "base_lunar") return `+3 casillas en la luna (${1 + 3 * (lvl + 1)} en total)`;
  if (id === "centro_defensa") return `Defensas más rápidas · ${en()} energía`;
  if (id === "laboratorio") return `Investigación más rápida · ${signed(-(energyBalance(next).consumed - energyBalance(planet).consumed))} energía`;
  return "";
}

function BuildingCard({ id, game, planet, act }: { id: BuildingId; game: GameState; planet: Planet; act: Act }) {
  const d = BUILDINGS[id];
  const lvl = planet.buildings[id];
  const target = nextLevel(planet, id);
  const lock = buildingLock(planet, id, game.research);
  const cost = buildCost(id, target);
  const time = buildTimeMs(id, target, planet.buildings.fabrica_robots, game.speed, game.research.automatizacion);
  const check = canBuild(planet, id, game.research);
  const queued = planet.queue.filter((q) => q.building === id).length;
  return (
    <div className={`card ${lock ? "locked" : ""} ${BUILDING_ART[id] ? "has-art" : ""}`}>
      {BUILDING_ART[id] && (
        <div className="card-art">
          <img src={BUILDING_ART[id]} alt="" loading="lazy" draggable={false} />
        </div>
      )}
      <div className="card-head">
        <div className="card-title">
          {BUILDING_RES[id] && <ResIcon r={BUILDING_RES[id]!} size={28} />}
          {d.name}
        </div>
        <div className="level">Nv {lvl}{queued > 0 && <span className="muted"> → {lvl + queued}</span>}</div>
      </div>
      <div className="muted small">{d.description}</div>
      {lock ? (
        <div className="small lockmsg">🔒 {lock}</div>
      ) : (
        <>
          <div className="small effect">Nivel {target}: {effectLine(game, planet, id)}</div>
          <CostLine cost={cost} have={planet.resources} />
          <div className="small muted">⏱ {duration(time)}{(d.fields ?? 1) > 1 ? ` · ${d.fields} casillas` : ""}</div>
        </>
      )}
      <button
        className={`btn ${check.ok ? "pri" : ""}`}
        disabled={!!lock}
        onClick={() => act((g, now) => enqueueBuild(g, planet.id, id, now))}
        title={check.ok ? "" : check.reason}
      >
        {lock ? "Bloqueado" : lvl === 0 && queued === 0 ? "Construir" : "Mejorar"}
      </button>
      {!lock && !check.ok && <div className="small why">{check.reason}</div>}
    </div>
  );
}

/* ───────────── Colas ───────────── */

function BuildQueue({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  return (
    <div className="panel">
      <div className="lbl">Cola de construcción · {planet.name}</div>
      {planet.queue.length === 0 && <div className="muted small">Vacía. Tus constructores esperan órdenes.</div>}
      {planet.queue.map((q, i) => (
        <QueueRow
          key={i}
          label={`${BUILDINGS[q.building].name} → ${q.targetLevel}`}
          start={q.startedAt}
          end={q.finishAt}
          now={game.now}
          index={i}
        />
      ))}
      {planet.queue.length > 0 && (
        <button className="btn ghost small" onClick={() => act((g, now) => cancelLastBuild(g, planet.id, now))}>
          Cancelar la última (se devuelve todo)
        </button>
      )}
    </div>
  );
}

function ResearchQueue({ game, act }: { game: GameState; act: Act }) {
  return (
    <div className="panel">
      <div className="lbl">Investigación (global)</div>
      {game.researchQueue.length === 0 && <div className="muted small">Sin investigación en curso.</div>}
      {game.researchQueue.map((q, i) => (
        <QueueRow
          key={i}
          label={`${TECHS[q.tech].name} ${q.targetLevel}`}
          start={q.startedAt}
          end={q.finishAt}
          now={game.now}
          index={i}
        />
      ))}
      {game.researchQueue.length > 0 && (
        <button className="btn ghost small" onClick={() => act((g, now) => cancelLastResearch(g, now))}>
          Cancelar la última (se devuelve todo)
        </button>
      )}
    </div>
  );
}

/* ───────────── Investigación ───────────── */

const BRANCHES: TechBranch[] = [
  "Química y energía", "Industria", "Estructura y materiales", "Armas", "Escudos", "Sensores y guerra electrónica", "Propulsión",
];

function ResearchView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const lab = planet.buildings.laboratorio;
  const ratio = energyBalance(planet, game.research).ratio;
  return (
    <>
      <section className="panel intro">
        <div className="lbl">Laboratorio de {planet.name}</div>
        {lab === 0 ? (
          <div>Construye un laboratorio (pestaña Planeta → Ciencia) para empezar a investigar.</div>
        ) : (
          <div>
            Nivel {lab}. Una investigación a la vez para todo tu imperio; se paga al encolarla.
            {ratio < 1 && <span className="bad"> Falta energía: investiga al {Math.round(ratio * 100)} %.</span>}
          </div>
        )}
      </section>
      {BRANCHES.map((branch) => {
        const techs = (Object.keys(TECHS) as TechId[]).filter((t) => TECHS[t].branch === branch);
        if (techs.length === 0) return null;
        return (
          <section key={branch}>
            <h2 className="branch">{branch}</h2>
            <div className="cards">
              {techs.map((t) => (
                <TechCard key={t} id={t} game={game} planet={planet} act={act} ratio={ratio} />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

function TechCard({ id, game, planet, act, ratio }: { id: TechId; game: GameState; planet: Planet; act: Act; ratio: number }) {
  const d = TECHS[id];
  const lvl = game.research[id];
  const target = nextResearchLevel(game, id);
  const lock = techLock(game, planet.id, id);
  const cost = researchCost(id, target);
  const time = researchTimeMs(id, target, planet.buildings.laboratorio, game.speed, ratio);
  const check = canResearch(game, planet.id, id);
  const queued = game.researchQueue.filter((q) => q.tech === id).length;
  return (
    <div className={`card ${lock ? "locked" : ""}`}>
      <div className="card-head">
        <div className="card-title">{d.name}</div>
        <div className="level">Nv {lvl}{queued > 0 && <span className="muted"> → {lvl + queued}</span>}</div>
      </div>
      <div className="muted small">{d.effect}</div>
      {lock ? (
        <div className="small lockmsg">🔒 {lock}</div>
      ) : (
        <>
          <CostLine cost={cost} have={planet.resources} />
          <div className="small muted">⏱ {duration(time)}</div>
        </>
      )}
      <button
        className={`btn ${check.ok ? "pri" : ""}`}
        disabled={!!lock}
        onClick={() => act((g, now) => enqueueResearch(g, planet.id, id, now))}
      >
        {lock ? "Bloqueado" : "Investigar"}
      </button>
      {!lock && !check.ok && <div className="small why">{check.reason}</div>}
    </div>
  );
}

/* ───────────── Registro ───────────── */

function describe(e: GameEvent): string {
  switch (e.type) {
    case "edificio_terminado":
      return `${BUILDINGS[e.building].name} llegó al nivel ${e.level}`;
    case "investigacion_terminada":
      return `Investigación completada: ${TECHS[e.tech].name} ${e.level}`;
    case "produccion_terminada":
      return e.repair
        ? `Reparadas: ${e.count} × ${SHIP_CLASSES[e.unitId]?.name ?? e.unitId}`
        : `Fabricadas: ${e.count} × ${SHIP_CLASSES[e.unitId]?.name ?? e.unitId}`;
    case "batalla":
      return `${e.title}: ${{ victoria: "victoria", derrota: "derrota", empate: "empate", informe: "informe" }[e.outcome]}`;
    case "informe":
      return e.title;
    case "flota_regresa":
      return "Una flota volvió al planeta";
    case "incursion_detectada":
      return `¡Incursión pirata de ${e.nestName}! Llega el ${clock(e.arriveAt)}`;
    case "nido_reaparece":
      return `Reapareció un nido pirata más fuerte: ${e.nestName}`;
    case "colonia_fundada":
      return e.kind === "luna" ? `Luna ocupada: ${e.name}` : `${SETTLEMENT_NAMES[e.kind]} fundado${e.kind === "puesto" ? "" : "a"}: ${e.name}`;
    case "yacimiento_agotado":
      return "Un puesto avanzado agotó su yacimiento: sus minas ya no producen";
  }
}

function LogView({ game, onReset }: { game: GameState; onReset: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const events = [...game.log].reverse().slice(0, 60);
  return (
    <>
      <section className="panel">
        <div className="lbl">Registro del imperio</div>
        {events.length === 0 && <div className="muted small">Todavía no ha pasado nada.</div>}
        <ul className="log">
          {events.map((e, i) => (
            <li key={i}>
              <span className="mono muted">{clock(e.at)}</span> {describe(e)}
            </li>
          ))}
        </ul>
      </section>
      <section className="panel">
        <div className="lbl">Partida</div>
        <div className="small muted">
          Empezó el {clock(game.createdAt)} · universo x{game.speed} · se guarda sola en este navegador
          {storage.persistent ? "" : " (este navegador no deja guardar: se perderá al cerrar)"}.
        </div>
        {!confirm ? (
          <button className="btn ghost" onClick={() => setConfirm(true)}>Empezar una partida nueva…</button>
        ) : (
          <div className="row">
            <span className="bad small">Se borrará esta partida.</span>
            <button className="btn danger" onClick={onReset}>Sí, borrar y empezar</button>
            <button className="btn ghost" onClick={() => setConfirm(false)}>No</button>
          </div>
        )}
        <details className="small muted">
          <summary>Exportar partida (copia de seguridad)</summary>
          <textarea readOnly className="export" value={serialize(game)} />
        </details>
      </section>
    </>
  );
}
