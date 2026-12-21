import { BlockadeBanner } from "./blockade-ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BUILDINGS, CHAIN_LINES, PLANTS, linesOf, lineRate, type PlantId, SHIP_CLASSES, TECHS, advance, setHelixPct, setBatteryPct, setCellPct, batteriesOf, batteryPlantMax, helixCapacity, bunkerCapacity, buildingRepairCost, repairBuilding, fleetLimits, buildCost, buildTimeMs, buildingLock, canBuild,
  canResearch, shortageOf, capacities, createGame, deserialize, energyBalance, enqueueBuild, enqueueResearch, nextLevel,
  nextResearchLevel, population, productionRates, researchCost, researchGoods, researchTimeMs, saveGame, serialize, storageCapacity,
  techLock, usedFields, UNIVERSE_SPEED, COLONIES, SETTLEMENT_NAMES, findBody, habitability, placementLock, region, regionOf,
  systemAt, PILOT_RANKS, rareRates, refineryRate, taxRate, STORE_CAT_NAMES, storeCapacity, vaultCapacity, cellChargerMax, helixPlantCap, helixRatioOn, MOONS, phalanxRange, OUTPOSTS, radarRange, OUTPOST_INDUSTRY, setHelixFromStock, magazineCapacity, localStation, creditRates, unpaid, ITEM_NAMES, type GoodId, officerRank, buildingRequirements, techRequirements, basicStockCapacity, batteryCapacity, depotCapacities, moonSizeOf, MOON_SIZE_NAMES, type BuildingId, type GameEvent, type GameState, type Planet, type Resources, type TechBranch, type TechId,
  homePlanet, visibleRaids, BIOMES, commandPenaltyFraction, commandCapacity, commandUsed, oreRates, ERAS, ERA_CAPS,
} from "@nova/engine";
import { CommandPanel, EraPanel } from "./capital-ui";
import { BrowserStorage } from "./storage";
import { GameSync, openCloudDoc, stamp } from "./sync";
import type { CloudDoc } from "./cloud";
import { ChooseGameScreen, LoginScreen, NewPasswordScreen, OtherTabScreen, useTabLock } from "./account";
import { onPasswordRecovery, signOut, signedInEmail } from "./supabase";
import { clearHash, codeFromHash, packGame, transferLink, unpackGame } from "./transfer";
import { clock, compact, dec, duration, num, signed } from "./format";
import { CostLine, GoToCtx, PctSlider, ReqList, ShortageNote, Tip, TipProvider, TipRows, queueLabel, type Act, type GoToKind } from "./common";
import { FleetView, MissionComposer, RaidBanner, ReportsView, type Plan } from "./military";
import { Movements } from "./movements";
import { MarketView } from "./market";
import { IndustryScreen } from "./industry-ui";
import { LogisticsView } from "./logistics-ui";
import { QueueFab, QueueModal, queueSummary } from "./orders";
import { TreeBtn, TreeProvider } from "./tree";
import { AmmoView, DefenseView, DockView, ShipyardView } from "./production";
import { Icon, SideNav, tabAllowed, type Tab } from "./nav";
import { EventsView, NpcTraffic, PiratesView, WorldsView, type UniverseNav } from "./universe";
import { DiplomacyView } from "./diplomacy";
import { GalaxyView, SECURITY_TEXT, bodyTypeName, bonusParts } from "./galaxy";
import { BUILDING_RES, EnergyIcon, GoodIcon, ResIcon } from "./res";
import { BuildingArt } from "./cardart";
import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { m } from "framer-motion";
import { AcademyView, unitName } from "./army";
import { GuardView } from "./defense";
import { EnergyView } from "./energy";
import { StoreChips, StoreStock, VaultPanel } from "./storage-ui";
import { InfoProvider, InfoTitle, useInfo } from "./info";

const SLOT = "principal";
const SLOT_KEY = `nova-command/partida/${SLOT}`;
const storage = new BrowserStorage();


const sync = new GameSync();
let bootSeq = 0;

type Boot = { game: GameState | null; offline: GameEvent[]; away: number; from?: "nube" | "codigo"; seq?: number };

/** Pone al día una partida cargada y cuenta lo que pasó mientras no estabas. */
function wake(g: GameState, from?: Boot["from"]): Boot {
  const before = g.now;
  const now = Date.now();
  advance(g, now);
  return { game: g, offline: g.log.filter((e) => e.at > before), away: now - before, from, seq: ++bootSeq };
}

function readLocal(json: string | null): GameState | null {
  if (!json) return null;
  try {
    return deserialize(json);
  } catch {
    return null;
  }
}

const SKIP_LOGIN_KEY = "nova-command/sin-cuenta";
const skippedLogin = () => {
  try {
    return localStorage.getItem(SKIP_LOGIN_KEY) === "1";
  } catch {
    return false;
  }
};
const setSkippedLogin = (on: boolean) => {
  try {
    if (on) localStorage.setItem(SKIP_LOGIN_KEY, "1");
    else localStorage.removeItem(SKIP_LOGIN_KEY);
  } catch {
    /* sin almacén */
  }
};

type Choice = { local: GameState; doc: CloudDoc };

export function App() {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [incoming, setIncoming] = useState<string | null>(() => codeFromHash());
  /** Sube en uno para volver a cargar la partida (al entrar, al salir o al recuperar la pestaña). */
  const [bootKey, setBootKey] = useState(0);
  const [login, setLogin] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [otherTab, setOtherTab] = useState(false);
  const reboot = useCallback(() => {
    setBoot(null);
    setBootKey((k) => k + 1);
  }, []);
  const adopt = useCallback((g: GameState) => {
    void storage.save(SLOT_KEY, serialize(g));
    setBoot(wake(g, "nube"));
  }, []);

  // Vuelta desde el correo de "nueva contraseña".
  useEffect(() => {
    if (sync.backend !== "supabase") return;
    let off: (() => void) | undefined;
    void onPasswordRecovery(() => setRecovery(true)).then((fn) => (off = fn));
    return () => off?.();
  }, []);

  useEffect(() => {
    if (incoming || recovery) return; // primero se decide qué hacer con el código del enlace
    let live = true;
    (async () => {
      const local = readLocal(await storage.load(SLOT_KEY));
      const doc = await sync.connect();
      if (!live) return;
      if (sync.status === "sin-login" && !skippedLogin()) {
        setLogin(true);
        return;
      }
      setLogin(false);
      // Con cuenta de Supabase: si la partida de aquí es otra distinta, el jugador elige.
      if (sync.backend === "supabase" && doc && local && doc.createdAt !== local.createdAt) {
        setChoice({ local, doc });
        return;
      }
      if (doc && (!local || doc.actedAt > stamp(local))) {
        const g = await openCloudDoc(doc);
        if (g) {
          void storage.save(SLOT_KEY, serialize(g));
          return setBoot(wake(g, "nube"));
        }
      }
      if (!local) return setBoot({ game: null, offline: [], away: 0 });
      setBoot(wake(local));
      sync.schedule(local, 500); // si la nube no tiene esta partida (o la tiene más vieja), se sube
    })();
    return () => {
      live = false;
    };
  }, [incoming, recovery, bootKey]);

  if (recovery)
    return (
      <NewPasswordScreen
        onDone={() => {
          clearHash();
          setRecovery(false);
          reboot();
        }}
      />
    );
  if (incoming)
    return (
      <ImportScreen
        code={incoming}
        onDone={(g) => {
          clearHash();
          setIncoming(null);
          if (g) {
            g.actedAt = Date.now();
            void saveGame(storage, SLOT, g);
          }
        }}
      />
    );
  if (login)
    return (
      <LoginScreen
        canSkip={boot?.game ? "Volver al juego sin cuenta" : "Jugar sin cuenta (solo en este navegador)"}
        onDone={() => {
          setSkippedLogin(false);
          setLogin(false);
          clearHash();
          reboot();
        }}
        onSkip={() => {
          setSkippedLogin(true);
          setLogin(false);
          reboot();
        }}
      />
    );
  if (choice)
    return (
      <ChooseGameScreen
        local={choice.local}
        cloud={choice.doc}
        onPick={(which) => {
          const c = choice;
          setChoice(null);
          void (async () => {
            if (which === "nube") {
              const g = await openCloudDoc(c.doc);
              if (g) return adopt(g);
            }
            const g = c.local;
            g.actedAt = Date.now(); // la de aquí pasa a ser la más nueva y sustituye a la de la cuenta
            await saveGame(storage, SLOT, g);
            sync.schedule(g, 0);
            setBoot(wake(g));
          })();
        }}
      />
    );
  if (otherTab) return <OtherTabScreen onTake={() => { setOtherTab(false); reboot(); }} />;
  if (!boot)
    return <div className="loading">{sync.status === "conectando" ? "Buscando tu partida en la nube…" : "Cargando…"}</div>;
  if (!boot.game)
    return (
      <NewGame
        onStart={(g) => {
          g.actedAt = Date.now();
          void saveGame(storage, SLOT, g);
          sync.schedule(g, 0);
          setBoot({ game: g, offline: [], away: 0 });
        }}
      />
    );
  return (
    <Game
      key={`${boot.game.createdAt}-${boot.seq ?? 0}`}
      initial={boot.game}
      offline={boot.offline}
      away={boot.away}
      from={boot.from}
      onAdopt={adopt}
      onOtherTab={() => setOtherTab(true)}
      onLogin={() => setLogin(true)}
      onLogout={async () => {
        await signOut();
        sync.disconnect();
        setSkippedLogin(true);
      }}
      onLoad={(g) => {
        g.actedAt = Date.now();
        void saveGame(storage, SLOT, g);
        sync.schedule(g, 0);
        setBoot(wake(g, "codigo"));
      }}
      onReset={async () => {
        await storage.remove(SLOT_KEY);
        setBoot({ game: null, offline: [], away: 0 });
      }}
    />
  );
}

