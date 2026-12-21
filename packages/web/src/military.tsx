import { OreIcon, PriorityEditor } from "./asteroids-ui";
import { useEffect, useState } from "react";
import {
  AMMO_TYPES, COMBAT, FACILITY_NAMES, MISSION_NAMES, missionName, liveClusterAt, defaultOrder, ORE_INFO, PIRATE_TIERS, SHIP_CLASSES, TERRAINS, ammoChoices, canHostFleet,
  deleteReport, deleteReports, distance, enqueueRepair, fleetLimits, fleetPositions, incomingRaids, isWarship, isFreighter, carriesCargo, minedSoFar, missionAllows,
  officerBusy, officerExp, officerTitle, planMission, recallMission, repairFacility, repairQuote, sendMission, targetName,
  type BattleReport, type Doctrine, type FleetOrders, type GameState, type MiningStance, type MissionKind,
  type MissionTarget, type PirateNest, type Planet, type Resources, type SideResult,
  GOODS, ITEMS, ITEM_NAMES, stockOf, FAMILIES, ammoFamilies, usesAmmoType, type WeaponFamily, type GoodId, type Goods, type ItemId,
  SUPPLY, SUPPLY_IDS, DRIFT_SLOWDOWN, aboardFill, dockedSupplyCapacity, rearmFleet, unloadFleet, reloadSpecial, unloadSpecial, setSpecialToMagazine, type Supplies,
  NEST_TYPES, OBJECTIVES, BUILDINGS, DOCKED_ORDER_TEXT, scanAdvice, type AttackObjective,
  eventById, fleetGroupsOf, groupMission, groupReady, saveFleetGroup, sendTaskForce, reinforceAttack, slotRole, fleetCap, combatFleetsOut, type FleetGroup,
  TASK_FORCE, TASK_FORCE_MODES, missionFleetName, type TaskForceLaunch, type TaskForceMode,
  HOLD_IDS, HOLD_NAMES, ITEM_VOLUME, holdOf, holdsOf, loadVolumes, hullClassOf, fuelStock, type HoldId, type Holds,
  operationBalance, RAID_SIZE_NAMES, raidIntel, raidTitle, raidWho, visibleRaids,
  embassyLevel, EMBASSY, worldById, civOfWorld, TEMPERS, PACTS, POSTURES,
  seenNest, seenWorld, productionRequirements, PRODUCTION_BY_ID, settlerFor, outpostCheck, type BodyOwnership,
  FIRE_ORDERS, FIRE_ORDER_TEXT, FLEET_STANCES, FLEET_STANCE_TEXT, type FireOrder, type FleetStance,
} from "@nova/engine";
import { PowerTag } from "./galaxy/power-tag";
import { CostLine, NumInput, QuickQty, ReqList, type Act } from "./common";
import { SimulatePanel } from "./simulate-ui";
import { MissionAssistant } from "./assistant-ui";
import { clock, compact, duration, num } from "./format";
import { Amt, Amts, GoodIcon, GoodsLine, ItemAmt, ItemIcon, ResIcon, TradeSummary, UnitIcon, unitArt, unitIcon } from "./res";
import { CrewBadge, Stars, unitName } from "./army";
import { SECURITY_TEXT } from "./galaxy";
import { CLASS_ORDER, HullChip, SHIP_CATS, shipCategory, type ShipCat } from "./production";
import { ScanPanel, TerrainLine } from "./defense";
import { FormationPicker, slotsOf } from "./formations";
import { BattleViewer } from "./battleviewer";
import { TacticalBoard, type BoardPatch } from "./tactical-board";
import { buildBoard, type BoardFleetInput } from "./tactical";
import { BattleDetails, BattleSummaryView } from "./report-battle";
import { AmmoIcon, BasicAmmoCards, SpecialAboardPanel, SpecialAmmoPanel, ammoSlotsOf, picksToLoads, useAmmoSlots, type AmmoPicks } from "./ammo-ui";
import { ForceCard, FleetGroupsPanel, SlotMeters, SlotsExplainer } from "./fleetforce";
import { DockedFleet } from "./fleetdock";
import { EventBrief } from "./universe";
import { FuelGauge, HoldsOverview } from "./holds-ui";
import { REPORT_CATS, catCounts, debrisLeft, groupReports, recyclePlan, reportDebrisSite, type ReportCat } from "./reports-groups";

