/**
 * Menú lateral (vertical) del juego, al estilo de OGame o EVE: grupos de
 * secciones con iconos, plegable a solo iconos en escritorio y como cajón
 * deslizante en el móvil. Cada asentamiento muestra solo lo que tiene
 * sentido en él: una luna no tiene investigación ni astillero de naves.
 */
import {
  Anchor, ArrowLeftRight, Bomb, ChevronLeft, Factory, FileText, FlaskConical, Globe, GraduationCap, Handshake, Lock, Moon, Navigation, Orbit, Radar,
  Rocket, Settings, Wrench, ShieldCheck, ShieldHalf, Skull, Sparkles, Store, Truck, Zap, type LucideIcon,
} from "lucide-react";
import { BUILDINGS, CENTER_OF, OUTPOST_INDUSTRY, canHostFleet, placementLock, visibleRaids, type BuildingId, type GameState, type Planet } from "@nova/engine";

export type Tab =
  | "planeta" | "energia" | "industria" | "investigacion" | "astillero" | "defensa" | "municion" | "dique" | "academia"
  | "flotas" | "guardia" | "galaxia" | "movimientos" | "mercado" | "logistica" | "informes" | "partida"
  | "piratas" | "sucesos" | "mundos" | "diplomacia";

type Item = { id: Tab; label: string; icon: keyof typeof ICONS };

const ICONS = {
  planet: Orbit, moon: Moon, flask: FlaskConical, ship: Rocket, shield: ShieldHalf, guard: ShieldCheck, ammo: Bomb, dock: Anchor,
  cap: GraduationCap, fleet: Navigation, galaxy: Sparkles, moves: ArrowLeftRight, report: FileText, gear: Settings, market: Store,
  wrench: Wrench, bolt: Zap, factory: Factory, truck: Truck, skull: Skull, radar: Radar, globe: Globe, hands: Handshake, chevron: ChevronLeft,
} satisfies Record<string, LucideIcon>;

/** Icono del menú y la cabecera (lucide-react, trazo técnico uniforme). */
export function Icon({ name, size = 20 }: { name: keyof typeof ICONS; size?: number }) {
  const C = ICONS[name];
  return <C className="ico ico-l" size={size} aria-hidden />;
}

/** Secciones de un asentamiento, agrupadas. */
export function navGroups(p: Planet): { title: string; items: Item[] }[] {
  const kind = p.kind ?? "planeta";
  const home: Item = { id: "planeta", label: kind === "luna" ? "Luna" : kind === "puesto" ? "Puesto avanzado" : "Planeta", icon: kind === "luna" ? "moon" : "planet" };
  const energy: Item = { id: "energia", label: "Energía y hélix", icon: "bolt" };
  const industry: Item = { id: "industria", label: "Industria", icon: "factory" };
  const prod: Item[] =
    kind === "planeta"
      ? [
          { id: "astillero", label: "Astillero", icon: "ship" },
          { id: "dique", label: "Reparaciones", icon: "wrench" },
          { id: "defensa", label: "Centro de defensa", icon: "shield" },
          { id: "municion", label: "Munición y celdas", icon: "ammo" },
          { id: "academia", label: "Academia", icon: "cap" },
        ]
      : kind === "luna"
        ? [
            { id: "dique", label: "Dique lunar", icon: "dock" },
            { id: "defensa", label: "Centro de defensa", icon: "shield" },
            { id: "municion", label: "Munición y celdas", icon: "ammo" },
          ]
        : [
            { id: "defensa", label: "Centro de defensa", icon: "shield" },
            { id: "municion", label: "Munición y celdas", icon: "ammo" },
          ];
  return [
    {
      title: "Asentamiento",
      items: kind === "planeta" ? [home, energy, industry, { id: "investigacion", label: "Investigación", icon: "flask" }] : kind === "luna" || (kind === "puesto" && !!p.biome && OUTPOST_INDUSTRY[p.biome].length > 0) ? [home, energy, industry] : [home, energy],
    },
    { title: "Producción", items: prod },
    {
      title: "Flotas",
      items: [
        { id: "flotas", label: "Flotas", icon: "fleet" },
        ...(kind === "planeta" ? [{ id: "guardia" as Tab, label: "Defensa planetaria", icon: "guard" as const }] : []),
        { id: "movimientos", label: "Movimientos", icon: "moves" },
      ],
    },
    {
      title: "Universo",
      items: [
        { id: "galaxia", label: "Galaxia", icon: "galaxy" },
        { id: "piratas", label: "Piratas", icon: "skull" },
        { id: "sucesos", label: "Sucesos", icon: "radar" },
        { id: "mundos", label: "Mundos vecinos", icon: "globe" },
        { id: "diplomacia", label: "Diplomacia", icon: "hands" },
      ],
    },
    {
      title: "Imperio",
      items: [
        { id: "mercado", label: "Mercado", icon: "market" },
        { id: "logistica", label: "Logística", icon: "truck" },
        { id: "informes", label: "Informes", icon: "report" },
        { id: "partida", label: "Partida", icon: "gear" },
      ],
    },
  ];
}

/** Edificios que abren cada sección: con uno basta y, si no hay ninguno, el primero es el que se pide. */
const TAB_NEEDS: Partial<Record<Tab, BuildingId[]>> = {
  energia: ["central_termica", "parque_eolico", "represa_hidro", "planta_helix", "refineria", "banco_baterias", "planta_baterias"],
  industria: ["fundicion", "refineria", "laminadora", "planta_electromagnetica", "fabrica_componentes", "extractor_menas", "extractor_raros"],
  investigacion: ["laboratorio"],
  astillero: ["hangar", "astillero_pequeno", "astillero_mediano", "astillero_orbital"],
  dique: ["dique_reparacion", "dique_lunar"],
  defensa: ["centro_defensa"],
  municion: ["fabrica_municion", "cargador_celdas"],
  academia: ["academia"],
};

