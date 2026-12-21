/**
 * Fase 10 · Cabecera en dos niveles, selector de mundos y barra inferior del
 * móvil.
 *
 * Nivel 1 (siempre visible): cada recurso con lo que hay, su flujo por hora y
 * una barra hacia el tope con aviso de color (ámbar al 85 %, rojo lleno o en
 * déficit) y un escudo si lo guardado está a salvo de un saqueo.
 * Nivel 2 (se despliega): actual / máximo / protegido, tiempo hasta llenarse
 * o vaciarse y las cuatro categorías de almacén.
 */
import { useEffect, useRef, useState } from "react";
import {
  BIOMES, SETTLEMENT_NAMES, STORE_CATS, STORE_CAT_NAMES, batteriesOf, batteryCapacity, bunkerCapacity, capacities, creditRates, helixCapacity,
  population, productionRates, storeCapacity, storeUsed, unpaid, vaultProtected, visibleRaids,
  type BiomeId, type GameState, type Planet, type Resources,
} from "@nova/engine";
import { ChevronDown, ChevronLeft, ChevronRight, Shield } from "lucide-react";
import { compact, duration, num, signed } from "./format";
import { EnergyIcon, GoodIcon, ResIcon } from "./res";
import { HUD_NEAR, hudStatus, stepWorld, worldGroups, worstLevel, WORLD_GROUP_NAMES, type HudLevel, type HudStatus } from "./hud";
import { Icon, type Tab } from "./nav";

const LEVEL_TEXT: Record<HudLevel, string> = { ok: "", near: "casi lleno", full: "lleno", deficit: "en déficit" };

type Tile = {
  key: string;
  label: string;
  icon: React.ReactNode;
  value: string;
  flow: string;
  st: HudStatus;
  cls: string;
  /** Filas del detalle (nivel 2). */
  rows: [string, React.ReactNode][];
  /** Texto corto bajo el valor cuando hay aviso. */
  alert?: string;
};