/* ───────────── Partida que llega por enlace ───────────── */

function settlements(g: GameState): string {
  const n = (k: string) => g.planets.filter((p) => p.kind === k).length;
  const parts = [`${n("planeta")} ${n("planeta") === 1 ? "planeta" : "planetas"}`];
  if (n("puesto") > 0) parts.push(`${n("puesto")} ${n("puesto") === 1 ? "puesto avanzado" : "puestos avanzados"}`);
  if (n("luna") > 0) parts.push(`${n("luna")} ${n("luna") === 1 ? "luna" : "lunas"}`);
  return parts.join(", ");
}

function ImportScreen({ code, onDone }: { code: string; onDone: (g: GameState | null) => void }) {
  const [game, setGame] = useState<GameState | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    unpackGame(code)
      .then((json) => setGame(deserialize(json)))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "No se pudo leer la partida"));
  }, [code]);
  return (
    <div className="newgame">
      <div className="newgame-card">
        <div className="brand big">NOVA COMMAND</div>
        <h2>Partida de otro dispositivo</h2>
        {error && <p className="warn">{error}. Pide un enlace nuevo en el otro dispositivo.</p>}
        {!error && !game && <p className="muted">Leyendo la partida…</p>}
        {game && (
          <>
            <p>
              <b>{game.player.name}</b> · {settlements(game)} · empezó el{" "}
              {clock(game.createdAt)}
            </p>
            <p className="small muted">
              Se guardará en este dispositivo y sustituirá a la partida que tengas aquí. Lo que pasó desde que se creó el enlace
              (producción, obras, viajes) se calcula solo.
            </p>
          </>
        )}
        <div className="row">
          {game && <button className="btn pri" onClick={() => onDone(game)}>Jugar esta partida aquí</button>}
          <button className="btn ghost" onClick={() => onDone(null)}>{game ? "No, seguir con la mía" : "Volver"}</button>
        </div>
      </div>
    </div>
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

function Game(props: {
  initial: GameState;
  offline: GameEvent[];
  away: number;
  from?: Boot["from"];
  onReset: () => void;
  /** Cargar una partida pegando un código. */
  onLoad: (g: GameState) => void;
  /** Llega de la nube una partida jugada después en otro dispositivo. */
  onAdopt: (g: GameState) => void;
  /** Otra pestaña de este navegador abrió la partida. */
  onOtherTab: () => void;
  onLogin: () => void;
  onLogout: () => Promise<void>;
}) {
  const gameRef = useRef(props.initial);
  const [, setTick] = useState(0);
  const [tab, setTab] = useState<Tab>("planeta");
  const [focus, setFocus] = useState<{ galaxy: number; system: number; n: number } | null>(null);
  const [reportFocus, setReportFocus] = useState<number | null>(null);
  const [navCollapsed, setNavCollapsed] = useState(() => localStorage.getItem("nova-command/menu") === "plegado");
  const [navOpen, setNavOpen] = useState(false);
  const [planetId, setPlanetId] = useState(homePlanet(props.initial).id);
  const [jump, setJump] = useState<Jump | null>(null);
  // Centra en pantalla la tarjeta a la que lleva un requisito y la resalta un momento.
  useEffect(() => {
    if (!jump) return;
    let tries = 0;
    let timer = 0;
    const find = () => {
      const el = document.querySelector<HTMLElement>(`[data-goto="${jump.kind}:${jump.id}"]`);
      if (!el) {
        if (++tries < 20) timer = window.setTimeout(find, 50);
        return;
      }
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("goto-flash");
      void el.offsetWidth;
      el.classList.add("goto-flash");
      timer = window.setTimeout(() => el.classList.remove("goto-flash"), 1900);
    };
    timer = window.setTimeout(find, 30);
    return () => window.clearTimeout(timer);
  }, [jump]);
  const [offline, setOffline] = useState(props.offline.length > 0 || props.away > 60_000 ? props.offline : null);
  const [toast, setToast] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    props.from === "nube" ? "Partida traída de la nube: la jugaste después en otro dispositivo" : props.from === "codigo" ? "Partida cargada desde el código" : null,
  );
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(id);
  }, [notice]);
  const rerender = useCallback(() => setTick((t) => t + 1), []);

  const save = useCallback(() => void saveGame(storage, SLOT, gameRef.current), []);

  const { onAdopt, onOtherTab } = props;
  useEffect(() => sync.watch(() => gameRef.current, onAdopt), [onAdopt]);
  // Otra pestaña toma la partida: esta guarda lo suyo y se aparta.
  const lostTab = useCallback(() => {
    void saveGame(storage, SLOT, gameRef.current);
    sync.flush(gameRef.current);
    onOtherTab();
  }, [onOtherTab]);
  useTabLock(lostTab);

  useEffect(() => {
    const id = window.setInterval(() => {
      advance(gameRef.current, Date.now());
      rerender();
    }, 1000);
    const autosave = window.setInterval(save, 15_000);
    const leave = () => {
      save();
      sync.flush(gameRef.current);
    };
    const onHide = () => document.visibilityState === "hidden" && leave();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", leave);
    return () => {
      window.clearInterval(id);
      window.clearInterval(autosave);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", leave);
    };
  }, [rerender, save]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(id);
  }, [toast]);

  const [intercept, setIntercept] = useState<Plan | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [queuePulse, setQueuePulse] = useState(0);
  // El último botón pulsado: si la orden sale bien, se ilumina un momento (señal de "hecho").
  const lastBtn = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => { lastBtn.current = (e.target as HTMLElement | null)?.closest?.("button") ?? null; };
    document.addEventListener("pointerdown", down, true);
    return () => document.removeEventListener("pointerdown", down, true);
  }, []);
  const act = (fn: (g: GameState, now: number) => { ok: boolean; reason?: string } | boolean) => {
    const cur = gameRef.current.planets.find((p) => p.id === planetId) ?? homePlanet(gameRef.current);
    const before = queueSummary(gameRef.current, cur).n;
    const r = fn(gameRef.current, Date.now());
    if (typeof r === "object" && !r.ok && r.reason) setToast(r.reason);
    if (r === true || (typeof r === "object" && r.ok)) {
      gameRef.current.actedAt = Date.now();
      sync.schedule(gameRef.current);
      const b = lastBtn.current;
      if (b && b.isConnected && !b.closest(".modal-scrim")) {
        b.classList.remove("did");
        void b.offsetWidth;
        b.classList.add("did");
        window.setTimeout(() => b.classList.remove("did"), 900);
      }
      if (queueSummary(gameRef.current, cur).n > before) setQueuePulse(Date.now());
    }
    lastBtn.current = null;
    save();
    rerender();
  };

  const reportsRerender = useCallback(() => {
    save();
    rerender();
  }, [save, rerender]);
  const g = gameRef.current;
  const planet = g.planets.find((p) => p.id === planetId) ?? homePlanet(g);
  const unread = g.reports.filter((r) => !r.read).length;

  const view: Tab = tabAllowed(planet, tab) ? tab : "planeta";
  const uniNav: UniverseNav = {
    toGalaxy: (c) => { setFocus({ galaxy: c.galaxy, system: c.system, n: Date.now() }); setTab("galaxia"); },
    toReport: (id) => { setReportFocus(id); setTab("informes"); },
    toTab: (t) => setTab(t),
  };
  const goTo = (kind: GoToKind, id: string) => {
    if (kind === "tecnologia") {
      // La investigación es de todo el imperio: desde una luna o un puesto se va al planeta natal.
      if (!tabAllowed(planet, "investigacion")) setPlanetId(homePlanet(g).id);
      setTab("investigacion");
    } else setTab("planeta");
    setNavOpen(false);
    setJump({ kind, id, n: Date.now() });
  };
  const toggleNav = () => {
    const next = !navCollapsed;
    setNavCollapsed(next);
    localStorage.setItem("nova-command/menu", next ? "plegado" : "abierto");
  };

  // Panel de Movimientos plegable; con incursiones a la vista se abre siempre.
  const [sideFolded, setSideFolded] = useState(() => localStorage.getItem("nova-command/movimientos") === "plegado");
  const raidsNow = visibleRaids(g).length > 0;
  const sideShut = sideFolded && !raidsNow;
  const toggleSide = () => {
    const next = !sideFolded;
    setSideFolded(next);
    localStorage.setItem("nova-command/movimientos", next ? "plegado" : "abierto");
  };

  return (
    <div className={`app ${navCollapsed ? "nav-collapsed" : ""}`}>
      <SideNav
        game={g} planet={planet} tab={view} onTab={setTab} collapsed={navCollapsed} onCollapse={toggleNav} open={navOpen} onClose={() => setNavOpen(false)}
      />
      <div className="main">
      <header className="top">
        <div className="topline">
          <button className="icon-btn menu-btn" onClick={() => setNavOpen(true)} aria-label="Abrir menú">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden><path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
          <span className="brand mobile-only">NOVA</span>
          <PlanetSwitcher game={g} value={planet.id} onChange={setPlanetId} />
          <span className="spacer" />
          <button className={`icon-btn reports-btn ${unread > 0 ? "has" : ""}`} onClick={() => setTab("informes")} aria-label="Informes">
            <Icon name="report" size={20} />
            {unread > 0 && <span className="count">{unread}</span>}
          </button>
          <span className="muted hide-sm">{g.player.name}</span>
          <span className="chip hide-sm">Universo x{g.speed}</span>
        </div>
        <ResourceBar game={g} planet={planet} />
      </header>

      <BlockadeBanner game={g} act={act} hide={view === "guardia" ? planet.id : undefined} />
      <RaidBanner game={g} planet={planet} onIntercept={(raidId) => setIntercept({ kind: "ataque", target: { type: "incursion", raidId, planetId: planet.id } })} />
      {intercept && <MissionComposer key={JSON.stringify(intercept)} game={g} planet={planet} plan={intercept} act={act} onClose={() => setIntercept(null)} />}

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

      <GoToCtx.Provider value={goTo}>
      <InfoProvider game={g} planet={planet} buildingEffect={(id) => effectLine(g, planet, id)} buildingLevel={(id, n) => levelOutput(g, planet, id, n)}>
      <TreeProvider game={g} planet={planet}>
      <main className={`layout ${view === "galaxia" ? "galaxy-mode" : ""}`}>
        <m.div className="content" key={view} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: "easeOut" }}>
          {view === "planeta" && <PlanetView game={g} planet={planet} act={act} jump={jump} />}
          {view === "investigacion" && <ResearchView game={g} planet={planet} act={act} />}
          {view === "astillero" && <ShipyardView game={g} planet={planet} act={act} />}
          {view === "defensa" && <DefenseView game={g} planet={planet} act={act} />}
          {view === "municion" && <AmmoView game={g} planet={planet} act={act} />}
          {view === "energia" && <EnergyView game={g} planet={planet} act={act} />}
          {view === "industria" && <IndustryScreen game={g} planet={planet} act={act} />}
          {view === "dique" && <DockView game={g} planet={planet} act={act} />}
          {view === "academia" && <AcademyView game={g} planet={planet} act={act} />}
          {view === "flotas" && <FleetView game={g} planet={planet} act={act} onPirates={() => setTab("piratas")} />}
          {view === "piratas" && <PiratesView game={g} planet={planet} act={act} nav={uniNav} />}
          {view === "sucesos" && <EventsView game={g} planet={planet} act={act} nav={uniNav} />}
          {view === "mundos" && <WorldsView game={g} planet={planet} act={act} nav={uniNav} />}
          {view === "diplomacia" && <DiplomacyView game={g} planet={planet} act={act} nav={uniNav} />}
          {view === "guardia" && <GuardView game={g} planet={planet} act={act} />}
          {view === "galaxia" && <GalaxyView key={`${planet.id}:${focus ? `${focus.galaxy}:${focus.system}:${focus.n}` : ""}`} game={g} planet={planet} act={act} focus={focus} />}
          {view === "movimientos" && <><Movements game={g} planet={planet} act={act} all /><NpcTraffic game={g} planet={planet} act={act} /></>}
          {view === "informes" && <ReportsView key={reportFocus ?? "r"} game={g} planet={planet} act={act} rerender={reportsRerender} focus={reportFocus} />}
          {view === "mercado" && <MarketView game={g} planet={planet} act={act} />}
          {view === "logistica" && <LogisticsView game={g} planet={planet} act={act} />}
          {view === "partida" && <GamePanel game={g} onReset={props.onReset} onLoad={props.onLoad} onLogin={props.onLogin} onLogout={props.onLogout} />}
        </m.div>
        {view !== "movimientos" && view !== "galaxia" && (
          <aside className={`side ${sideShut ? "folded" : ""}`}>
            {!raidsNow && (
              <button className="btn small ghost side-toggle" onClick={toggleSide} aria-label={sideShut ? "Mostrar Movimientos" : "Plegar Movimientos"}>
                {sideShut ? <><PanelRightOpen size={16} className="ico-l" /> Movimientos</> : <><PanelRightClose size={16} className="ico-l" /> Plegar</>}
              </button>
            )}
            {!sideShut && <Movements game={g} planet={planet} act={act} />}
          </aside>
        )}
      </main>
      </TreeProvider>
      </InfoProvider>
      </GoToCtx.Provider>

      <QueueFab game={g} planet={planet} onOpen={() => setQueueOpen(true)} pulse={queuePulse} navMini={navCollapsed} />
      {queueOpen && <QueueModal game={g} planet={planet} act={act} onClose={() => setQueueOpen(false)} />}
      {toast && <div className="toast">{toast}</div>}
      {!toast && notice && <div className="toast info">{notice}</div>}
      </div>
    </div>
  );
}

