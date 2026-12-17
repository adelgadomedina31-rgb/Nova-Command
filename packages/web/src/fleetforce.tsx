/**
 * Tus fuerzas: la tarjeta de la flota que envías (como la del escaneo
 * enemigo), los puestos por tipo explicados, y las flotas organizadas con
 * nombre y nave insignia.
 */
import { useState } from "react";
import {
  FAMILIES, FLAGSHIP_BONUS, SHIP_CLASSES, SLOT_PROFILES, SLOT_ROLES, SLOT_ROLE_NAMES, VERDICT_TEXT, deleteFleetGroup, fleetBrief, fleetGroupsOf, fleetLimits,
  fleetPositions, flagshipBonus, groupMission, groupReady, hullClassOf, missionProfile, missionSlots, saveFleetGroups, slotRole, unassignedShips, fleetAllocation,
  MISSION_NAMES, targetName, FIRE_ORDERS, FIRE_ORDER_TEXT, FLEET_STANCES, FLEET_STANCE_TEXT, type FireOrder, type FleetStance,
  type Doctrine, type FleetGroup, type GameState, type MissionKind, type Planet, type ScanAdvice, type SlotRole, type WeaponFamily,
} from "@nova/engine";
import { NumInput, type Act } from "./common";
import { duration, num } from "./format";
import { CLASS_ORDER, HullChip, SHIP_CATS, shipCategory } from "./production";
import { UnitIcon, unitIcon } from "./res";
import { unitName } from "./army";
import { FAMILY_COLOR } from "./ammo-ui";
import { DOCTRINE_TEXT, ShipPicker } from "./military";
import { FormationPicker, slotsOf } from "./formations";

/** Orden de las naves en todas las listas de flotas: por tipo (militar, transporte…) y luego por clase S → XL. */
const CAT_ORDER = Object.fromEntries(SHIP_CATS.map((c, i) => [c.id, i]));
export function sortShipIds(ids: string[]): string[] {
  const cat = (id: string) => CAT_ORDER[shipCategory(SHIP_CLASSES[id]?.variantOf ?? id)] ?? 9;
  const cls = (id: string) => (SHIP_CLASSES[id] ? CLASS_ORDER[hullClassOf(SHIP_CLASSES[id]!)] : 9);
  return [...ids].sort((a, b) => cat(a) - cat(b) || cls(a) - cls(b) || unitName(a).localeCompare(unitName(b)));
}

const ROLE_ICON: Record<SlotRole, string> = { militar: "⚔", logistico: "⛽", transporte: "📦", minero: "⛏" };

/** Qué son los puestos, en una frase que se entiende sin haber leído nada. */
export function SlotsExplainer({ planet, game }: { planet: Planet; game: GameState }) {
  const lim = fleetLimits(planet, game.research);
  return (
    <details className="slot-help">
      <summary>¿Qué son los puestos?</summary>
      <p className="small">
        Los <b>puestos</b> son cuántas naves puede llevar <b>una flota</b>: hasta donde llega su mando. Hay cuatro tipos, cada uno con su cupo, así que las naves
        de apoyo no quitan sitio a las de combate:
      </p>
      <ul className="small">
        {SLOT_ROLES.map((r) => <li key={r}><b>{ROLE_ICON[r]} {SLOT_ROLE_NAMES[r].name}:</b> {SLOT_ROLE_NAMES[r].text}</li>)}
        <li><b>Sondas:</b> no ocupan puesto.</li>
      </ul>
      <p className="small">
        Un escuadrón de hasta {lim.squadron} cazas ocupa un solo puesto militar. El reparto cambia con la misión.{" "}
        <b>{SLOT_PROFILES.combate.name}</b>: {SLOT_PROFILES.combate.text} <b>{SLOT_PROFILES.extraccion.name}</b>: {SLOT_PROFILES.extraccion.text} Desplegar, transportar o
        explorar no tienen límite. La <b>nave insignia</b> suma puestos de su tipo (casco M +{FLAGSHIP_BONUS.M}, L +{FLAGSHIP_BONUS.L}, XL +{FLAGSHIP_BONUS.XL}). Suben con los astilleros y con Mando de escuadras e Intendencia; Estado mayor deja tener más flotas de combate fuera a la vez
        (ahora {lim.attackMissions}).
      </p>
    </details>
  );
}

