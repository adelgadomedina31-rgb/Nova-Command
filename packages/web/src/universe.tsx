/**
 * Universo: Piratas (nidos, señales, carteles «Se busca», cautivos e
 * incursiones), Sucesos (lo que pasa solo cerca de tus planetas) y Mundos
 * vecinos (planetas NPC de grupos independientes).
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  NEST_TYPES, NPC_WORLD_KINDS, PIRATE_TIERS, TERRAINS, WORLD, WORLD_CATS, WORLD_EVENTS, ITEM_NAMES,
  acceptRepair, buyFromMerchant, captiveNest, constellationName, constellationOf, eventRoles, eventTarget, gapToEmpire, incomingRaids,
  isWarship, legOf, nestSignal, nestVisible, officerExp, officerTitle, payRansom, scanAdvice, securityAt, sensorRange, sysGap, unitCost,
  type BattleReport, type Coords, type GameState, type MissionKind, type MissionTarget, type NestTypeId, type NpcWorld, type PirateNest,
  type Planet, type WorldEvent, type WorldEventCat, type WorldEventKind,
  RAID_SIZE_NAMES, raidIntel, raidWho, DIPLO, TEMPERS, EMBASSY, embassyLevel, DIPLO_STATUS, diploStatus, eventShipsKnown, seenFleet, seenNest, seenRaid, seenWorld,
} from "@nova/engine";
import { AdaptNote, PowerTag } from "./galaxy/power-tag";
import { NumInput, type Act } from "./common";
import { clock, compact, duration, num } from "./format";
import { Amts, GoodsLine, ItemIcon, UnitIcon } from "./res";
import { MissionComposer, type Plan } from "./military";
import { ScanPanel } from "./defense";
import { SECURITY_TEXT } from "./galaxy";
import { BattleViewer } from "./battleviewer";
import { unitName } from "./army";
import { FleetModal } from "./fleetmodal";
import { openable } from "./movements";

export interface UniverseNav {
  toGalaxy: (c: { galaxy: number; system: number }) => void;
  toReport: (id: number) => void;
  toTab: (t: "guardia" | "piratas" | "sucesos" | "mundos" | "flotas" | "diplomacia") => void;
}

const coords = (c: { galaxy: number; system: number; position?: number }) => `[${c.galaxy}:${c.system}${c.position ? `:${c.position}` : ""}]`;
export const sv = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);

export const EV_ICON: Record<WorldEventKind, ReactNode> = {
  mercante: sv(<><path d="M3 9l9-5 9 5v7l-9 5-9-5z" /><path d="M3 9l9 5 9-5M12 14v7" /></>),
  botin_pirata: sv(<><path d="M5 11a7 7 0 1 1 14 0v3l-2 1v3H7v-3l-2-1z" /><circle cx="9.3" cy="11.5" r="1.5" /><circle cx="14.7" cy="11.5" r="1.5" /></>),
  patrulla: sv(<><path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z" /><path d="M12 8v5M12 16h.01" /></>),
  mineros: sv(<path d="M4 20l9-9M11 4c4 0 7 2 9 5-3-1-6-1-8 1M12 10l2 2" />),
  mercader: sv(<><circle cx="12" cy="12" r="8.5" /><path d="M14.8 9.2a3.2 3.2 0 1 0 0 5.6M8 11h5M8 13.5h5" /></>),
  colonos: sv(<path d="M6 21V4M6 4h11l-2.5 4L17 12H6" />),
  reparacion: sv(<path d="M14.5 5.5a4 4 0 0 0-5 5L4 16l4 4 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5z" />),
  batalla: sv(<><path d="M5 19L19 5M15 5h4v4" /><path d="M19 19L5 5M5 9V5h4" /></>),
  guerra_piratas: sv(<><path d="M4 20l7-7M13 11l7-7M15 4h5v5M4 15v5h5" /><circle cx="12" cy="12" r="2" /></>),
  pecio: sv(<><path d="M4 15l5-3 3 2 4-4 4 2" /><path d="M7 19h10M9 8l2-4 2 4" /></>),
  bloqueo: sv(<><circle cx="12" cy="12" r="8.5" /><path d="M6 6l12 12" /></>),
  senales: sv(<><circle cx="12" cy="12" r="2" /><path d="M8 8a5.6 5.6 0 0 0 0 8M16 8a5.6 5.6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" /></>),
  jefe_elite: sv(<><path d="M3 18h18l-2-10-4 4-3-6-3 6-4-4z" /><path d="M5 21h14" /></>),
  gran_incursion: sv(<><path d="M12 3l9 16H3z" /><path d="M12 10v4M12 17h.01" /></>),
};

/* ───────────── Piezas comunes ───────────── */

export function Hero({ title, sub, icon, children }: { title: string; sub: string; icon: ReactNode; children?: ReactNode }) {
  return (
    <section className="panel uv-hero">
      <div className="uv-hero-top">
        <span className="uv-hero-ico">{icon}</span>
        <div>
          <h2 className="uv-h">{title}</h2>
          <div className="small muted">{sub}</div>
        </div>
      </div>
      {children && <div className="uv-tiles">{children}</div>}
    </section>
  );
}

export function Tile({ k, v, s, tone }: { k: string; v: ReactNode; s?: ReactNode; tone?: "bad" | "good" | "warn" | "gold" }) {
  return (
    <div className={`uv-tile ${tone ?? ""}`}>
      <span className="uv-tile-k">{k}</span>
      <span className="uv-tile-v">{v}</span>
      {s && <span className="uv-tile-s">{s}</span>}
    </div>
  );
}

export function Pips({ n, max = 5 }: { n: number; max?: number }) {
  return (
    <span className="uv-pips" aria-label={`Nivel ${n}`}>
      {Array.from({ length: max }, (_, i) => <i key={i} className={i < n ? "on" : ""} />)}
    </span>
  );
}

function Countdown({ to, now }: { to: number; now: number }) {
  return <span className="mono">{Number.isFinite(to) ? duration(to - now) : "—"}</span>;
}