/**
 * Edificio que falta para abrir una sección en una luna, colonia o puesto
 * (null si ya está abierta). La capital lo tiene todo a la vista.
 */
export function tabLock(p: Planet, tab: Tab, homeId: string): BuildingId | null {
  if (p.id === homeId || !navGroups(p).some((g) => g.items.some((i) => i.id === tab))) return null;
  const center = CENTER_OF[p.kind];
  const own: Tab[] = ["flotas", "guardia"];
  const needs = TAB_NEEDS[tab];
  if (!needs && !own.includes(tab)) return null;
  // Lo que ya hay aquí (naves, defensas) se tiene que poder manejar siempre.
  const some = (r: Record<string, number>) => Object.values(r).some((n) => n > 0);
  if (own.includes(tab) && (some(p.ships) || p.damaged.length > 0)) return null;
  if (tab === "defensa" && (some(p.defenses) || some(p.wrecked ?? {}))) return null;
  if ((p.buildings[center] ?? 0) <= 0) return center;
  if (tab === "flotas") return canHostFleet(p) ? null : p.kind === "luna" ? "dique_lunar" : "muelle_atraque";
  if (!needs) return null;
  const here = needs.filter((b) => !placementLock(p, b));
  return here.some((b) => (p.buildings[b] ?? 0) > 0) ? null : here[0] ?? null;
}

export const tabAllowed = (p: Planet, tab: Tab, homeId: string) => navGroups(p).some((g) => g.items.some((i) => i.id === tab)) && !tabLock(p, tab, homeId);

export function SideNav(props: {
  game: GameState;
  planet: Planet;
  tab: Tab;
  onTab: (t: Tab) => void;
  collapsed: boolean;
  onCollapse: () => void;
  open: boolean;
  onClose: () => void;
}) {
  const { game, planet, tab } = props;
  const unread = game.reports.filter((r) => !r.read).length;
  const badge = (id: Tab): { kind: "dot" | "count" | "alert"; n?: number } | null => {
    if (id === "investigacion" && game.researchQueue.length > 0) return { kind: "dot" };
    if (id === "astillero" && ["hangar", "astillero_pequeno", "astillero_mediano", "astillero_orbital"].some((f) => planet.production[f as "hangar"].length > 0)) return { kind: "dot" };
    if (id === "defensa" && planet.production.centro_defensa.length > 0) return { kind: "dot" };
    if (id === "municion" && planet.production.fabrica_municion.length > 0) return { kind: "dot" };
    if (id === "dique" && (planet.production.dique_lunar.length > 0 || planet.production.dique_reparacion.length > 0)) return { kind: "dot" };
    if (id === "dique" && planet.damaged.length > 0) return { kind: "count", n: planet.damaged.length };
    if (id === "academia" && planet.academy.length > 0) return { kind: "dot" };
    if (id === "piratas" && visibleRaids(game).length > 0) return { kind: "alert" };
    if (id === "sucesos") {
      const n = (game.world?.events ?? []).filter((e) => !e.done).length;
      return n > 0 ? { kind: "count", n } : null;
    }
    if (id === "guardia" && visibleRaids(game).some((r) => r.planetId === planet.id)) return { kind: "alert" };
    if (id === "movimientos" && game.missions.length > 0) return { kind: "count", n: game.missions.length };
    if (id === "logistica") {
      const paused = game.routes.filter((r) => r.active && r.missionId == null && r.pause && r.pause.reason !== "nada").length;
      return paused > 0 ? { kind: "alert" } : null;
    }
    if (id === "informes" && unread > 0) return { kind: "count", n: unread };
    if (id === "mercado" && (game.market?.orders.length || game.contracts?.some((c) => c.status === "activo"))) return { kind: "dot" };
    return null;
  };
  return (
    <>
      <div className={`nav-scrim ${props.open ? "show" : ""}`} onClick={props.onClose} aria-hidden />
      <aside className={`sidenav ${props.collapsed ? "collapsed" : ""} ${props.open ? "open" : ""}`} aria-label="Menú">
        <div className="sidenav-head">
          <div className="brand">{props.collapsed ? "NC" : "NOVA COMMAND"}</div>
          <button className="icon-btn collapse-btn" onClick={props.onCollapse} aria-label={props.collapsed ? "Desplegar menú" : "Plegar menú"} title={props.collapsed ? "Desplegar menú" : "Plegar menú"}>
            <span className={props.collapsed ? "flip" : ""}><Icon name="chevron" size={18} /></span>
          </button>
        </div>
        <nav className="sidenav-body">
          {navGroups(planet).map((g) => (
            <div key={g.title} className="nav-group">
              <div className="nav-title">{g.title}</div>
              {g.items.map((it) => {
                const b = badge(it.id);
                const lock = tabLock(planet, it.id, game.homeId);
                return (
                  <button
                    key={it.id}
                    className={`nav-item ${tab === it.id ? "on" : ""} ${lock ? "locked" : ""}`}
                    onClick={() => {
                      props.onTab(it.id);
                      props.onClose();
                    }}
                    title={lock ? `${it.label}: construye ${BUILDINGS[lock].name}` : props.collapsed ? it.label : undefined}
                  >
                    <Icon name={it.icon} />
                    <span className="nav-label">{it.label}{lock && <span className="nav-need">Falta {BUILDINGS[lock].name}</span>}</span>
                    {lock && <Lock className="nav-lock" size={14} aria-hidden />}
                    {!lock && b?.kind === "count" && <span className="count">{b.n}</span>}
                    {b?.kind === "dot" && <span className="dot" />}
                    {b?.kind === "alert" && <span className="dot bad-dot" />}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
}
