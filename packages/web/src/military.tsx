import { useEffect, useState } from "react";
import {
  AMMO_TYPES, FACILITY_NAMES, MISSION_NAMES, PIRATE_TIERS, SHIP_CLASSES, TERRAINS, ammoChoices, canHostFleet,
  deleteReport, deleteReports, distance, enqueueRepair, fleetLimits, fleetPositions, incomingRaids, isWarship, minedSoFar, missionAllows,
  officerBusy, officerExp, officerTitle, planMission, recallMission, repairFacility, repairQuote, sendMission, targetName,
  type BattleReport, type Doctrine, type FleetOrders, type GameState, type MiningStance, type MissionKind,
  type MissionTarget, type PirateNest, type Planet, type Resources, type SideResult,
  GOODS, ITEMS, ITEM_NAMES, stockOf, FAMILIES, ammoFamilies, usesAmmoType, type WeaponFamily, type GoodId, type Goods, type ItemId,
  SUPPLY, SUPPLY_IDS, DRIFT_SLOWDOWN, aboardFill, dockedSupplyCapacity, rearmFleet, unloadFleet, type Supplies,
  NEST_TYPES, OBJECTIVES, BUILDINGS, DOCKED_ORDER_TEXT, scanAdvice, type AttackObjective,
  HOLD_IDS, HOLD_NAMES, ITEM_VOLUME, holdOf, holdsOf, loadVolumes, hullClassOf, fuelStock, type HoldId, type Holds,
} from "@nova/engine";
import { CostLine, type Act } from "./common";
import { clock, compact, duration, num } from "./format";
import { Amt, Amts, GoodIcon, GoodsLine, ItemAmt, ItemIcon, ResIcon, TradeSummary, UnitIcon, unitArt, unitIcon } from "./res";
import { CrewBadge, Stars, unitName } from "./army";
import { SECURITY_TEXT } from "./galaxy";
import { CLASS_ORDER, HullChip, SHIP_CATS, shipCategory, type ShipCat } from "./production";
import { ScanPanel } from "./defense";
import { FormationPicker, slotsOf } from "./formations";
import { BattleViewer } from "./battleviewer";

const shipName = unitName;
const coords = (c: { galaxy: number; system: number; position: number }) => `[${c.galaxy}:${c.system}:${c.position}]`;
const KIND_TEXT: Record<BattleReport["kind"], string> = {
  ataque: "Ataque", defensa: "Defensa", espionaje: "Espionaje", reciclaje: "Reciclaje", exploracion: "Exploración",
  colonizacion: "Colonización", terraformacion: "Terraformación", mineria: "Minería", transporte: "Transporte", despliegue: "Despliegue",
  comercio: "Comercio",
};
const OUTCOME_TEXT: Record<BattleReport["outcome"], string> = { victoria: "Victoria", derrota: "Derrota", empate: "Empate", informe: "Informe" };

export function ShipList({ ships, empty, planet }: { ships: Record<string, number>; empty?: string; planet?: Planet }) {
  const rows = Object.entries(ships).filter(([, n]) => n > 0);
  if (rows.length === 0) return <div className="muted small">{empty ?? "Nada."}</div>;
  return (
    <ul className="shiplist">
      {rows.map(([id, n]) => (
        <li key={id}>
          <span className="uname"><UnitIcon id={id} /><HullChip id={id} />{shipName(id)} {planet && <CrewBadge planet={planet} id={id} />}</span>
          <span className="mono">{num(n)}</span>
        </li>
      ))}
    </ul>
  );
}

/* ───────────── Flotas ───────────── */

export type Plan = { kind: MissionKind; target: MissionTarget };

export function FleetView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [moveTo, setMoveTo] = useState("");
  const lim = fleetLimits(planet, game.research);
  const officers = game.officers.filter((o) => o.planetId === planet.id);
  const damagedBy: Record<string, number> = {};
  for (const d of planet.damaged) damagedBy[d.id] = (damagedBy[d.id] ?? 0) + 1;
  const orbitDebris = planet.debris.ferrita + planet.debris.silicio;
  const others = game.planets.filter((p) => p.id !== planet.id);
  const dest = others.find((p) => p.id === moveTo) ?? others[0];
  const hasShips = Object.values(planet.ships).some((n) => n > 0) || planet.damaged.length > 0;
  return (
    <>
      <section className="panel">
        <div className="lbl">Flota atracada en {planet.name}</div>
        <ShipList ships={planet.ships} planet={planet} empty={planet.kind === "planeta" ? "No hay naves. Fabrícalas en el Astillero." : "No hay naves aquí."} />
        {officers.length > 0 && (
          <div className="small mt">
            Oficiales con base aquí:{" "}
            {officers.map((o, i) => (
              <span key={o.id}>
                {i > 0 && ", "}
                {o.name} ({officerTitle(o)} <Stars e={officerExp(o)} />){officerBusy(game, o) ? " · ocupado" : ""}
              </span>
            ))}
            . El mejor libre manda la guarnición si atacan.
          </div>
        )}
        {Object.keys(damagedBy).length > 0 && (
          <>
            <div className="lbl mt">Dañadas (vuelan con menos casco)</div>
            {Object.entries(damagedBy).map(([id, n]) => {
              const q = repairQuote(planet, id);
              const f = repairFacility(planet, id);
              const avg = planet.damaged.filter((d) => d.id === id).reduce((a, d) => a + d.hull, 0) / n;
              return (
                <div key={id} className="repair">
                  <span>
                    {shipName(id)} × {n} <span className="muted small">(casco medio {Math.round(avg * 100)} %{f ? ` · ${FACILITY_NAMES[f]}` : ""})</span>
                  </span>
                  <CostLine cost={q.cost} have={planet.resources} />
                  <button className="btn small" disabled={!f} onClick={() => act((g, now) => enqueueRepair(g, planet.id, id, now, { wait: true }))}>Reparar</button>
                </div>
              );
            })}
          </>
        )}
        <div className="small muted mt">
          Defensas: {num(Object.values(planet.defenses).reduce((a, n) => a + n, 0))} (en Centro de defensa; disparan la munición del depósito).
        </div>
        <div className="small muted">
          Límites: {lim.military} puestos de combate (una fragata o un escuadrón de {lim.squadron} cazas) · {lim.support} de apoyo
          (cargueros, recicladores y mineras; las sondas no cuentan) · {lim.attackMissions} {lim.attackMissions === 1 ? "ataque" : "ataques"} a la vez.
        </div>
      </section>

      <RearmPanel game={game} planet={planet} act={act} />

      {plan && <MissionComposer game={game} planet={planet} plan={plan} act={act} onClose={() => setPlan(null)} />}

      {others.length > 0 && hasShips && (
        <section className="panel">
          <div className="lbl">Mover flota o recursos</div>
          <div className="small muted">
            Despliega naves en otro asentamiento (se quedan allí: los planetas y las lunas con dique lunar pueden recibirlas) o manda cargueros con
            mena y materiales (los cargueros) o hélix y munición (naves de suministro y transportes L y XL), por ejemplo para que tus flotas repostan en una luna.
          </div>
          <div className="row">
            <select className="sel" value={dest?.id ?? ""} onChange={(e) => setMoveTo(e.target.value)} aria-label="Destino">
              {others.map((p) => (
                <option key={p.id} value={p.id}>{p.name} {coords(p.coords)}{canHostFleet(p) ? "" : " · no recibe flotas"}</option>
              ))}
            </select>
            {dest && (
              <>
                <button className="btn small pri" disabled={!canHostFleet(dest)} onClick={() => setPlan({ kind: "despliegue", target: { type: "orbita", planetId: dest.id } })}>
                  Desplegar naves
                </button>
                <button className="btn small" onClick={() => setPlan({ kind: "transporte", target: { type: "orbita", planetId: dest.id } })}>
                  Transportar recursos
                </button>
              </>
            )}
          </div>
        </section>
      )}

      <h2 className="branch">Nidos piratas</h2>
      <div className="small muted">Bandas de varias clases repartidas por la galaxia: cuanto más lejos, más fuertes. Una sonda te dice qué traen y qué llevar.</div>
      <div className="cards">
        {[...game.nests].filter((n) => !n.gone).sort((a, b) => distance(planet.coords, a.coords) - distance(planet.coords, b.coords)).map((n) => (
          <NestCard key={n.id} nest={n} game={game} planet={planet} onPlan={(kind) => setPlan({ kind, target: { type: "nido", nestId: n.id } })} />
        ))}
        {orbitDebris > 0 && (
          <div className="card">
            <div className="card-title">Escombros en la órbita de {planet.name}</div>
            <div className="small"><Amts res={planet.debris} /></div>
            <button className="btn" onClick={() => setPlan({ kind: "reciclaje", target: { type: "orbita", planetId: planet.id } })}>Reciclar</button>
          </div>
        )}
      </div>
      <div className="small muted">Para minar asteroides, lunas o planetas, elige el cuerpo en Galaxia y pulsa «Minar».</div>
    </>
  );
}

