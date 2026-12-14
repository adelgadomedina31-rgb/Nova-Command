/**
 * Menú lateral (vertical) del juego, al estilo de OGame o EVE: grupos de
 * secciones con iconos, plegable a solo iconos en escritorio y como cajón
 * deslizante en el móvil. Cada asentamiento muestra solo lo que tiene
 * sentido en él: una luna no tiene investigación ni astillero de naves.
 */
import { visibleRaids, type GameState, type Planet } from "@nova/engine";

export type Tab =
  | "planeta" | "energia" | "investigacion" | "astillero" | "defensa" | "municion" | "dique" | "academia"
  | "flotas" | "guardia" | "galaxia" | "movimientos" | "mercado" | "informes" | "partida"
  | "piratas" | "sucesos" | "mundos" | "diplomacia";

type Item = { id: Tab; label: string; icon: keyof typeof ICONS };

const ICONS = {
  planet: <><circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><ellipse cx="12" cy="12" rx="10.5" ry="3.4" fill="none" stroke="currentColor" strokeWidth="1.5" transform="rotate(-20 12 12)" /></>,
  moon: <path d="M15.5 3.5a8.5 8.5 0 1 0 5 15 7 7 0 0 1-5-15z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  flask: <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3M7.5 15h9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  ship: <path d="M12 2l3 7 6 3-6 3-3 7-3-7-6-3 6-3z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  shield: <path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  ammo: <><rect x="5" y="9" width="4" height="12" rx="1" fill="none" stroke="currentColor" strokeWidth="1.7" /><rect x="10.5" y="9" width="4" height="12" rx="1" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M5 9l2-5 2 5M10.5 9l2-5 2 5M17 21V11l2-4 2 4v10" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></>,
  dock: <><path d="M12 3v15M8 7h8M5 13a7 7 0 0 0 14 0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /><circle cx="12" cy="3.5" r="1.5" fill="currentColor" /></>,
  cap: <path d="M2 9l10-5 10 5-10 5zM6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />,
  fleet: <path d="M3 17l6-2 3-8 3 8 6 2-9 3zM12 7V3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />,
  galaxy: <><circle cx="12" cy="12" r="2" fill="currentColor" /><path d="M12 4c5 0 8 3 8 6M12 20c-5 0-8-3-8-6M20 14c0 3-3 6-7 6M4 10c0-3 3-6 7-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></>,
  moves: <path d="M4 7h13l-3-3M20 17H7l3 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  report: <path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />,
  gear: <><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></>,
  market: <path d="M4 9l2-5h12l2 5M4 9h16v11H4zM9 20v-6h6v6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  bolt: <path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  skull: <><path d="M5 11a7 7 0 1 1 14 0v3l-2 1v3H7v-3l-2-1z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /><circle cx="9.3" cy="11.5" r="1.5" fill="currentColor" /><circle cx="14.7" cy="11.5" r="1.5" fill="currentColor" /></>,
  radar: <><circle cx="12" cy="12" r="2" fill="currentColor" /><path d="M8 8a5.6 5.6 0 0 0 0 8M16 8a5.6 5.6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17" fill="none" stroke="currentColor" strokeWidth="1.6" /></>,
  hands: <><path d="M3 12l4-4 4 3 3-3 4 2 3 4-6 5-3-2-3 2z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /><path d="M10 14l2 2M13 13l2 2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></>,
  chevron: <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
};

export function Icon({ name, size = 20 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg className="ico" viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

/** Secciones de un asentamiento, agrupadas. */
export function navGroups(p: Planet): { title: string; items: Item[] }[] {
  const kind = p.kind ?? "planeta";
  const home: Item = { id: "planeta", label: kind === "luna" ? "Luna" : kind === "puesto" ? "Puesto avanzado" : "Planeta", icon: kind === "luna" ? "moon" : "planet" };
  const energy: Item = { id: "energia", label: "Energía y hélix", icon: "bolt" };
  const prod: Item[] =
    kind === "planeta"
      ? [
          { id: "astillero", label: "Astillero", icon: "ship" },
          { id: "defensa", label: "Centro de defensa", icon: "shield" },
          { id: "municion", label: "Munición", icon: "ammo" },
          { id: "academia", label: "Academia", icon: "cap" },
        ]
      : kind === "luna"
        ? [
            { id: "dique", label: "Dique lunar", icon: "dock" },
            { id: "defensa", label: "Centro de defensa", icon: "shield" },
            { id: "municion", label: "Munición", icon: "ammo" },
          ]
        : [
            { id: "defensa", label: "Centro de defensa", icon: "shield" },
            { id: "municion", label: "Munición", icon: "ammo" },
          ];
  return [
    { title: kind === "planeta" ? "Planeta" : kind === "luna" ? "Luna" : "Puesto", items: kind === "planeta" ? [home, energy, { id: "investigacion", label: "Investigación", icon: "flask" }] : [home, energy] },
    { title: "Producción", items: prod },
    {
      title: "Flotas",
      items: [
        { id: "flotas", label: "Flotas", icon: "fleet" },
        ...(kind === "planeta" ? [{ id: "guardia" as Tab, label: "Defensa planetaria", icon: "shield" as const }] : []),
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
        { id: "informes", label: "Informes", icon: "report" },
        { id: "partida", label: "Partida", icon: "gear" },
      ],
    },
  ];
}

export const tabAllowed = (p: Planet, tab: Tab) => navGroups(p).some((g) => g.items.some((i) => i.id === tab));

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
    if (id === "dique" && planet.production.dique_lunar.length > 0) return { kind: "dot" };
    if (id === "academia" && planet.academy.length > 0) return { kind: "dot" };
    if (id === "piratas" && visibleRaids(game).length > 0) return { kind: "alert" };
    if (id === "sucesos") {
      const n = (game.world?.events ?? []).filter((e) => !e.done).length;
      return n > 0 ? { kind: "count", n } : null;
    }
    if (id === "guardia" && visibleRaids(game).some((r) => r.planetId === planet.id)) return { kind: "alert" };
    if (id === "movimientos" && game.missions.length > 0) return { kind: "count", n: game.missions.length };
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
                return (
                  <button
                    key={it.id}
                    className={`nav-item ${tab === it.id ? "on" : ""}`}
                    onClick={() => {
                      props.onTab(it.id);
                      props.onClose();
                    }}
                    title={props.collapsed ? it.label : undefined}
                  >
                    <Icon name={it.icon} />
                    <span className="nav-label">{it.label}</span>
                    {b?.kind === "count" && <span className="count">{b.n}</span>}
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