type Jump = { kind: GoToKind; id: string; n: number };

/* ───────────── Selector de planeta ───────────── */

function PlanetSwitcher({ game, value, onChange }: { game: GameState; value: string; onChange: (id: string) => void }) {
  if (game.planets.length <= 1) return null;
  const label = (p: Planet) =>
    `${p.name} [${p.coords.galaxy}:${p.coords.system}:${p.coords.position}]${p.id === game.homeId ? "" : ` · ${SETTLEMENT_NAMES[p.kind].toLowerCase()}`}`;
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
  const ctx = { speed: game.speed, research: game.research, state: game };
  const rates = productionRates(planet, ctx);
  const cap = capacities(planet);
  const e = rates.energy;
  const cr = creditRates(game);
  const unpaidNow = unpaid(game);
  const bunk = bunkerCapacity(planet);
  const items: { k: keyof Resources; label: string; cls: string }[] = [
    { k: "ferrita", label: "Ferrita", cls: "fe" },
    { k: "silicio", label: "Silicio", cls: "si" },
    { k: "helio3", label: "Helio-3", cls: "he" },
  ];
  return (
    <div className="resbar">
      {items.map(({ k, label, cls }) => {
        const have = planet.resources[k];
        const full = have >= cap[k];
        const near = !full && have >= cap[k] * 0.85;
        const rate = rates.perHour[k];
        const fillH = !full && rate > 0 ? (cap[k] - have) / rate : null;
        return (
          <Tip key={k} content={<><b>{label}</b><TipRows rows={[
            ["Flujo neto", `${signed(rate)}/h`],
            ["Actual / máximo", `${num(have)} / ${num(cap[k])}`],
            ["Protegido (búnker)", num(bunk[k])],
            ["Se llena en", full ? "lleno: no se produce más" : fillH == null ? "no sube" : duration(fillH * 3_600_000)],
          ]} /></>}>
          <div className={`res ${cls} ${near ? "near" : ""}`}>
            <ResIcon r={k} size={44} />
            <div className="res-txt">
              <div className="lbl">{label}</div>
              <div className={`val ${full ? "bad" : ""}`}>{num(have)}</div>
              <div className="sub">
                {signed(rate)}/h<span className="cap"> · cap {compact(cap[k])}</span>
              </div>
            </div>
          </div>
          </Tip>
        );
      })}
      <div className={`res en ${e.ratio < 1 ? "alert" : ""}`}>
        <EnergyIcon />
        <div className="res-txt">
        <div className="lbl">Energía</div>
        <div className={`val ${e.ratio < 1 ? "bad" : ""}`}>
          {num(e.produced - e.consumed)}
        </div>
        <div className="sub" title={`${num(e.consumed)} usada / ${num(e.produced)} producida · baterías ${num(batteriesOf(planet))} / ${num(batteryCapacity(planet))}`}>
          {e.ratio < 1 ? `rinde ${Math.round(e.ratio * 100)} %` : e.fromBattery ? "tirando de baterías" : `${num(e.consumed)} / ${num(e.produced)}`}
          <span className="cap"> · 🔋 {compact(batteriesOf(planet))}/{compact(batteryCapacity(planet))}</span>
        </div>
        </div>
      </div>
      <div className="res cr">
        <Glyph kind="creditos" />
        <div className="res-txt">
          <div className="lbl">Créditos</div>
          <div className={`val ${unpaidNow ? "bad" : ""}`}>{num(game.credits)}</div>
          <div className={`sub ${cr.net < 0 ? "bad" : ""}`} title={`Impuestos ${num(cr.taxes)}/h · mantenimiento de puestos ${num(cr.upkeep)}/h`}>
            {unpaidNow ? "sin mantenimiento" : `${signed(cr.net)}/h`}
          </div>
        </div>
      </div>
      <div className="res hx" title={`Hélix: el combustible de las naves. Población ${num(population(planet))}`}>
        <GoodIcon g="helix" size={40} />
        <div className="res-txt">
          <div className="lbl">Hélix</div>
          <div className={`val ${(planet.goods?.helix ?? 0) >= helixCapacity(planet) ? "bad" : ""}`}>{num(planet.goods?.helix ?? 0)}</div>
          <div className="sub" title={`Capacidad ${num(helixCapacity(planet))}`}>{signed(rates.helix)}/h<span className="cap"> · cap {compact(helixCapacity(planet))}</span></div>
        </div>
      </div>
      <StoreChips planet={planet} />
    </div>
  );
}