function NestCard({ nest, game, planet, onPlan }: { nest: PirateNest; game: GameState; planet: Planet; onPlan: (k: MissionKind) => void }) {
  const tier = PIRATE_TIERS[nest.tier - 1]!;
  const dead = nest.destroyedAt !== null;
  const debris = nest.debris.ferrita + nest.debris.silicio;
  const raidsFrom = game.createdAt + (tier.raidsFromDay * 86_400_000) / game.speed;
  return (
    <div className={`card nest tier${nest.tier} ${dead ? "locked" : ""}`}>
      <div className="card-head">
        <div className="card-title">{nest.name}</div>
        <div className="level">Nivel {nest.tier}</div>
      </div>
      {nest.type && <div className="small"><span className={`chip nest-type t-${nest.type}`}>{NEST_TYPES[nest.type].name}</span> <span className="muted">{NEST_TYPES[nest.type].description}</span></div>}
      <div className="small muted">
        {coords(nest.coords)} · {TERRAINS[nest.terrainId]?.name} · distancia {num(distance(planet.coords, nest.coords))}
      </div>
      {dead ? (
        <div className="small">Destruido. Reaparece más fuerte el {clock(nest.respawnAt ?? game.now)}.</div>
      ) : nest.intel ? (
        <div className="small">
          <div className="muted">Informe de la sonda del {clock(nest.intel.at)}:</div>
          <div>
            {Object.entries({ ...nest.intel.ships, ...nest.intel.defenses })
              .map(([id, n]) => `${n} ${shipName(id).toLowerCase()}`)
              .join(", ")}
          </div>
          <div className="muted">Botín: <Amts res={nest.intel.loot} /></div>
        </div>
      ) : (
        <div className="small muted">Sin información. Una sonda te dirá qué naves hay. Recompensa: {num(tier.bounty)} créditos.</div>
      )}
      {!dead && game.now < raidsFrom && <div className="small muted">Sin incursiones hasta el {clock(raidsFrom)}.</div>}
      {debris > 0 && <div className="small">Escombros: <Amts res={nest.debris} /></div>}
      <div className="row">
        {!dead && <button className="btn pri small" onClick={() => onPlan("ataque")}>Atacar</button>}
        {!dead && <button className="btn small" onClick={() => onPlan("espionaje")}>Espiar</button>}
        {debris > 0 && <button className="btn small" onClick={() => onPlan("reciclaje")}>Reciclar</button>}
      </div>
    </div>
  );
}

const NO_SHIPS: Record<MissionKind, string> = {
  ataque: "No tienes naves de combate atracadas.",
  espionaje: "Necesitas sondas (Astillero pequeño + Sensores 1).",
  reciclaje: "Necesitas recicladores (Astillero pequeño 4).",
  exploracion: "Necesitas una sonda (Astillero pequeño + Sensores 1).",
  colonizacion: "Necesitas una colonizadora (Astillero pequeño 4, Terraformación 1).",
  puesto: "Necesitas una colonizadora (Astillero pequeño 4, Terraformación 1).",
  terraformacion: "Necesitas una terraformadora (Astillero mediano 2, Terraformación 1).",
  mineria: "Necesitas una nave minera (Astillero pequeño 2, Minería espacial 1).",
  despliegue: "No hay naves aquí.",
  transporte: "Necesitas cargueros (Astillero pequeño 1, Propulsión de combustión 2).",
  comercio: "Necesitas cargueros (Astillero pequeño 1, Propulsión de combustión 2). Puedes añadir escolta.",
};

/** Cuántas naves de cada tipo se proponen al abrir el compositor. */
function initialPick(kind: MissionKind, id: string, max: number, squadronSeats: number): number {
  if (kind === "ataque") return id === "caza_ligero" ? Math.min(max, squadronSeats) : 0;
  if (kind === "espionaje" || kind === "reciclaje" || kind === "despliegue") return max;
  if (kind === "mineria") return SHIP_CLASSES[id]?.mining ? max : 0;
  if (kind === "transporte") return shipCategory(SHIP_CLASSES[id]?.variantOf ?? id) === "transporte" ? Math.min(1, max) : 0;
  if (kind === "comercio") return (SHIP_CLASSES[id]?.cargo ?? 0) > 0 && !SHIP_CLASSES[id]?.combatant ? max : 0;
  return Math.min(1, max);
}

export const DOCTRINE_TEXT: Record<Doctrine, { name: string; text: string }> = {
  asalto: { name: "Asalto", text: "Ataque directo. Gana a flanqueo, pierde contra defensa y emboscada." },
  defensa: { name: "Defensa", text: "Línea cerrada. Fuerte contra asalto, floja contra flanqueo." },
  emboscada: { name: "Emboscada", text: "En asteroides o nebulosa, golpe inicial ×1,5 en la ronda 1. Muy fuerte contra asalto." },
  flanqueo: { name: "Flanqueo", text: "Rodea al enemigo. Fuerte contra defensa, floja contra asalto." },
};

const RES_NAMES: Record<keyof Resources, string> = { ferrita: "Ferrita", silicio: "Silicio", helio3: "Helio-3" };

/** Barras de munición a bordo por línea (solo las que usan las armas). */
export function SupplyBars({ have, cap }: { have: Supplies; cap: Supplies }) {
  return (
    <div className="supply-bars">
      {SUPPLY_IDS.filter((l) => cap[l] > 0).map((l) => {
        const f = Math.min(1, have[l] / cap[l]);
        return (
          <div key={l} className="supply-bar">
            <span className="small">{SUPPLY[l].name}</span>
            <div className={`bar ammo ${l}${f < 0.5 ? " low" : ""}`}><span style={{ width: `${Math.round(f * 100)}%` }} /></div>
            <span className="small mono">{num(have[l])} / {num(cap[l])} · {Math.round(f * 100)} %</span>
          </div>
        );
      })}
    </div>
  );
}