const shipName = unitName;
const coords = (c: { galaxy: number; system: number; position: number }) => `[${c.galaxy}:${c.system}:${c.position}]`;
const KIND_TEXT: Record<BattleReport["kind"], string> = {
  ataque: "Ataque", defensa: "Defensa", espionaje: "Espionaje", reciclaje: "Reciclaje", exploracion: "Exploración",
  colonizacion: "Colonización", terraformacion: "Terraformación", mineria: "Minería", transporte: "Transporte", despliegue: "Despliegue",
  comercio: "Comercio", escolta: "Escolta", suceso: "Suceso",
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

/** Una misión por preparar. `reinforce`: id del ataque en vuelo al que se suman (Fase 8B). */
export type Plan = { kind: MissionKind; target: MissionTarget; reinforce?: number };

export function FleetView({ game, planet, act, onPirates }: { game: GameState; planet: Planet; act: Act; onPirates?: () => void }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [moveTo, setMoveTo] = useState("");
  const cap = fleetCap(game);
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
        <DockedFleet game={game} planet={planet} damagedBy={damagedBy} />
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
            <div className="lbl mt">Dañadas (vuelan con menos casco; el Dique de reparaciones arregla varias a la vez)</div>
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
          Las flotas llevan las naves que quieras, sin puestos · tu imperio puede tener {cap} {cap === 1 ? "flota de combate" : "flotas de combate"} fuera a la vez
          ({combatFleetsOut(game)} fuera ahora; Estado mayor sube el límite, hasta el nivel de tu Alto Mando).
        </div>
      </section>

      <FleetGroupsPanel game={game} planet={planet} act={act} />

      <RearmPanel game={game} planet={planet} act={act} />

      {plan && <MissionComposer game={game} planet={planet} plan={plan} act={act} onClose={() => setPlan(null)} />}

      {others.length > 0 && hasShips && (
        <section className="panel">
          <div className="lbl">Mover flota o recursos</div>
          <div className="small muted">
            Despliega naves en otro asentamiento (se quedan allí: los planetas y las lunas con dique lunar pueden recibirlas) o manda cargueros con
            mena y materiales (los cargueros), munición (naves de suministro y cargueros L y XL) o hélix (solo cisternas y naves de suministro), por ejemplo para que tus flotas repostan en una luna.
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

      {orbitDebris > 0 && (
        <section className="panel">
          <div className="lbl">Escombros en la órbita de {planet.name}</div>
          <div className="row nomt">
            <Amts res={planet.debris} />
            <button className="btn small" onClick={() => setPlan({ kind: "reciclaje", target: { type: "orbita", planetId: planet.id } })}>Reciclar</button>
          </div>
        </section>
      )}
      {onPirates && (
        <button className="uv-jump" onClick={onPirates}>
          <span className="uv-jump-ico">☠</span>
          <span>
            <b>Nidos piratas, señales y carteles «Se busca»</b>
            <span className="small muted">Ahora tienen su propia pestaña en Universo → Piratas.</span>
          </span>
          <span className="uv-jump-go">›</span>
        </button>
      )}
      <div className="small muted">Para minar asteroides, lunas o planetas, elige el cuerpo en Galaxia y pulsa «Minar».</div>
    </>
  );
}

const NO_SHIPS: Record<MissionKind, string> = {
  ataque: "No tienes naves de combate atracadas.",
  espionaje: "Necesitas sondas (Astillero pequeño + Sensores 1).",
  reciclaje: "Necesitas recicladores (Astillero pequeño 4).",
  exploracion: "Necesitas una sonda (Astillero pequeño + Sensores 1).",
  colonizacion: "Necesitas una colonizadora (Astillero pequeño 4, Terraformación 1).",
  puesto: "Necesitas una nave de avanzada (Astillero pequeño 2, Ingeniería estructural 1).",
  terraformacion: "Necesitas una terraformadora (Astillero mediano 2, Terraformación 1).",
  mineria: "Necesitas una nave minera (Astillero pequeño 2, Minería espacial 1).",
  despliegue: "No hay naves aquí.",
  transporte: "Necesitas cargueros (Astillero pequeño 1, Propulsión de combustión 2).",
  comercio: "Necesitas cargueros (Astillero pequeño 1, Propulsión de combustión 2). Puedes añadir escolta.",
  escolta: "No tienes naves de combate atracadas.",
};

/** Misiones de asentamiento: sin su nave (colonizadora, nave de avanzada o terraformadora) no sale nada. */
const SETTLER: Partial<Record<MissionKind, true>> = { colonizacion: true, puesto: true, terraformacion: true };

/** Qué se fundaría en el cuerpo de una misión «puesto» (luna propia o puesto avanzado). */
function settleKind(game: GameState, plan: Plan): BodyOwnership | undefined {
  if (plan.kind !== "puesto" || plan.target.type !== "cuerpo") return undefined;
  const c = outpostCheck(game, plan.target.coords, plan.target.body);
  return c.ok ? c.kind : undefined;
}

/**
 * Colonizar, montar un puesto avanzado o terraformar sin la nave que hace
 * falta: se dice claro qué falta, dónde hay una y qué pide fabricarla.
 */
function SettlerHint({ game, planet, plan, available }: { game: GameState; planet: Planet; plan: Plan; available: Record<string, number> }) {
  const kind = plan.kind;
  if (!SETTLER[kind]) return null;
  const need = settlerFor(kind, settleKind(game, plan));
  if ((available[need] ?? 0) > 0) return null;
  const name = SHIP_CLASSES[need]!.name;
  const elsewhere = game.planets.filter((p) => p.id !== planet.id && ((p.ships[need] ?? 0) > 0 || p.damaged.some((d) => d.id === need)));
  const queued = game.planets.some((p) => Object.values(p.production).some((q) => q.some((it) => it.unitId === need && it.count > it.done)));
  const reqs = productionRequirements(planet, need, game.research, game);
  const locked = reqs.some((r) => !r.ok);
  return (
    <div className="note-hint small">
      <div><b>Falta una {name.toLowerCase()} en {planet.name}.</b> Es la única nave que puede {kind === "terraformacion" ? "terraformar" : need === "nave_avanzada" ? "montar un puesto avanzado" : kind === "puesto" ? "ocupar una luna" : "fundar una colonia"}{kind === "terraformacion" ? "" : ", y se queda allí al llegar"}.</div>
      {elsewhere.length > 0 && <div>Tienes {elsewhere.length === 1 ? "una" : "naves"} en {elsewhere.map((p) => p.name).join(", ")}: envía la misión desde allí.</div>}
      {queued && <div>Ya hay una en fabricación: espera a que salga del astillero.</div>}
      {!elsewhere.length && !queued && (locked ? (
        <>
          <div>Para fabricarla en {planet.name} te falta:</div>
          <ReqList reqs={reqs} />
        </>
      ) : (
        <div>Ya puedes fabricarla: ve a {FACILITY_NAMES[PRODUCTION_BY_ID[need]!.facility]} y encárgala.</div>
      ))}
    </div>
  );
}

/** Cuántas naves de cada tipo se proponen al abrir el compositor. */
function initialPick(kind: MissionKind, id: string, max: number, squadronSeats: number, cluster = false): number {
  if (kind === "exploracion" && cluster) return id === "sonda_minera" ? Math.min(1, max) : 0;
  // Los cargueros y la logística pueden ir en cualquier misión, pero no se proponen solos (salvo en transporte y comercio).
  if (kind === "ataque" || kind === "escolta") return id === "caza_ligero" ? Math.min(max, squadronSeats) : 0;
  if (kind === "espionaje") return id === "sonda" ? max : 0;
  if (kind === "exploracion") return id === "sonda" ? Math.min(1, max) : 0;
  if (kind === "reciclaje") return id === "reciclador" ? max : 0;
  if (kind === "colonizacion") return id === "colonizadora" ? Math.min(1, max) : 0;
  if (kind === "puesto") return id === "nave_avanzada" ? Math.min(1, max) : 0;
  if (kind === "terraformacion") return id === "terraformadora" ? Math.min(1, max) : 0;
  if (kind === "despliegue") return max;
  if (kind === "mineria") return SHIP_CLASSES[id]?.mining ? max : 0;
  if (kind === "transporte") return shipCategory(SHIP_CLASSES[id]?.variantOf ?? id) === "transporte" ? Math.min(1, max) : 0;
  if (kind === "comercio") return (SHIP_CLASSES[id]?.cargo ?? 0) > 0 && !SHIP_CLASSES[id]?.combatant ? max : 0;
  return 0;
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
  const hasSpecial = Object.values(planet.specialAboard ?? {}).some((n) => n > 0);
  if (lines.length === 0 && !last && !hasSpecial) return null;
  const need = (l: (typeof SUPPLY_IDS)[number]) => Math.max(0, Math.floor((cap[l] * pct) / 100 - have[l]));
  const short = lines.filter((l) => need(l) > depot[l]);
  const lastReport = last ? game.reports.find((r) => r.id === last.reportId) : undefined;
  return (
    <section className="panel">
      <div className="lbl">Munición a bordo de las naves atracadas</div>
      {lines.length > 0 && (
        <>
          <BasicAmmoCards have={have} cap={cap} />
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
      {(lines.length > 0 || hasSpecial) && (
        <SpecialAboardPanel
          planet={planet}
          onReload={(type) => act((g) => reloadSpecial(g, planet.id, type))}
          onUnload={(type) => act((g) => unloadSpecial(g, planet.id, type))}
          onToggle={(on) => act((g) => { setSpecialToMagazine(g, planet.id, on); return true; })}
        />
      )}
      {last && (
        <div className="last-supply mt">
          <div className="lbl">Último combate {lastReport ? `· ${lastReport.title}` : ""} · {clock(last.at)}</div>
          <div className="small">
            Gastaron {SUPPLY_IDS.filter((l) => last.used[l] > 0).map((l) => `${num(last.used[l])} ${SUPPLY[l].unit}`).join(", ") || "nada"}
            {last.special > 0 ? ` y ${Object.entries(last.specialByType ?? { [last.specialType ?? ""]: last.special }).map(([t, n]) => `${num(n)} cargas de ${AMMO_TYPES[t]?.name.toLowerCase() ?? "especial"}`).join(", ")}` : ""}.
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

/** Una flota que se prepara en el envío (puede haber varias). */
interface Draft {
  key: number;
  name: string;
  flagship: string;
  groupId?: number;
  sel: Record<string, string>;
  officerId: number | null;
  doctrine: Doctrine;
  formation: string;
  picks: AmmoPicks;
  fuel: number | null;
  /** Fase 8: orden de fuego, papel entre flotas y (con «proteger») la clave de la flota protegida. */
  fireOrder: FireOrder;
  stance: FleetStance;
  protects?: number;
}

/** Misiones en las que se pueden mandar varias flotas a la vez. */
const MULTI: MissionKind[] = ["ataque", "escolta", "mineria"];

/** Lo que sabes del objetivo: el escaneo de la sonda (nidos y flotas NPC espiadas). */
function targetIntel(game: GameState, target: MissionTarget): { advice: ReturnType<typeof scanAdvice>; at: number; title: string; ships: Record<string, number>; defenses?: Record<string, number> } | null {
  if (target.type === "nido") {
    const nest = game.nests.find((n) => n.id === target.nestId);
    if (nest?.intel) return { advice: scanAdvice(nest.intel.ships, nest.intel.defenses), at: nest.intel.at, title: `Base enemiga · ${nest.name}`, ships: nest.intel.ships, defenses: nest.intel.defenses };
  }
  if (target.type === "suceso") {
    const e = eventById(game, target.eventId);
    if (e?.intel) return { advice: scanAdvice(e.intel.ships), at: e.intel.at, title: e.title, ships: e.intel.ships };
  }
  // Incursiones: tus sensores ya las han escaneado.
  if (target.type === "incursion") {
    const r = visibleRaids(game).find((x) => x.id === target.raidId);
    const ships = r ? raidIntel(r).ships : undefined;
    if (r && ships) return { advice: scanAdvice(ships), at: game.now, title: raidTitle(r), ships };
  }
  // Mundos vecinos: con Inteligencia en la Embajada se conoce su guarnición.
  if (target.type === "mundo" && embassyLevel(game) >= EMBASSY.intelLevel) {
    const w = worldById(game, target.worldId);
    if (w) return { advice: scanAdvice(w.ships, w.defenses), at: game.now, title: `${w.name} · guarnición (Embajada)`, ships: w.ships, defenses: w.defenses };
  }
  // Fase 10: sin Embajada, lo que vio tu última sonda.
  if (target.type === "mundo") {
    const w = worldById(game, target.worldId);
    if (w?.intel) return { advice: scanAdvice(w.intel.ships, w.intel.defenses), at: w.intel.at, title: `${w.name} · sonda`, ships: w.intel.ships, defenses: w.intel.defenses };
  }
  return null;
}

export function MissionComposer(props: { game: GameState; planet: Planet; plan: Plan; act: Act; onClose: () => void }) {
  const { game, planet, plan, act } = props;
  const available: Record<string, number> = {};
  for (const [id, n] of Object.entries(planet.ships)) available[id] = (available[id] ?? 0) + n;
  for (const d of planet.damaged) available[d.id] = (available[d.id] ?? 0) + 1;
  const ids = Object.keys(available).filter((id) => missionAllows(plan.kind, id));
  const multi = MULTI.includes(plan.kind);
  const freeOfficers = game.officers.filter((o) => o.planetId === planet.id && !officerBusy(game, o)).sort((a, b) => b.xp - a.xp);
  const combat = plan.kind === "ataque" || plan.kind === "mineria" || plan.kind === "despliegue" || plan.kind === "escolta";
  const fights = plan.kind === "ataque" || plan.kind === "escolta";
  const ev = plan.target.type === "suceso" ? eventById(game, plan.target.eventId) : undefined;
  const groups = fleetGroupsOf(game, planet.id).filter((g) => !groupMission(game, g.id));

  const newDraft = (i: number, from?: Record<string, number>): Draft => {
    const lim = fleetLimits(planet);
    const sel: Record<string, string> = {};
    for (const id of ids) sel[id] = String(from ? Math.min(from[id] ?? 0, available[id]!) : initialPick(plan.kind, id, available[id]!, lim.squadron * 2, plan.target.type === "cumulo"));
    return {
      key: i, name: multi ? `${i + 1}ª Flota` : "", flagship: "", sel,
      officerId: fights && i === 0 ? freeOfficers[0]?.id ?? null : null,
      doctrine: plan.kind === "escolta" ? "defensa" : "asalto", formation: "linea_cerrada", picks: {}, fuel: null, fireOrder: "equilibrado", stance: "asaltar",
    };
  };
  const [drafts, setDrafts] = useState<Draft[]>(() => [newDraft(0)]);
  const [cur, setCur] = useState(0);
  const [nextKey, setNextKey] = useState(1);
  const [mode, setMode] = useState<TaskForceMode>("convoy");
  /** Fase 8B: flotas organizadas de otros planetas que se suman a la fuerza de tarea. */
  const [remote, setRemote] = useState<{ groupId: number; fireOrder: FireOrder; stance: FleetStance; protects?: number }[]>([]);
  const anchor = plan.reinforce != null ? game.missions.find((m) => m.id === plan.reinforce) : undefined;
  const [shared, setShared] = useState<FleetOrders>(() => ({ stance: "huir", objective: plan.kind === "ataque" ? "saqueo" : undefined }));
  const [saved, setSaved] = useState("");
  const d = drafts[Math.min(cur, drafts.length - 1)]!;
  const setD = (patch: Partial<Draft>) => setDrafts(drafts.map((x) => (x.key === d.key ? { ...x, ...patch } : x)));

  // Naves libres para cada flota: las atracadas menos las que ya llevan las otras flotas del envío.
  const shipsOf = (x: Draft, others: Draft[]): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const id of ids) {
      const taken = others.reduce((a, o) => a + Math.max(0, Math.floor(Number(o.sel[id]) || 0)), 0);
      out[id] = Math.max(0, Math.min(available[id]! - taken, Math.floor(Number(x.sel[id]) || 0)));
    }
    return out;
  };
  const freeFor = (x: Draft) => {
    const out: Record<string, number> = {};
    for (const id of ids) out[id] = Math.max(0, available[id]! - drafts.filter((o) => o.key !== x.key).reduce((a, o) => a + Math.max(0, Math.floor(Number(o.sel[id]) || 0)), 0));
    return out;
  };
  const myFree = freeFor(d);
  const ships = shipsOf(d, drafts.filter((o) => o.key !== d.key));
  const ammoSlots = useAmmoSlots(ships);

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
  const carries = carriesCargo(plan.kind);

  /** Órdenes y plan de una flota del envío. */
  const planOf = (x: Draft, xs: Record<string, number>, slots: ReturnType<typeof useAmmoSlots>) => {
    const flag = x.flagship && (xs[x.flagship] ?? 0) > 0 ? x.flagship : undefined;
    const o: FleetOrders = {
      ...shared,
      officerId: plan.kind === "ataque" || plan.kind === "despliegue" || plan.kind === "escolta" ? x.officerId : null,
      doctrine: x.doctrine, formation: x.formation,
      fireOrder: x.fireOrder,
      fleetStance: drafts.length > 1 || remote.length > 0 || plan.reinforce != null ? x.stance : undefined,
      protects: drafts.length > 1 && x.stance === "proteger" && x.protects !== undefined ? drafts.findIndex((y) => y.key === x.protects) : undefined,
      ammoLoads: picksToLoads(x.picks, slots, planet, xs),
      cargo: carries && drafts.length === 1 ? cargoRes : undefined,
      goods: carries && drafts.length === 1 ? goodsLoad : undefined,
      trade: plan.kind === "comercio" ? { sellAll, buy: buyOrders } : undefined,
      fleetName: multi ? x.name : undefined, flagship: flag, groupId: x.groupId,
    };
    const base = planMission(game, planet.id, plan.kind, plan.target, xs, o);
    if (base.ok && x.fuel !== null) o.fuel = Math.min(base.value.tank, x.fuel);
    const check = x.fuel === null ? base : planMission(game, planet.id, plan.kind, plan.target, xs, o);
    return { orders: o, base, check };
  };
  const mine = planOf(d, ships, ammoSlots);
  const fuelInfo = mine.base.ok ? mine.base.value : null;
  const check = mine.check;
  const v = check.ok ? check.value : null;
  // Las demás flotas del envío (para el botón y las pestañas).
  const all = drafts.map((x) => {
    if (x.key === d.key) return { x, ships, ...mine };
    const xs = shipsOf(x, drafts.filter((o) => o.key !== x.key));
    return { x, ships: xs, ...planOf(x, xs, slotsFor(xs)) };
  });
  // Fase 8B: flotas organizadas de otros planetas o lunas propias (solo ataques).
  const remoteGroups = plan.kind === "ataque" ? fleetGroupsOf(game).filter((g) => g.planetId !== planet.id && !groupMission(game, g.id) && Object.values(groupReady(game, g).ships).some((n) => n > 0)) : [];
  const remoteAll = remote.map((r) => {
    const g = fleetGroupsOf(game).find((x) => x.id === r.groupId);
    if (!g) return null;
    const ships = groupReady(game, g).ships;
    const officer = g.officerId != null ? game.officers.find((o) => o.id === g.officerId && o.planetId === g.planetId && !officerBusy(game, o)) : undefined;
    const orders: FleetOrders = {
      ...shared, officerId: officer?.id ?? null, doctrine: g.doctrine ?? "asalto", formation: g.formation ?? "linea_cerrada",
      fireOrder: r.fireOrder, fleetStance: r.stance, fleetName: g.name, flagship: g.flagship && ships[g.flagship] ? g.flagship : undefined, groupId: g.id,
    };
    return { r, g, ships, orders, check: planMission(game, g.planetId, plan.kind, plan.target, ships, orders) };
  }).filter((x): x is NonNullable<typeof x> => x !== null);
  const fleetCount = (remoteAll.length > 0 ? drafts.filter((x) => Object.values(x.sel).some((n) => Number(n) > 0)).length : drafts.length) + remoteAll.length;
  const cap = fleetCap(game);
  const outNow = combatFleetsOut(game);
  const tooManyFleets = fights && outNow + drafts.length > cap;
  // Con flotas de otros planetas, una flota local vacía no cuenta (puedes mandar solo las de fuera).
  const live = remoteAll.length > 0 ? all.filter((r) => Object.values(r.ships).some((n) => n > 0)) : all;
  const allOk = live.every((r) => r.check.ok) && remoteAll.every((r) => r.check.ok) && !tooManyFleets && live.length + remoteAll.length > 0;
  const arrive = Math.max(...live.map((r) => (r.check.ok ? r.check.value.travelMs : 0)), ...remoteAll.map((r) => (r.check.ok ? r.check.value.travelMs : 0)));
  const together = fleetCount > 1 && mode !== "paralelo";
  // Refuerzo: cuándo es la batalla y si se llega dentro de la ventana.
  const battleIn = anchor ? Math.max(0, anchor.arriveAt - game.now) : 0;
  const lateBy = anchor ? arrive - battleIn : 0;
  const reinforceOk = !anchor || lateBy <= TASK_FORCE.windowMs;

  const intel = targetIntel(game, plan.target);
  const targetNest = plan.target.type === "nido" ? game.nests.find((n) => n.id === (plan.target as { nestId: string }).nestId) : undefined;
  const terrain = targetNest ? TERRAINS[targetNest.terrainId ?? "abierto"] : undefined;
  const escorts = Object.entries(ships).filter(([id, n]) => n > 0 && isWarship(id)).length;
  const homes = game.planets.filter((p) => p.id !== planet.id && canHostFleet(p));
  const canReturnElsewhere = homes.length > 0 && plan.kind !== "despliegue" && plan.kind !== "colonizacion" && plan.kind !== "puesto" && plan.kind !== "terraformacion";
  const probes = available.sonda ?? 0;
  const targetWorld = plan.target.type === "mundo" ? worldById(game, plan.target.worldId) : undefined;
  const targetCiv = targetWorld ? civOfWorld(game, targetWorld) : undefined;
  const canProbe = (plan.kind === "ataque" || plan.kind === "escolta") && probes > 0 && (targetNest || targetWorld || plan.target.type === "suceso");
  const flagOptions = Object.keys(ships).filter((id) => ships[id]! > 0 && slotRole(id));
  // Fase 8C: pizarra táctica (solo ataques): tus flotas, el objetivo y las órdenes entre ellas.
  const multiFleet = drafts.length > 1 || remote.length > 0 || !!anchor;
  const anchorTeam = anchor ? game.missions.filter((m) => m.id === anchor.id || (anchor.jointId !== undefined && m.jointId === anchor.jointId && m.kind === "ataque")) : [];
  const boardFleets: BoardFleetInput[] = [
    ...anchorTeam.map((m) => ({
      id: `a${m.id}`, name: missionFleetName(game, m), ships: m.ships, fireOrder: m.fireOrder ?? "equilibrado", stance: m.fleetStance ?? "asaltar",
      protects: m.escortOf !== undefined ? `a${m.escortOf}` : undefined, flagship: m.flagship, editable: false,
    })),
    ...all.map((r, i) => ({
      id: `d${r.x.key}`, name: r.x.name || `Flota ${i + 1}`, ships: r.ships, fireOrder: r.x.fireOrder, stance: multiFleet ? r.x.stance : "asaltar" as FleetStance,
      protects: r.x.stance === "proteger" && r.x.protects !== undefined ? (r.x.protects === -1 ? (anchor ? `a${anchor.id}` : undefined) : `d${r.x.protects}`) : undefined,
      flagship: r.orders.flagship, editable: true,
    })),
    ...remoteAll.map((x) => {
      const guarded = x.r.stance === "proteger" ? drafts[x.r.protects ?? 0] : undefined;
      return {
        id: `r${x.g.id}`, name: x.g.name, origin: game.planets.find((p) => p.id === x.g.planetId)?.name, ships: x.ships, fireOrder: x.r.fireOrder, stance: x.r.stance,
        protects: guarded ? `d${guarded.key}` : undefined, flagship: x.orders.flagship, editable: true,
      };
    }),
  ];
  const board = plan.kind === "ataque" && ids.length + remoteGroups.length > 0
    ? buildBoard(boardFleets, { title: intel?.title ?? targetName(game, plan.target), ships: intel?.ships, defenses: intel?.defenses, at: intel?.at })
    : null;
  const boardChange = (id: string, p: BoardPatch) => {
    if (id.startsWith("d")) {
      const key = Number(id.slice(1));
      const protects = p.protects === undefined ? undefined : p.protects.startsWith("a") ? -1 : Number(p.protects.slice(1));
      setDrafts(drafts.map((x) => (x.key !== key ? x : { ...x, ...(p.fireOrder ? { fireOrder: p.fireOrder } : {}), ...(p.stance ? { stance: p.stance, protects: p.stance === "proteger" ? protects : undefined } : {}) })));
    } else if (id.startsWith("r")) {
      const gid = Number(id.slice(1));
      const protects = p.protects === undefined ? undefined : drafts.findIndex((y) => `d${y.key}` === p.protects);
      setRemote(remote.map((y) => (y.groupId !== gid ? y : { ...y, ...(p.fireOrder ? { fireOrder: p.fireOrder } : {}), ...(p.stance ? { stance: p.stance, protects: p.stance === "proteger" ? protects : undefined } : {}) })));
    }
  };
  const protectOptions = (id: string) => {
    const locals = all.filter((r) => Object.values(r.ships).some((n) => n > 0)).map((r, i) => ({ id: `d${r.x.key}`, name: r.x.name || `Flota ${i + 1}` }));
    if (id.startsWith("d")) return [...locals.filter((o) => o.id !== id), ...(anchor ? [{ id: `a${anchor.id}`, name: missionFleetName(game, anchor) }] : [])];
    if (id.startsWith("r")) return locals;
    return [];
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.onClose]);

  const addDraft = (g?: FleetGroup) => {
    const x = newDraft(nextKey, g ? groupReady(game, g).ships : Object.fromEntries(ids.map((id) => [id, 0])));
    if (g) Object.assign(x, { name: g.name, flagship: g.flagship ?? "", groupId: g.id, doctrine: g.doctrine ?? x.doctrine, formation: g.formation ?? x.formation, fireOrder: g.fireOrder ?? "equilibrado", stance: g.fleetStance ?? "asaltar" });
    // Que no pida más de lo que queda libre.
    const free: Record<string, number> = {};
    for (const id of ids) free[id] = Math.max(0, available[id]! - drafts.reduce((a, o) => a + Math.max(0, Math.floor(Number(o.sel[id]) || 0)), 0));
    for (const id of ids) x.sel[id] = String(Math.min(free[id]!, Number(x.sel[id]) || 0));
    if (fights && !x.officerId) x.officerId = freeOfficers.find((o) => !drafts.some((y) => y.officerId === o.id))?.id ?? null;
    setDrafts([...drafts, x]);
    setNextKey(nextKey + 1);
    setCur(drafts.length);
  };
  const loadGroupHere = (g: FleetGroup) => {
    const ready = groupReady(game, g).ships;
    const sel: Record<string, string> = {};
    for (const id of ids) sel[id] = String(Math.min(myFree[id] ?? 0, ready[id] ?? 0));
    setD({ sel, name: g.name, flagship: g.flagship ?? "", groupId: g.id, doctrine: g.doctrine ?? d.doctrine, formation: g.formation ?? d.formation, fireOrder: g.fireOrder ?? "equilibrado", stance: g.fleetStance ?? "asaltar" });
  };

  const send = () => {
    const launches: TaskForceLaunch[] = [
      ...live.map((r) => ({ planetId: planet.id, ships: r.ships, orders: r.orders })),
      ...remoteAll.map((r) => ({ planetId: r.g.planetId, ships: r.ships, orders: { ...r.orders, protects: r.r.stance === "proteger" ? r.r.protects : undefined } })),
    ];
    if (plan.reinforce != null) act((g, now) => reinforceAttack(g, plan.reinforce!, launches, now));
    else if (launches.length === 1 && remoteAll.length === 0) act((g, now) => sendMission(g, planet.id, plan.kind, plan.target, ships, now, mine.orders));
    else act((g, now) => sendTaskForce(g, plan.kind, plan.target, launches, now, mode));
    props.onClose();
  };

  return (
    <div className="modal-scrim" onClick={props.onClose}>
    <section className="modal composer wide" role="dialog" aria-modal="true" aria-label={missionName(plan.kind, plan.target)} onClick={(e) => e.stopPropagation()}>
      <div className="card-head composer-head">
        <div>
          <div className="lbl">{missionName(plan.kind, plan.target)}{drafts.length > 1 ? ` · ${drafts.length} flotas` : ""}</div>
          <h2 className="reph">{targetName(game, plan.target)}</h2>
          {targetNest && !targetNest.gone && targetNest.destroyedAt === null && <PowerTag p={seenNest(game, targetNest)} />}
          {targetWorld && <PowerTag p={seenWorld(game, targetWorld)} />}
        </div>
        <button className="btn ghost small" onClick={props.onClose}>Cerrar</button>
      </div>

      {multi && ids.length > 0 && (
        <div className="cmp-fleets">
          <div className="cmp-tabs" role="tablist">
            {all.map((r, i) => {
              const n = Object.values(r.ships).reduce((a, k) => a + k, 0);
              return (
                <button key={r.x.key} role="tab" aria-selected={r.x.key === d.key} className={`cmp-tab ${r.x.key === d.key ? "on" : ""} ${r.check.ok ? "ok" : "bad"}`} onClick={() => setCur(i)}>
                  <span className="cmp-dot" aria-hidden />
                  <b>{r.x.name || `Flota ${i + 1}`}</b>
                  <span className="small muted">{num(n)} naves</span>
                  {drafts.length > 1 && (
                    <span className="cmp-x" role="button" aria-label="Quitar flota" onClick={(e) => {
                      e.stopPropagation();
                      setDrafts(drafts.filter((y) => y.key !== r.x.key));
                      setCur(0);
                    }}>×</span>
                  )}
                </button>
              );
            })}
            <button className="cmp-tab add" onClick={() => addDraft()} disabled={fights && outNow + drafts.length >= cap} title={fights ? `Flotas de combate a la vez en el imperio: ${cap} (Estado mayor sube el límite)` : undefined}>+ Otra flota</button>
            {groups.length > 0 && (
              <select className="sel cmp-load" value="" onChange={(e) => {
                const g = groups.find((x) => String(x.id) === e.target.value);
                if (!g) return;
                const empty = Object.values(ships).every((n) => n === 0) || drafts.length === 1 && !d.groupId && d.name.endsWith("ª Flota");
                if (empty) loadGroupHere(g);
                else addDraft(g);
              }} aria-label="Cargar una flota organizada">
                <option value="">Cargar flota organizada…</option>
                {groups.map((g) => <option key={g.id} value={g.id} disabled={drafts.some((x) => x.groupId === g.id)}>{g.name}{g.flagship ? ` · ★ ${shipName(g.flagship)}` : ""}</option>)}
              </select>
            )}
          </div>
          {remoteGroups.length > 0 && (
            <div className="cmp-remote">
              <div className="lbl">Flotas de otros planetas</div>
              {remoteAll.map((x) => (
                <div key={x.g.id} className="cmp-remote-row">
                  <span className="small"><b>{x.g.name}</b> · {game.planets.find((p) => p.id === x.g.planetId)?.name} · {num(Object.values(x.ships).reduce((a, n) => a + n, 0))} naves
                    {x.check.ok ? <span className="muted"> · llega en {duration(x.check.value.travelMs)}</span> : <span className="bad"> · {x.check.reason}</span>}
                  </span>
                  <select className="sel" value={x.r.fireOrder} aria-label="Orden de fuego" onChange={(e) => setRemote(remote.map((y) => (y.groupId === x.g.id ? { ...y, fireOrder: e.target.value as FireOrder } : y)))}>
                    {FIRE_ORDERS.map((o) => <option key={o} value={o}>{FIRE_ORDER_TEXT[o].name}</option>)}
                  </select>
                  <select className="sel" aria-label="Papel entre flotas" value={x.r.stance === "proteger" ? `p${x.r.protects ?? 0}` : x.r.stance} onChange={(e) => {
                    const v = e.target.value;
                    setRemote(remote.map((y) => (y.groupId === x.g.id ? (v.startsWith("p") ? { ...y, stance: "proteger", protects: Number(v.slice(1)) } : { ...y, stance: v as FleetStance, protects: undefined }) : y)));
                  }}>
                    <option value="asaltar">{FLEET_STANCE_TEXT.asaltar.name}</option>
                    <option value="flanquear">{FLEET_STANCE_TEXT.flanquear.name}</option>
                    {drafts.map((y, i) => <option key={y.key} value={`p${i}`}>Proteger a {y.name || `Flota ${i + 1}`}</option>)}
                  </select>
                  <button className="btn ghost small" onClick={() => setRemote(remote.filter((y) => y.groupId !== x.g.id))} aria-label="Quitar flota">×</button>
                </div>
              ))}
              <select className="sel cmp-load" value="" aria-label="Sumar una flota de otro planeta" onChange={(e) => {
                const g = remoteGroups.find((x) => String(x.id) === e.target.value);
                if (g) setRemote([...remote, { groupId: g.id, fireOrder: g.fireOrder ?? "equilibrado", stance: g.fleetStance ?? "asaltar" }]);
              }}>
                <option value="">+ Sumar flota de otro planeta…</option>
                {remoteGroups.map((g) => (
                  <option key={g.id} value={g.id} disabled={remote.some((x) => x.groupId === g.id)}>{g.name} · {game.planets.find((p) => p.id === g.planetId)?.name}</option>
                ))}
              </select>
            </div>
          )}
          {anchor && (
            <div className="cmp-mode">
              <span className="small">
                <b>Refuerzo de {missionFleetName(game, anchor)}</b>: la batalla es dentro de {duration(battleIn)}.{" "}
                {reinforceOk
                  ? lateBy > 0 ? `Tus flotas llegan ${duration(lateBy)} después, dentro de la ventana: entran en la misma batalla.` : "Las rápidas aflojan para llegar justo a la vez."
                  : <span className="bad">No llega a tiempo: llegaría {duration(lateBy)} después de la batalla (la ventana es de {duration(TASK_FORCE.windowMs)}).</span>}
              </span>
            </div>
          )}
          {!anchor && fleetCount > 1 && (
            <div className="cmp-mode">
              <div className="seg">
                {(Object.keys(TASK_FORCE_MODES) as TaskForceMode[]).map((k) => (
                  <button key={k} className={mode === k ? "on" : ""} onClick={() => setMode(k)}>{TASK_FORCE_MODES[k].name}</button>
                ))}
              </div>
              <span className="small muted">
                {TASK_FORCE_MODES[mode].text}
                {mode !== "paralelo" && plan.kind !== "ataque" ? " (solo los ataques combaten en la misma batalla)." : ""}
              </span>
            </div>
          )}
          {tooManyFleets && <div className="danger-note small">Tu imperio solo puede tener {cap} {cap === 1 ? "flota" : "flotas"} de combate fuera a la vez ({outNow} ya fuera). Investiga Estado mayor para más (no pasa del nivel de tu Alto Mando).</div>}
        </div>
      )}

      {board && (board.fleets.length > 0 || board.enemy.known) && (
        <TacticalBoard board={board} now={game.now} showStance={multiFleet} protectOptions={protectOptions} onChange={boardChange} />
      )}
      <div className="cmp-grid">
        <div className="cmp-main">
          {multi && (
            <div className="cmp-ident">
              <label className="field">
                <span>Nombre de la flota</span>
                <input value={d.name} maxLength={40} onChange={(e) => setD({ name: e.target.value })} />
              </label>
              <label className="field">
                <span>Nave insignia</span>
                <select className="sel" value={flagOptions.includes(d.flagship) ? d.flagship : ""} onChange={(e) => setD({ flagship: e.target.value })}>
                  <option value="">Sin insignia</option>
                  {flagOptions.map((id) => <option key={id} value={id}>{shipName(id)}</option>)}
                </select>
              </label>
            </div>
          )}
          <div className="cmp-sec">
            <div className="lbl">Naves de {multi ? d.name || "la flota" : "la misión"}</div>
            <SettlerHint game={game} planet={planet} plan={plan} available={available} />
            {ids.length === 0 ? (
              !SETTLER[plan.kind] && <div className="muted small">{NO_SHIPS[plan.kind]}</div>
            ) : (
              <ShipPicker ids={ids} available={myFree} sel={d.sel} setSel={(sel) => setD({ sel })} />
            )}
          </div>
          {combat && ids.length > 0 && plan.kind !== "mineria" && (
            <MissionAssistant
              game={game} planet={planet} kind={plan.kind} target={plan.target} act={act}
              ships={ships} free={myFree} orders={mine.orders}
              enemy={intel ? { ships: intel.ships, defenses: intel.defenses } : undefined}
              current={{ doctrine: d.doctrine, formation: d.formation, fireOrder: d.fireOrder, objective: shared.objective, noQuarter: shared.noQuarter }}
              supply={v && v.ammoCapacity > 0 ? {
                low: v.supplyLow,
                pct: Math.round((100 * SUPPLY_IDS.reduce((a, l) => a + v.supply[l], 0)) / Math.max(1, SUPPLY_IDS.reduce((a, l) => a + v.supplyCap[l], 0))),
                onRearm: () => act((g) => rearmFleet(g, planet.id, 100)),
              } : undefined}
              onApply={(a) => {
                const patch: Partial<Draft> = {};
                if (a.ships) {
                  const sel: Record<string, string> = {};
                  for (const id of ids) sel[id] = String(Math.min(myFree[id] ?? 0, a.ships[id] ?? 0));
                  patch.sel = sel;
                }
                if (a.picks) patch.picks = a.picks;
                if (a.doctrine) patch.doctrine = a.doctrine;
                if (a.formation) patch.formation = a.formation;
                if (a.fireOrder) patch.fireOrder = a.fireOrder;
                setD(patch);
                if (a.objective !== undefined || a.noQuarter !== undefined) setShared({ ...shared, ...(a.objective ? { objective: a.objective } : {}), noQuarter: !!a.noQuarter });
              }}
            />
          )}
          {(plan.kind === "ataque" || plan.kind === "escolta") && <TransportHint game={game} planet={planet} ids={ids} ships={ships} />}
          {multi && (
            <div className="cmp-sec">
              <div className="am-head">
                <div className="lbl">Naves de la flota</div>
                {!d.groupId && Object.values(ships).some((n) => n > 0) && (
                  <button className="btn ghost small" onClick={() => {
                    let msg = "";
                    act((g) => {
                      const r = saveFleetGroup(g, { planetId: planet.id, name: d.name || "Flota", flagship: mine.orders.flagship, ships, doctrine: d.doctrine, formation: d.formation, fireOrder: d.fireOrder, fleetStance: d.stance });
                      msg = r.ok ? `Guardada como «${r.value.name}» en Flotas organizadas.` : r.reason;
                      if (r.ok) setD({ groupId: r.value.id });
                      return r;
                    });
                    setSaved(msg);
                  }}>Guardar como flota organizada</button>
                )}
              </div>
              <SlotMeters game={game} planet={planet} kind={plan.kind} ships={ships} flagship={mine.orders.flagship} />
              {saved && <div className="small good">{saved}</div>}
              <SlotsExplainer planet={planet} game={game} />
            </div>
          )}

          {combat && v && v.ammoCapacity > 0 && (
            <div className="cmp-sec">
              <div className="am-head">
                <div className="lbl">Munición básica a bordo</div>
                <span className="small muted">caben {num(v.ammoCapacity)} cargas</span>
              </div>
              <BasicAmmoCards have={v.supply} cap={v.supplyCap} />
              {ammoSlots.length > 0 && (
                <>
                  <div className="am-head">
                    <div className="lbl">Munición especial del polvorín</div>
                    <span className="small muted">mezcla varias por tipo de arma</span>
                  </div>
                  <SpecialAmmoPanel planet={planet} ships={ships} slots={ammoSlots} picks={d.picks} setPicks={(picks) => setD({ picks })} />
                </>
              )}
              <div className="am-summary">
                <span className="small muted">Llevan</span>
                <span className="chip">munición básica a bordo</span>
                {Object.entries(v.ammoLoads).map(([type, n]) => (
                  <span key={type} className="chip am-chip"><AmmoIcon type={type} size={16} /> {num(n)} {AMMO_TYPES[type]?.name.toLowerCase()}</span>
                ))}
                <span className="small muted">Lo que no disparen vuelve con ellas.</span>
              </div>
              {v.supplyLow && (
                <div className="warn">
                  Van con poca munición: sin ella las armas disparan a medio gas.{" "}
                  <button className="btn small" onClick={() => act((g) => rearmFleet(g, planet.id, 100))}>Repostar al 100 %</button>
                </div>
              )}
            </div>
          )}

          {Object.values(ships).some((n) => n > 0) && (
            <HoldsOverview
              ships={ships} damaged={planet.damaged.filter((x) => (ships[x.id] ?? 0) > 0)} kind={plan.kind}
              free={v?.free} used={carries && drafts.length === 1 ? loadVolumes(cargoRes, goodsLoad) : undefined}
            />
          )}

          {carries && drafts.length === 1 && (
            <CargoPanel
              planet={planet} kind={plan.kind} ships={ships} damaged={planet.damaged.filter((x) => (ships[x.id] ?? 0) > 0)}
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
                    <NumInput min={0} placeholder="0" value={buy[it] ?? ""} onChange={(s) => setBuy({ ...buy, [it]: s })} />
                  </label>
                ))}
              </div>
              <div className="small muted">
                Los contratos de entrega de este mercado se cumplen solos si llevas la mercancía. Fuera de los centros de Vanguardia hay
                emboscadas piratas{escorts === 0 ? ": una escolta de dos naves de combate o más las reduce a la mitad." : "; tu escolta las reduce a la mitad."}
              </div>
            </div>
          )}
        </div>

        <aside className="cmp-side">
          {(fights || plan.kind === "mineria") && (
            <ForceCard ships={ships} enemy={intel?.advice} title={multi ? `Tus fuerzas · ${d.name || "flota"}` : "Tus fuerzas"} flagship={mine.orders.flagship} />
          )}
          {fights && drafts.length > 1 && (
            <ForceCard ships={sumShips(all.map((r) => r.ships))} enemy={intel?.advice} title="Todas las flotas juntas" />
          )}
          {intel ? (
            <ScanPanel advice={intel.advice} title={`${intel.title} · escaneo ${clock(intel.at)}`} />
          ) : fights && (targetNest || ev || targetWorld) ? (
            <div className="scan enemy-unknown">
              <div className="lbl">Fuerzas enemigas</div>
              <div className="small">Sin escaneo: no sabes qué te espera.</div>
              {canProbe ? (
                <button className="btn small" onClick={() => {
                  const t: MissionTarget = targetNest ? { type: "nido", nestId: targetNest.id } : plan.target;
                  act((g, now) => sendMission(g, planet.id, "espionaje", t, { sonda: 1 }, now));
                }}>Mandar una sonda primero</button>
              ) : <div className="small muted">Fabrica sondas (Astillero pequeño + Sensores 1) para espiar antes de atacar.</div>}
            </div>
          ) : null}
          {ev && <EventBrief game={game} e={ev} target={plan.target as Extract<MissionTarget, { type: "suceso" }>} kind={plan.kind} />}
          {plan.kind === "ataque" && plan.reinforce == null && (
            <SimulatePanel
              game={game} target={plan.target}
              enemy={intel && (intel.ships || intel.defenses) ? { ships: intel.ships ?? {}, defenses: intel.defenses } : null}
              launches={[
                ...live.map((r) => ({ planetId: planet.id, ships: r.ships, orders: r.orders })),
                ...remoteAll.map((r) => ({ planetId: r.g.planetId, ships: r.ships, orders: r.orders })),
              ]}
            />
          )}

          {fights && (
            <div className="orders">
              <label className="field">
                <span>Oficial al mando</span>
                <select className="sel" value={d.officerId ?? ""} onChange={(e) => setD({ officerId: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Sin oficial (nivel 0)</option>
                  {freeOfficers.map((o) => (
                    <option key={o.id} value={o.id} disabled={drafts.some((x) => x.key !== d.key && x.officerId === o.id)}>{o.name} · {officerTitle(o)} {officerExp(o).level}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Doctrina</span>
                <select className="sel" value={d.doctrine} onChange={(e) => setD({ doctrine: e.target.value as Doctrine })}>
                  {(Object.keys(DOCTRINE_TEXT) as Doctrine[]).map((x) => (
                    <option key={x} value={x}>{DOCTRINE_TEXT[x].name}</option>
                  ))}
                </select>
              </label>
              <div className="small muted">
                {DOCTRINE_TEXT[d.doctrine].text}
                {d.doctrine === "emboscada" && terrain && (terrain.allowsAmbush ? ` ${terrain.name}: la emboscada funciona aquí.` : ` ${terrain.name}: aquí no hay dónde emboscar.`)}
              </div>
              <label className="field">
                <span>Orden de fuego</span>
                <select className="sel" value={d.fireOrder} onChange={(e) => setD({ fireOrder: e.target.value as FireOrder })}>
                  {FIRE_ORDERS.map((x) => <option key={x} value={x}>{FIRE_ORDER_TEXT[x].name}</option>)}
                </select>
              </label>
              <div className="small muted">{FIRE_ORDER_TEXT[d.fireOrder].text}</div>
              {(drafts.length > 1 || remote.length > 0 || anchor) && (
                <>
                  <label className="field">
                    <span>Papel entre flotas</span>
                    <select className="sel" value={d.stance === "proteger" ? `p${d.protects ?? ""}` : d.stance}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v.startsWith("p")) setD({ stance: "proteger", protects: Number(v.slice(1)) });
                        else setD({ stance: v as FleetStance, protects: undefined });
                      }}>
                      {FLEET_STANCES.filter((x) => x !== "proteger").map((x) => <option key={x} value={x}>{FLEET_STANCE_TEXT[x].name}</option>)}
                      {drafts.filter((y) => y.key !== d.key).map((y) => <option key={y.key} value={`p${y.key}`}>Proteger a {y.name || "otra flota"}</option>)}
                      {anchor && <option value="p-1">Proteger a {missionFleetName(game, anchor)}</option>}
                    </select>
                  </label>
                  <div className="small muted">{FLEET_STANCE_TEXT[d.stance].text}</div>
                </>
              )}
            </div>
          )}
          {plan.kind === "ataque" && plan.target.type === "incursion" && (
            <div className="cmp-sec">
              <div className="lbl">Intercepción</div>
              <div className="small">
                La flota sale al encuentro de la incursión y la combate en el espacio abierto, lejos de tus defensas. Si gana, la incursión no llega a
                tu planeta; si no, lo que quede de ella sigue hacia la órbita, donde la esperan la flota defensora y las defensas.
              </div>
            </div>
          )}
          {plan.kind === "ataque" && plan.target.type !== "suceso" && plan.target.type !== "incursion" && (
            <div className="cmp-sec">
              <div className="lbl">Objetivo{drafts.length > 1 ? " (de todas)" : ""}</div>
              <div className="objectives">
                {(Object.keys(OBJECTIVES) as AttackObjective[]).filter((o) => !OBJECTIVES[o].onlyNests || plan.target.type === "nido" || plan.target.type === "mundo").map((o) => (
                  <button key={o} className={`order-card ${shared.objective === o ? "on" : ""} ${o === "destruccion_total" ? "total" : ""}`} onClick={() => setShared({ ...shared, objective: o })}>
                    <b>{OBJECTIVES[o].name}</b>
                    <span className="small">{OBJECTIVES[o].text}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {plan.kind === "ataque" && targetCiv && !targetCiv.war && (
            <div className="danger-note">
              Atacar {targetWorld!.name} es declarar la guerra a {targetCiv.name} ({TEMPERS[targetCiv.temper].name.toLowerCase()}) en cuanto salga la flota.
              {targetCiv.pact ? ` Rompes vuestro ${PACTS[targetCiv.pact].name.toLowerCase()}: el resto de civilizaciones dejará de fiarse de ti.` : ""}
              {targetCiv.temper === "pacifica" ? " Atacar a pacíficos enfada a las demás civilizaciones." : ""}
              {" "}Sin cuartel (destrucción total) borra el mundo si es de nivel 2 o menos.
            </div>
          )}
          {(plan.kind === "ataque" || plan.kind === "escolta") && (
            <div className="cmp-sec">
              <div className="lbl">Si hay empate{drafts.length > 1 ? " (todas)" : ""}</div>
              <div className="objectives">
                <button className={`order-card ${!shared.noQuarter ? "on" : ""}`} onClick={() => setShared({ ...shared, noQuarter: false })}>
                  <b>Volver con empate</b>
                  <span className="small">Si nadie gana en las rondas del combate, la flota vuelve a casa con lo que le queda.</span>
                </button>
                <button className={`order-card total ${shared.noQuarter ? "on" : ""}`} onClick={() => setShared({ ...shared, noQuarter: true })}>
                  <b>¡A muerte!</b>
                  <span className="small">
                    Si tras las rondas hay empate, la flota se retira tácticamente, se reagrupa y vuelve a atacar segundos después, sin retirarse, hasta un
                    resultado definitivo (como mucho {COMBAT.noQuarterRounds} rondas más).
                  </span>
                </button>
              </div>
            </div>
          )}

          {plan.kind === "mineria" && (
            <div className="orders">
              <div className="field">
                <span>Si aparecen piratas</span>
                <div className="seg">
                  {(["huir", "combatir"] as MiningStance[]).map((x) => (
                    <button key={x} className={shared.stance === x ? "on" : ""} onClick={() => setShared({ ...shared, stance: x })}>
                      {x === "huir" ? "Huir a la base" : "Combatir"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="small muted">
                {shared.stance === "huir"
                  ? "Al detectar hostiles se corta la extracción y la flota vuelve sin combatir con la mena que lleve."
                  : "La flota se queda y pelea con su escolta. Si gana, sigue minando; si pierde, los piratas se llevan parte de la mena."}
              </div>
              {shared.stance === "combatir" && escorts === 0 && (
                <div className="danger-note">
                  Sin escolta: las torretas de las mineras solo espantan cazas. Contra fragatas o naves de línea la posibilidad de perder las
                  mineras es muy alta.
                </div>
              )}
              {plan.target.type === "cumulo" && <ClusterOrder game={game} target={plan.target} order={shared.miningOrder} setOrder={(o) => setShared({ ...shared, miningOrder: o })} perHour={v?.mining?.perHour} />}
              {v?.mining && (
                <div className="small">
                  Extrae {num(v.mining.perHour)}/h · bodega de mena {num(v.mining.hold)} · llena en {duration(v.mining.fillMs)} · región de{" "}
                  {SECURITY_TEXT[v.mining.security]}: piratas en el {Math.round(v.mining.pirateChance * 100)} % de las salidas.
                  {Object.entries(ships).some(([id, n]) => n > 0 && isFreighter(id)) && " Los cargueros añaden bodega: la flota se queda más tiempo."}
                </div>
              )}
            </div>
          )}

          {(plan.kind === "ataque" || plan.kind === "mineria" || plan.kind === "comercio" || plan.kind === "escolta") && (
            <div className="cmp-sec">
              <div className="lbl">Formación</div>
              <FormationPicker game={game} value={d.formation} onChange={(id) => setD({ formation: id })} act={act} slots={slotsOf(Object.keys(ships).filter((id) => ships[id]! > 0))} />
            </div>
          )}

          {canReturnElsewhere && (
            <label className="field">
              <span>Al terminar, volver a</span>
              <select className="sel" value={shared.returnTo ?? planet.id} onChange={(e) => setShared({ ...shared, returnTo: e.target.value === planet.id ? undefined : e.target.value })}>
                <option value={planet.id}>{planet.name} (salida)</option>
                {homes.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} {coords(p.coords)}</option>
                ))}
              </select>
            </label>
          )}

          {fuelInfo && fuelInfo.tank > 0 && (
            <FuelGauge
              info={fuelInfo} ships={ships} damaged={planet.damaged.filter((x) => (ships[x.id] ?? 0) > 0)} fights={fights}
              load={d.fuel} setLoad={(fuel) => setD({ fuel })} oneWay={plan.kind === "despliegue" || plan.kind === "colonizacion" || plan.kind === "puesto"}
            />
          )}

          <div className="cmp-send">
            {v ? (
              <div className="small">
                Llega en {duration(together ? arrive : v.travelMs)}
                {plan.kind === "colonizacion" || plan.kind === "puesto"
                  ? ` · la ${SHIP_CLASSES[settlerFor(plan.kind, settleKind(game, plan))]!.name.toLowerCase()} se queda allí`
                  : plan.kind === "terraformacion"
                    ? " · se queda en órbita hasta llegar a 100"
                    : plan.kind === "despliegue"
                      ? " · las naves se quedan allí"
                      : plan.kind === "mineria"
                        ? ` · vuelve ${duration(v.backMs)} después de llenar la bodega`
                        : ` · vuelve en ${duration((together ? arrive : v.travelMs) + v.backMs)}${v.drift ? " (a la deriva)" : ""}`}
                {" "}· hélix <ItemAmt item="helix" n={v.fuel} />{v.cargo > 0 ? ` · bodega ${num(v.cargo)}` : ""}
                {v.damaged.length > 0 && <span className="bad"> · {v.damaged.length} van dañadas</span>}
              </div>
            ) : (
              <div className="small why">{check.ok ? "" : check.reason}</div>
            )}
            {drafts.length > 1 && all.some((r) => !r.check.ok && r.x.key !== d.key) && (
              <div className="small why">{all.filter((r) => !r.check.ok && r.x.key !== d.key).map((r) => `${r.x.name}: ${r.check.ok ? "" : r.check.reason}`).join(" · ")}</div>
            )}
            <button className={`btn ${allOk && reinforceOk ? "pri" : ""}`} disabled={!allOk || !reinforceOk} onClick={send}>
              {anchor ? `Reforzar con ${fleetCount} ${fleetCount === 1 ? "flota" : "flotas"}` : fleetCount > 1 ? `Enviar ${fleetCount} flotas${mode === "convoy" ? " en convoy" : mode === "sincronizada" ? " sincronizadas" : ""}` : "Enviar flota"}
            </button>
          </div>
        </aside>
      </div>
    </section>
    </div>
  );
}

/** Suma de las naves de varias flotas. */
function sumShips(list: Record<string, number>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of list) for (const [id, n] of Object.entries(s)) out[id] = (out[id] ?? 0) + n;
  return out;
}

/** Huecos de munición de una flota que no es la que se edita (sin hook). */
function slotsFor(ships: Record<string, number>) {
  return ammoSlotsOf(ships);
}

/**
 * En un ataque, el botín solo vuelve si hay bodegas: transportes para la mena y
 * los materiales, tanques para el hélix (cisternas) y pañol para la munición.
 * Si no hay transportes atracados aquí, dice dónde están.
 */
function TransportHint({ game, planet, ids, ships }: { game: GameState; planet: Planet; ids: string[]; ships: Record<string, number> }) {
  const here = ids.filter((id) => isFreighter(id));
  const holds = holdsOf(ships, []);
  if (here.length > 0) {
    if (holds.general > 0) return null;
    return <div className="note-hint small">📦 Sin cargueros en la flota: la mena y los materiales que ganes se quedan en el sitio (las naves de guerra solo recogen munición). Añade transportes abajo en «Transporte».</div>;
  }
  const elsewhere: string[] = [];
  for (const p of game.planets) {
    if (p.id === planet.id) continue;
    const n = Object.entries(p.ships).filter(([id]) => isFreighter(id)).reduce((a, [, k]) => a + k, 0);
    if (n > 0) elsewhere.push(`${num(n)} en ${p.name}`);
  }
  const away = game.missions.reduce((a, m) => a + Object.entries(m.ships).filter(([id]) => isFreighter(id)).reduce((x, [, k]) => x + k, 0), 0);
  if (away > 0) elsewhere.push(`${num(away)} en misión`);
  return (
    <div className="note-hint small">
      📦 No hay transportes atracados en {planet.name}, por eso no salen aquí.{" "}
      {elsewhere.length > 0 ? <>Tienes {elsewhere.join(", ")}: despliégalos a {planet.name} para llevarlos.</> : <>Fabrícalos en Astillero › Transporte.</>}{" "}
      Sin bodegas, el botín (mena, hélix y munición) se queda en el sitio.
    </div>
  );
}

/** Una lista de recursos y bienes con sus iconos. */
function ItemsLine({ items }: { items: Partial<Record<ItemId, number>> }) {
  return (
    <span className="amts">
      {ITEMS.filter((it) => (items[it] ?? 0) >= 1).map((it) => <ItemAmt key={it} item={it} n={Math.floor(items[it]!)} />)}
    </span>
  );
}

/** Botín de hélix, munición y materiales: lo que había, lo que se trajo y lo que se quedó por falta de bodega. */
function SalvageTable({ r }: { r: BattleReport }) {
  const found = r.salvageFound ?? r.salvage ?? {};
  const got = r.salvage ?? {};
  const rows = GOODS.filter((g) => (found[g] ?? 0) >= 1 || (got[g] ?? 0) >= 1);
  if (rows.length === 0) return null;
  const home = r.kind === "defensa";
  const left = rows.some((g) => (found[g] ?? 0) - (got[g] ?? 0) >= 1);
  return (
    <div className="salvage">
      <span className="lbl">{home ? "Recuperado de los restos pirata" : "Botín de hélix, munición y materiales"}</span>
      <table className="loot-table">
        <thead><tr><th></th><th>Había</th><th>{home ? "Al planeta" : "A bordo"}</th>{!home && <th>Se quedó</th>}</tr></thead>
        <tbody>
          {rows.map((g) => {
            const f = Math.floor(found[g] ?? 0);
            const k = Math.floor(got[g] ?? 0);
            return (
              <tr key={g}>
                <td><span className="loot-item"><ItemIcon item={g} size={18} /> {ITEM_NAMES[g]}</span></td>
                <td className="mono">{num(f)}</td>
                <td className="mono good">{num(k)}</td>
                {!home && <td className={`mono ${f - k >= 1 ? "bad" : "muted"}`}>{num(Math.max(0, f - k))}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      <span className="small muted">
        {home ? "Cae en tu órbita: va directo a tus almacenes." : left
          ? "Lo que no cupo se quedó en el sitio: el hélix necesita cisternas, la munición un pañol (naves de suministro, de guerra o cargueros grandes) y la mena y los materiales, cargueros."
          : "Todo cupo en las bodegas: llega con la flota."}
      </span>
    </div>
  );
}

/** Naves de la misión agrupadas por tipo (militar, transporte, minería…) y por clase de casco. */
export function ShipPicker({ ids, available, sel, setSel, note }: {
  ids: string[]; available: Record<string, number>; sel: Record<string, string>; setSel: (s: Record<string, string>) => void;
  /** Texto junto al nombre (por defecto «tienes N»). */
  note?: (id: string) => string;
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
                <span className="sname">{shipName(id)}<span className="have-pill">{note ? note(id) : `${num(available[id]!)} disponibles`}</span></span>
                <div className="stepper">
                  <button className="btn small ghost" onClick={() => setN(id, n - 1)} aria-label="Menos">−</button>
                  <NumInput min={0} max={available[id]} value={sel[id] ?? "0"} onChange={(s) => setSel({ ...sel, [id]: s })} aria-label={shipName(id)} />
                  <QuickQty value={n} onChange={(v) => setN(id, Number(v))} max={available[id]!} label={shipName(id)} />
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
  combustible: "Hélix: solo en cisternas y naves de suministro con tanques.",
  municion: "Proyectiles, misiles y celdas: naves de suministro, pañoles de los cargueros L y XL y de las naves de guerra (un misil ocupa 6).",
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
      <div className="lbl">{props.kind === "comercio" ? "Qué llevas para vender o entregar" : "Qué llevas"}</div>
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
            {used > cap && <div className="danger-note small">No cabe: sobran {num(Math.ceil((used - cap) / (h === "combustible" ? ITEM_VOLUME.helix : 1)))}.</div>}
            {cap <= 0 && <div className="small muted">{HOLD_TEXT[h]}</div>}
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
                        <NumInput min={0} value={val} onChange={(s) => set(s)} />
                        <QuickQty value={val} onChange={set} max={Math.max(0, max)} label={ITEM_NAMES[it]} />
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

export function RaidBanner({ game, planet, onIntercept }: { game: GameState; planet: Planet; onIntercept?: (raidId: number) => void }) {
  const raids = incomingRaids(game, planet.id);
  if (raids.length === 0) return null;
  const r = raids[0]!;
  const nest = game.nests.find((n) => n.id === r.nestId);
  const k = raidIntel(r);
  const force = k.ships ? `${Object.values(k.ships).reduce((a, x) => a + x, 0)} naves` : k.size ? `una flota ${RAID_SIZE_NAMES[k.size]}` : "una flota";
  return (
    <div className="banner alert-banner">
      <div>
        <b>⚠ {raidTitle(r)} en {duration(r.arriveAt - game.now)}{k.objective ? ` · ${OBJECTIVES[k.objective].name.toLowerCase()}` : ""}</b>
        <div className="small">
          {raidWho(r)} manda {force} contra {planet.name}. Pelearán por capas tu flota defensora, la órbita y la superficie; si cae
          todo, cumplen su objetivo. Revisa la pestaña Defensa planetaria. {raids.length > 1 ? `Hay ${raids.length} incursiones en camino.` : ""}
        </div>
      </div>
      {onIntercept && <button className="btn small pri" onClick={() => onIntercept(r.id)}>Interceptar</button>}
    </div>
  );
}

/* ───────────── Informes ───────────── */

/** ¿Salió a cuenta? Botín, bienes y recompensa contra munición, hélix, naves perdidas y reparaciones (en créditos). */
function BalanceBox({ r }: { r: BattleReport }) {
  const b = operationBalance(r);
  if (!b || b.gained.length + b.spent.length === 0) return null;
  return (
    <div className={`balance-box ${b.net >= 0 ? "pos" : "neg"}`}>
      <div className="lbl">Balance de la operación · {b.net >= 0 ? "rentable" : "a pérdidas"}</div>
      <div className="balance-cols">
        <div>{b.gained.map((x) => <div key={x.label} className="small"><span>{x.label}</span> <b className="mono pos">+{num(Math.round(x.value))}</b></div>)}</div>
        <div>{b.spent.map((x) => <div key={x.label} className="small"><span>{x.label}</span> <b className="mono neg">−{num(Math.round(x.value))}</b></div>)}</div>
      </div>
      <div className="balance-net mono">{b.net >= 0 ? "+" : "−"}{num(Math.abs(Math.round(b.net)))} créditos</div>
      <div className="small muted">Todo a precio de referencia del mercado. El botín que no cupo en las bodegas no cuenta: lleva transportes.</div>
    </div>
  );
}

export function ReportsView({ game, planet, act, rerender, focus }: { game: GameState; planet: Planet; act: Act; rerender: () => void; focus?: number | null }) {
  const reports = [...game.reports].reverse();
  const [cat, setCat] = useState<ReportCat>("todos");
  const groups = groupReports(game.reports, cat, game.now);
  const shown = groups.flatMap((g) => g.items);
  const counts = catCounts(game.reports);
  const [openId, setOpenId] = useState<number | null>(focus != null && reports.some((r) => r.id === focus) ? focus : reports[0]?.id ?? null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const open = shown.find((r) => r.id === openId) ?? shown[0];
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
        <div className="rep-cats" role="tablist" aria-label="Tipo de informe">
          {REPORT_CATS.map((c) => (
            <button key={c.id} role="tab" aria-selected={cat === c.id} className={`rep-cat ${cat === c.id ? "on" : ""}`} disabled={c.id !== "todos" && counts[c.id].total === 0} onClick={() => setCat(c.id)}>
              {c.label} <span className="mono">{counts[c.id].total}</span>
              {counts[c.id].unread > 0 && <i className="rep-unread">{counts[c.id].unread}</i>}
            </button>
          ))}
        </div>
        {shown.length === 0 && <div className="muted small">No hay informes de este tipo.</div>}
        {groups.map((g) => (
          <div key={g.day} className="rep-day">
            <div className="lbl rep-dayh">{g.day} · {g.items.length}</div>
        {g.items.map((r) => (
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
          </div>
        ))}
      </section>
      {open && <ReportDetail key={open.id} game={game} report={open} onDelete={() => act((g) => deleteReport(g, open.id))} onPlan={setPlan} />}
      {plan && (
        <MissionComposer
          key={JSON.stringify(plan)}
          game={game}
          planet={(plan.target.type === "orbita" && game.planets.find((p) => p.id === (plan.target as { planetId: string }).planetId)) || planet}
          plan={plan}
          act={act}
          onClose={() => setPlan(null)}
        />
      )}
    </div>
  );
}

/** Fase 10: desde un espionaje, atacar el objetivo (el compositor ya trae el escaneo y «Simular combate»). */
function SpyAttack({ game, r, onPlan }: { game: GameState; r: BattleReport; onPlan: (p: Plan) => void }) {
  const nest = r.nestId ? game.nests.find((n) => n.id === r.nestId && n.destroyedAt === null && !n.gone) : undefined;
  const world = r.worldId ? worldById(game, r.worldId) : undefined;
  if (!nest && !world) return null;
  const target: MissionTarget = nest ? { type: "nido", nestId: nest.id } : { type: "mundo", worldId: world!.id };
  return (
    <div className="row">
      <button className="btn small pri" onClick={() => onPlan({ kind: "ataque", target })}>Planear el ataque</button>
      <span className="small muted">Con este escaneo: el asistente elige munición y puedes simular el combate antes de enviar.</span>
    </div>
  );
}

function ReportDetail({ game, report: r, onDelete, onPlan }: { game: GameState; report: BattleReport; onDelete: () => void; onPlan: (p: Plan) => void }) {
  const site = reportDebrisSite(r);
  const left = site ? debrisLeft(game, site) : null;
  const b = r.battle;
  // Sin playerSide es una batalla entre NPC (vista de lejos): cada bando con su nombre.
  const npc = !r.playerSide;
  const meKey = r.playerSide === "defensor" ? "defensor" : "atacante";
  const themKey = meKey === "atacante" ? "defensor" : "atacante";
  const me = b ? b[meKey] : null;
  const them = b ? b[themKey] : null;
  const sideName = (k: "atacante" | "defensor") => b?.names?.[k] ?? (k === "atacante" ? "Atacante" : "Defensor");
  const meT = npc ? sideName(meKey) : "Tus fuerzas";
  const themT = npc ? sideName(themKey) : "Enemigo";
  const [showDetail, setShowDetail] = useState(false);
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
          <BattleViewer report={r} />
          <BattleSummaryView
            report={r}
            kind={KIND_TEXT[r.kind]}
            when={clock(r.at)}
            chips={[
              ...(r.fleetNames && r.fleetNames.length > 1 ? [`${r.fleetNames.length} flotas juntas`] : []),
              ...(r.formations?.[meKey] ? [`Formación: ${r.formations[meKey]}`] : []),
              ...(r.siege?.posture && r.siege.posture !== "media" ? [`Postura: ${POSTURES[r.siege.posture].name.toLowerCase()}`] : []),
              ...(b.regroupedAfter != null ? [`¡A muerte! desde la ronda ${b.regroupedAfter}`] : []),
            ]}
            debris={{
              debris: b.debris,
              left: left && (left.ferrita > 0 || left.silicio > 0) ? left : null,
              where: site ? "Ya se recogieron" : "Recógelos con recicladores",
              onRecycle: site && left && (left.ferrita > 0 || left.silicio > 0) ? () => onPlan(recyclePlan(site)) : undefined,
            }}
          />
          <button className={`rb-more ${showDetail ? "open" : ""}`} onClick={() => setShowDetail(!showDetail)} aria-expanded={showDetail}>
            {showDetail ? "Ocultar informe detallado" : "Ver informe detallado · rondas, armas y números"}
          </button>
          {showDetail && (
            <BattleDetails
              report={r}
              notes={
                <div className="rb-notes small">
                  <div>{b.reason} · {b.roundsFought} {b.roundsFought === 1 ? "ronda" : "rondas"}</div>
                  {b.regroupedAfter != null && (
                    <div className="warn-note">⚔ ¡A muerte!: empate tras {b.regroupedAfter} rondas; la flota se retiró tácticamente, se reagrupó y volvió a atacar hasta un resultado definitivo.</div>
                  )}
                  {b.terrainId && <TerrainLine terrainId={b.terrainId} prefix="Terreno" />}
                  {r.siege?.posture && r.siege.posture !== "media" && (
                    <div className="muted">Postura orbital: {POSTURES[r.siege.posture].name.toLowerCase()} (terreno natural: {TERRAINS[r.siege.naturalTerrain ?? ""]?.name.toLowerCase() ?? "—"}).</div>
                  )}
                  {r.formations && (r.formations.atacante || r.formations.defensor) && (
                    <div className="muted">
                      Formaciones: {r.playerSide === "atacante" ? "tú" : "ellos"} {r.formations.atacante ?? "sin formación"} · {r.playerSide === "atacante" ? "ellos" : "tú"} {r.formations.defensor ?? "solo defensas"}
                    </div>
                  )}
                  {r.fleetNames && r.fleetNames.length > 1 && <div className="joint-note">⚔ Ataque conjunto: {r.fleetNames.join(", ")} combatieron juntas en la misma batalla.</div>}
                  {me.fleetUsed && me.fleetUsed.some((f) => Object.keys(f.byType ?? {}).length > 1) && (
                    <div className="muted">
                      Munición mezclada: {me.fleetUsed.flatMap((f) => Object.entries(f.byType ?? {})).map(([t, n]) => `${num(n)} cargas de ${AMMO_TYPES[t]?.name.toLowerCase() ?? t}`).join(", ")}. Cada arma eligió la que más daño hacía a su blanco.
                    </div>
                  )}
                </div>
              }
              extra={<CombatExtras me={me} them={them} npc={npc} />}
              losses={
                <div className="sides stack">
                  <Losses title={meT} side={me} />
                  <Losses title={themT} side={them} />
                </div>
              }
            />
          )}
        </>
      )}
      {r.ammoUsed && (
        <div className="small">
          Munición gastada:{" "}
          {r.ammoUsed.lines
            ? SUPPLY_IDS.filter((l) => r.ammoUsed!.lines![l] > 0).map((l) => `${num(r.ammoUsed!.lines![l])} ${SUPPLY[l].unit}`).join(", ") || "ninguna"
            : `${num(r.ammoUsed.basic)} cargas`}
          {r.ammoUsed.special > 0 ? ` y ${Object.entries(r.ammoUsed.byType ?? { [r.ammoUsed.type ?? ""]: r.ammoUsed.special }).map(([t, n]) => `${num(n)} de ${AMMO_TYPES[t]?.name.toLowerCase() ?? "especial"}`).join(", ")}` : ""}
          {r.ammoUsed.left && ` · queda a bordo: ${SUPPLY_IDS.map((l) => `${num(r.ammoUsed!.left![l])} ${SUPPLY[l].name.toLowerCase()}`).join(", ")}`}
          {r.ammoUsed.left && SUPPLY_IDS.some((l) => (r.ammoUsed!.lines?.[l] ?? 0) > 0 && r.ammoUsed!.left![l] <= 0) ? " · se quedaron sin munición" : ""}
        </div>
      )}
      {!b && r.kind === "defensa" && <div className="small">No había naves ni defensas para combatir.</div>}
      {r.siege && <SiegeSummary report={r} />}
      {r.advice && <ScanPanel advice={r.advice} />}
      {r.loot && !(r.playerSide === "defensor" && r.stolen) && (
        <div className="small">
          {r.playerSide === "defensor" ? "Se llevaron" : "Botín"}: <Amts res={r.loot} />
          {r.playerSide === "atacante" && " (lo que cupo en las bodegas)"}
        </div>
      )}
      {r.trade && <TradeSummary t={r.trade} />}
      {r.mined && <div className="small">{r.kind === "comercio" ? "Recursos comprados" : "Mena en las bodegas"}: <Amts res={r.mined} /></div>}
      {r.goods && Object.keys(r.goods).length > 0 && <div className="small">{r.kind === "comercio" ? "Bienes a bordo" : "Raros"}: <GoodsLine goods={r.goods} /></div>}
      {(r.salvage || r.salvageFound) && <SalvageTable r={r} />}
      {r.stolen && Object.values(r.stolen).some((n) => (n ?? 0) >= 1) && (
        <div className="salvage stolen">
          <span className="lbl">Te robaron</span>
          <ItemsLine items={r.stolen} />
          <span className="small muted">{r.kind === "defensa" ? "Recursos y bienes que los piratas sacaron del planeta (lo que cabe en los búnkeres queda a salvo)." : "Carga que los piratas se llevaron de tu flota."}</span>
        </div>
      )}
      {r.received && Object.values(r.received).some((n) => (n ?? 0) >= 1) && (
        <div className="salvage">
          <span className="lbl">Pago recibido</span>
          <GoodsLine goods={r.received} />
          <span className="small muted">Ya está en tu planeta.</span>
        </div>
      )}
      {r.bounty && <div className="small effect">Recompensa: {num(r.bounty)} créditos</div>}
      <BalanceBox r={r} />
      {r.satellitesLost && <div className="small">Satélites solares destruidos en órbita: {r.satellitesLost}</div>}
      {r.defensesRebuilt && (
        <div className="small">Defensas reconstruidas: {Object.entries(r.defensesRebuilt).map(([id, n]) => `${n} ${shipName(id).toLowerCase()}`).join(", ")}</div>
      )}
      {r.intel && (
        <>
          <div className="lbl mt">Naves y defensas</div>
          <ShipList ships={{ ...r.intel.ships, ...r.intel.defenses }} />
          {!r.worldId && <div className="small">Botín guardado: <Amts res={r.intel.loot} /></div>}
          <SpyAttack game={game} r={r} onPlan={onPlan} />
        </>
      )}
      {r.collected && <div className="small">Recogido: <Amts res={r.collected} /></div>}
      {r.cluster && (
        <div className="cluster-report">
          <div className="lbl mt">{r.cluster.name} · asteroides</div>
          <div className="cr-grid">
            {r.cluster.asteroids.map((a) => (
              <span key={a.label} className={`cr-ast ${a.left <= 0 ? "gone" : ""}`}>
                <OreIcon ore={a.ore} size={16} /> <b>{a.label}</b> {ORE_INFO[a.ore].name} <span className="mono">{a.left <= 0 ? "agotado" : num(a.left)}</span>
              </span>
            ))}
          </div>
        </div>
      )}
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

function Losses({ title, side }: { title: string; side: SideResult }) {
  return (
    <div>
      <div className="lbl">{title}</div>
      <div className="tblwrap">
        <table className="tbl">
          <thead>
            <tr><th>Unidad</th><th>Combatieron</th><th>Destruidas</th><th>Inutilizadas</th><th>Perdidas huyendo</th><th>Huyeron</th><th>Quedan</th></tr>
          </thead>
          <tbody>
            {Object.entries(side.byClass).map(([id, c]) => [id, c, side.idle?.[id] ?? 0] as const).filter(([, c, idle]) => c.destroyed + c.disabled + c.lostInRetreat + c.survived > idle).map(([id, c, idle]) => (
              <tr key={id}>
                <td><span className="uname"><UnitIcon id={id} />{shipName(id)}</span></td>
                <td>{c.destroyed + c.disabled + c.lostInRetreat + c.survived - idle}</td>
                <td className={c.destroyed > 0 ? "bad" : ""}>{c.destroyed}</td>
                <td className={c.disabled > 0 ? "warn" : ""}>{c.disabled}</td>
                <td className={c.lostInRetreat > 0 ? "bad" : ""}>{c.lostInRetreat}</td>
                <td>{c.escaped ?? 0}</td>
                <td>{c.survived + c.disabled - idle}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {side.idle && (
        <div className="small muted">
          En reserva, sin entrar en combate (esperaron atracadas porque la flota defensora aguantó): {Object.entries(side.idle).map(([id, n]) => `${shipName(id)} ×${num(n)}`).join(" · ")}.
        </div>
      )}
      {side.damaged.length > 0 && <div className="small muted">{side.damaged.length} vuelven dañadas.</div>}
    </div>
  );
}

/** Defensa de punto, subsistemas dañados y reparaciones en combate. */
function CombatExtras({ me, them, npc }: { me: SideResult; them: SideResult; npc?: boolean }) {
  if (npc) return null;
  const lines: string[] = [];
  if ((me.missilesFaced ?? 0) > 0) lines.push(`Tu defensa de punto derribó ${num(me.intercepted ?? 0)} de ${num(me.missilesFaced!)} misiles y torpedos.`);
  if ((them.missilesFaced ?? 0) > 0) lines.push(`Su defensa de punto derribó ${num(them.intercepted ?? 0)} de tus ${num(them.missilesFaced!)} misiles y torpedos.`);
  const subs = (s: SideResult) =>
    Object.entries(s.subsystems ?? {}).map(([id, x]) => `${shipName(id)}: ${[x.motores && `${x.motores} motores`, x.armas && `${x.armas} armas`, x.escudos && `${x.escudos} escudos`].filter(Boolean).join(", ")}`);
  const ms = subs(me);
  const ts = subs(them);
  if (ms.length > 0) lines.push(`Subsistemas dañados en tus naves grandes · ${ms.join(" · ")}.`);
  if (ts.length > 0) lines.push(`Subsistemas dañados en las suyas · ${ts.join(" · ")}.`);
  if ((me.heldFire ?? 0) > 0) lines.push(`Tus armas pesadas retuvieron ${num(me.heldFire!)} ráfagas: no había blanco al que pudieran acertar (munición ahorrada).`);
  if ((them.heldFire ?? 0) > 0) lines.push(`Sus armas pesadas retuvieron ${num(them.heldFire!)} ráfagas contra tus naves más ágiles.`);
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
      {s.vaulted && Object.values(s.vaulted).some((n) => (n ?? 0) >= 1) && <div className="small">A salvo en la Bóveda: <ItemsLine items={s.vaulted} /></div>}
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

/** Orden de minado al enviar la flota a un cúmulo (si está escaneado). */
function ClusterOrder({ game, target, order, setOrder, perHour }: {
  game: GameState; target: { coords: { galaxy: number; system: number }; slot: number }; order?: number[]; setOrder: (o: number[]) => void; perHour?: number;
}) {
  const v = liveClusterAt(game, target.coords, target.slot);
  if (!v.scanned) {
    return (
      <div className="note-hint small">
        Cúmulo sin escanear: al llegar, la flota tarda un rato en escanearlo y después mina lo más valioso primero. Prospéctalo antes con una sonda minera
        para elegir el orden. Podrás cambiarlo desde la ficha de la flota mientras extrae.
      </div>
    );
  }
  return (
    <div className="cmp-sec">
      <div className="lbl">Orden de minado</div>
      <PriorityEditor asteroids={v.asteroids} order={order ?? defaultOrder(v)} setOrder={setOrder} perHour={perHour} />
    </div>
  );
}