function tilesOf(game: GameState, planet: Planet): Tile[] {
  const ctx = { speed: game.speed, research: game.research, state: game };
  const rates = productionRates(planet, ctx);
  const cap = capacities(planet);
  const bunk = bunkerCapacity(planet);
  const safeGoods = vaultProtected(planet);
  const items: { k: keyof Resources; label: string; cls: string }[] = [
    { k: "ferrita", label: "Ferrita", cls: "fe" },
    { k: "silicio", label: "Silicio", cls: "si" },
    { k: "helio3", label: "Helio-3", cls: "he" },
  ];
  const out: Tile[] = items.map(({ k, label, cls }) => {
    const have = planet.resources[k];
    const rate = rates.perHour[k];
    const guarded = Math.min(have, bunk[k]);
    const st = hudStatus(have, cap[k], rate, guarded);
    return {
      key: k, label, cls, icon: <ResIcon r={k} size={40} />, value: num(have), flow: `${signed(rate)}/h`, st,
      rows: [
        ["Flujo neto", `${signed(rate)}/h`],
        ["Actual / máximo", `${num(have)} / ${num(cap[k])}`],
        ["Protegido (búnker)", `${num(bunk[k])}${bunk[k] > 0 ? ` · ${Math.round(st.safe * 100)} % de lo que hay` : ""}`],
        [st.level === "full" ? "Lleno" : "Se llena en", st.level === "full" ? "no se produce más" : st.fillMs != null ? duration(st.fillMs) : st.emptyMs != null ? `baja: se acaba en ${duration(st.emptyMs)}` : "no sube"],
      ],
    };
  });
  // Energía: el balance; la batería hace de "almacén".
  const e = rates.energy;
  const bat = batteriesOf(planet);
  const batCap = batteryCapacity(planet);
  const net = e.produced - e.consumed;
  const enSt: HudStatus = {
    ...hudStatus(bat, batCap, 0),
    level: e.ratio < 1 ? "deficit" : net < 0 && e.fromBattery ? "near" : "ok",
  };
  out.push({
    key: "energia", label: "Energía", cls: "en", icon: <EnergyIcon size={40} />, value: num(net),
    flow: e.ratio < 1 ? `rinde ${Math.round(e.ratio * 100)} %` : e.fromBattery ? "tirando de baterías" : `${num(e.consumed)} / ${num(e.produced)}`,
    st: enSt, alert: e.ratio < 1 ? `déficit · rinde ${Math.round(e.ratio * 100)} %` : undefined,
    rows: [
      ["Producida", num(e.produced)],
      ["Usada", num(e.consumed)],
      ["Rendimiento", e.ratio < 1 ? `${Math.round(e.ratio * 100)} % · todo va más lento` : "100 %"],
      ["Baterías", `${num(bat)} / ${num(batCap)}`],
    ],
  });
  // Créditos: sin tope; avisa si el mantenimiento no se paga.
  const cr = creditRates(game);
  const unpaidNow = unpaid(game);
  const crSt = hudStatus(game.credits, Infinity, cr.net);
  out.push({
    key: "creditos", label: "Créditos", cls: "cr", icon: <CreditGlyph />, value: num(game.credits), flow: unpaidNow ? "sin mantenimiento" : `${signed(cr.net)}/h`,
    st: unpaidNow ? { ...crSt, level: "deficit" } : crSt, alert: unpaidNow ? "sin mantenimiento" : undefined,
    rows: [
      ["Impuestos", `+${num(cr.taxes)}/h`],
      ["Mantenimiento", `−${num(cr.upkeep)}/h`],
      ["Neto", `${signed(cr.net)}/h`],
      ["Se acaban en", crSt.emptyMs != null ? duration(crSt.emptyMs) : "no bajan"],
    ],
  });
  // Hélix: el combustible; lo protege la Bóveda.
  const hx = planet.goods?.helix ?? 0;
  const hxCap = helixCapacity(planet);
  const hxSt = hudStatus(hx, hxCap, rates.helix, safeGoods.helix ?? 0);
  out.push({
    key: "helix", label: "Hélix", cls: "hx", icon: <GoodIcon g="helix" size={36} />, value: num(hx), flow: `${signed(rates.helix)}/h`, st: hxSt,
    rows: [
      ["Flujo neto", `${signed(rates.helix)}/h`],
      ["Actual / máximo", `${num(hx)} / ${num(hxCap)}`],
      ["Protegido (Bóveda)", num(safeGoods.helix ?? 0)],
      [hxSt.level === "full" ? "Lleno" : "Se llena en", hxSt.level === "full" ? "el depósito no admite más" : hxSt.fillMs != null ? duration(hxSt.fillMs) : hxSt.emptyMs != null ? `baja: se acaba en ${duration(hxSt.emptyMs)}` : "no sube"],
      ["Población", num(population(planet))],
    ],
  });
  return out;
}

function CreditGlyph() {
  return (
    <span className="glyph g-creditos" aria-hidden>
      <svg viewBox="0 0 24 24" width="26" height="26">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M15 8.5a4 4 0 1 0 0 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </span>
  );
}

const DETAIL_KEY = "nova-command/cabecera";