/** Munición de las naves atracadas: repostar a mano hasta un porcentaje y lo que gastaron en su último combate. */
function RearmPanel({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const [pct, setPct] = useState(100);
  const cap = dockedSupplyCapacity(planet);
  const have = planet.aboard ?? { proyectil: 0, misil: 0, celda: 0 };
  const depot = planet.depot ?? { proyectil: 0, misil: 0, celda: 0 };
  const fill = aboardFill(planet);
  const last = planet.lastSupply;
  const lines = SUPPLY_IDS.filter((l) => cap[l] > 0);
  if (lines.length === 0 && !last) return null;
  const need = (l: (typeof SUPPLY_IDS)[number]) => Math.max(0, Math.floor((cap[l] * pct) / 100 - have[l]));
  const short = lines.filter((l) => need(l) > depot[l]);
  const lastReport = last ? game.reports.find((r) => r.id === last.reportId) : undefined;
  return (
    <section className="panel">
      <div className="lbl">Munición a bordo de las naves atracadas</div>
      {lines.length > 0 && (
        <>
          <SupplyBars have={have} cap={cap} />
          <div className="row mt rearm">
            <label className="small">Repostar hasta</label>
            <input type="range" min={0} max={100} step={5} value={pct} onChange={(e) => setPct(Number(e.target.value))} aria-label="Porcentaje" />
            <span className="mono small">{pct} %</span>
            <button className="btn small pri" disabled={lines.every((l) => need(l) <= 0 || depot[l] < 1)} onClick={() => act((g) => rearmFleet(g, planet.id, pct))}>
              Repostar munición
            </button>
            <button className="btn small ghost" disabled={lines.every((l) => have[l] <= 0)} onClick={() => act((g) => unloadFleet(g, planet.id))}>
              Descargar al depósito
            </button>
          </div>
          <div className="small muted">
            Sube {lines.map((l) => `${num(Math.min(need(l), depot[l]))} ${SUPPLY[l].unit}`).join(", ")} del depósito
            (hay {lines.map((l) => `${num(depot[l])} ${SUPPLY[l].unit}`).join(", ")}).
            {short.length > 0 && <span className="warn"> El depósito no llega para {short.map((l) => SUPPLY[l].name.toLowerCase()).join(" ni ")}.</span>}
          </div>
          {lines.some((l) => (fill[l] ?? 1) < 0.5) && <div className="warn small">Hay naves con menos de la mitad de su munición: repostar antes de salir.</div>}
        </>
      )}
      {last && (
        <div className="last-supply mt">
          <div className="lbl">Último combate {lastReport ? `· ${lastReport.title}` : ""} · {clock(last.at)}</div>
          <div className="small">
            Gastaron {SUPPLY_IDS.filter((l) => last.used[l] > 0).map((l) => `${num(last.used[l])} ${SUPPLY[l].unit}`).join(", ") || "nada"}
            {last.special > 0 ? ` y ${num(last.special)} cargas de ${AMMO_TYPES[last.specialType ?? ""]?.name.toLowerCase() ?? "especial"}` : ""}.
            {lastReport?.battle && (() => {
              const side = lastReport.playerSide === "defensor" ? lastReport.battle.defensor : lastReport.battle.atacante;
              const fire = Object.values(side.fire ?? {});
              const shots = fire.reduce((a, f) => a + (f?.shots ?? 0), 0);
              const hits = fire.reduce((a, f) => a + (f?.hits ?? 0), 0);
              const dmg = fire.reduce((a, f) => a + (f?.shield ?? 0) + (f?.hull ?? 0), 0);
              return shots > 0 ? ` ${num(shots)} disparos, ${num(hits)} impactos (${Math.round((100 * hits) / shots)} % de acierto), ${compact(dmg)} de daño.` : "";
            })()}
          </div>
        </div>
      )}
    </section>
  );
}

/** Cuánto helio-3 cargar: lo justo, más (reserva) o menos (la vuelta va a la deriva). */
function FuelPicker({ info, pct, setPct, oneWay }: {
  info: { tank: number; fuelNeed: number; fuelOneWay: number; fuel: number };
  pct: number | null; setPct: (n: number | null) => void; oneWay: boolean;
}) {
  const p = (n: number) => (100 * n) / Math.max(1, info.tank);
  const needPct = Math.min(100, Math.ceil(p(info.fuelNeed)));
  const onePct = Math.min(100, Math.ceil(p(info.fuelOneWay)));
  const load = pct ?? info.fuel;
  const cur = Math.round(p(load));
  const tooFar = info.fuelOneWay > info.tank;
  return (
    <div className="orders fuel">
      <div className="lbl">Hélix · tanques de {num(info.tank)}</div>
      <div className="fuel-track">
        <input type="range" min={0} max={info.tank} step={1} value={load} onChange={(e) => setPct(Number(e.target.value))} aria-label="Combustible" />
        {!oneWay && <i className="mark one" style={{ left: `${p(info.fuelOneWay)}%` }} title="Solo la ida" />}
        <i className="mark need" style={{ left: `${Math.min(100, p(info.fuelNeed))}%` }} title={oneWay ? "La ida" : "Ida y vuelta"} />
      </div>
      <div className="small">
        Carga {cur} % ({num(load)} de hélix). {oneWay ? "La ida" : "Ida y vuelta"} necesita el {needPct} % ({num(info.fuelNeed)}).
        {" "}<button className="btn ghost small" onClick={() => setPct(null)}>Lo justo</button>
        <button className="btn ghost small" onClick={() => setPct(info.tank)}>Llenar</button>
      </div>
      {tooFar ? (
        <div className="danger-note">Demasiado lejos: ni con los tanques llenos llegan.</div>
      ) : load < info.fuelOneWay ? (
        <div className="danger-note">Con menos del {onePct} % no llegan al destino.</div>
      ) : load < info.fuelNeed && !oneWay ? (
        <div className="warn">
          Con menos del {needPct} % la flota se quedará varada a la vuelta: volverá a la deriva, hasta {DRIFT_SLOWDOWN} veces más lenta.
        </div>
      ) : load > info.fuelNeed ? (
        <div className="small muted">Lo que sobre en los tanques se descarga al volver.</div>
      ) : null}
    </div>
  );
}

export function MissionComposer(props: { game: GameState; planet: Planet; plan: Plan; act: Act; onClose: () => void }) {
  const { game, planet, plan, act } = props;
  const available: Record<string, number> = {};
  for (const [id, n] of Object.entries(planet.ships)) available[id] = (available[id] ?? 0) + n;
  for (const d of planet.damaged) available[d.id] = (available[d.id] ?? 0) + 1;
  const ids = Object.keys(available).filter((id) => missionAllows(plan.kind, id));
  const [sel, setSel] = useState<Record<string, string>>(() => {
    const lim = fleetLimits(planet);
    const init: Record<string, string> = {};
    for (const id of ids) init[id] = String(initialPick(plan.kind, id, available[id]!, lim.squadron * lim.military));
    return init;
  });
  const ships: Record<string, number> = {};
  for (const id of ids) ships[id] = Math.max(0, Math.min(available[id]!, Math.floor(Number(sel[id]) || 0)));
  const freeOfficers = game.officers.filter((o) => o.planetId === planet.id && !officerBusy(game, o)).sort((a, b) => b.xp - a.xp);
  const combat = plan.kind === "ataque" || plan.kind === "mineria" || plan.kind === "despliegue";
  const [orders, setOrders] = useState<FleetOrders>(() => ({
    officerId: plan.kind === "ataque" ? freeOfficers[0]?.id ?? null : null, doctrine: "asalto", ammo: "estandar", stance: "huir",
    objective: plan.kind === "ataque" ? "saqueo" : undefined, formation: "linea_cerrada",
  }));
  const [special, setSpecial] = useState("");
  const [fuelPct, setFuelPct] = useState<number | null>(null);
  const [cargo, setCargo] = useState<Record<keyof Resources, string>>({ ferrita: "0", silicio: "0", helio3: "0" });
  const cargoRes: Resources = { ferrita: Math.max(0, Number(cargo.ferrita) || 0), silicio: Math.max(0, Number(cargo.silicio) || 0), helio3: Math.max(0, Number(cargo.helio3) || 0) };
  const [goodsSel, setGoodsSel] = useState<Partial<Record<GoodId, string>>>({});
  const goodsLoad: Goods = {};
  for (const gid of GOODS) {
    const n = Math.max(0, Math.min(Math.floor(stockOf(planet, gid)), Math.floor(Number(goodsSel[gid]) || 0)));
    if (n > 0) goodsLoad[gid] = n;
  }
  const [sellAll, setSellAll] = useState(true);
  const [buy, setBuy] = useState<Partial<Record<ItemId, string>>>({});
  const buyOrders: Partial<Record<ItemId, number>> = {};
  for (const [it, n] of Object.entries(buy) as [ItemId, string][]) if (Number(n) > 0) buyOrders[it] = Math.floor(Number(n));
  const carries = plan.kind === "transporte" || plan.kind === "despliegue" || plan.kind === "comercio";
  const sendOrders: FleetOrders = {
    ...orders,
    officerId: plan.kind === "ataque" || plan.kind === "despliegue" ? orders.officerId : null,
    ammoCharges: special.trim() === "" ? undefined : Math.max(0, Math.floor(Number(special) || 0)),
    cargo: carries ? cargoRes : undefined,
    goods: carries ? goodsLoad : undefined,
    trade: plan.kind === "comercio" ? { sellAll, buy: buyOrders } : undefined,
  };
  // Combustible: el plan sin cantidad dice lo que cabe y lo que hace falta.
  const base = planMission(game, planet.id, plan.kind, plan.target, ships, sendOrders);
  const fuelInfo = base.ok ? base.value : null;
  if (fuelInfo && fuelPct !== null) sendOrders.fuel = Math.min(fuelInfo.tank, fuelPct);
  const check = fuelPct === null ? base : planMission(game, planet.id, plan.kind, plan.target, ships, sendOrders);
  const pos = fleetPositions(planet, ships);
  const lim = fleetLimits(planet, game.research);
  const targetNest = plan.target.type === "nido" ? game.nests.find((n) => n.id === (plan.target as { nestId: string }).nestId) : undefined;
  const terrain = targetNest ? TERRAINS[targetNest.terrainId ?? "abierto"] : undefined;
  const escorts = Object.entries(ships).filter(([id, n]) => n > 0 && isWarship(id)).length;
  const homes = game.planets.filter((p) => p.id !== planet.id && canHostFleet(p));
  const canReturnElsewhere = homes.length > 0 && plan.kind !== "despliegue" && plan.kind !== "colonizacion" && plan.kind !== "puesto" && plan.kind !== "terraformacion";
  const v = check.ok ? check.value : null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.onClose]);
  return (
    <div className="modal-scrim" onClick={props.onClose}>
    <section className="modal composer" role="dialog" aria-modal="true" aria-label={MISSION_NAMES[plan.kind]} onClick={(e) => e.stopPropagation()}>
      <div className="card-head composer-head">
        <div>
          <div className="lbl">{MISSION_NAMES[plan.kind]}</div>
          <h2 className="reph">{targetName(game, plan.target)}</h2>
        </div>
        <button className="btn ghost small" onClick={props.onClose}>Cerrar</button>
      </div>
      {ids.length === 0 ? (
        <div className="muted small">{NO_SHIPS[plan.kind]}</div>
      ) : (
        <ShipPicker ids={ids} available={available} sel={sel} setSel={setSel} />
      )}
      {(plan.kind === "ataque" || plan.kind === "mineria") && (
        <div className="small muted">Puestos de combate {pos.military}/{lim.military} · apoyo {pos.support}/{lim.support}</div>
      )}

      {plan.kind === "mineria" && (
        <div className="orders">
          <div className="field">
            <span>Si aparecen piratas</span>
            <div className="seg">
              {(["huir", "combatir"] as MiningStance[]).map((s) => (
                <button key={s} className={orders.stance === s ? "on" : ""} onClick={() => setOrders({ ...orders, stance: s })}>
                  {s === "huir" ? "Huir a la base" : "Combatir"}
                </button>
              ))}
            </div>
          </div>
          <div className="small muted">
            {orders.stance === "huir"
              ? "Al detectar hostiles se corta la extracción y la flota vuelve sin combatir con la mena que lleve."
              : "La flota se queda y pelea con su escolta. Si gana, sigue minando; si pierde, los piratas se llevan parte de la mena."}
          </div>
          {orders.stance === "combatir" && escorts === 0 && (
            <div className="danger-note">
              Sin escolta: las torretas de las mineras solo espantan cazas. Contra fragatas o naves de línea la posibilidad de perder las
              mineras es muy alta.
            </div>
          )}
          {v?.mining && (
            <div className="small">
              Extrae {num(v.mining.perHour)}/h · bodega de mena {num(v.mining.hold)} · llena en {duration(v.mining.fillMs)} · región de{" "}
              {SECURITY_TEXT[v.mining.security]}: piratas en el {Math.round(v.mining.pirateChance * 100)} % de las salidas.
              {(ships.carguero_ligero ?? 0) > 0 && " Los cargueros añaden bodega: la flota se queda más tiempo."}
            </div>
          )}
        </div>
      )}

      {plan.kind === "ataque" && (
        <div className="orders">
          <label className="field">
            <span>Oficial al mando</span>
            <select className="sel" value={orders.officerId ?? ""} onChange={(e) => setOrders({ ...orders, officerId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Sin oficial (nivel 0)</option>
              {freeOfficers.map((o) => (
                <option key={o.id} value={o.id}>{o.name} · {officerTitle(o)} {officerExp(o).level}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Doctrina</span>
            <select className="sel" value={orders.doctrine} onChange={(e) => setOrders({ ...orders, doctrine: e.target.value as Doctrine })}>
              {(Object.keys(DOCTRINE_TEXT) as Doctrine[]).map((d) => (
                <option key={d} value={d}>{DOCTRINE_TEXT[d].name}</option>
              ))}
            </select>
          </label>
          <div className="small muted">
            {DOCTRINE_TEXT[orders.doctrine ?? "asalto"].text}
            {orders.doctrine === "emboscada" && terrain && (terrain.allowsAmbush ? ` ${terrain.name}: la emboscada funciona aquí.` : ` ${terrain.name}: aquí no hay dónde emboscar.`)}
          </div>
          <div className="lbl">Objetivo</div>
          <div className="objectives">
            {(Object.keys(OBJECTIVES) as AttackObjective[]).filter((o) => !OBJECTIVES[o].onlyNests || plan.target.type === "nido").map((o) => (
              <button key={o} className={`order-card ${orders.objective === o ? "on" : ""} ${o === "destruccion_total" ? "total" : ""}`} onClick={() => setOrders({ ...orders, objective: o })}>
                <b>{OBJECTIVES[o].name}</b>
                <span className="small">{OBJECTIVES[o].text}</span>
              </button>
            ))}
          </div>
          {targetNest?.intel && <ScanPanel advice={scanAdvice(targetNest.intel.ships, targetNest.intel.defenses)} title={`Escaneo de la sonda (${clock(targetNest.intel.at)})`} />}
        </div>
      )}

      {(plan.kind === "ataque" || plan.kind === "mineria" || plan.kind === "comercio") && (
        <div className="orders">
          <div className="lbl">Formación</div>
          <FormationPicker game={game} value={orders.formation ?? "linea_cerrada"} onChange={(id) => setOrders({ ...orders, formation: id })} act={act} slots={slotsOf(Object.keys(ships).filter((id) => ships[id]! > 0))} />
        </div>
      )}

      {combat && v && v.ammoCapacity > 0 && (
        <div className="orders">
          <div className="lbl">Munición de las armas · caben {num(v.ammoCapacity)} cargas</div>
          <label className="field">
            <span>Especial</span>
            <select className="sel" value={orders.ammo} onChange={(e) => { setOrders({ ...orders, ammo: e.target.value }); setSpecial(""); }}>
              {ammoChoices().map((a) => (
                <option
                  key={a.type}
                  value={a.type}
                  disabled={a.type !== "estandar" && ((planet.ammo[a.type] ?? 0) <= 0 || !Object.keys(ships).some((id) => usesAmmoType(id, a.type)))}
                >
                  {a.type === "estandar" ? "Ninguna (solo básica)" : `${a.name} · ${ammoFamilies(AMMO_TYPES[a.type]!).map((f) => FAMILIES[f].name.toLowerCase()).join(", ")} (${num(planet.ammo[a.type] ?? 0)})`}
                </option>
              ))}
            </select>
          </label>
          {orders.ammo !== "estandar" && (
            <label className="field">
              <span>Cargas especiales</span>
              <input type="number" min={0} inputMode="numeric" placeholder={String(v.ammoCharges)} value={special} onChange={(e) => setSpecial(e.target.value)} />
            </label>
          )}
          <SupplyBars have={v.supply} cap={v.supplyCap} />
          <div className="small muted">
            Llevan la munición que tienen a bordo{v.ammoCharges > 0 ? ` y ${num(v.ammoCharges)} cargas de ${AMMO_TYPES[orders.ammo ?? "estandar"]?.name.toLowerCase()}` : ""}.
            Lo que no disparen vuelve con ellas, a bordo.
          </div>
          {v.supplyLow && (
            <div className="warn">
              Van con poca munición: sin ella las armas disparan a medio gas.{" "}
              <button className="btn small" onClick={() => act((g) => rearmFleet(g, planet.id, 100))}>Repostar al 100 %</button>
            </div>
          )}
        </div>
      )}

      {carries && (
        <CargoPanel
          planet={planet} kind={plan.kind} ships={ships} damaged={planet.damaged.filter((d) => (ships[d.id] ?? 0) > 0)}
          free={v?.free} cargo={cargo} setCargo={setCargo} goodsSel={goodsSel} setGoodsSel={setGoodsSel} load={loadVolumes(cargoRes, goodsLoad)}
        />
      )}

      {plan.kind === "comercio" && (
        <div className="orders">
          <div className="field">
            <span>Al llegar</span>
            <div className="seg">
              <button className={sellAll ? "on" : ""} onClick={() => setSellAll(true)}>Vender la carga</button>
              <button className={!sellAll ? "on" : ""} onClick={() => setSellAll(false)}>Solo entregar contratos</button>
            </div>
          </div>
          <div className="lbl">Comprar allí y traer (con tus créditos, hasta llenar la bodega)</div>
          <div className="picker">
            {ITEMS.map((it) => (
              <label key={it} className="pick">
                <span><ItemIcon item={it} /> {ITEM_NAMES[it]}</span>
                <input type="number" min={0} inputMode="numeric" placeholder="0" value={buy[it] ?? ""} onChange={(e) => setBuy({ ...buy, [it]: e.target.value })} />
              </label>
            ))}
          </div>
          <div className="small muted">
            Los contratos de entrega de este mercado se cumplen solos si llevas la mercancía. Fuera de los centros de Vanguardia hay
            emboscadas piratas{escorts === 0 ? ": una escolta de dos naves de combate o más las reduce a la mitad." : "; tu escolta las reduce a la mitad."}
          </div>
        </div>
      )}

      {canReturnElsewhere && (
        <label className="field">
          <span>Al terminar, volver a</span>
          <select className="sel" value={orders.returnTo ?? planet.id} onChange={(e) => setOrders({ ...orders, returnTo: e.target.value === planet.id ? undefined : e.target.value })}>
            <option value={planet.id}>{planet.name} (salida)</option>
            {homes.map((p) => (
              <option key={p.id} value={p.id}>{p.name} {coords(p.coords)}</option>
            ))}
          </select>
        </label>
      )}

      {fuelInfo && fuelInfo.tank > 0 && (
        <FuelPicker info={fuelInfo} pct={fuelPct} setPct={setFuelPct} oneWay={plan.kind === "despliegue" || plan.kind === "colonizacion" || plan.kind === "puesto"} />
      )}

      {v ? (
        <div className="small">
          Llega en {duration(v.travelMs)}
          {plan.kind === "colonizacion" || plan.kind === "puesto"
            ? " · la colonizadora se queda allí"
            : plan.kind === "terraformacion"
              ? " · se queda en órbita hasta llegar a 100"
              : plan.kind === "despliegue"
                ? " · las naves se quedan allí"
                : plan.kind === "mineria"
                  ? ` · vuelve ${duration(v.backMs)} después de llenar la bodega`
                  : ` · vuelve en ${duration(v.travelMs + v.backMs)}${v.drift ? " (a la deriva)" : ""}`}
          {" "}· hélix <ItemAmt item="helix" n={v.fuel} />{v.cargo > 0 ? ` · bodega ${num(v.cargo)}` : ""}
          {Number.isFinite(v.autonomyMs) && <> · autonomía {duration(v.autonomyMs)}</>}
          {v.damaged.length > 0 && <span className="bad"> · {v.damaged.length} van dañadas</span>}
          {Number.isFinite(v.autonomyMs) && plan.kind !== "despliegue" && v.autonomyMs < v.travelMs + v.backMs + (v.mining?.fillMs ?? 0) && (
            <div className="warn">
              Se quedarán sin víveres antes de volver: rinden un 30 % menos en combate{plan.kind === "mineria" ? " y cortan la extracción" : ""}. Lleva naves de suministro.
            </div>
          )}
        </div>
      ) : (
        <div className="small why">{check.ok ? "" : check.reason}</div>
      )}
      <button
        className={`btn ${check.ok ? "pri" : ""}`}
        disabled={!check.ok}
        onClick={() => {
          act((g, now) => sendMission(g, planet.id, plan.kind, plan.target, ships, now, sendOrders));
          props.onClose();
        }}
      >
        Enviar flota
      </button>
    </section>
    </div>
  );
}

/** Naves de la misión agrupadas por tipo (militar, transporte, minería…) y por clase de casco. */
function ShipPicker({ ids, available, sel, setSel }: {
  ids: string[]; available: Record<string, number>; sel: Record<string, string>; setSel: (s: Record<string, string>) => void;
}) {
  const groups = SHIP_CATS.map((c) => ({
    ...c,
    ids: ids.filter((id) => shipCategory(SHIP_CLASSES[id]?.variantOf ?? id) === c.id)
      .sort((a, b) => CLASS_ORDER[hullClassOf(SHIP_CLASSES[a]!)] - CLASS_ORDER[hullClassOf(SHIP_CLASSES[b]!)] || shipName(a).localeCompare(shipName(b))),
  })).filter((g) => g.ids.length > 0);
  const setN = (id: string, n: number) => setSel({ ...sel, [id]: String(Math.max(0, Math.min(available[id]!, n))) });
  const allIn = (g: { ids: string[] }) => g.ids.every((id) => Number(sel[id] ?? 0) >= available[id]!);
  return (
    <div className="spicker">
      {groups.map((g) => (
        <div key={g.id} className="sgroup">
          <div className="sgroup-head">
            <span className="lbl">{g.label}</span>
            <button className="btn ghost small" onClick={() => {
              const next = { ...sel };
              const fill = !allIn(g);
              for (const id of g.ids) next[id] = String(fill ? available[id] : 0);
              setSel(next);
            }}>{allIn(g) ? "Ninguna" : "Todas"}</button>
          </div>
          {g.ids.map((id) => {
            const n = Number(sel[id] ?? 0) || 0;
            return (
              <div key={id} className={`srow ${n > 0 ? "on" : ""}`}>
                <HullChip id={id} />
                {unitIcon(id) && <UnitIcon id={id} size={26} />}
                <span className="sname">{shipName(id)}<span className="muted small"> · tienes {num(available[id]!)}</span></span>
                <div className="stepper">
                  <button className="btn small ghost" onClick={() => setN(id, n - 1)} aria-label="Menos">−</button>
                  <input type="number" min={0} max={available[id]} inputMode="numeric" value={sel[id] ?? "0"} onChange={(e) => setSel({ ...sel, [id]: e.target.value })} aria-label={shipName(id)} />
                  <button className="btn small ghost" onClick={() => setN(id, n + 1)} aria-label="Más">+</button>
                  <button className="btn small ghost" onClick={() => setN(id, available[id]!)}>Máx.</button>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const HOLD_TEXT: Record<HoldId, string> = {
  general: "Mena y materiales: ferrita, silicio, helio-3, raros y refinados.",
  combustible: "Hélix. Solo en naves de suministro, cisternas y transportes L y XL. Ocupa el doble que la mena.",
  municion: "Proyectiles, misiles y celdas. Solo en naves de suministro y transportes L y XL. Abulta más (un misil ocupa 6).",
};

/** Carga por bodegas: cada cosa en la suya, con su volumen. */
function CargoPanel(props: {
  planet: Planet; kind: MissionKind; ships: Record<string, number>; damaged: { id: string }[]; free?: Holds;
  cargo: Record<keyof Resources, string>; setCargo: (c: Record<keyof Resources, string>) => void;
  goodsSel: Partial<Record<GoodId, string>>; setGoodsSel: (g: Partial<Record<GoodId, string>>) => void; load: Holds;
}) {
  const { planet, cargo, setCargo, goodsSel, setGoodsSel, load } = props;
  const holds = props.free ?? holdsOf(props.ships, props.damaged);
  const items = (h: HoldId): ItemId[] => [...(Object.keys(RES_NAMES) as ItemId[]), ...GOODS].filter((it) => holdOf(it) === h);
  const have = (it: ItemId) => (it === "helix" ? fuelStock(planet) : stockOf(planet, it));
  return (
    <div className="orders holds">
      <div className="lbl">{props.kind === "comercio" ? "Carga para vender o entregar" : "Carga"} · por bodegas</div>
      {HOLD_IDS.map((h) => {
        const cap = holds[h];
        const used = load[h];
        const list = items(h).filter((it) => (it in RES_NAMES) || have(it) >= 1);
        return (
          <div key={h} className={`hold h-${h} ${cap <= 0 ? "off" : ""}`}>
            <div className="hold-head">
              <b>{HOLD_NAMES[h]}</b>
              <span className="small mono">
                {h === "combustible" ? `${num(used / ITEM_VOLUME.helix)} / ${num(cap / ITEM_VOLUME.helix)} de hélix` : `${num(used)} / ${num(cap)}${h === "municion" ? " de volumen" : ""}`}
              </span>
            </div>
            <div className={`bar hold-bar ${used > cap ? "over" : ""}`}><span style={{ width: `${cap > 0 ? Math.min(100, (100 * used) / cap) : 0}%` }} /></div>
            <div className="small muted">{HOLD_TEXT[h]}{h === "combustible" && props.free ? " Lo que no cabe del viaje en los tanques propios ya va aquí." : ""}</div>
            {cap > 0 && list.length > 0 && (
              <div className="picker">
                {list.map((it) => {
                  const isRes = it in RES_NAMES;
                  const val = isRes ? cargo[it as keyof Resources] : goodsSel[it as GoodId] ?? "0";
                  const max = Math.floor(Math.min(have(it), (cap - used) / ITEM_VOLUME[it] + (Number(val) || 0)));
                  const set = (x: string) => (isRes ? setCargo({ ...cargo, [it]: x }) : setGoodsSel({ ...goodsSel, [it]: x }));
                  return (
                    <label key={it} className="pick">
                      <span><ItemIcon item={it} /> {ITEM_NAMES[it]} <span className="muted small">(hay {num(have(it))}{ITEM_VOLUME[it] > 1 ? ` · ocupa ${ITEM_VOLUME[it]}` : ""})</span></span>
                      <span className="row nomt">
                        <input type="number" min={0} inputMode="numeric" value={val} onChange={(e) => set(e.target.value)} />
                        <button className="btn ghost small" onClick={() => set(String(Math.max(0, max)))}>Máx.</button>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function RaidBanner({ game, planet }: { game: GameState; planet: Planet }) {
  const raids = incomingRaids(game, planet.id);
  if (raids.length === 0) return null;
  const r = raids[0]!;
  const nest = game.nests.find((n) => n.id === r.nestId);
  const total = Object.values(r.ships).reduce((a, x) => a + x, 0);
  return (
    <div className="banner alert-banner">
      <div>
        <b>⚠ Incursión pirata en {duration(r.arriveAt - game.now)} · {OBJECTIVES[r.objective ?? "saqueo"].name.toLowerCase()}</b>
        <div className="small">
          {nest?.name} manda {total} naves contra {planet.name}. Pelearán por capas tu flota defensora, la órbita y la superficie; si cae
          todo, cumplen su objetivo. Revisa la pestaña Defensa planetaria. {raids.length > 1 ? `Hay ${raids.length} incursiones en camino.` : ""}
        </div>
      </div>
    </div>
  );
}

/* ───────────── Informes ───────────── */

export function ReportsView({ game, act, rerender }: { game: GameState; act: Act; rerender: () => void }) {
  const reports = [...game.reports].reverse();
  const [openId, setOpenId] = useState<number | null>(reports[0]?.id ?? null);
  const [confirmAll, setConfirmAll] = useState(false);
  const open = reports.find((r) => r.id === openId) ?? reports[0];
  useEffect(() => {
    if (open && !open.read) {
      open.read = true;
      rerender();
    }
  }, [open, rerender]);
  if (reports.length === 0)
    return (
      <section className="panel">
        <div className="lbl">Informes</div>
        <div className="muted small">Aquí aparecerán tus batallas, espionajes, reciclajes, exploraciones, colonias y minería.</div>
      </section>
    );
  const read = reports.filter((r) => r.read).length;
  return (
    <div className="reports">
      <section className="panel replist">
        <div className="card-head">
          <div className="lbl">Informes ({reports.length})</div>
        </div>
        <div className="row nomt">
          <button className="btn ghost small" disabled={read === 0} onClick={() => act((g) => deleteReports(g, "leidos") > 0)}>
            🗑 Borrar leídos ({read})
          </button>
          {!confirmAll ? (
            <button className="btn ghost small" onClick={() => setConfirmAll(true)}>🗑 Borrar todos</button>
          ) : (
            <>
              <button className="btn danger small" onClick={() => { act((g) => deleteReports(g, "todos") > 0); setConfirmAll(false); }}>Sí, todos</button>
              <button className="btn ghost small" onClick={() => setConfirmAll(false)}>No</button>
            </>
          )}
        </div>
        {reports.map((r) => (
          <div key={r.id} className={`repitem ${open?.id === r.id ? "on" : ""} ${r.read ? "" : "unread"}`}>
            <button className="repopen" onClick={() => setOpenId(r.id)}>
              <span className={`pill ${r.outcome}`}>{r.outcome === "informe" ? KIND_TEXT[r.kind] : OUTCOME_TEXT[r.outcome]}</span>
              <span className="reptitle">{r.title}</span>
              <span className="mono muted small">{clock(r.at)}</span>
            </button>
            <button className="trash" aria-label="Borrar informe" title="Borrar informe" onClick={() => act((g) => deleteReport(g, r.id))}>
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden><path d="M9 3h6l1 2h4v2H4V5h4l1-2zm-3 6h12l-1 12H7L6 9zm4 2v8h1.5v-8H10zm3.5 0v8H15v-8h-1.5z" fill="currentColor" /></svg>
            </button>
          </div>
        ))}
      </section>
      {open && <ReportDetail report={open} onDelete={() => act((g) => deleteReport(g, open.id))} />}
    </div>
  );
}

function ReportDetail({ report: r, onDelete }: { report: BattleReport; onDelete: () => void }) {
  const b = r.battle;
  const me = b ? (r.playerSide === "atacante" ? b.atacante : b.defensor) : null;
  const them = b ? (r.playerSide === "atacante" ? b.defensor : b.atacante) : null;
  const meKey = r.playerSide === "atacante" ? "atacante" : "defensor";
  const themKey = meKey === "atacante" ? "defensor" : "atacante";
  return (
    <section className="panel repdetail">
      <div className="card-head">
        <div>
          <div className="lbl">{KIND_TEXT[r.kind]} · {clock(r.at)}</div>
          <h2 className="reph">{r.title}</h2>
        </div>
        <div className="row nomt">
          <span className={`pill big ${r.outcome}`}>{OUTCOME_TEXT[r.outcome]}</span>
          <button className="btn ghost small" onClick={onDelete}>🗑 Borrar</button>
        </div>
      </div>
      {b && me && them && (
        <>
          <div className="small">{b.reason} · {b.roundsFought} {b.roundsFought === 1 ? "ronda" : "rondas"}</div>
          {r.formations && (r.formations.atacante || r.formations.defensor) && (
            <div className="small muted">
              Formaciones: {r.playerSide === "atacante" ? "tú" : "ellos"} {r.formations.atacante ?? "sin formación"} · {r.playerSide === "atacante" ? "ellos" : "tú"} {r.formations.defensor ?? "solo defensas"}
            </div>
          )}
          <BattleViewer report={r} />
          <FireSummary me={me} them={them} />
          <CombatExtras me={me} them={them} />
          <div className="lbl mt">Ronda a ronda</div>
          <div className="tblwrap">
            <table className="tbl rounds">
              <thead>
                <tr>
                  <th rowSpan={2}>Ronda</th>
                  <th colSpan={4} className="grp">Tus fuerzas</th>
                  <th colSpan={4} className="grp">Enemigo</th>
                  <th rowSpan={2}></th>
                </tr>
                <tr>
                  <th>Naves</th><th>Moral</th><th>Impactos</th><th>Daño</th>
                  <th>Naves</th><th>Moral</th><th>Impactos</th><th>Daño</th>
                  <th>Fase</th>
                </tr>
              </thead>
              <tbody>
                {b.rounds.map((x) => (
                  <tr key={x.round}>
                    <td>{x.round === 0 ? "Inicio" : x.round}</td>
                    <td>{x[meKey].ships}</td>
                    <td>{Math.round(x[meKey].morale)}</td>
                    <td className="mono nowrap">{x.fire ? `${num(x.fire[meKey].hits)} / ${num(x.fire[meKey].shots)}` : "—"}</td>
                    <td className="mono">{x.fire ? compact(x.fire[meKey].damage) : "—"}</td>
                    <td>{x[themKey].ships}</td>
                    <td>{Math.round(x[themKey].morale)}</td>
                    <td className="mono nowrap">{x.fire ? `${num(x.fire[themKey].hits)} / ${num(x.fire[themKey].shots)}` : "—"}</td>
                    <td className="mono">{x.fire ? compact(x.fire[themKey].damage) : "—"}</td>
                    <td className="small muted nowrap">{x.phase ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(me.fire || them.fire) && (
            <div className="sides stack">
              <FireTable title="Tu fuego por armas" side={me} />
              <FireTable title="Fuego enemigo" side={them} />
            </div>
          )}
          <div className="sides stack">
            <Losses title="Tus fuerzas" side={me} />
            <Losses title="Enemigo" side={them} />
          </div>
          {(b.debris.ferrita > 0 || b.debris.silicio > 0) && (
            <div className="small">Escombros: <Amts res={b.debris} /> (recógelos con recicladores).</div>
          )}
        </>
      )}
      {r.ammoUsed && (
        <div className="small">
          Munición gastada:{" "}
          {r.ammoUsed.lines
            ? SUPPLY_IDS.filter((l) => r.ammoUsed!.lines![l] > 0).map((l) => `${num(r.ammoUsed!.lines![l])} ${SUPPLY[l].unit}`).join(", ") || "ninguna"
            : `${num(r.ammoUsed.basic)} cargas`}
          {r.ammoUsed.special > 0 ? ` y ${num(r.ammoUsed.special)} de ${AMMO_TYPES[r.ammoUsed.type ?? ""]?.name.toLowerCase() ?? "especial"}` : ""}
          {r.ammoUsed.left && ` · queda a bordo: ${SUPPLY_IDS.map((l) => `${num(r.ammoUsed!.left![l])} ${SUPPLY[l].name.toLowerCase()}`).join(", ")}`}
          {r.ammoUsed.left && SUPPLY_IDS.some((l) => (r.ammoUsed!.lines?.[l] ?? 0) > 0 && r.ammoUsed!.left![l] <= 0) ? " · se quedaron sin munición" : ""}
        </div>
      )}
      {!b && r.kind === "defensa" && <div className="small">No había naves ni defensas para combatir.</div>}
      {r.siege && <SiegeSummary report={r} />}
      {r.advice && <ScanPanel advice={r.advice} />}
      {r.loot && (
        <div className="small">
          {r.playerSide === "defensor" ? "Se llevaron" : "Botín"}: <Amts res={r.loot} />
          {r.playerSide === "atacante" && " (lo que cupo en las bodegas)"}
        </div>
      )}
      {r.trade && <TradeSummary t={r.trade} />}
      {r.mined && <div className="small">{r.kind === "comercio" ? "Recursos comprados" : "Mena en las bodegas"}: <Amts res={r.mined} /></div>}
      {r.goods && Object.keys(r.goods).length > 0 && <div className="small">{r.kind === "comercio" ? "Bienes a bordo" : "Raros"}: <GoodsLine goods={r.goods} /></div>}
      {r.bounty && <div className="small effect">Recompensa: {num(r.bounty)} créditos</div>}
      {r.satellitesLost && <div className="small">Satélites solares destruidos en órbita: {r.satellitesLost}</div>}
      {r.defensesRebuilt && (
        <div className="small">Defensas reconstruidas: {Object.entries(r.defensesRebuilt).map(([id, n]) => `${n} ${shipName(id).toLowerCase()}`).join(", ")}</div>
      )}
      {r.intel && (
        <>
          <div className="lbl mt">Naves y defensas</div>
          <ShipList ships={{ ...r.intel.ships, ...r.intel.defenses }} />
          <div className="small">Botín guardado: <Amts res={r.intel.loot} /></div>
        </>
      )}
      {r.collected && <div className="small">Recogido: <Amts res={r.collected} /></div>}
      {r.system && <div className="small">Sistema [{r.system.galaxy}:{r.system.system}] explorado: ya puedes ver sus planetas en Galaxia.</div>}
      {r.body && (
        <div className="small">
          {r.body.name} {coords(r.body.coords)}{r.body.habitability !== undefined ? ` · habitabilidad ${r.body.habitability}` : ""}
        </div>
      )}
      {r.note && <div className="small effect">{r.note}</div>}
    </section>
  );
}

const fireTotals = (side: SideResult) => {
  const t = { shots: 0, hits: 0, shield: 0, hull: 0 };
  for (const f of Object.values(side.fire ?? {})) {
    t.shots += f!.shots;
    t.hits += f!.hits;
    t.shield += f!.shield;
    t.hull += f!.hull;
  }
  return t;
};
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((100 * a) / b)} %` : "—");

/** Resumen del intercambio de fuego: cuánto se disparó, cuánto acertó y cuánto daño hizo cada lado. */
function FireSummary({ me, them }: { me: SideResult; them: SideResult }) {
  if (!me.fire && !them.fire) return null;
  const a = fireTotals(me);
  const b = fireTotals(them);
  return (
    <div className="fire-sum">
      <div>
        <div className="lbl">Tu fuego</div>
        <div><b className="mono">{num(a.shots)}</b> disparos · <b className="mono">{num(a.hits)}</b> impactos <span className="nowrap">({pct(a.hits, a.shots)})</span></div>
        <div className="small muted">Daño: {compact(a.shield)} a escudos · {compact(a.hull)} a cascos</div>
      </div>
      <div>
        <div className="lbl">Fuego enemigo</div>
        <div><b className="mono">{num(b.shots)}</b> disparos · <b className="mono">{num(b.hits)}</b> impactos <span className="nowrap">({pct(b.hits, b.shots)})</span></div>
        <div className="small muted">Daño: {compact(b.shield)} a escudos · {compact(b.hull)} a cascos</div>
      </div>
    </div>
  );
}

function FireTable({ title, side }: { title: string; side: SideResult }) {
  const rows = Object.entries(side.fire ?? {}).filter(([, f]) => f!.shots > 0) as [WeaponFamily, NonNullable<SideResult["fire"]>[WeaponFamily]][];
  if (rows.length === 0) return <div><div className="lbl">{title}</div><div className="small muted">No disparó.</div></div>;
  return (
    <div>
      <div className="lbl">{title}</div>
      <div className="tblwrap">
        <table className="tbl">
          <thead>
            <tr><th>Armas</th><th>Disparos</th><th>Aciertos</th><th>A escudos</th><th>A cascos</th></tr>
          </thead>
          <tbody>
            {rows.map(([fam, f]) => (
              <tr key={fam}>
                <td>{FAMILIES[fam].name}</td>
                <td className="mono">{num(f!.shots)}</td>
                <td className="mono nowrap">{num(f!.hits)} <span className="muted">({pct(f!.hits, f!.shots)})</span></td>
                <td className="mono">{compact(f!.shield)}</td>
                <td className="mono">{compact(f!.hull)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Losses({ title, side }: { title: string; side: SideResult }) {
  return (
    <div>
      <div className="lbl">{title}</div>
      <div className="tblwrap">
        <table className="tbl">
          <thead>
            <tr><th>Unidad</th><th>Inicio</th><th>Destruidas</th><th>Inutilizadas</th><th>Perdidas huyendo</th><th>Huyeron</th><th>Quedan</th></tr>
          </thead>
          <tbody>
            {Object.entries(side.byClass).map(([id, c]) => (
              <tr key={id}>
                <td><span className="uname"><UnitIcon id={id} />{shipName(id)}</span></td>
                <td>{c.destroyed + c.disabled + c.lostInRetreat + c.survived}</td>
                <td className={c.destroyed > 0 ? "bad" : ""}>{c.destroyed}</td>
                <td className={c.disabled > 0 ? "warn" : ""}>{c.disabled}</td>
                <td className={c.lostInRetreat > 0 ? "bad" : ""}>{c.lostInRetreat}</td>
                <td>{c.escaped ?? 0}</td>
                <td>{c.survived + c.disabled}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {side.damaged.length > 0 && <div className="small muted">{side.damaged.length} vuelven dañadas.</div>}
    </div>
  );
}

/** Defensa de punto, subsistemas dañados y reparaciones en combate. */
function CombatExtras({ me, them }: { me: SideResult; them: SideResult }) {
  const lines: string[] = [];
  if ((me.missilesFaced ?? 0) > 0) lines.push(`Tu defensa de punto derribó ${num(me.intercepted ?? 0)} de ${num(me.missilesFaced!)} misiles y torpedos.`);
  if ((them.missilesFaced ?? 0) > 0) lines.push(`Su defensa de punto derribó ${num(them.intercepted ?? 0)} de tus ${num(them.missilesFaced!)} misiles y torpedos.`);
  const subs = (s: SideResult) =>
    Object.entries(s.subsystems ?? {}).map(([id, x]) => `${shipName(id)}: ${[x.motores && `${x.motores} motores`, x.armas && `${x.armas} armas`, x.escudos && `${x.escudos} escudos`].filter(Boolean).join(", ")}`);
  const ms = subs(me);
  const ts = subs(them);
  if (ms.length > 0) lines.push(`Subsistemas dañados en tus naves grandes · ${ms.join(" · ")}.`);
  if (ts.length > 0) lines.push(`Subsistemas dañados en las suyas · ${ts.join(" · ")}.`);
  if (me.repaired) lines.push(`Tus naves de reparación: ${num(me.repaired.hull)} de casco reparado y ${num(me.repaired.shield)} de escudo proyectado.`);
  if (them.repaired) lines.push(`Sus naves de reparación: ${num(them.repaired.hull)} de casco y ${num(them.repaired.shield)} de escudo.`);
  if (lines.length === 0) return null;
  return <ul className="scan-list extras">{lines.map((l) => <li key={l}>{l}</li>)}</ul>;
}

/** Final del asedio: objetivo, flota defensora, flota atracada, búnkeres, bombardeo y defensas derribadas. */
function SiegeSummary({ report: r }: { report: BattleReport }) {
  const s = r.siege!;
  const mine = r.playerSide === "defensor";
  return (
    <div className="siege">
      <div className="lbl mt">Asedio · objetivo: {OBJECTIVES[s.objective].name.toLowerCase()}</div>
      <div className="small">
        {s.breached
          ? mine ? "El enemigo atravesó todas las capas y cumplió su objetivo." : "Tu flota atravesó todas sus capas."
          : mine ? "El enemigo no llegó a la superficie." : "No lograste atravesar todas sus capas."}
      </div>
      {s.guard && (
        <div className="small">
          Flota defensora: {num(s.guard.ships)} naves · hélix {num(s.guard.fuelUsed)} gastado de {num(s.guard.fuelLoaded)} cargado
          {s.guard.ammoTopUp > 0 ? ` · ${num(s.guard.ammoTopUp)} cargas repuestas del depósito al sonar la alarma` : ""}
          {s.guard.fled ? " · se retiró a otro sistema a tiempo y volvió" : ""}
          {s.guard.stranded ? " · quiso huir pero no le quedaba hélix" : ""}.
        </div>
      )}
      {s.docked && (
        <div className="small">
          Resto de la flota ({num(s.docked.ships)}): {DOCKED_ORDER_TEXT[s.docked.order].name.toLowerCase()}
          {Object.keys(s.docked.lost).length > 0 && <span className="bad"> · perdidas en los astilleros: {Object.entries(s.docked.lost).map(([id, n]) => `${n} ${shipName(id).toLowerCase()}`).join(", ")}</span>}
        </div>
      )}
      {s.bunkered && <div className="small">A salvo en los búnkeres: <Amts res={s.bunkered} /></div>}
      {s.destroyed && <div className="small">Destruido en el bombardeo: <Amts res={s.destroyed} /></div>}
      {s.buildingsHit && Object.keys(s.buildingsHit).length > 0 && (
        <div className="small">
          Edificios dañados: {Object.entries(s.buildingsHit).map(([id, d]) => `${BUILDINGS[id as keyof typeof BUILDINGS].name} (${Math.round(100 * (d ?? 0))} %)`).join(", ")}. Repáralos en la pestaña Planeta.
        </div>
      )}
      {s.wrecked && (
        <div className="small">
          Defensas derribadas (se reparan en Defensa planetaria): {Object.entries(s.wrecked).map(([id, n]) => `${n} ${shipName(id).toLowerCase()}`).join(", ")}
        </div>
      )}
      {s.notes?.map((n) => <div key={n} className="small effect">{n}</div>)}
    </div>
  );
}