function Modal({ onClose, children, label, wide }: { onClose: () => void; children: ReactNode; label: string; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-scrim" onClick={onClose}>
      <section className={`modal uv-modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        {children}
      </section>
    </div>
  );
}

function ShipChips({ ships, max = 6 }: { ships: Record<string, number>; max?: number }) {
  const rows = Object.entries(ships).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (rows.length === 0) return <span className="muted small">Nada</span>;
  return (
    <span className="uv-ships">
      {rows.slice(0, max).map(([id, n]) => (
        <span key={id} className="uv-ship" title={unitName(id)}><UnitIcon id={id} size={18} /><b>{num(n)}</b><span className="small">{unitName(id)}</span></span>
      ))}
      {rows.length > max && <span className="muted small">+{rows.length - max}</span>}
    </span>
  );
}

/* ───────────── Fuerza y distancias ───────────── */

const power = (ships: Record<string, number>, k = 1) =>
  Object.entries(ships).reduce((a, [id, n]) => {
    const c = unitCost(id);
    return a + n * k * (c.ferrita + c.silicio + c.helio3);
  }, 0);

function myPower(p: Planet): number {
  const ships: Record<string, number> = {};
  for (const [id, n] of Object.entries(p.ships)) if (isWarship(id)) ships[id] = n;
  for (const d of p.damaged) if (isWarship(d.id)) ships[d.id] = (ships[d.id] ?? 0) + d.hull;
  return power(ships);
}

type Strength = { cls: "good" | "warn" | "bad" | "none"; label: string };
function strength(p: Planet, n: PirateNest): Strength {
  if (!n.intel) return { cls: "none", label: "Sin datos" };
  const theirs = power(n.intel.ships) + power(n.intel.defenses, 0.8);
  if (theirs <= 0) return { cls: "good", label: "Indefenso" };
  const r = myPower(p) / theirs;
  if (r >= 1.6) return { cls: "good", label: "Ventaja" };
  if (r >= 0.9) return { cls: "warn", label: "Igualado" };
  return { cls: "bad", label: "Peligroso" };
}

function travelMs(game: GameState, p: Planet, to: Coords): number {
  const ships: Record<string, number> = {};
  for (const [id, n] of Object.entries(p.ships)) if (n > 0 && isWarship(id)) ships[id] = n;
  return legOf(game, Object.keys(ships).length > 0 ? ships : { caza_ligero: 1 }, p.coords, to).ms;
}

const bountyOf = (n: PirateNest) => PIRATE_TIERS[n.tier - 1]!.bounty + (n.wanted ?? 0);

/* ═══════════════════════════ PIRATAS ═══════════════════════════ */

type NestFilter = "todos" | "sin_espiar" | "espiados" | "viejo" | "destruidos";
type NestSort = "distancia" | "nivel" | "recompensa" | "botin";
const STALE_MS = 6 * 3_600_000;

export function PiratesView({ game, planet, act, nav }: { game: GameState; planet: Planet; act: Act; nav: UniverseNav }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<NestFilter>("todos");
  const [type, setType] = useState<NestTypeId | "">("");
  const [sort, setSort] = useState<NestSort>("distancia");
  const known = game.nests.filter((n) => !n.gone && nestVisible(game, n));
  const alive = known.filter((n) => n.destroyedAt === null);
  const signals = game.nests.filter((n) => nestSignal(game, n)).sort((a, b) => sysGap(a.coords, planet.coords) - sysGap(b.coords, planet.coords));
  const raids = game.planets.flatMap((p) => incomingRaids(game, p.id)).sort((a, b) => a.arriveAt - b.arriveAt);
  const captives = game.world?.captives ?? [];
  const elites = (game.world?.events ?? []).filter((e) => !e.done && e.kind === "jefe_elite");
  const wanted = alive.filter((n) => (n.wanted ?? 0) > 0).sort((a, b) => (b.wanted ?? 0) - (a.wanted ?? 0));
  const rewards = alive.reduce((a, n) => a + bountyOf(n), 0) + elites.reduce((a, e) => a + (e.reward ?? 0), 0);
  const hunts = (game.contracts ?? []).filter((c) => c.status === "activo" && c.kind === "caza").length;

  const rows = known
    .filter((n) => {
      if (type && n.type !== type) return false;
      const dead = n.destroyedAt !== null;
      if (filter === "destruidos") return dead;
      if (dead) return false;
      if (filter === "sin_espiar") return !n.intel;
      if (filter === "espiados") return !!n.intel && game.now - n.intel.at < STALE_MS;
      if (filter === "viejo") return !!n.intel && game.now - n.intel.at >= STALE_MS;
      return true;
    })
    .sort((a, b) => {
      if (sort === "nivel") return b.tier - a.tier;
      if (sort === "recompensa") return bountyOf(b) - bountyOf(a);
      if (sort === "botin") {
        const l = (n: PirateNest) => (n.intel ? n.intel.loot.ferrita + n.intel.loot.silicio + n.intel.loot.helio3 : -1);
        return l(b) - l(a);
      }
      return distanceOrder(planet, a) - distanceOrder(planet, b);
    });
  const counts: Record<NestFilter, number> = {
    todos: alive.length,
    sin_espiar: alive.filter((n) => !n.intel).length,
    espiados: alive.filter((n) => n.intel && game.now - n.intel.at < STALE_MS).length,
    viejo: alive.filter((n) => n.intel && game.now - n.intel.at >= STALE_MS).length,
    destruidos: known.filter((n) => n.destroyedAt !== null).length,
  };
  const open = game.nests.find((n) => n.id === openId);

  return (
    <>
      <Hero title="Piratas" icon={EV_ICON.botin_pirata} sub={`Bandas que conoces, señales sin confirmar y quién va a por ti. Tus sensores ven a ${sensorRange(game)} sistemas; más allá, solo una señal.`}>
        <Tile k="Nidos conocidos" v={alive.length} s={`${counts.sin_espiar} sin espiar`} />
        <Tile k="Señales" v={signals.length} s="sin confirmar" tone={signals.length > 0 ? "warn" : undefined} />
        <Tile k="Incursiones" v={raids.length} s={raids[0] ? <>llega en <Countdown to={raids[0].arriveAt} now={game.now} /></> : "ninguna en camino"} tone={raids.length > 0 ? "bad" : undefined} />
        <Tile k="Recompensas" v={compact(rewards)} s={`créditos en juego${hunts ? ` · ${hunts} contrato${hunts > 1 ? "s" : ""} de caza` : ""}`} tone="gold" />
        {captives.length > 0 && <Tile k="Cautivos" v={captives.length} s="oficiales" tone="bad" />}
      </Hero>

      {raids.length > 0 && (
        <section className="panel uv-alert">
          <div className="lbl">Incursiones en camino</div>
          {raids.map((r) => {
            const nest = game.nests.find((n) => n.id === r.nestId);
            const p = game.planets.find((x) => x.id === r.planetId);
            const pos = Math.max(0, Math.min(1, (game.now - r.launchAt) / Math.max(1, r.arriveAt - r.launchAt)));
            return (
              <div key={r.id} className="uv-raid">
                <span className="uv-raid-ico">{EV_ICON.botin_pirata}</span>
                <div className="uv-raid-main">
                  <div><b>{raidWho(r)}</b> → {p?.name}{r.grandId != null && <span className="chip uv-chip bad">Gran incursión</span>}</div>
                  <div className="uv-bar bad"><span style={{ width: `${pos * 100}%` }} /></div>
                  <div className="small muted">{(() => { const k = raidIntel(r); return k.ships ? `${num(Object.values(k.ships).reduce((a, x) => a + x, 0))} naves` : k.size ? `Flota ${RAID_SIZE_NAMES[k.size]}` : "Composición desconocida"; })()} · llega el {clock(r.arriveAt)}</div>
                  <PowerTag p={seenRaid(game, r)} unknown="con Sensores 2 verías una estimación" />
                </div>
                <div className="uv-raid-side">
                  <Countdown to={r.arriveAt} now={game.now} />
                  <button className="btn small" onClick={() => nav.toTab("guardia")}>Preparar defensa</button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {(wanted.length > 0 || elites.length > 0) && (
        <section className="uv-wanted-wrap">
          <div className="lbl">Se busca</div>
          <div className="uv-wanted">
            {elites.map((e) => (
              <div key={`e${e.id}`} className="uv-poster elite">
                <div className="uv-poster-top">SE BUSCA</div>
                <div className="uv-poster-name">{e.boss ?? e.title}</div>
                <div className="small muted">Jefe de élite · {e.stage >= 2 ? "refuerza un nido" : "en ruta"}</div>
                <div className="uv-poster-bounty">{num(e.reward ?? 0)} <span>créditos</span></div>
                <button className="btn small" onClick={() => nav.toTab("sucesos")}>Ver suceso</button>
              </div>
            ))}
            {wanted.map((n) => (
              <div key={n.id} className="uv-poster">
                <div className="uv-poster-top">SE BUSCA</div>
                <div className="uv-poster-name">{n.boss ?? n.name}</div>
                <div className="small muted">{n.name} · {coords(n.coords)}</div>
                <div className="uv-poster-bounty">{num(n.wanted ?? 0)} <span>créditos extra</span></div>
                <PowerTag p={seenNest(game, n)} />
                <div className="small muted">Se cobra con la destrucción total.</div>
                <button className="btn small" onClick={() => setOpenId(n.id)}>Ver nido</button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="panel">
        <div className="uv-toolbar">
          <div className="uv-filters" role="tablist">
            {(["todos", "sin_espiar", "espiados", "viejo", "destruidos"] as NestFilter[]).map((f) => (
              <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
                {{ todos: "Activos", sin_espiar: "Sin espiar", espiados: "Espiados", viejo: "Informe viejo", destruidos: "Destruidos" }[f]}
                <span className="uv-n">{counts[f]}</span>
              </button>
            ))}
          </div>
          <div className="row nomt">
            <select className="sel" value={type} onChange={(e) => setType(e.target.value as NestTypeId | "")} aria-label="Clase de banda">
              <option value="">Todas las clases</option>
              {(Object.keys(NEST_TYPES) as NestTypeId[]).map((t) => <option key={t} value={t}>{NEST_TYPES[t].name}</option>)}
            </select>
            <select className="sel" value={sort} onChange={(e) => setSort(e.target.value as NestSort)} aria-label="Ordenar">
              <option value="distancia">Más cerca</option>
              <option value="nivel">Más nivel</option>
              <option value="recompensa">Más recompensa</option>
              <option value="botin">Más botín</option>
            </select>
          </div>
        </div>
        {rows.length === 0 ? (
          <div className="muted small">Ningún nido con este filtro.</div>
        ) : (
          <div className="uv-table">
            <div className="uv-thead">
              <span>Nido</span><span>Nivel</span><span>Ubicación y viaje</span><span>Inteligencia</span><span>Poder</span><span>Recompensa</span><span />
            </div>
            {rows.map((n) => <NestRow key={n.id} game={game} planet={planet} n={n} onOpen={() => setOpenId(n.id)} onPlan={(kind) => setPlan({ kind, target: { type: "nido", nestId: n.id } })} />)}
          </div>
        )}
      </section>

      {signals.length > 0 && (
        <section className="panel">
          <div className="lbl">Señales sin confirmar</div>
          <div className="small muted">Tus sensores captan actividad pirata a menos de {WORLD.signalRange} sistemas, pero no sabes quién es ni cuántos son. Explora el sistema con una sonda para confirmarlo.</div>
          <div className="uv-signals">
            {signals.map((n) => (
              <div key={n.id} className="uv-signal">
                <span className="uv-signal-ico">{EV_ICON.senales}</span>
                <div>
                  <b>Señal pirata en {coords(n.coords)}</b>
                  <div className="small muted">Constelación {constellationName(game.seed, n.coords.galaxy, constellationOf(n.coords.system))} · a {sysGap(n.coords, planet.coords)} sistemas</div>
                </div>
                <button className="btn small" onClick={() => setPlan({ kind: "exploracion", target: { type: "sistema", coords: { ...n.coords } } })}>Explorar</button>
              </div>
            ))}
          </div>
        </section>
      )}

      {captives.length > 0 && (
        <section className="panel">
          <div className="lbl">Oficiales cautivos</div>
          {captives.map((c) => {
            const nest = captiveNest(game, c.officer.id);
            return (
              <div key={c.officer.id} className="uv-captive">
                <div>
                  <b>{c.officer.name}</b> <span className="muted small">{officerTitle(c.officer)} · nivel {officerExp(c.officer).level}</span>
                  <div className="small muted">Lo tienen en {nest && nestVisible(game, nest) ? nest.name : "un nido sin identificar"} desde el {clock(c.at)}. Gana un asalto a ese nido o paga el rescate.</div>
                </div>
                <div className="row nomt">
                  <button className="btn small pri" disabled={game.credits < c.ransom} onClick={() => act((g, now) => payRansom(g, c.officer.id, now))}>Pagar {num(c.ransom)} créditos</button>
                  {nest && nestVisible(game, nest) && <button className="btn small" onClick={() => setPlan({ kind: "ataque", target: { type: "nido", nestId: nest.id } })}>Asaltar el nido</button>}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {open && <NestModal game={game} planet={planet} n={open} nav={nav} onClose={() => setOpenId(null)} onPlan={(kind) => { setPlan({ kind, target: { type: "nido", nestId: open.id } }); setOpenId(null); }} />}
      {plan && <MissionComposer key={JSON.stringify(plan)} game={game} planet={planet} plan={plan} act={act} onClose={() => setPlan(null)} />}
    </>
  );
}

const distanceOrder = (p: Planet, n: PirateNest) => sysGap(p.coords, n.coords) * 100 + Math.abs(p.coords.position - n.coords.position);

function nestStatus(game: GameState, n: PirateNest): { cls: string; text: string }[] {
  const out: { cls: string; text: string }[] = [];
  if (n.foundingUntil && n.foundingUntil > game.now) out.push({ cls: "warn", text: "Instalándose" });
  if (n.weakUntil && n.weakUntil > game.now) out.push({ cls: "good", text: "Débil" });
  if (n.elite) out.push({ cls: "bad", text: "Reforzado por élite" });
  if ((n.wanted ?? 0) > 0) out.push({ cls: "gold", text: "Se busca" });
  return out;
}

function NestRow({ game, planet, n, onOpen, onPlan }: { game: GameState; planet: Planet; n: PirateNest; onOpen: () => void; onPlan: (k: MissionKind) => void }) {
  const dead = n.destroyedAt !== null;
  const st = strength(planet, n);
  const sec = securityAt(game, n.coords);
  const age = n.intel ? game.now - n.intel.at : null;
  const loot = n.intel ? n.intel.loot.ferrita + n.intel.loot.silicio + n.intel.loot.helio3 : null;
  return (
    <div className={`uv-tr ${dead ? "dead" : ""}`}>
      <button className="uv-cell uv-name" onClick={onOpen}>
        <span className={`uv-tier t${n.tier}`}>{n.tier}</span>
        <span>
          <b>{n.name}</b>
          <span className="uv-sub">
            {n.type && <span className={`chip nest-type t-${n.type}`}>{NEST_TYPES[n.type].name}</span>}
            {nestStatus(game, n).map((s) => <span key={s.text} className={`chip uv-chip ${s.cls}`}>{s.text}</span>)}
          </span>
        </span>
      </button>
      <span className="uv-cell" data-k="Nivel"><Pips n={n.tier} /><span className="small muted">{PIRATE_TIERS[n.tier - 1]!.name}</span></span>
      <span className="uv-cell" data-k="Ubicación y viaje">
        <span className="uv-loc"><span className="mono">{coords(n.coords)}</span><span className={`chip sec-${sec}`}>{SECURITY_TEXT[sec]}</span></span>
        <span className="small muted nowrap">{duration(travelMs(game, planet, n.coords))} · {sysGap(planet.coords, n.coords)} sist.</span>
      </span>
      <span className="uv-cell" data-k="Inteligencia">
        {dead ? <span className="small muted">Reaparece el {clock(n.respawnAt ?? game.now)}</span>
          : age == null ? <span className="small muted">Sin espiar</span>
          : <span className={`small ${age >= STALE_MS ? "warn" : ""}`}>Hace {duration(age)}{loot != null && <><br /><span className="muted">botín {compact(loot)}</span></>}</span>}
      </span>
      <span className="uv-cell" data-k="Poder">{!dead && <><PowerTag p={seenNest(game, n)} /><span className={`uv-light ${st.cls}`} title={`Flota de ${planet.name} frente a lo que viste`}><i />{st.label}</span></>}</span>
      <span className="uv-cell" data-k="Recompensa"><span className="uv-gold">{compact(bountyOf(n))}</span></span>
      <span className="uv-cell uv-acts">
        {!dead && <button className="btn small" onClick={() => onPlan("espionaje")}>Espiar</button>}
        {!dead && <button className="btn small pri" onClick={() => onPlan("ataque")}>Atacar</button>}
        {dead && n.debris.ferrita + n.debris.silicio > 0 && <button className="btn small" onClick={() => onPlan("reciclaje")}>Reciclar</button>}
        <button className="btn small ghost" onClick={onOpen} aria-label="Ficha del nido">Ficha</button>
      </span>
    </div>
  );
}

function NestModal({ game, planet, n, nav, onClose, onPlan }: { game: GameState; planet: Planet; n: PirateNest; nav: UniverseNav; onClose: () => void; onPlan: (k: MissionKind) => void }) {
  const tier = PIRATE_TIERS[n.tier - 1]!;
  const dead = n.destroyedAt !== null;
  // Tras una oleada todos los nidos esperan a que acabe la tregua.
  const raidAt = Math.max(n.nextRaidAt, game.piratesCalmUntil);
  const sec = securityAt(game, n.coords);
  const debris = n.debris.ferrita + n.debris.silicio;
  const history = [...game.reports].filter((r) => r.nestId === n.id || (!r.nestId && r.title.includes(n.name))).reverse().slice(0, 8);
  const st = strength(planet, n);
  return (
    <Modal onClose={onClose} label={n.name}>
      <div className={`uv-mhead tier${n.tier}`}>
        <span className={`uv-tier big t${n.tier}`}>{n.tier}</span>
        <div className="uv-mhead-txt">
          <div className="lbl">{tier.name} · {n.type ? NEST_TYPES[n.type].name : "Banda pirata"}</div>
          <h2 className="reph">{n.name}</h2>
          <div className="small muted">
            {coords(n.coords)} · {TERRAINS[n.terrainId]?.name} · <span className={`chip sec-${sec}`}>{SECURITY_TEXT[sec]}</span> · a {sysGap(planet.coords, n.coords)} sistemas ({duration(travelMs(game, planet, n.coords))})
          </div>
          <div className="uv-sub">{nestStatus(game, n).map((s) => <span key={s.text} className={`chip uv-chip ${s.cls}`}>{s.text}</span>)}</div>
        </div>
        <button className="btn ghost small" onClick={onClose}>Cerrar</button>
      </div>
      {n.type && <div className="small muted">{NEST_TYPES[n.type].description}</div>}
      <div className="uv-tiles">
        <Tile k="Recompensa" v={num(tier.bounty)} s="al destruirlo" tone="gold" />
        <Tile k="Se busca" v={num(n.wanted ?? 0)} s="extra (destrucción total)" tone={(n.wanted ?? 0) > 0 ? "gold" : undefined} />
        <Tile k="Crecimiento" v={`×${n.growth.toFixed(2)}`} s="de su flota base" />
        <Tile k="Tu fuerza" v={st.label} s={`flota de ${planet.name}`} tone={st.cls === "none" ? undefined : st.cls} />
      </div>
      {!dead && <PowerTag p={seenNest(game, n)} />}
      {!dead && n.intel && <AdaptNote mem={n.adapt} tier={n.tier} />}
      {!dead && <div className="small muted">El poder de los piratas cuenta solo sus flotas y defensas (no sus edificios) y se compara con la fuerza de toda tu flota y defensas.{n.intel ? "" : " Sin espiar es una estimación."}</div>}
      {dead ? (
        <div className="small">Destruido. {n.gone ? "No volverá: otra banda se instalará en otro sistema." : `Reaparece más fuerte el ${clock(n.respawnAt ?? game.now)}.`}</div>
      ) : n.intel ? (
        <>
          <div className="lbl">Último informe · hace {duration(game.now - n.intel.at)}</div>
          <div className="uv-intel">
            <div><span className="small muted">Naves</span><ShipChips ships={n.intel.ships} max={10} /></div>
            <div><span className="small muted">Defensas</span><ShipChips ships={n.intel.defenses} max={10} /></div>
            <div><span className="small muted">Botín</span><Amts res={n.intel.loot} /></div>
          </div>
          <ScanPanel advice={scanAdvice(n.intel.ships, n.intel.defenses)} title="Qué llevar" />
        </>
      ) : (
        <div className="small muted">Sin informe. Manda una sonda para ver sus naves, defensas y botín.</div>
      )}
      {!dead && <div className="small muted">Próxima incursión aproximada: {raidAt > game.now ? `en unas ${Math.max(1, Math.round((raidAt - game.now) / 3_600_000))} h` : "pronto"}.</div>}
      {debris > 0 && <div className="row nomt"><span className="small">Escombros: <Amts res={n.debris} /></span><button className="btn small" onClick={() => onPlan("reciclaje")}>Reciclar</button></div>}
      <div className="lbl">Historial</div>
      {history.length === 0 ? <div className="small muted">Todavía no habéis cruzado disparos.</div> : (
        <div className="uv-history">
          {history.map((r) => (
            <button key={r.id} className="uv-hist" onClick={() => nav.toReport(r.id)}>
              <span className={`pill ${r.outcome}`}>{r.outcome === "informe" ? "Informe" : r.outcome === "victoria" ? "Victoria" : r.outcome === "derrota" ? "Derrota" : "Empate"}</span>
              <span>{r.title}</span>
              <span className="mono small muted">{clock(r.at)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="row">
        {!dead && <button className="btn pri" onClick={() => onPlan("ataque")}>Atacar</button>}
        {!dead && <button className="btn" onClick={() => onPlan("espionaje")}>Espiar</button>}
        <button className="btn ghost" onClick={() => { nav.toGalaxy(n.coords); onClose(); }}>Ver en Galaxia</button>
      </div>
    </Modal>
  );
}

/* ═══════════════════════════ SUCESOS ═══════════════════════════ */

/** Qué está pasando ahora en un suceso y hasta cuándo. */
export function eventPhase(e: WorldEvent, now: number): { text: string; at: number; from: number } {
  switch (e.kind) {
    case "mercante":
    case "colonos":
      if (e.stage === 0) return { text: `Sale de ${e.fromName} en`, at: e.departAt!, from: e.startAt };
      return { text: `En ruta a ${e.placeName}: llega en`, at: e.arriveAt!, from: e.departAt! };
    case "botin_pirata":
      return e.stage === 0 ? { text: "Pasa por el punto de paso en", at: e.wayAt!, from: e.startAt } : { text: "Llega al nido en", at: e.arriveAt!, from: e.wayAt! };
    case "jefe_elite":
      if (e.stage === 0) return { text: "Pasa por el punto de paso en", at: e.wayAt!, from: e.startAt };
      if (e.stage === 1) return { text: "Llega al nido en", at: e.arriveAt!, from: e.wayAt! };
      return { text: "Se va del nido en", at: e.endAt, from: e.arriveAt! };
    case "batalla":
      return { text: "La batalla empieza en", at: e.battleAt!, from: e.startAt };
    case "guerra_piratas":
      return { text: "Se decide en", at: e.endAt, from: e.startAt };
    case "patrulla":
      return { text: e.raidId != null ? "Corta la incursión en" : "Llega al nido en", at: e.arriveAt ?? e.endAt, from: e.startAt };
    case "mineros":
      return { text: "Terminan en", at: e.endAt, from: e.startAt };
    case "mercader":
      return { text: "Se va en", at: e.endAt, from: e.startAt };
    case "reparacion":
      return e.acceptedAt != null ? { text: "Reparando: termina en", at: e.endAt, from: e.acceptedAt } : { text: "Espera tu respuesta: se va en", at: e.endAt, from: e.startAt };
    case "pecio":
      return { text: "Se dispersan en", at: e.endAt, from: e.startAt };
    case "bloqueo":
      return { text: "El bloqueo dura", at: e.endAt, from: e.startAt };
    case "senales":
      return { text: "El nido estará listo en", at: e.endAt, from: e.startAt };
    case "gran_incursion":
      return e.stage === 0 ? { text: "Salen en", at: e.departAt!, from: e.startAt } : { text: "Llegan en", at: e.arriveAt ?? now, from: e.departAt! };
  }
}

type EvFilter = "todos" | WorldEventCat;

export function EventsView({ game, planet, act, nav }: { game: GameState; planet: Planet; act: Act; nav: UniverseNav }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [cat, setCat] = useState<EvFilter>("todos");
  const events = game.world?.events ?? [];
  const active = events.filter((e) => !e.done).sort((a, b) => eventPhase(a, game.now).at - eventPhase(b, game.now).at);
  const shown = active.filter((e) => cat === "todos" || WORLD_EVENTS[e.kind].cat === cat);
  const near = active.filter((e) => gapToEmpire(game, e.coords) <= 10).length;
  const mine = game.missions.filter((m) => m.target.type === "suceso").length;
  const traffic = active.filter((e) => e.from && e.stage >= (e.kind === "mercante" || e.kind === "colonos" ? 1 : 0)).length;
  const marked = game.world?.markedUntil && game.world.markedUntil > game.now ? game.world.markedUntil : null;
  const countCat = (c: WorldEventCat) => active.filter((e) => WORLD_EVENTS[e.kind].cat === c).length;

  return (
    <>
      <Hero title="Sucesos" icon={EV_ICON.senales} sub="El universo se mueve solo: convoyes, batallas, piratas y peticiones cerca de tus planetas. Llega a tiempo y súmate.">
        <Tile k="Activos" v={active.length} s={`de ${WORLD.maxActive} a la vez`} />
        <Tile k="Cerca de ti" v={near} s="a 10 sistemas o menos" tone={near > 0 ? "warn" : undefined} />
        <Tile k="Tráfico en ruta" v={traffic} s="flotas NPC moviéndose" />
        <Tile k="Tus flotas" v={mine} s="en sucesos" tone={mine > 0 ? "good" : undefined} />
      </Hero>
      {marked && <div className="danger-note">La Vanguardia te tiene marcado hasta el {clock(marked)} por asaltar a inocentes en zona vigilada: sus patrullas no te ayudarán.</div>}

      <div className="uv-filters wide" role="tablist">
        <button className={cat === "todos" ? "on" : ""} onClick={() => setCat("todos")}>Todos<span className="uv-n">{active.length}</span></button>
        {(Object.keys(WORLD_CATS) as WorldEventCat[]).map((c) => (
          <button key={c} className={`${cat === c ? "on" : ""} c-${c}`} onClick={() => setCat(c)}>{WORLD_CATS[c]}<span className="uv-n">{countCat(c)}</span></button>
        ))}
      </div>

      {shown.length === 0 ? (
        <section className="panel small muted">Nada por aquí ahora. Cada pocas horas pasa algo nuevo cerca de tus planetas.</section>
      ) : (
        <div className="uv-events">
          {shown.map((e) => <EventCard key={e.id} game={game} planet={planet} e={e} act={act} nav={nav} onPlan={setPlan} />)}
        </div>
      )}

      {plan && <MissionComposer key={JSON.stringify(plan)} game={game} planet={planet} plan={plan} act={act} onClose={() => setPlan(null)} />}
    </>
  );
}

function EventCard({ game, planet, e, act, nav, onPlan }: { game: GameState; planet: Planet; e: WorldEvent; act: Act; nav: UniverseNav; onPlan: (p: Plan) => void }) {
  const def = WORLD_EVENTS[e.kind];
  const ph = eventPhase(e, game.now);
  const pct = Math.max(0, Math.min(1, (game.now - ph.from) / Math.max(1, ph.at - ph.from)));
  const sec = securityAt(game, e.coords);
  const gap = sysGap(planet.coords, e.coords);
  const roles = eventRoles(e);
  const mineFleets = e.joins.map((j) => ({ j, m: game.missions.find((m) => m.id === j.missionId) })).filter((x) => x.m);
  const flying = game.missions.filter((m) => m.target.type === "suceso" && m.target.eventId === e.id && m.phase === "ida");
  const nest = e.nestId ? game.nests.find((n) => n.id === e.nestId) : undefined;
  const route = e.from && e.departAt != null && e.arriveAt != null;
  const routePos = route ? Math.max(0, Math.min(1, (game.now - e.departAt!) / Math.max(1, e.arriveAt! - e.departAt!))) : 0;
  const soon = ph.at - game.now < 30 * 60_000;
  return (
    <article className={`uv-ev k-${def.cat} s-${def.side} ${soon ? "soon" : ""}`}>
      <header className="uv-ev-head">
        <span className={`uv-ev-ico k-${def.cat}`}>{EV_ICON[e.kind]}</span>
        <div className="uv-ev-titles">
          <span className="lbl">{def.name}</span>
          <h3>{e.title}</h3>
        </div>
      </header>
      <div className="uv-ev-place small">
        <span className="mono">{coords(e.coords)}</span> {e.placeName.replace(/\s*\[.*\]$/, "")}
        <span className={`chip sec-${sec}`}>{SECURITY_TEXT[sec]}</span>
        <span className="muted">a {gap} sist.</span>
      </div>
      <p className="small uv-ev-text">{e.text}</p>

      {route && (
        <div className={`uv-route s-${def.side}`}>
          <span className="uv-route-end">{e.fromName}</span>
          <div className="uv-route-lane">
            <i className="uv-route-line" />
            {e.way && e.wayAt != null && <i className="uv-route-way" style={{ left: `${Math.max(0, Math.min(1, (e.wayAt - e.departAt!) / Math.max(1, e.arriveAt! - e.departAt!))) * 100}%` }} title="Punto de paso" />}
            <span className="uv-route-ship" style={{ left: `${routePos * 100}%` }}>{EV_ICON[e.kind]}</span>
          </div>
          <span className="uv-route-end">{e.placeName.replace(/\s*\[.*\]$/, "")}</span>
        </div>
      )}

      {e.kind === "batalla" && e.sides && (
        <div className="uv-sides">
          <div className="uv-side bad"><b>{e.sides[0].name}</b><ShipChips ships={e.sides[0].ships} max={4} /><PowerTag p={seenFleet(game, e.sides[0].ships)} /></div>
          <span className="uv-vs">VS</span>
          <div className="uv-side good"><b>{e.sides[1].name}</b><ShipChips ships={e.sides[1].ships} max={4} />{e.sides[1].defenses && Object.keys(e.sides[1].defenses).length > 0 && <span className="small muted">+ defensas</span>}<PowerTag p={seenFleet(game, { ...e.sides[1].ships, ...(e.sides[1].defenses ?? {}) })} /></div>
        </div>
      )}
      {e.ships && ["mercante", "colonos", "mineros", "bloqueo", "jefe_elite", "botin_pirata", "patrulla"].includes(e.kind) && (
        <div className="uv-ev-ships"><span className="small muted">{def.side === "enemiga" ? "Flota enemiga" : "Naves"}</span><ShipChips ships={e.ships} max={5} />{def.side !== "amiga" && <PowerTag p={seenFleet(game, eventShipsKnown(e, game) ?? e.ships, !eventShipsKnown(e, game))} />}</div>
      )}
      {e.kind === "gran_incursion" && (
        <div className="uv-ev-ships"><span className="small muted">Nidos</span>
          <span className="uv-sub">{(e.nestIds ?? []).map((id) => { const n = game.nests.find((x) => x.id === id); return n ? <span key={id} className="chip uv-chip bad">{n.name}</span> : null; })}</span>
          {(e.nestIds ?? []).map((id) => { const n = game.nests.find((x) => x.id === id); return n && !n.gone ? <span key={id} className="small">{n.name}: <PowerTag p={seenNest(game, n)} /></span> : null; })}
        </div>
      )}
      {e.kind === "pecio" && (
        <div className="uv-ev-ships"><span className="small muted">Chatarra</span><Amts res={e.loot ?? {}} />{e.wreck && <span className="chip uv-chip good">Nave rescatable: {unitName(e.wreck.id)}</span>}</div>
      )}
      {e.kind === "mercader" && e.offers && <MerchantOffers game={game} e={e} act={act} />}

      <div className="uv-ev-phase">
        <span className="small">{ph.text}</span>
        <b className={soon ? "warn" : ""}><Countdown to={ph.at} now={game.now} /></b>
      </div>
      <div className={`uv-bar k-${def.cat}`}><span style={{ width: `${pct * 100}%` }} /></div>

      <div className="uv-ev-foot">
        {(e.reward ?? 0) > 0 && <span className="uv-reward">{num(e.reward!)} <small>créditos</small></span>}
        {e.rewardGoods && <span className="uv-reward hx">+ <GoodsLine goods={e.rewardGoods} /></span>}
        {e.loot && e.kind !== "pecio" && (e.kind === "mercante" || e.kind === "botin_pirata" || e.kind === "mineros") && <span className="small muted">Botín <Amts res={e.loot} /></span>}
        {e.goods && e.kind !== "pecio" && Object.values(e.goods).some((n) => (n ?? 0) >= 1) && <span className="small muted">Carga <GoodsLine goods={e.goods} /></span>}
      </div>
      {e.tanker && <div className="small muted">⛽ Cisterna: para llevarte su hélix en un asalto hacen falta cisternas o naves de suministro con tanques.</div>}

      {(mineFleets.length > 0 || flying.length > 0) && (
        <div className="uv-mine small">
          {flying.length > 0 && <span>🚀 {flying.length} flota{flying.length > 1 ? "s" : ""} tuya{flying.length > 1 ? "s" : ""} de camino</span>}
          {mineFleets.map(({ j }) => (
            <span key={j.missionId}>🛡 Tu flota {j.role === "escolta" ? (e.stage >= 1 ? "escolta el convoy" : "espera la salida") : j.role === "ataque" ? "espera en el punto de paso" : `lucha con ${j.role === "a" ? e.sides?.[0].name : e.sides?.[1].name}`}</span>
          ))}
        </div>
      )}

      <div className="uv-ev-acts">
        {roles.map((r) => {
          const late = game.now + 1 > r.by;
          return (
            <button key={r.role} className={`btn small ${r.role === "escolta" || r.role === "b" || r.role === "rescate" ? "pri" : r.role === "ataque" || r.role === "a" ? "danger-soft" : ""}`} disabled={late}
              onClick={() => onPlan({ kind: r.kind, target: eventTarget(e, r.role) })} title={`Hay que llegar antes del ${clock(r.by)}`}>
              {r.label}
            </button>
          );
        })}
        {e.kind === "reparacion" && e.acceptedAt == null && <button className="btn small pri" onClick={() => act((g, now) => acceptRepair(g, e.id, now))}>Aceptar ({num(e.reward ?? 0)} créditos)</button>}
        {nest && nestVisible(game, nest) && <button className="btn small ghost" onClick={() => nav.toTab("piratas")}>Ver nido</button>}
        <button className="btn small ghost" onClick={() => nav.toGalaxy(e.coords)}>Mapa</button>
      </div>
    </article>
  );
}

function MerchantOffers({ game, e, act }: { game: GameState; e: WorldEvent; act: Act }) {
  const [qty, setQty] = useState<Record<number, string>>({});
  return (
    <div className="uv-offers">
      {e.offers!.map((o, i) => {
        const n = Math.max(0, Math.min(o.qty, Math.floor(Number(qty[i] ?? "") || 0)));
        const cost = Math.ceil(n * o.price);
        return (
          <div key={o.item} className="uv-offer">
            <ItemIcon item={o.item} size={22} />
            <span className="uv-offer-name"><b>{ITEM_NAMES[o.item]}</b><span className="small muted">{o.price.toLocaleString("es-ES")} cr/u · quedan {num(o.qty)}</span></span>
            <NumInput min={0} max={o.qty} placeholder="0" value={qty[i] ?? ""} onChange={(s) => setQty({ ...qty, [i]: s })} aria-label={`Cantidad de ${ITEM_NAMES[o.item]}`} />
            <button className="btn small pri" disabled={n <= 0 || cost > game.credits} onClick={() => { act((g, now) => buyFromMerchant(g, e.id, i, n, now)); setQty({ ...qty, [i]: "" }); }}>
              {n > 0 ? `${num(cost)} cr` : "Comprar"}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Resumen del suceso dentro del compositor de misiones. */
export function EventBrief({ game, e, target, kind }: { game: GameState; e: WorldEvent; target: Extract<MissionTarget, { type: "suceso" }>; kind: MissionKind }) {
  const r = eventRoles(e).find((x) => x.kind === kind && (x.role === target.side || (!target.side && x.role !== "a" && x.role !== "b")));
  const what: Record<string, string> = {
    escolta: e.kind === "mineros" ? "Tu flota se queda con los mineros hasta que terminen. Si vienen piratas, lucha a su lado. Cobras al final." : "Tu flota espera al convoy en su salida y viaja con él. Si los piratas atacan, lucha a su lado. Cobras al llegar.",
    ataque: e.kind === "bloqueo" ? "Combate contra la flota del bloqueo al llegar. Si ganas, el mercado te paga y vuelve a comerciar." : e.kind === "mineros" ? "Combate contra los mineros y su escolta al llegar. Si ganas, te llevas la mena." : "Tu flota espera en el punto de paso y ataca cuando pasen. Si ganas, el botín es tuyo.",
    a: `Tu flota se une a ${e.sides?.[0].name}.`,
    b: `Tu flota se une a ${e.sides?.[1].name}.`,
    rescate: "Los recicladores recogen la chatarra que quepa" + (e.wreck ? " y remolcan la nave dañada." : "."),
  };
  return (
    <div className={`uv-brief k-${WORLD_EVENTS[e.kind].cat}`}>
      <span className={`uv-ev-ico k-${WORLD_EVENTS[e.kind].cat}`}>{EV_ICON[e.kind]}</span>
      <div>
        <b>{r?.label ?? "Suceso"}</b>
        <div className="small">{r ? what[r.role] : ""}</div>
        {r && <div className="small muted">Hay que llegar antes de {duration(r.by - game.now)} ({clock(r.by)}) a {coords(r.at)}.{(e.reward ?? 0) > 0 && r.role !== "ataque" && r.role !== "a" ? ` Pago: ${num(e.reward!)} créditos.` : ""}</div>}
      </div>
    </div>
  );
}

/* ═══════════════════════════ MUNDOS VECINOS ═══════════════════════════ */

export function WorldsView({ game, planet, act, nav }: { game: GameState; planet: Planet; act: Act; nav: UniverseNav }) {
  const worlds = game.world?.worlds ?? [];
  const [plan, setPlan] = useState<Plan | null>(null);
  const civOf = (name: string) => (game.world?.diplomacy?.civs ?? []).find((c) => c.name === name);
  const groups = useMemo(() => {
    const m = new Map<string, NpcWorld[]>();
    for (const w of [...worlds].sort((a, b) => sysGap(a.coords, planet.coords) - sysGap(b.coords, planet.coords))) {
      if (!m.has(w.group)) m.set(w.group, []);
      m.get(w.group)!.push(w);
    }
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [worlds, worlds.length, planet.coords]);
  const raided = worlds.filter((w) => w.raidedUntil && w.raidedUntil > game.now).length;
  return (
    <>
      <Hero title="Mundos vecinos" icon={sv(<><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17" /></>)}
        sub="Planetas de las civilizaciones vecinas. Comercian, crecen, fundan colonias, te piden trueques o te declaran la guerra. Puedes espiarlos y atacarlos (aunque sean pacíficos); la relación con cada una se lleva en Diplomacia.">
        <Tile k="Mundos" v={worlds.length} s={`de ${DIPLO.maxWorlds} posibles`} />
        <Tile k="Grupos" v={groups.length} />
        <Tile k="Saqueados" v={raided} s="se están recuperando" tone={raided > 0 ? "bad" : undefined} />
      </Hero>
      {groups.map(([g, ws]) => (
        <section key={g} className="panel">
          <div className="uv-group-head"><span className="uv-group-badge">{g.split(" ").filter((x) => x.length > 2).slice(0, 2).map((x) => x[0]).join("")}</span><div><b>{g}</b><div className="small muted">{ws.length} mundo{ws.length > 1 ? "s" : ""}{civOf(g) ? ` · ${TEMPERS[civOf(g)!.temper].name.toLowerCase()}` : ""}</div></div>
            {civOf(g) && <span className={`chip dp-st t-${DIPLO_STATUS[diploStatus(civOf(g)!)].tone}`}>{DIPLO_STATUS[diploStatus(civOf(g)!)].name}</span>}
            <button className="btn small ghost" onClick={() => nav.toTab("diplomacia")}>Diplomacia</button>
          </div>
          <div className="uv-worlds">
            {ws.map((w) => {
              const sec = securityAt(game, w.coords);
              const parent = w.parentId ? worlds.find((x) => x.id === w.parentId) : undefined;
              const sacked = w.raidedUntil && w.raidedUntil > game.now;
              return (
                <div key={w.id} className={`uv-world k-${w.kind} ${sacked ? "sacked" : ""}`}>
                  <div className="uv-world-top">
                    <span className={`uv-globe k-${w.kind}`} />
                    <div>
                      <b>{w.name}</b>
                      <div className="small muted">{NPC_WORLD_KINDS[w.kind].name}</div>
                    </div>
                    <Pips n={w.level} />
                  </div>
                  <PowerTag p={seenWorld(game, w)} />
                  <div className="small muted">{NPC_WORLD_KINDS[w.kind].text}</div>
                  <div className="small"><span className="mono">{coords(w.coords)}</span> · <span className={`chip sec-${sec}`}>{SECURITY_TEXT[sec]}</span> · a {sysGap(planet.coords, w.coords)} sist.</div>
                  <WorldGarrison game={game} w={w} />
                  <div className="uv-sub">
                    {sacked && <span className="chip uv-chip bad">Saqueado · se recupera</span>}
                    {parent && <span className="chip uv-chip">Colonia de {parent.name}</span>}
                    {game.now - w.foundedAt < 86_400_000 && w.parentId && <span className="chip uv-chip good">Recién fundado</span>}
                  </div>
                  <div className="row nomt">
                    <button className="btn small danger" onClick={() => setPlan({ kind: "ataque", target: { type: "mundo", worldId: w.id } })}>Atacar</button>
                    <button className="btn small" onClick={() => setPlan({ kind: "espionaje", target: { type: "mundo", worldId: w.id } })}>Espiar</button>
                    <button className="btn small ghost" onClick={() => nav.toGalaxy(w.coords)}>Ver en Galaxia</button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {plan && <MissionComposer key={JSON.stringify(plan)} game={game} planet={planet} plan={plan} act={act} onClose={() => setPlan(null)} />}
    </>
  );
}

/* ═══════════════════════════ Tráfico (Movimientos) ═══════════════════════════ */

/** Flotas NPC moviéndose cerca de tus planetas (para Movimientos). */
export function NpcTraffic({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const [open, setOpen] = useState<number | null>(null);
  const moving = (game.world?.events ?? [])
    .filter((e) => !e.done && e.from && e.departAt != null && e.arriveAt != null && e.departAt <= game.now && gapToEmpire(game, e.coords) <= 30)
    .sort((a, b) => a.arriveAt! - b.arriveAt!)
    .slice(0, 8);
  if (moving.length === 0) return null;
  return (
    <div className="panel moves big">
      <div className="lbl">Tráfico de la zona <span className="muted small">· pulsa una flota para ver su ficha o espiarla</span></div>
      {open != null && <FleetModal game={game} planet={planet} act={act} at={{ type: "npc", id: open }} onClose={() => setOpen(null)} />}
      {moving.map((e) => {
        const def = WORLD_EVENTS[e.kind];
        const pos = Math.max(0, Math.min(1, (game.now - e.departAt!) / Math.max(1, e.arriveAt! - e.departAt!)));
        return (
          <div key={e.id} className={`move npc s-${def.side} clickable`} {...openable(() => setOpen(e.id))}>
            <div className="qline">
              <span className="mv-title"><span className={`mv-ico npc s-${def.side}`}>{EV_ICON[e.kind]}</span>{e.title}</span>
              <span className="mono">{duration(e.arriveAt! - game.now)}</span>
            </div>
            <div className={`uv-route s-${def.side}`}>
              <span className="uv-route-end">{e.fromName}</span>
              <div className="uv-route-lane">
                <i className="uv-route-line" />
                <span className="uv-route-ship" style={{ left: `${pos * 100}%` }}>{EV_ICON[e.kind]}</span>
              </div>
              <span className="uv-route-end">{e.placeName.replace(/\s*\[.*\]$/, "")}</span>
            </div>
            <div className="small muted">
              {def.side === "enemiga" ? "Hostil" : def.side === "amiga" ? "Amiga" : "Neutral"} · {Object.values(e.ships ?? {}).reduce((a, n) => a + n, 0)} naves
              {def.side !== "amiga" && (e.intel ? ` · espiada ${clock(e.intel.at)}` : " · sin escanear")}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Fase 10: la guarnición de un mundo vecino solo se conoce con la Embajada
 * (Inteligencia) o por tu última sonda, igual que la de un nido pirata.
 */
function WorldGarrison({ game, w }: { game: GameState; w: NpcWorld }) {
  const sum = (o: Record<string, number>) => num(Object.values(o).reduce((a, n) => a + n, 0));
  if (embassyLevel(game) >= EMBASSY.intelLevel) return <div className="small">Guarnición: {sum(w.ships)} naves · {sum(w.defenses)} defensas <span className="muted">(Embajada)</span></div>;
  if (w.intel) return <div className="small">Guarnición: {sum(w.intel.ships)} naves · {sum(w.intel.defenses)} defensas <span className="muted">(sonda de hace {duration(game.now - w.intel.at)})</span></div>;
  return <div className="small muted">Guarnición desconocida: espíalo o sube la Embajada a Inteligencia.</div>;
}