/** Iconos provisionales (vectoriales) para lo que aún no tiene arte. */
function Glyph({ kind }: { kind: "creditos" | "poblacion" }) {
  const path = {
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
  { id: "extraccion", label: "Extracción", buildings: ["mina_ferrita", "mina_silicio", "extractor_helio3", "planta_helix", "extractor_raros", "extractor_menas"] },
  { id: "energia", label: "Energía", buildings: ["central_termica", "parque_eolico", "represa_hidro", "planta_baterias", "banco_baterias", "cargador_celdas"] },
  {
    id: "industria", label: "Industria",
    buildings: ["fabrica_robots", "fundicion", "planta_electromagnetica", "laminadora", "fabrica_componentes", "refineria", "hangar", "astillero_pequeno", "astillero_mediano", "astillero_orbital", "astillero_capital", "fabrica_municion", "base_lunar", "dique_lunar", "muelle_atraque"],
  },
  { id: "logistica", label: "Almacenes", buildings: ["almacen_ferrita", "almacen_silicio", "tanque_helio3", "deposito_helix", "almacen_menas", "almacen_intermedios", "almacen_refinados", "puerto_comercial"] },
  {
    id: "ciencia", label: "Mando, ciencia y diplomacia", buildings: ["alto_mando", "laboratorio", "academia", "embajada", "phalanx_lunar", "antena_espacio"],
  },
  {
    id: "defensa", label: "Defensa", buildings: ["centro_defensa", "boveda", "bunker_ferrita", "bunker_silicio", "bunker_helio3"],
    soon: [{ name: "Interferencia y minas inteligentes", phase: 7, text: "Niebla, Espejismo y Telaraña, con la guerra electrónica" }],
  },
];

const TRAIT_NAMES: Record<string, string> = { atmosfera: "Atmósfera", agua: "Agua líquida" };

function PlanetView({ game, planet, act, jump }: { game: GameState; planet: Planet; act: Act; jump?: Jump | null }) {
  const [cat, setCat] = useState("extraccion");
  // Al llegar desde un requisito, abre la categoría donde está ese edificio.
  useEffect(() => {
    if (jump?.kind !== "edificio") return;
    const c = CATEGORIES.find((x) => x.buildings.includes(jump.id as BuildingId));
    if (c) setCat(c.id);
  }, [jump?.n]);
  const used = usedFields(planet);
  // Solo las categorías con algo que se pueda construir en este tipo de asentamiento.
  const cats = CATEGORIES.map((c) => ({ ...c, buildings: c.buildings.filter((b) => !placementLock(planet, b, game)) })).filter(
    (c) => c.buildings.length > 0,
  );
  const category = cats.find((c) => c.id === cat) ?? cats[0]!;
  const home = homePlanet(game);
  const body = findBody(systemAt(game, planet.coords), planet.body);
  const hab = body && planet.kind === "planeta" ? habitability(game, planet.coords, body) : null;
  const sec = region(game.seed, planet.coords.galaxy, regionOf(planet.coords.system), home.coords).security;
  const kindText = planet.id === home.id ? "Capital (planeta natal)" : SETTLEMENT_NAMES[planet.kind];
  const penalty = commandPenaltyFraction(game);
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
            <span className="small muted"> · cada edificio ocupa su sitio una vez: mejorarlo no gasta casillas</span>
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
            {planet.kind === "puesto" && (
              <span className="chip" title="Un puesto avanzado no tiene laboratorio ni astilleros">
                Extracción, almacenes, energía, defensas, antena y muelle{planet.biome && OUTPOST_INDUSTRY[planet.biome].length > 0 ? ` · industria: ${OUTPOST_INDUSTRY[planet.biome].map((b) => BUILDINGS[b].name).join(", ")}` : ""}
              </span>
            )}
            {planet.kind === "luna" && <span className="chip">Luna {MOON_SIZE_NAMES[moonSizeOf(planet)]}</span>}
            {planet.kind === "planeta" && <span className="chip">Población {num(population(planet))}</span>}
            {planet.biome && (
              <span className={`chip biome-chip b-${planet.biome}`} title={BIOMES[planet.biome].description}>
                Bioma {BIOMES[planet.biome].name.toLowerCase()}
              </span>
            )}
            {planet.id !== home.id && penalty > 0 && <span className="chip warn">Mando excedido: −{Math.round(penalty * 100)} % de producción</span>}
          </div>
          {planet.biome && (
            <div className="small muted mt">
              Afines (+25 % de velocidad, −20 % de energía): {BIOMES[planet.biome].affinity.map((b) => BUILDINGS[b].name).join(", ")}.
            </div>
          )}
        </div>
      </section>

      {planet.id === home.id && <EraPanel game={game} />}
      {planet.id === home.id && <CommandPanel game={game} />}
      {planet.kind === "luna" && (
        <section className="panel intro">
          <div className="small">
            Las lunas son bases de apoyo: minas, defensas, una fábrica de munición pequeña y el <b>Dique lunar</b>, donde tus flotas atracan,
            repostan hélix y munición y se reparan (a nivel 6, también naves grandes). La <b>Red Phalanx lunar</b> vigila los sistemas
            vecinos y adelanta el aviso de incursiones. <b>Refinado lunar:</b> aquí la Planta de hélix y la Refinería sacan un 25 % más de hélix
            y cada batería gasta un 25 % menos. No se investiga ni se fabrican naves aquí. Su tamaño ({MOON_SIZE_NAMES[moonSizeOf(planet)]}) limita
            el dique, el Phalanx y la fábrica.
          </div>
        </section>
      )}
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
  if (d.battery) return `Baterías ${num(batteryCapacity(planet))} → ${num(batteryCapacity(next))}`;
  if (d.stores) return `Capacidad ${num(storageCapacity(lvl))} → ${num(storageCapacity(lvl + 1))}`;
  if (d.protects) {
    const r = d.protects.resource;
    return `A salvo de saqueos: ${num(bunkerCapacity(planet)[r])} → ${num(bunkerCapacity(next)[r])}`;
  }
  if (id === "fabrica_robots") return `Obras ×${lvl + 1} → ×${lvl + 2} más rápidas (no el Alto Mando) · ${signed(-(energyBalance(next).consumed - energyBalance(planet).consumed))} energía`;
  const en = () => signed(-(energyBalance(next).consumed - energyBalance(planet).consumed));
  if (id === "hangar") return `Cazas más rápidos · ${en()} energía`;
  if (id === "astillero_pequeno") return `Naves más rápidas · ${en()} energía`;
  if (id === "astillero_mediano") return `Cruceros y terraformadoras · más puestos de flota · ${en()} energía`;
  if (id === "astillero_orbital") return `Cruceros de batalla, acorazados y bombarderos · ${en()} energía`;
  if (id === "academia") return `${lvl + 1} oficiales · cursos hasta nivel ${Math.min(4, Math.floor((lvl + 1) / 2))} · ${en()} energía`;
  if (id === "fabrica_municion") {
    const k = planet.kind === "luna" ? 0.5 : 1;
    const c = depotCapacities(next);
    return `Depósito ${num(c.proyectil)} proyectiles, ${num(c.misil)} misiles, ${num(c.celda)} celdas · polvorín ${num(2000 * (lvl + 1) * k)} · ${en()} energía`;
  }
  if (id === "base_lunar") return `+3 casillas en la luna (${1 + 3 * (lvl + 1)} en total)`;
  if (id === "dique_lunar")
    return lvl + 1 === 1 ? "Atraque y reabastecimiento de flotas" : lvl + 1 === 2 ? "Repara cazas y fragatas" : lvl + 1 === 4 ? "Repara destructores y cruceros (lunas medianas o grandes)" : `Reparaciones más rápidas · ${en()} energía`;
  if (id === "centro_defensa") return `Defensas más rápidas · ${en()} energía`;
  if (id === "extractor_raros") {
    const a = rareRates(game, planet, 1);
    const b = rareRates(game, next, 1);
    const parts = (Object.keys(b) as GoodId[]).map((g) => `${signed((b[g] ?? 0) - (a[g] ?? 0))} ${ITEM_NAMES[g].toLowerCase()}/h`);
    return `${parts.join(" · ") || "Nada que extraer aquí"} · ${en()} energía`;
  }
  if (id === "extractor_menas") {
    const a = oreRates(game, planet, 1);
    const b = oreRates(game, next, 1);
    const parts = (Object.keys(b) as GoodId[]).map((g) => `${signed((b[g] ?? 0) - (a[g] ?? 0))} ${ITEM_NAMES[g].toLowerCase()}/h`);
    return `${parts.join(" · ") || "Nada que extraer en este bioma"} · ${en()} energía`;
  }
  if (id === "alto_mando") {
    const e = ERAS[lvl];
    return `${e ? `Era ${e.era} · ${e.rank} · ` : ""}topes: edificios ${ERA_CAPS.buildingBase + ERA_CAPS.buildingPerLevel * (lvl + 1)}, tecnologías ${ERA_CAPS.techBase + ERA_CAPS.techPerLevel * (lvl + 1)} · mando ${dec(commandCapacity(game, lvl))} → ${dec(commandCapacity(game, lvl + 1))} · ${en()} energía`;
  }
  if (id === "astillero_capital") return lvl === 0 ? `Abre las naves capitales (XL) en el Astillero orbital · ${en()} energía` : `Naves capitales más rápidas · ${en()} energía`;
  if (id === "deposito_helix") return `Hélix ${num(helixCapacity(planet))} → ${num(helixCapacity(next))}`;
  if (id === "almacen_menas" || id === "almacen_intermedios" || id === "almacen_refinados") {
    const cat = STORE_CAT_OF_BUILDING[id];
    return `${STORE_CAT_NAMES[cat]}: ${num(storeCapacity(planet, cat))} → ${num(storeCapacity(next, cat))} en total`;
  }
  if (id === "cargador_celdas") return `Carga ${num(cellChargerMax(planet, game.speed))} → ${num(cellChargerMax(next, game.speed))} celdas/h con la energía que sobra`;
  if (id === "boveda") return `A salvo de saqueos: ${num(vaultCapacity(planet))} → ${num(vaultCapacity(next))} bienes`;
  if (id === "planta_baterias") {
    const a = batteryPlantMax(planet, game.speed);
    const b = batteryPlantMax(next, game.speed);
    return `Carga hasta ${num(b)} baterías/h (${signed(b - a)}) con la energía que sobra`;
  }
  if (id === "planta_helix") {
    const a = productionRates(planet, ctx).helix;
    const b = productionRates(next, ctx).helix;
    return `${signed(b - a)} hélix/h (si el extractor da helio-3 suficiente) · ${en()} energía`;
  }
  if (id === "refineria") return `${num(refineryRate(game, { ...next, refinery: "helix" }, 1))} hélix/h del tanque · ${en()} energía`;
  if ((PLANTS as readonly string[]).includes(id)) {
    const a = planet.buildings[id] ?? 0;
    const b = next.buildings[id] ?? 0;
    if (a <= 0) return `Abre ${linesOf(id as PlantId).length} líneas de producción (pantalla Industria) · cada línea al 100 % gasta ${num(BUILDINGS[id].energyUse! * b * 1.1 ** b)} de energía`;
    return `Todas sus líneas un ${Math.round(((b * 1.1 ** b) / (a * 1.1 ** a) - 1) * 100)} % más rápidas · más energía por línea encendida`;
  }
  if (id === "puerto_comercial") return `Impuesto ${(100 * taxRate(game, localStation(game, planet).id, next)).toFixed(1)} % en el mercado de la región · ${en()} energía`;
  if (id === "laboratorio") return `Investigación más rápida · ${signed(-(energyBalance(next).consumed - energyBalance(planet).consumed))} energía`;
  return "";
}

/**
 * Lo que tiene, produce o permite un edificio a un nivel dado (valores totales,
 * no la diferencia): para la tabla de niveles de la ficha. Las minas se cuentan
 * con la energía al completo, como rendimiento nominal.
 */
export function levelOutput(game: GameState, planet: Planet, id: BuildingId, level: number): string {
  const d = BUILDINGS[id];
  const ctx = { speed: game.speed, research: game.research };
  const at = (n: number): Planet => ({ ...planet, buildings: { ...planet.buildings, [id]: n } });
  const p = at(level);
  const energyUse = d.energyUse ? ` · −${num(d.energyUse * level * 1.1 ** level)} energía` : "";
  if (level <= 0) return "—";
  if (d.produces) {
    // Rendimiento nominal: energía de sobra y sin la planta de hélix tirando del helio-3.
    const full = (n: number): Planet => ({ ...at(n), buildings: { ...at(n).buildings, planta_helix: 0 }, ships: { ...planet.ships, satelite_solar: (planet.ships.satelite_solar ?? 0) + 1e7 } });
    const r = d.produces.resource;
    const v = productionRates(full(level), ctx).perHour[r] - productionRates(full(0), ctx).perHour[r];
    return `${num(v)} ${ITEM_NAMES[r].toLowerCase()}/h${energyUse}`;
  }
  if (d.energyOut) {
    const v = energyBalance(p, game.research).produced - energyBalance(at(0), game.research).produced;
    return `+${num(v)} energía`;
  }
  if (d.battery) return `Guarda ${num(batteryCapacity(p))} baterías`;
  if (d.stores) return `Caben ${num(storageCapacity(level))} de ${ITEM_NAMES[d.stores].toLowerCase()}`;
  if (d.protects) return `${num(bunkerCapacity(p)[d.protects.resource])} de ${ITEM_NAMES[d.protects.resource].toLowerCase()} a salvo`;
  const x = `×${1 + level}`;
  switch (id) {
    case "fabrica_robots": return `Obras ${x} más rápidas${energyUse}`;
    case "laboratorio": return `Investigación ${x} más rápida${energyUse}`;
    case "hangar": {
      return `Cazas ${x} más rápidos${energyUse}`;
    }
    case "astillero_pequeno":
    case "astillero_mediano":
    case "astillero_orbital": {
      return `Naves ${x} más rápidas${energyUse}`;
    }
    case "centro_defensa": return `Defensas ${x} más rápidas${energyUse}`;
    case "academia": return `${level} oficiales · cursos hasta nivel ${Math.min(4, Math.floor(level / 2))}${energyUse}`;
    case "fabrica_municion": {
      const c = depotCapacities(p);
      return `${num(c.proyectil)} proyectiles, ${num(c.misil)} misiles, ${num(c.celda)} celdas · polvorín ${num(magazineCapacity(p))}${energyUse}`;
    }
    case "base_lunar": return `${1 + 3 * level} casillas en la luna`;
    case "dique_lunar": return `${level >= MOONS.dockLargeLevel && moonSizeOf(p) !== "pequena" ? "Muelle avanzado: repara hasta naves grandes" : level >= 4 ? "Repara hasta cruceros" : level >= 2 ? "Repara cazas y fragatas" : "Atraque y reabastecimiento"} · ${x}${energyUse}`;
    case "antena_espacio": return `Vigila ${radarRange(level)} ${radarRange(level) === 1 ? "sistema" : "sistemas"} a la redonda · +${Math.round(level * OUTPOSTS.radarPerLevel * 100)} % de aviso de los ataques que salen de ahí${energyUse}`;
    case "muelle_atraque": return `Tus flotas pueden atracar aquí y salir en rutas${energyUse}`;
    case "phalanx_lunar": return `Vigila ${phalanxRange(level)} ${phalanxRange(level) === 1 ? "sistema" : "sistemas"} a la redonda · +${Math.round(level * MOONS.phalanxPerLevel * 100)} % de aviso de incursiones${energyUse}`;
    case "extractor_raros": {
      const r = rareRates(game, p, 1);
      const parts = (Object.keys(r) as GoodId[]).map((g) => `${num(r[g] ?? 0)} ${ITEM_NAMES[g].toLowerCase()}/h`);
      return `${parts.join(" · ") || "Nada que extraer aquí"}${energyUse}`;
    }
    case "extractor_menas": {
      const r = oreRates(game, p, 1);
      const parts = (Object.keys(r) as GoodId[]).map((g) => `${dec(r[g] ?? 0)} ${ITEM_NAMES[g].toLowerCase()}/h`);
      return `${parts.join(" · ") || "Nada que extraer en este bioma"}${energyUse}`;
    }
    case "alto_mando": return `${ERAS[level - 1] ? `Era ${ERAS[level - 1]!.era} · ${ERAS[level - 1]!.rank} · ` : ""}capacidad de mando ${dec(commandCapacity(game, level))}${energyUse}`;
    case "astillero_capital": return `Naves capitales ×${1 + level + (planet.buildings.astillero_orbital ?? 0)} (con el orbital)${energyUse}`;
    case "deposito_helix": return `Caben ${num(helixCapacity(p))} de hélix`;
    case "almacen_menas":
    case "almacen_intermedios":
    case "almacen_refinados": return `Caben ${num(storeCapacity(p, STORE_CAT_OF_BUILDING[id]))} ${STORE_CAT_NAMES[STORE_CAT_OF_BUILDING[id]].toLowerCase()} en total`;
    case "boveda": return `${num(vaultCapacity(p))} bienes a salvo de saqueos`;
    case "cargador_celdas": return `Hasta ${num(cellChargerMax(p, game.speed))} celdas/h con la energía que sobra`;
    case "planta_baterias": return `Hasta ${num(batteryPlantMax({ ...p, batteryPct: 100 }, game.speed))} baterías/h con energía de sobra`;
    case "planta_helix": {
      const cap = helixPlantCap(p, ctx);
      return `Refina hasta ${num(cap)} helio-3/h → ${num(cap / helixRatioOn(p, game.research))} hélix/h${p.kind === "luna" ? " (refinado lunar +25 %)" : ""}${energyUse}`;
    }
    case "refineria": {
      const r = refineryRate(game, { ...p, refinery: "helix" }, 1);
      return `${num(r)} hélix/h del helio-3 guardado${energyUse}`;
    }
    case "fundicion":
    case "laminadora":
    case "planta_electromagnetica":
    case "fabrica_componentes": {
      const parts = linesOf(id).filter((l) => !CHAIN_LINES[l].credits).map((l) => `${num(lineRate(game, { ...p, industry: { lines: { [l]: 100 } } }, l, 1))} ${ITEM_NAMES[CHAIN_LINES[l].output].toLowerCase()}`);
      return `Por línea al 100 %: ${parts.join(" · ")} tandas/h · −${num(d.energyUse! * level * 1.1 ** level)} energía por línea`;
    }
    case "puerto_comercial": return `Impuesto ${(100 * taxRate(game, localStation(game, planet).id, p)).toFixed(1)} %${energyUse}`;
  }
  return energyUse.replace(" · ", "");
}

/** Fase 4: categoría de cada almacén de bienes. */
const STORE_CAT_OF_BUILDING = { almacen_menas: "menas", almacen_intermedios: "intermedios", almacen_refinados: "refinados" } as const;

function BuildingCard({ id, game, planet, act }: { id: BuildingId; game: GameState; planet: Planet; act: Act }) {
  const d = BUILDINGS[id];
  const lvl = planet.buildings[id];
  const target = nextLevel(planet, id);
  const lock = buildingLock(planet, id, game.research, game);
  const cost = buildCost(id, target);
  const time = buildTimeMs(id, target, planet.buildings.fabrica_robots, game.speed, game.research.automatizacion);
  const check = canBuild(planet, id, game.research, { wait: true }, game);
  const short = shortageOf(game, planet, cost);
  const queued = planet.queue.filter((q) => q.building === id).length;
  const info = useInfo();
  return (
    <div className={`card ${lock ? "locked" : ""} has-art`} data-goto={`edificio:${id}`}>
      <TreeBtn kind="edificio" id={id} />
      <BuildingArt id={id} kind={planet.kind} onClick={() => info({ kind: "edificio", id })} />
      <div className="card-head">
        <InfoTitle subject={{ kind: "edificio", id }}>
          {BUILDING_RES[id] && <ResIcon r={BUILDING_RES[id]!} size={28} />}
          {d.name}
        </InfoTitle>
        <div className="level">Nv {lvl}{queued > 0 && <span className="muted"> → {lvl + queued}</span>}</div>
      </div>
      <div className="muted small">{d.description}</div>
      {(planet.buildingDamage?.[id] ?? 0) > 0 && (
        <div className="damage-note">
          <span>💥 Dañado por bombardeo: rinde al {Math.round(100 - 100 * planet.buildingDamage![id]!)} %.</span>
          <CostLine cost={buildingRepairCost(planet, id)} have={planet.resources} />
          <button className="btn small pri" onClick={() => act((g, now) => repairBuilding(g, planet.id, id, now))}>Reparar</button>
        </div>
      )}
      {id === "planta_helix" && lvl > 0 && (
        <PctSlider
          label={<>Ritmo de refinado · {num(productionRates(planet, { speed: game.speed, research: game.research, state: game }).helix)} hélix/h</>}
          value={planet.helixPct ?? 100}
          onCommit={(v) => act((g, now) => setHelixPct(g, planet.id, v, now))}
        />
      )}
      {id === "planta_helix" && lvl > 0 && (
        <label className="toggle-row">
          <input type="checkbox" checked={!!planet.helixFromStock} onChange={(ev) => act((g, now) => setHelixFromStock(g, planet.id, ev.target.checked, now))} />
          <span className="small"><b>Refinar también el helio-3 del tanque</b><span className="muted"> · a tope aunque el extractor dé menos</span></span>
        </label>
      )}
      {(id === "almacen_menas" || id === "extractor_raros") && <StoreStock planet={planet} only={["menas"]} />}
      {id === "almacen_intermedios" && <StoreStock planet={planet} only={["intermedios"]} />}
      {id === "almacen_refinados" && <StoreStock planet={planet} only={["refinados"]} />}
      {(PLANTS as readonly string[]).includes(id) && <StoreStock planet={planet} only={["intermedios", "refinados"]} detail={false} />}
      {id === "cargador_celdas" && lvl > 0 && (
        <PctSlider label="Ritmo de carga de celdas" value={planet.cellPct ?? 100} onCommit={(v) => act((g, now) => setCellPct(g, planet.id, v, now))} />
      )}
      {id === "boveda" && lvl > 0 && <VaultPanel game={game} planet={planet} act={act} />}
      {id === "planta_baterias" && lvl > 0 && (
        <PctSlider
          label={<>Ritmo de carga · {num(Math.max(0, productionRates(planet, { speed: game.speed, research: game.research, state: game }).batteries))} baterías/h</>}
          value={planet.batteryPct ?? 100}
          onCommit={(v) => act((g, now) => setBatteryPct(g, planet.id, v, now))}
        />
      )}
      {lock ? (
        <ReqList reqs={buildingRequirements(planet, id, game.research, game)} />
      ) : (
        <>
          <div className="small effect">Nivel {target}: {effectLine(game, planet, id)}</div>
          <CostLine cost={cost} have={planet.resources} />
          <div className="small muted">⏱ {duration(time)}{(d.fields ?? 1) > 1 ? ` · ${d.fields} casillas` : ""}</div>
        </>
      )}
      {!lock && check.ok && short && <ShortageNote s={short} />}
      <button
        className={`btn ${check.ok ? (short ? "queue" : "pri") : ""}`}
        disabled={!!lock || !check.ok}
        onClick={() => act((g, now) => enqueueBuild(g, planet.id, id, now, { wait: true }))}
        title={check.ok ? "" : check.reason}
      >
        {lock ? "Bloqueado" : queueLabel(short != null, lvl === 0 && queued === 0 ? "Construir" : "Mejorar")}
      </button>
      {!lock && !check.ok && <div className="small why">{check.reason}</div>}
    </div>
  );
}

/* ───────────── Colas ───────────── */

/* ───────────── Investigación ───────────── */

const BRANCHES: TechBranch[] = [
  "Química y energía", "Industria", "Estructura y materiales", "Armas", "Escudos", "Sensores y guerra electrónica", "Propulsión",
  "Doctrina y mando", "Comercio y logística",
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
            Nivel {lab}. Una investigación a la vez para todo tu imperio; se paga al empezar y puedes encolarla aunque aún no tengas los recursos.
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
  const check = canResearch(game, planet.id, id, { wait: true });
  const short = shortageOf(game, planet, cost);
  const queued = game.researchQueue.filter((q) => q.tech === id).length;
  return (
    <div className={`card ${lock ? "locked" : ""}`} data-goto={`tecnologia:${id}`}>
      <TreeBtn kind="tecnologia" id={id} />
      <div className="card-head">
        <InfoTitle subject={{ kind: "tecnologia", id }}>{d.name}</InfoTitle>
        <div className="level">Nv {lvl}{queued > 0 && <span className="muted"> → {lvl + queued}</span>}</div>
      </div>
      <div className="muted small">{d.effect}</div>
      {lock ? (
        <ReqList reqs={techRequirements(game, planet.id, id)} />
      ) : (
        <>
          <CostLine cost={cost} have={planet.resources} goods={researchGoods(id, target)} haveGoods={planet.goods} />
          <div className="small muted">⏱ {duration(time)}</div>
        </>
      )}
      {!lock && check.ok && short && <ShortageNote s={short} />}
      <button
        className={`btn ${check.ok ? (short ? "queue" : "pri") : ""}`}
        disabled={!!lock || !check.ok}
        onClick={() => act((g, now) => enqueueResearch(g, planet.id, id, now, { wait: true }))}
      >
        {lock ? "Bloqueado" : queueLabel(short != null, "Investigar")}
      </button>
      {!lock && !check.ok && <div className="small why">{check.reason}</div>}
    </div>
  );
}

/* ───────────── Sucesos (resumen al volver) ───────────── */

function describe(e: GameEvent): string {
  switch (e.type) {
    case "edificio_terminado":
      return `${BUILDINGS[e.building].name} llegó al nivel ${e.level}`;
    case "investigacion_terminada":
      return `Investigación completada: ${TECHS[e.tech].name} ${e.level}`;
    case "produccion_terminada":
      return e.repair
        ? `Reparadas: ${e.count} × ${unitName(e.unitId)}`
        : `Fabricadas: ${e.count} × ${unitName(e.unitId)}`;
    case "batalla":
      return `${e.title}: ${{ victoria: "victoria", derrota: "derrota", empate: "empate", informe: "informe" }[e.outcome]}`;
    case "informe":
      return e.title;
    case "flota_regresa":
      return "Una flota volvió al planeta";
    case "incursion_detectada":
      return e.unknown ? `¡Flota hostil detectada! Llega el ${clock(e.arriveAt)}` : `¡${e.civ ? "Ataque" : "Incursión pirata"} de ${e.nestName}! Llega el ${clock(e.arriveAt)}`;
    case "nido_reaparece":
      return `Reapareció un nido pirata más fuerte: ${e.nestName}`;
    case "nido_nuevo":
      return `Una banda pirata nueva se instaló en [${e.coords.galaxy}:${e.coords.system}:${e.coords.position}]: ${e.nestName} (nivel ${e.tier})`;
    case "colonia_fundada":
      return e.kind === "luna" ? `Luna ocupada: ${e.name}` : `${SETTLEMENT_NAMES[e.kind]} fundado${e.kind === "puesto" ? "" : "a"}: ${e.name}`;
    case "puesto_perdido":
      return `Puesto avanzado perdido: ${e.name} cayó bombardeado`;
    case "yacimiento_agotado":
      return "Un puesto avanzado agotó su yacimiento: sus minas ya no producen";
    case "oficial_asciende":
      return `${e.name} sube a nivel ${e.level} (${officerRank(e.level)})`;
    case "oficial_caido":
      return `${e.name} ${e.captured ? "fue capturado" : "cayó en combate"} con toda su flota`;
    case "academia_terminada":
      return `Academia: ${e.what} terminado`;
    case "tripulacion_sube":
      return `La tripulación de ${unitName(e.classId)} ya es ${PILOT_RANKS[e.level] ?? e.level}`;
    case "flota_desplegada":
      return "Una flota llegó a su nuevo destino y se quedó allí";
    case "transporte_entregado":
      return "Un transporte entregó su carga";
    case "contrato_cumplido":
      return `Contrato cumplido: ${e.title} (+${num(e.reward)} créditos)`;
    case "contrato_fallido":
      return `Contrato vencido: ${e.title}`;
    case "orden_completada":
      return `Orden de ${e.side} completada: ${num(e.qty)} de ${ITEM_NAMES[e.item].toLowerCase()}`;
    case "creditos_agotados":
      return "Sin créditos: los puestos avanzados rinden la mitad hasta que vuelvas a tener";
    case "suceso_nuevo":
      return `Suceso: ${e.title}`;
    case "suceso_fin":
      return `${e.title}: ${e.outcome}`;
    case "rescate":
      return `${e.name} vuelve a casa tras su cautiverio`;
    case "diplomacia":
      return `Diplomacia · ${e.text}`;
    case "bloqueo":
      return e.phase === "empieza" ? `¡${e.name} bloquea la órbita de un mundo tuyo! Sus rutas se paran hasta que lo rompas`
        : e.phase === "roto" ? `Bloqueo roto: ${e.name} se retira` : `${e.name} levanta el bloqueo y se va`;
  }
}

function useSyncStatus() {
  const [, set] = useState(0);
  useEffect(() => sync.onChange(() => set((n) => n + 1)), []);
  return sync;
}

function GamePanel({
  game,
  onReset,
  onLoad,
  onLogin,
  onLogout,
}: {
  game: GameState;
  onReset: () => void;
  onLoad: (g: GameState) => void;
  onLogin: () => void;
  onLogout: () => Promise<void>;
}) {
  const s = useSyncStatus();
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    if (s.backend === "supabase" && s.status === "nube") void signedInEmail().then(setEmail);
    else setEmail(null);
  }, [s.backend, s.status]);
  const [confirm, setConfirm] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [paste, setPaste] = useState("");
  const [pasteErr, setPasteErr] = useState<string | null>(null);

  const makeCode = async () => {
    game.actedAt = game.actedAt ?? game.now;
    setCode(await packGame(serialize(game)));
    setCopied(null);
  };
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied("error");
    }
  };
  const load = async () => {
    setPasteErr(null);
    try {
      const raw = paste.includes("#partida=") ? paste.slice(paste.indexOf("#partida=") + 9) : paste;
      onLoad(deserialize(await unpackGame(raw)));
    } catch (e) {
      setPasteErr(e instanceof Error ? e.message : "Código no válido");
    }
  };

  return (
    <section className="panel">
      <div className="lbl">Partida</div>
      <div className="small muted">
        Empezó el {clock(game.createdAt)} · universo x{game.speed} · se guarda sola en este dispositivo
        {storage.persistent ? "" : " (este navegador no deja guardar: se perderá al cerrar)"}.
      </div>

      <div className={`sync-box ${s.status}`}>
        {s.status === "nube" && s.backend === "supabase" && (
          <>
            <b>Guardada en tu cuenta{email ? ` (${email})` : ""}.</b> Entra con el mismo correo en el móvil u otro ordenador y
            seguirás aquí mismo. Se guarda sola cada poco, al hacer cosas importantes y al cerrar.{" "}
            {s.failing ? (
              <span className="bad">Sin conexión: se guarda en este dispositivo y se subirá al volver internet.</span>
            ) : s.lastSync ? (
              <span className="muted">Última sincronización: {clock(s.lastSync)}.</span>
            ) : null}
            <div className="row">
              <button className="btn ghost" onClick={() => void onLogout()}>Cerrar sesión</button>
            </div>
          </>
        )}
        {s.status === "sin-login" && (
          <>
            <b>Sin cuenta:</b> la partida solo está en este navegador. Entra (o crea una cuenta con tu correo) para guardarla en
            la nube y jugar desde cualquier ordenador o móvil.
            <div className="row">
              <button className="btn pri" onClick={onLogin}>Entrar o crear cuenta</button>
            </div>
          </>
        )}
        {s.status === "nube" && s.backend !== "supabase" && (
          <>
            <b>Guardada en la nube.</b> Abre este mismo enlace con tu cuenta de Claude en el móvil u otro ordenador y seguirás
            aquí mismo. {s.lastSync ? <span className="muted">Última sincronización: {clock(s.lastSync)}.</span> : null}
          </>
        )}
        {s.status === "conectando" && <>Conectando con la nube…</>}
        {s.status === "sin-cuenta" && (
          <>Sin nube: entra con tu cuenta de Claude para guardar la partida en la nube. Mientras, usa el código de partida.</>
        )}
        {s.status === "local" && (
          <>
            Esta versión guarda en el navegador. Para seguir en otro dispositivo, pásale la partida con un enlace (abajo), o juega
            desde el enlace de Claude, que la guarda en la nube.
          </>
        )}
      </div>

      <div className="transfer">
        <div className="lbl">Pasar la partida a otro dispositivo</div>
        {!code ? (
          <button className="btn" onClick={() => void makeCode()}>Crear enlace de partida</button>
        ) : (
          <>
            <div className="row">
              <button className="btn pri" onClick={() => void copy(transferLink(code), "enlace")}>Copiar enlace</button>
              <button className="btn ghost" onClick={() => void copy(code, "codigo")}>Copiar código</button>
              <button className="btn ghost" onClick={() => void makeCode()}>Actualizar</button>
              {copied === "enlace" && <span className="good small">Enlace copiado</span>}
              {copied === "codigo" && <span className="good small">Código copiado</span>}
              {copied === "error" && <span className="bad small">No se pudo copiar: selecciona el código a mano</span>}
            </div>
            <textarea readOnly className="export" value={code} onFocus={(e) => e.currentTarget.select()} />
            <div className="small muted">
              Ábrelo en el otro dispositivo (mándatelo por WhatsApp o correo). El enlace guarda la partida tal como está ahora: si
              sigues jugando aquí, crea uno nuevo.
            </div>
          </>
        )}
      </div>

      <details className="transfer">
        <summary>Cargar una partida con un código</summary>
        <textarea className="export" placeholder="Pega aquí el código o el enlace de partida" value={paste} onChange={(e) => setPaste(e.target.value)} />
        <div className="row">
          <button className="btn" disabled={!paste.trim()} onClick={() => void load()}>Cargar y sustituir esta partida</button>
          {pasteErr && <span className="bad small">{pasteErr}</span>}
        </div>
      </details>

      {!confirm ? (
        <button className="btn ghost" onClick={() => setConfirm(true)}>Empezar una partida nueva…</button>
      ) : (
        <div className="row">
          <span className="bad small">Se borrará esta partida{s.status === "nube" ? " (también de la nube)" : ""}.</span>
          <button className="btn danger" onClick={onReset}>Sí, borrar y empezar</button>
          <button className="btn ghost" onClick={() => setConfirm(false)}>No</button>
        </div>
      )}
    </section>
  );
}