/** Puestos de una flota en una misión: barras por tipo, lo usado y el cupo. */
export function SlotMeters({ game, planet, kind, ships, flagship, compact }: {
  game: GameState; planet: Planet; kind: MissionKind; ships: Record<string, number>; flagship?: string; compact?: boolean;
}) {
  const slots = missionSlots(planet, game.research, kind, flagship);
  const used = fleetPositions(planet, ships).roles;
  const prof = missionProfile(kind);
  const fb = flagshipBonus(flagship);
  if (!slots) {
    return <div className="slot-free small muted">Sin límite de puestos en {MISSION_NAMES[kind].toLowerCase()}: solo cuentan en ataques, escoltas y minería.</div>;
  }
  return (
    <div className={`slots ${compact ? "compact" : ""}`}>
      {!compact && prof && <div className="slots-prof small"><b>{SLOT_PROFILES[prof].name}</b> · {SLOT_PROFILES[prof].text}</div>}
      <div className="slots-grid">
        {SLOT_ROLES.map((r) => {
          const cap = slots[r];
          const n = used[r];
          const over = n > cap;
          const off = cap === 0;
          return (
            <div key={r} className={`slot r-${r} ${over ? "over" : ""} ${off ? "off" : ""}`} title={SLOT_ROLE_NAMES[r].text}>
              <div className="slot-top">
                <span className="slot-ico" aria-hidden>{ROLE_ICON[r]}</span>
                <span className="slot-name">{SLOT_ROLE_NAMES[r].name}</span>
                <span className="slot-n mono">{off ? (n > 0 ? `${n} / 0` : "—") : `${num(n)} / ${cap === Infinity ? "∞" : num(cap)}`}</span>
              </div>
              <div className="slot-bar"><span style={{ width: `${off || cap === Infinity ? 0 : Math.min(100, (100 * n) / Math.max(1, cap))}%` }} /></div>
              {fb && fb.role === r && !off && cap !== Infinity && <span className="slot-flag small">insignia +{fb.n}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Semáforo de la relación de fuerzas. */
function Semaphore({ verdict }: { verdict: keyof typeof VERDICT_TEXT }) {
  const lit = verdict === "aplastante" || verdict === "favorable" ? "g" : verdict === "igualada" ? "a" : "r";
  return (
    <span className="sema" aria-label={VERDICT_TEXT[verdict]}>
      <i className={`l r ${lit === "r" ? "on" : ""}`} />
      <i className={`l a ${lit === "a" ? "on" : ""}`} />
      <i className={`l g ${lit === "g" ? "on" : ""}`} />
    </span>
  );
}

/** Fuego por familia de armas: una barra de colores con su reparto. */
export function FamilyBar({ fire }: { fire: Partial<Record<WeaponFamily, number>> }) {
  const rows = (Object.entries(fire) as [WeaponFamily, number][]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((a, [, v]) => a + v, 0);
  if (total <= 0) return null;
  return (
    <div className="fam-bar-wrap">
      <div className="fam-bar">
        {rows.map(([f, v]) => (
          <span key={f} style={{ width: `${(100 * v) / total}%`, background: FAMILY_COLOR[f] ?? "#8d9bb8" }} title={`${FAMILIES[f].name}: ${Math.round((100 * v) / total)} %`} />
        ))}
      </div>
      <div className="fam-legend small">
        {rows.slice(0, 4).map(([f, v]) => (
          <span key={f}><i style={{ background: FAMILY_COLOR[f] ?? "#8d9bb8" }} />{FAMILIES[f].name} {Math.round((100 * v) / total)} %</span>
        ))}
      </div>
    </div>
  );
}

/**
 * La tarjeta de tus fuerzas, con el mismo detalle que el escaneo del enemigo:
 * cascos, fuego por alcance y por familia, contra qué rinde y, si hay escaneo,
 * el semáforo de fuerza y lo que juega a favor y en contra.
 */
export function ForceCard({ ships, enemy, title, flagship, name }: { ships: Record<string, number>; enemy?: ScanAdvice; title?: string; flagship?: string; name?: string }) {
  const b = fleetBrief(ships, enemy);
  const a = b.scan;
  const fire = a.fireByRange;
  const total = fire.largo + fire.medio + fire.corto;
  const count = Object.values(ships).reduce((x, n) => x + n, 0);
  const support = Object.entries(ships).filter(([id, n]) => n > 0 && slotRole(id) && slotRole(id) !== "militar").reduce((x, [, n]) => x + n, 0);
  if (count === 0) return <div className="scan mine empty"><div className="lbl">{title ?? "Tus fuerzas"}</div><div className="small muted">Elige naves para ver su fuerza.</div></div>;
  return (
    <div className="scan mine">
      <div className="mine-head">
        <div>
          <div className="lbl">{title ?? "Tus fuerzas"}</div>
          {name && <div className="mine-name">{name}</div>}
        </div>
        {flagship && <span className="flag-chip" title="Nave insignia"><span aria-hidden>★</span>{unitIcon(flagship) && <UnitIcon id={flagship} size={18} />}{unitName(flagship)}</span>}
      </div>
      <div className="scan-grid">
        {(["caza", "S", "M", "L", "XL"] as const).map((k) => (
          <div key={k} className={`scan-cell ${a.hulls[k] > 0 ? "on" : ""}`}>
            <span className="scan-n">{a.hulls[k]}</span>
            <span className="small muted">{k === "caza" ? "cazas" : `clase ${k}`}</span>
          </div>
        ))}
        <div className={`scan-cell sup ${support > 0 ? "on" : ""}`}>
          <span className="scan-n">{support}</span>
          <span className="small muted">apoyo</span>
        </div>
      </div>
      {total > 0 && (
        <div className="range-bar" title="Tu fuego por alcance">
          <span className="r-largo" style={{ width: `${(100 * fire.largo) / total}%` }}>largo</span>
          <span className="r-medio" style={{ width: `${(100 * fire.medio) / total}%` }}>medio</span>
          <span className="r-corto" style={{ width: `${(100 * fire.corto) / total}%` }}>corto</span>
        </div>
      )}
      <FamilyBar fire={a.fireByFamily} />
      <div className="mine-stats">
        <span><b className="mono">{Math.round(a.points)}</b> <span className="small muted">puntos de tamaño</span></span>
        <span><b className="mono">{Math.round(b.antiFighter * 100)} %</b> <span className="small muted">antiaéreo (armas S)</span></span>
        {b.goodVs.length > 0 && <span className="small">Rinde contra <b>{b.goodVs.join(", ")}</b></span>}
      </div>
      {enemy && b.verdict && (
        <div className={`verdict v-${b.verdict}`}>
          <Semaphore verdict={b.verdict} />
          <span>{VERDICT_TEXT[b.verdict]}</span>
        </div>
      )}
      {b.cons.length > 0 && <ul className="scan-list threats">{b.cons.map((t) => <li key={t}>{t}</li>)}</ul>}
      {b.pros.length > 0 && <ul className="scan-list advice">{b.pros.map((t) => <li key={t}>{t}</li>)}</ul>}
      {!enemy && <div className="small muted">Sin escaneo del objetivo: manda una sonda para comparar fuerzas.</div>}
    </div>
  );
}

/* ───────────── Flotas organizadas ───────────── */

/** Naves de una flota, en fichas pequeñas. */
export function ShipChips({ ships, flagship }: { ships: Record<string, number>; flagship?: string }) {
  const rows = sortShipIds(Object.keys(ships).filter((id) => ships[id]! > 0)).map((id) => [id, ships[id]!] as const);
  return (
    <div className="ship-chips">
      {rows.map(([id, n]) => (
        <span key={id} className={`ship-chip ${id === flagship ? "flag" : ""}`} title={id === flagship ? "Nave insignia" : undefined}>
          {id === flagship && <span aria-hidden>★</span>}
          <HullChip id={id} />{unitIcon(id) && <UnitIcon id={id} size={18} />}{unitName(id)} <b className="mono">×{num(n)}</b>
        </span>
      ))}
    </div>
  );
}

/** Flotas organizadas del asentamiento: crear, editar y ver si están listas. */
export function FleetGroupsPanel({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const groups = fleetGroupsOf(game, planet.id);
  const [edit, setEdit] = useState<FleetGroup | "nueva" | null>(null);
  const lim = fleetLimits(planet, game.research);
  const out = game.missions.filter((m) => (m.kind === "ataque" || m.kind === "escolta") && m.planetId === planet.id).length;
  return (
    <section className="panel">
      <div className="card-head">
        <div>
          <div className="lbl">Flotas organizadas de {planet.name}</div>
          <div className="small muted">Dales nombre y nave insignia y mándalas de un toque, solas o varias a la vez. Flotas de combate fuera: {out} / {lim.attackMissions}.</div>
          {groups.length > 0 && <div className="small">Naves sin flota aquí: <b className="mono">{num(Object.values(unassignedShips(game, planet.id)).reduce((a, n) => a + n, 0))}</b></div>}
        </div>
        <button className="btn small pri" onClick={() => setEdit("nueva")}>+ Nueva flota</button>
      </div>
      {groups.length === 0 ? (
        <div className="small muted">Aún no hay flotas organizadas. Crea una con las naves atracadas aquí.</div>
      ) : (
        <div className="fg-grid">
          {groups.map((g) => {
            const ready = groupReady(game, g);
            const away = groupMission(game, g.id);
            const missing = Object.values(ready.missing).reduce((a, n) => a + n, 0);
            const total = Object.values(g.ships).reduce((a, n) => a + n, 0);
            return (
              <div key={g.id} className={`fg-card ${away ? "away" : missing > 0 ? "short" : "ready"}`}>
                <div className="fg-head">
                  <span className="fg-flag" aria-hidden>{g.flagship && unitIcon(g.flagship) ? <UnitIcon id={g.flagship} size={30} /> : "★"}</span>
                  <div>
                    <b>{g.name}</b>
                    <div className="small muted">{g.flagship ? `Insignia: ${unitName(g.flagship)}` : "Sin nave insignia"} · {num(total)} naves</div>
                  </div>
                  <span className={`fg-state ${away ? "away" : missing > 0 ? "short" : "ready"}`}>
                    {away ? `${MISSION_NAMES[away.kind]} · ${duration((away.phase === "ida" ? away.arriveAt : away.returnAt) - game.now)}` : missing > 0 ? `Faltan ${missing}` : "Lista"}
                  </span>
                </div>
                <ShipChips ships={g.ships} flagship={g.flagship} />
                {away && <div className="small muted">En {targetName(game, away.target)}.</div>}
                <div className="row nomt">
                  <button className="btn small" onClick={() => setEdit(g)}>Editar</button>
                  <button className="btn small ghost" onClick={() => act((x) => deleteFleetGroup(x, g.id))}>Disolver</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <SlotsExplainer planet={planet} game={game} />
      {edit && <FleetGroupEditor game={game} planet={planet} act={act} group={edit === "nueva" ? undefined : edit} onClose={() => setEdit(null)} />}
    </section>
  );
}

type Ships = Record<string, number>;
const total = (r: Ships) => Object.values(r).reduce((a, n) => a + n, 0);
const same = (a: Ships, b: Ships) => Object.keys({ ...a, ...b }).every((k) => (a[k] ?? 0) === (b[k] ?? 0));

/**
 * Editor de una flota organizada con el reparto de naves del asentamiento:
 * a la izquierda las naves sin flota, debajo las demás flotas (se abren aquí
 * mismo para pasar naves a esta o liberarlas). Se guarda todo de una vez.
 */
export function FleetGroupEditor({ game, planet, act, group, onClose }: { game: GameState; planet: Planet; act: Act; group?: FleetGroup; onClose: () => void }) {
  const all = fleetGroupsOf(game, planet.id);
  const others = all.filter((g) => g.id !== group?.id);
  const editable = others.filter((g) => !groupMission(game, g.id));
  const [name, setName] = useState(group?.name ?? `${all.length + 1}ª Flota`);
  // Cada flota empieza con las naves que de verdad son suyas ahora (sin solaparse con otras).
  const [alloc] = useState(() => fleetAllocation(game, planet.id));
  const [sel, setSel] = useState<Ships>(() => ({ ...(group ? alloc[group.id] ?? {} : {}) }));
  const [drafts, setDrafts] = useState<Record<number, Ships>>(() => Object.fromEntries(editable.map((g) => [g.id, { ...(alloc[g.id] ?? {}) }])));
  const [open, setOpen] = useState<number | null>(null);
  const [flagship, setFlagship] = useState<string>(group?.flagship ?? "");
  const [doctrine, setDoctrine] = useState<Doctrine>(group?.doctrine ?? "asalto");
  const [formation, setFormation] = useState(group?.formation ?? "linea_cerrada");
  const [fireOrder, setFireOrder] = useState<FireOrder>(group?.fireOrder ?? "equilibrado");
  const [stance, setStance] = useState<FleetStance>(group?.fleetStance ?? "asaltar");
  const [err, setErr] = useState("");
  // Naves sin flota = atracadas − las de las demás flotas (con los cambios hechos aquí) − las de esta.
  const base = unassignedShips(game, planet.id, [...(group ? [group.id] : []), ...editable.map((g) => g.id)]);
  const pool: Ships = { ...base };
  for (const d of Object.values(drafts)) for (const [id, n] of Object.entries(d)) pool[id] = (pool[id] ?? 0) - n;
  for (const [id, n] of Object.entries(sel)) pool[id] = (pool[id] ?? 0) - n;
  const free = (id: string) => Math.max(0, pool[id] ?? 0);
  const ids = sortShipIds(Object.keys({ ...pool, ...sel }).filter((id) => free(id) + (sel[id] ?? 0) > 0));
  const avail: Ships = Object.fromEntries(ids.map((id) => [id, free(id) + (sel[id] ?? 0)]));
  const chosen = Object.fromEntries(Object.entries(sel).filter(([, n]) => n > 0));
  const flagOptions = Object.keys(chosen).filter((id) => slotRole(id));
  const flag = flagOptions.includes(flagship) ? flagship : "";
  const thisName = name.trim() || "esta flota";
  const changed = editable.filter((g) => !same(drafts[g.id]!, g.ships));

  const move = (gid: number, id: string, k: number, toThis: boolean) => {
    const d = drafts[gid]!;
    const n = Math.max(0, Math.min(d[id] ?? 0, k));
    if (!n) return;
    setDrafts({ ...drafts, [gid]: { ...d, [id]: (d[id] ?? 0) - n } });
    if (toThis) setSel({ ...sel, [id]: (sel[id] ?? 0) + n });
  };
  const moveAll = (gid: number, toThis: boolean) => {
    const d = drafts[gid]!;
    setDrafts({ ...drafts, [gid]: {} });
    if (toThis) {
      const next = { ...sel };
      for (const [id, n] of Object.entries(d)) if (n > 0) next[id] = (next[id] ?? 0) + n;
      setSel(next);
    }
  };
  const save = () => {
    if (total(chosen) === 0 && !group) return setErr("Elige al menos una nave para la nueva flota.");
    const list = [
      { id: group?.id, planetId: planet.id, name, flagship: flag || undefined, ships: chosen, doctrine, formation, fireOrder, fleetStance: stance, officerId: group?.officerId },
      ...changed.map((g) => {
        const ships = Object.fromEntries(Object.entries(drafts[g.id]!).filter(([, n]) => n > 0));
        return { ...g, ships, flagship: g.flagship && ships[g.flagship] ? g.flagship : undefined };
      }),
    ];
    let reason = "";
    act((x) => {
      const r = saveFleetGroups(x, planet.id, list);
      if (!r.ok) reason = r.reason;
      return r.ok;
    });
    if (reason) setErr(reason);
    else onClose();
  };

  return (
    <div className="modal-scrim" onClick={onClose}>
      <section className="modal fg-editor" role="dialog" aria-modal="true" aria-label="Flota organizada" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <div>
            <div className="lbl">{group ? "Editar flota" : "Nueva flota"} · {planet.name}</div>
            <input className="fg-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Nombre de la flota" />
          </div>
          <button className="btn ghost small" onClick={onClose}>Cerrar</button>
        </div>
        <div className="fg-cols">
          <div className="fg-pick">
            <div className="fg-step"><b>1</b> Naves sin flota <span className="muted small">· {num(Object.keys(pool).reduce((a, id) => a + free(id), 0))} libres · {num(total(chosen))} en {thisName}</span></div>
            {ids.length === 0 ? (
              <div className="fg-empty small">
                {others.length > 0 ? "Todas las naves atracadas ya tienen flota. Abre una flota de abajo y pasa naves a esta o libéralas." : "No hay naves atracadas aquí."}
              </div>
            ) : (
              <ShipPicker ids={ids} available={avail}
                note={(id) => `${num(free(id))} sin flota${sel[id] ? ` · ${num(sel[id]!)} en esta` : ""}`}
                sel={Object.fromEntries(Object.entries(sel).map(([k, v]) => [k, String(v)]))}
                setSel={(next) => setSel(Object.fromEntries(Object.entries(next).map(([k, v]) => [k, Math.max(0, Math.min(avail[k] ?? 0, Math.floor(Number(v)) || 0))])))} />
            )}
            {others.length > 0 && (
              <>
                <div className="fg-step"><b>2</b> Tus otras flotas en {planet.name} <span className="muted small">· ábrelas para quitarles naves</span></div>
                <div className="fg-others">
                  {others.map((g) => {
                    const away = groupMission(game, g.id);
                    const d = drafts[g.id] ?? g.ships;
                    const n = total(d);
                    const diff = !away && !same(d, g.ships);
                    const isOpen = open === g.id && !away;
                    return (
                      <div key={g.id} className={`fg-other ${isOpen ? "open" : ""} ${away ? "away" : ""}`}>
                        <button className="fg-other-head" disabled={!!away} onClick={() => setOpen(isOpen ? null : g.id)} aria-expanded={isOpen}>
                          <span className="fg-caret" aria-hidden>{away ? "·" : isOpen ? "▾" : "▸"}</span>
                          <b>{g.name}</b>
                          <span className="muted small">{num(n)} naves{g.flagship ? ` · ★ ${unitName(g.flagship)}` : ""}</span>
                          {away ? <span className="fg-state away">Fuera · vuelve en {duration(away.returnAt - game.now)}</span>
                            : n === 0 ? <span className="fg-state short">Se disolverá</span>
                            : diff ? <span className="fg-state short">Cambiada</span> : null}
                        </button>
                        {isOpen && (
                          <div className="fg-other-body">
                            {n === 0 && <div className="small muted">Sin naves: al guardar, esta flota se disuelve.</div>}
                            {sortShipIds(Object.keys(d).filter((id) => d[id]! > 0)).map((id) => (
                              <MoveRow key={id} id={id} n={d[id]!} flag={id === g.flagship} target={thisName}
                                onMove={(k) => move(g.id, id, k, true)} onFree={(k) => move(g.id, id, k, false)} />
                            ))}
                            {n > 0 && (
                              <div className="row nomt">
                                <button className="btn small" onClick={() => moveAll(g.id, true)}>Pasar todas a {thisName}</button>
                                <button className="btn small ghost" onClick={() => moveAll(g.id, false)}>Liberar todas</button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          <div className="fg-side">
            <div className="fg-step"><b>{others.length > 0 ? 3 : 2}</b> Mando y órdenes</div>
            <label className="field">
              <span>Nave insignia</span>
              <select className="sel" value={flag} onChange={(e) => setFlagship(e.target.value)}>
                <option value="">Sin insignia</option>
                {flagOptions.map((id) => {
                  const fb = flagshipBonus(id);
                  return <option key={id} value={id}>{unitName(id)} · casco {hullClassOf(SHIP_CLASSES[id]!)}{fb ? ` · +${fb.n} ${SLOT_ROLE_NAMES[fb.role].one}` : ""}</option>;
                })}
              </select>
            </label>
            <div className="small muted">La insignia lleva el puente de mando: suma puestos de su tipo según su casco.</div>
            <label className="field">
              <span>Doctrina por defecto</span>
              <select className="sel" value={doctrine} onChange={(e) => setDoctrine(e.target.value as Doctrine)}>
                {(Object.keys(DOCTRINE_TEXT) as Doctrine[]).map((dd) => <option key={dd} value={dd}>{DOCTRINE_TEXT[dd].name}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Orden de fuego</span>
              <select className="sel" value={fireOrder} onChange={(e) => setFireOrder(e.target.value as FireOrder)}>
                {FIRE_ORDERS.map((x) => <option key={x} value={x}>{FIRE_ORDER_TEXT[x].name}</option>)}
              </select>
            </label>
            <div className="small muted">{FIRE_ORDER_TEXT[fireOrder].text}</div>
            <label className="field">
              <span>Papel al ir con otras flotas</span>
              <select className="sel" value={stance} onChange={(e) => setStance(e.target.value as FleetStance)}>
                {FLEET_STANCES.map((x) => <option key={x} value={x}>{FLEET_STANCE_TEXT[x].name}</option>)}
              </select>
            </label>
            <div className="small muted">{FLEET_STANCE_TEXT[stance].text}</div>
            <div className="field"><span>Formación por defecto</span>
              <FormationPicker game={game} value={formation} onChange={setFormation} act={act} slots={slotsOf(Object.keys(chosen))} />
            </div>
            <div className="lbl">Puestos en un ataque</div>
            <SlotMeters game={game} planet={planet} kind="ataque" ships={chosen} flagship={flag || undefined} compact />
            <div className="lbl">Puestos en minería</div>
            <SlotMeters game={game} planet={planet} kind="mineria" ships={chosen} flagship={flag || undefined} compact />
            <ForceCard ships={chosen} flagship={flag || undefined} name={name} />
          </div>
        </div>
        <div className="fg-save">
          {err && <div className="why small">{err}</div>}
          <div className="row nomt">
          <button className="btn pri" onClick={save}>{group ? "Guardar cambios" : "Crear flota"}</button>
          <span className="small muted">
            {changed.length > 0
              ? `También se guardan los cambios en ${changed.map((g) => g.name).join(", ")}.`
              : "Cada nave pertenece a una sola flota. Las naves siguen atracadas hasta que envías la flota."}
          </span>
          </div>
        </div>
      </section>
    </div>
  );
}

/** Una clase de nave dentro de otra flota: cuántas pasar a la flota que editas o dejar sin flota. */
function MoveRow({ id, n, flag, target, onMove, onFree }: { id: string; n: number; flag: boolean; target: string; onMove: (k: number) => void; onFree: (k: number) => void }) {
  const [k, setK] = useState(n);
  const q = Math.max(1, Math.min(n, k));
  return (
    <div className="fg-move">
      <HullChip id={id} />
      {unitIcon(id) && <UnitIcon id={id} size={22} />}
      <span className="sname">{flag && <span className="fg-star" title="Nave insignia">★ </span>}{unitName(id)} <b className="mono">×{num(n)}</b></span>
      <div className="stepper">
        <button className="btn small ghost" onClick={() => setK(q - 1)} aria-label="Menos">−</button>
        <NumInput min={1} max={n} value={q} onChange={(s) => setK(Math.floor(Number(s)) || 1)} aria-label={`Cuántas ${unitName(id)}`} />
        <button className="btn small ghost" onClick={() => setK(q + 1)} aria-label="Más">+</button>
      </div>
      <button className="btn small" onClick={() => onMove(q)} title={`Pasar ${q} a ${target}`}>→ A {target}</button>
      <button className="btn small ghost" onClick={() => onFree(q)} title="Dejarlas sin flota">Liberar</button>
    </div>
  );
}