/** Cabecera de recursos en dos niveles. */
export function ResourceBar({ game, planet }: { game: GameState; planet: Planet }) {
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(DETAIL_KEY) === "abierta"; } catch { return false; }
  });
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try { localStorage.setItem(DETAIL_KEY, next ? "abierta" : "plegada"); } catch { /* sin almacenamiento */ }
  };
  const tiles = tilesOf(game, planet);
  const cats = STORE_CATS.map((c) => {
    const cap = storeCapacity(planet, c);
    const have = storeUsed(planet, c);
    return { c, cap, have, st: hudStatus(have, cap, 0) };
  });
  const storeWorst = worstLevel(cats.map((x) => x.st.level));
  const worst = worstLevel([...tiles.map((t) => t.st.level), storeWorst]);
  const alerts = tiles.filter((t) => t.st.level !== "ok").length + cats.filter((x) => x.st.level !== "ok").length;
  return (
    <div className={`hud ${open ? "open" : ""}`}>
      <div className="resbar hud-l1">
        {tiles.map((t) => (
          <button key={t.key} className={`res ${t.cls} lv-${t.st.level}`} onClick={toggle} aria-expanded={open} title={`${t.label}: ${t.rows.map(([k, v]) => `${k} ${typeof v === "string" ? v : ""}`).join(" · ")}`}>
            {t.icon}
            <div className="res-txt">
              <div className="lbl">{t.label}{t.st.level !== "ok" && <span className={`hud-flag lv-${t.st.level}`}>{LEVEL_TEXT[t.st.level]}</span>}</div>
              <div className="val">{t.value}</div>
              <div className="sub">{t.flow}</div>
            </div>
            {t.st.safe >= 0.999 && t.key !== "energia" && t.key !== "creditos" && (t.key === "helix" ? (planet.goods?.helix ?? 0) > 0 : planet.resources[t.key as keyof Resources] > 0) && (
              <Shield className="hud-safe" size={12} aria-label="Todo a salvo de un saqueo" />
            )}
            {t.key !== "creditos" && <span className="hud-fill" aria-hidden><span style={{ width: `${Math.round(t.st.fill * 100)}%` }} /></span>}
          </button>
        ))}
        <button className={`res hud-more lv-${storeWorst}`} onClick={toggle} aria-expanded={open} aria-label={open ? "Ocultar el detalle" : "Ver el detalle de recursos y almacenes"}>
          <div className="res-txt">
            <div className="lbl">Almacenes</div>
            <div className="hud-mini">
              {cats.map((x) => (
                <span key={x.c} className={`hud-mini-bar lv-${x.st.level}`} title={`${STORE_CAT_NAMES[x.c]}: ${num(x.have)} / ${num(x.cap)}`}><span style={{ height: `${Math.round(x.st.fill * 100)}%`, ["--w" as string]: `${Math.round(x.st.fill * 100)}%` }} /></span>
              ))}
            </div>
            <div className="sub">{alerts > 0 ? <span className={`lv-text lv-${worst}`}>{alerts} {alerts === 1 ? "aviso" : "avisos"}</span> : "detalle"} <ChevronDown size={12} className={`hud-chev ${open ? "up" : ""}`} /></div>
          </div>
        </button>
      </div>
      {open && (
        <div className="hud-l2" role="region" aria-label="Detalle de recursos">
          {tiles.map((t) => (
            <div key={t.key} className={`hud-card ${t.cls} lv-${t.st.level}`}>
              <div className="hud-card-head">{t.icon}<b>{t.label}</b>{t.st.level !== "ok" && <span className={`hud-flag lv-${t.st.level}`}>{t.alert ?? LEVEL_TEXT[t.st.level]}</span>}</div>
              {t.key !== "creditos" && (
                <div className="hud-bar" aria-hidden>
                  <span className="hud-bar-fill" style={{ width: `${Math.round(t.st.fill * 100)}%` }} />
                  {t.st.safe > 0 && t.st.safe < 1 && <span className="hud-bar-safe" style={{ width: `${Math.round(t.st.fill * t.st.safe * 100)}%` }} />}
                  <i style={{ left: `${HUD_NEAR * 100}%` }} />
                </div>
              )}
              {t.rows.map(([k, v]) => (
                <div key={k} className="hud-row small"><span className="muted">{k}</span><span className="mono">{v}</span></div>
              ))}
            </div>
          ))}
          <div className="hud-card stores">
            <div className="hud-card-head"><b>Almacenes de bienes</b></div>
            {cats.map((x) => (
              <div key={x.c} className={`hud-row small lv-${x.st.level}`}>
                <span>{STORE_CAT_NAMES[x.c]}</span>
                <span className={`bar thin ${x.st.level === "full" ? "full" : x.st.level === "near" ? "near" : ""}`}><span style={{ width: `${Math.round(x.st.fill * 100)}%` }} /></span>
                <span className="mono">{compact(x.have)} / {compact(x.cap)}</span>
              </div>
            ))}
            <div className="small muted">Ámbar desde el {Math.round(HUD_NEAR * 100)} %; rojo lleno (se frena lo que lo llena) o en déficit.</div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────── Selector de mundos ───────────── */

const BIOME_SHAPE: Record<BiomeId, React.ReactNode> = {
  ferrico: <path d="M12 3l7.5 4.5v9L12 21l-7.5-4.5v-9z M12 3v18 M4.5 7.5l15 9" />,
  siliceo: <path d="M12 2.5l5 6.5-5 12.5-5-12.5z M7 9h10" />,
  volatil: <><path d="M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z" /><path d="M9 15c1.5 1 4.5 1 6 0" /></>,
  equilibrado: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17 M12 3.5c3 3 3 14 0 17 M12 3.5c-3 3-3 14 0 17" /></>,
};
const BIOME_COLOR: Record<BiomeId, string> = { ferrico: "#e0875a", siliceo: "#8fc8ff", volatil: "#4ff0c8", equilibrado: "#9ad0a2" };

/** Icono del mundo: su bioma (colonias), una luna o una antena (puestos). */
export function WorldIcon({ p, home, size = 18 }: { p: Planet; home?: boolean; size?: number }) {
  if (p.kind === "luna") return <span className="wicon w-luna" style={{ width: size, height: size }}><Icon name="moon" size={size} /></span>;
  if (p.kind === "puesto") return <span className="wicon w-puesto" style={{ width: size, height: size }}><Icon name="radar" size={size} /></span>;
  const b = p.biome;
  const color = b ? BIOME_COLOR[b] : "#c9d4e6";
  return (
    <span className={`wicon ${home ? "w-home" : ""}`} style={{ width: size, height: size, color }} title={b ? `Bioma ${BIOMES[b].name.toLowerCase()}` : undefined}>
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
        <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">{b ? BIOME_SHAPE[b] : <circle cx="12" cy="12" r="8" />}</g>
        {home && <path d="M12 0.8l1.4 2.6 2.9.4-2.1 2 .5 2.9L12 7.4 9.3 8.7l.5-2.9-2.1-2 2.9-.4z" fill="#ffd27a" />}
      </svg>
    </span>
  );
}

const coordsOf = (p: Planet) => `${p.coords.galaxy}:${p.coords.system}:${p.coords.position}`;

/** Selector de mundos: botón con el actual, flechas anterior/siguiente y lista por grupos. */
export function WorldPicker({ game, value, onChange }: { game: GameState; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent | TouchEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", off);
    document.addEventListener("touchstart", off);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("touchstart", off); window.removeEventListener("keydown", esc); };
  }, [open]);
  const cur = game.planets.find((p) => p.id === value) ?? game.planets[0]!;
  if (game.planets.length <= 1) return <div className="world-pick single"><WorldIcon p={cur} home /><b>{cur.name}</b><span className="mono muted small hide-sm">[{coordsOf(cur)}]</span></div>;
  const raided = new Set(visibleRaids(game).map((r) => r.planetId));
  const blocked = new Set((game.blockades ?? []).map((b) => b.planetId));
  const go = (id: string) => { onChange(id); setOpen(false); };
  return (
    <div className="world-pick" ref={box}>
      <button className="icon-btn wp-step" onClick={() => onChange(stepWorld(game, game.planets, cur.id, -1))} aria-label="Mundo anterior"><ChevronLeft size={18} /></button>
      <button className={`wp-current ${open ? "on" : ""}`} onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} aria-label="Cambiar de mundo">
        <WorldIcon p={cur} home={cur.id === game.homeId} size={20} />
        <span className="wp-name">{cur.name}</span>
        <span className="mono muted small hide-sm">[{coordsOf(cur)}]</span>
        {(raided.has(cur.id) || blocked.has(cur.id)) && <span className="dot bad-dot" />}
        <ChevronDown size={16} className={`hud-chev ${open ? "up" : ""}`} />
      </button>
      <button className="icon-btn wp-step" onClick={() => onChange(stepWorld(game, game.planets, cur.id, 1))} aria-label="Mundo siguiente"><ChevronRight size={18} /></button>
      {open && (
        <div className="wp-list" role="listbox" aria-label="Tus mundos">
          {worldGroups(game, game.planets).map((g) => (
            <div key={g.group} className="wp-group">
              <div className="nav-title">{WORLD_GROUP_NAMES[g.group]} · {g.planets.length}</div>
              {g.planets.map((p) => {
                const st = tilesOf(game, p).filter((t) => t.st.level !== "ok");
                return (
                  <button key={p.id} role="option" aria-selected={p.id === cur.id} className={`wp-item ${p.id === cur.id ? "on" : ""}`} onClick={() => go(p.id)}>
                    <WorldIcon p={p} home={p.id === game.homeId} size={22} />
                    <span className="wp-txt">
                      <b>{p.name}</b>
                      <span className="small muted">
                        [{coordsOf(p)}] · {p.id === game.homeId ? "capital" : SETTLEMENT_NAMES[p.kind].toLowerCase()}
                        {p.biome && p.kind !== "luna" ? ` · ${BIOMES[p.biome].name.toLowerCase()}` : ""}
                      </span>
                    </span>
                    <span className="wp-flags">
                      {raided.has(p.id) && <span className="chip bad-chip" title="Incursión en camino">incursión</span>}
                      {blocked.has(p.id) && <span className="chip bad-chip" title="Bloqueo orbital">bloqueo</span>}
                      {st.length > 0 && <span className={`chip lv-chip lv-${worstLevel(st.map((t) => t.st.level))}`} title={st.map((t) => `${t.label} ${LEVEL_TEXT[t.st.level]}`).join(" · ")}>{st.length} {st.length === 1 ? "aviso" : "avisos"}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ───────────── Barra inferior del móvil ───────────── */

const DOCK: { id: Tab | "menu"; label: string; icon: Parameters<typeof Icon>[0]["name"] }[] = [
  { id: "planeta", label: "Mundo", icon: "planet" },
  { id: "flotas", label: "Flotas", icon: "fleet" },
  { id: "galaxia", label: "Galaxia", icon: "galaxy" },
  { id: "informes", label: "Informes", icon: "report" },
  { id: "menu", label: "Más", icon: "chevron" },
];

/** Barra de navegación fija abajo (solo móvil, < 768 px): lo más usado a un toque y el menú completo. */
export function MobileDock({ game, tab, onTab, onMenu }: { game: GameState; tab: Tab; onTab: (t: Tab) => void; onMenu: () => void }) {
  const unread = game.reports.filter((r) => !r.read).length;
  const raids = visibleRaids(game).length;
  return (
    <nav className="mdock" aria-label="Navegación rápida">
      {DOCK.map((d) => {
        const on = d.id === tab;
        const badge = d.id === "informes" && unread > 0 ? unread : d.id === "flotas" && game.missions.length > 0 ? game.missions.length : 0;
        return (
          <button key={d.id} className={`mdock-item ${on ? "on" : ""}`} onClick={() => (d.id === "menu" ? onMenu() : onTab(d.id))} aria-current={on ? "page" : undefined}>
            {d.id === "menu" ? <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden><path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg> : <Icon name={d.icon} size={20} />}
            <span>{d.label}</span>
            {badge > 0 && <span className="count">{badge > 99 ? "99+" : badge}</span>}
            {d.id === "planeta" && raids > 0 && <span className="dot bad-dot" />}
          </button>
        );
      })}
    </nav>
  );
}
