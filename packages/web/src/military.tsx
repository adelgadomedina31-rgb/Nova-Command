import { useEffect, useState } from "react";
import {
  AMMO_TYPES, FACILITY_NAMES, MAX_PRODUCTION_QUEUE, MISSION_NAMES, PIRATE_TIERS, SHIP_CLASSES, TERRAINS, ammoChoices, canHostFleet,
  cancelProduction, energyBalance, fundedUnits, maxAffordable, moveProduction, nextUnitCost, shortageOf, unitTimeMs,
  deleteReport, deleteReports, distance, enqueueRepair, fleetLimits, fleetPositions, incomingRaids, isWarship, minedSoFar, missionAllows,
  officerBusy, officerExp, officerTitle, planMission, recallMission, repairFacility, repairQuote, sendMission, targetName,
  type BattleReport, type Doctrine, type FacilityId, type FleetOrders, type GameState, type MiningStance, type MissionKind,
  type MissionTarget, type PirateNest, type Planet, type Resources, type SideResult,
} from "@nova/engine";
import { CostLine, QueuePanel, type Act, type QueueEntry } from "./common";
import { clock, duration, num } from "./format";
import { Amt, Amts, UnitIcon, unitArt, unitIcon } from "./res";
import { CrewBadge, Stars, unitName } from "./army";
import { SECURITY_TEXT } from "./galaxy";

const shipName = unitName;
const coords = (c: { galaxy: number; system: number; position: number }) => `[${c.galaxy}:${c.system}:${c.position}]`;
const KIND_TEXT: Record<BattleReport["kind"], string> = {
  ataque: "Ataque", defensa: "Defensa", espionaje: "Espionaje", reciclaje: "Reciclaje", exploracion: "Exploración",
  colonizacion: "Colonización", terraformacion: "Terraformación", mineria: "Minería", transporte: "Transporte", despliegue: "Despliegue",
};
const OUTCOME_TEXT: Record<BattleReport["outcome"], string> = { victoria: "Victoria", derrota: "Derrota", empate: "Empate", informe: "Informe" };

function ShipList({ ships, empty, planet }: { ships: Record<string, number>; empty?: string; planet?: Planet }) {
  const rows = Object.entries(ships).filter(([, n]) => n > 0);
  if (rows.length === 0) return <div className="muted small">{empty ?? "Nada."}</div>;
  return (
    <ul className="shiplist">
      {rows.map(([id, n]) => (
        <li key={id}>
          <span className="uname"><UnitIcon id={id} />{shipName(id)} {planet && <CrewBadge planet={planet} id={id} />}</span>
          <span className="mono">{num(n)}</span>
        </li>
      ))}
    </ul>
  );
}

export function ProductionQueues({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const facs = (Object.keys(FACILITY_NAMES) as FacilityId[]).filter((f) => planet.production[f].length > 0);
  if (facs.length === 0) return null;
  const ratio = energyBalance(planet, game.research).ratio;
  return (
    <>
      {facs.map((f) => {
        const items: QueueEntry[] = planet.production[f].map((q, i) => {
          const running = q.nextAt !== null && q.unitMs !== null;
          const needsPay = !running && fundedUnits(q) <= q.done;
          const unpaid = q.count - fundedUnits(q);
          const afford = q.kind === "unidad" ? maxAffordable(planet, q.unitId) : 0;
          return {
            key: `${i}-${q.kind}-${q.unitId}-${q.count}`,
            title: `${q.kind === "reparacion" ? "Reparar " : ""}${shipName(q.unitId)}`,
            detail: `${num(q.done)}/${num(q.count)}`,
            thumb: unitIcon(q.unitId) ?? unitArt(q.unitId),
            glyph: <span aria-hidden>{q.kind === "reparacion" ? "🔧" : "▲"}</span>,
            start: running ? q.nextAt! - q.unitMs! : null,
            end: running ? q.nextAt : null,
            duration: q.kind === "unidad" ? unitTimeMs(q.unitId, Math.max(1, planet.buildings[f] ?? 1), game.speed, ratio) * (q.count - q.done) : undefined,
            shortage: needsPay ? shortageOf(game, planet, nextUnitCost(q)) : null,
            note: q.kind === "unidad" && unpaid > 1 && afford < unpaid ? `Hay recursos para ${num(afford)} de ${num(unpaid)}; el resto, al llegar` : undefined,
          };
        });
        return (
          <QueuePanel
            key={f}
            title={FACILITY_NAMES[f]}
            items={items}
            now={game.now}
            max={MAX_PRODUCTION_QUEUE}
            onMove={(from, to) => act((g, now) => moveProduction(g, planet.id, f, from, to, now))}
            onRemove={(i) => act((g, now) => cancelProduction(g, planet.id, f, i, now))}
            refundText="¿Cancelar la orden? Se devuelve lo pagado de lo que falta."
          />
        );
      })}
    </>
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
          Defensas: {num(Object.values(planet.defenses).reduce((a, n) => a + n, 0))} (en Centro de defensa) · munición básica en el depósito:{" "}
          {num(planet.ammoStock ?? 0)} cargas.
        </div>
        <div className="small muted">
          Límites: {lim.military} puestos de combate (una fragata o un escuadrón de {lim.squadron} cazas) · {lim.support} de apoyo
          (cargueros, recicladores y mineras; las sondas no cuentan) · {lim.attackMissions} {lim.attackMissions === 1 ? "ataque" : "ataques"} a la vez.
        </div>
      </section>

      {plan && <MissionComposer game={game} planet={planet} plan={plan} act={act} onClose={() => setPlan(null)} />}

      {others.length > 0 && hasShips && (
        <section className="panel">
          <div className="lbl">Mover flota o recursos</div>
          <div className="small muted">
            Despliega naves en otro asentamiento (se quedan allí: los planetas y las lunas con dique lunar pueden recibirlas) o manda cargueros con
            recursos, por ejemplo helio-3 para que tus flotas repostan en una luna.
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

      <h2 className="branch">Nidos piratas cercanos</h2>
      <div className="cards">
        {game.nests.map((n) => (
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
};

/** Cuántas naves de cada tipo se proponen al abrir el compositor. */
function initialPick(kind: MissionKind, id: string, max: number, squadronSeats: number): number {
  if (kind === "ataque") return id === "caza_ligero" ? Math.min(max, squadronSeats) : 0;
  if (kind === "espionaje" || kind === "reciclaje" || kind === "despliegue") return max;
  if (kind === "mineria") return SHIP_CLASSES[id]?.mining ? max : 0;
  if (kind === "transporte") return Math.min(1, max);
  return Math.min(1, max);
}

const DOCTRINE_TEXT: Record<Doctrine, { name: string; text: string }> = {
  asalto: { name: "Asalto", text: "Ataque directo. Gana a flanqueo, pierde contra defensa y emboscada." },
  defensa: { name: "Defensa", text: "Línea cerrada. Fuerte contra asalto, floja contra flanqueo." },
  emboscada: { name: "Emboscada", text: "En asteroides o nebulosa, golpe inicial ×1,5 en la ronda 1. Muy fuerte contra asalto." },
  flanqueo: { name: "Flanqueo", text: "Rodea al enemigo. Fuerte contra defensa, floja contra asalto." },
};

const RES_NAMES: Record<keyof Resources, string> = { ferrita: "Ferrita", silicio: "Silicio", helio3: "Helio-3" };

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
  }));
  const [special, setSpecial] = useState("");
  const [basic, setBasic] = useState("");
  const [cargo, setCargo] = useState<Record<keyof Resources, string>>({ ferrita: "0", silicio: "0", helio3: "0" });
  const cargoRes: Resources = { ferrita: Math.max(0, Number(cargo.ferrita) || 0), silicio: Math.max(0, Number(cargo.silicio) || 0), helio3: Math.max(0, Number(cargo.helio3) || 0) };
  const sendOrders: FleetOrders = {
    ...orders,
    officerId: plan.kind === "ataque" || plan.kind === "despliegue" ? orders.officerId : null,
    ammoCharges: special.trim() === "" ? undefined : Math.max(0, Math.floor(Number(special) || 0)),
    basicCharges: basic.trim() === "" ? undefined : Math.max(0, Math.floor(Number(basic) || 0)),
    cargo: plan.kind === "transporte" || plan.kind === "despliegue" ? cargoRes : undefined,
  };
  const check = planMission(game, planet.id, plan.kind, plan.target, ships, sendOrders);
  const pos = fleetPositions(planet, ships);
  const lim = fleetLimits(planet, game.research);
  const terrain = plan.target.type === "nido" ? TERRAINS[game.nests.find((n) => n.id === (plan.target as { nestId: string }).nestId)?.terrainId ?? "abierto"] : undefined;
  const escorts = Object.entries(ships).filter(([id, n]) => n > 0 && isWarship(id)).length;
  const homes = game.planets.filter((p) => p.id !== planet.id && canHostFleet(p));
  const canReturnElsewhere = homes.length > 0 && plan.kind !== "despliegue" && plan.kind !== "colonizacion" && plan.kind !== "puesto" && plan.kind !== "terraformacion";
  const v = check.ok ? check.value : null;
  return (
    <section className="panel composer">
      <div className="card-head">
        <div className="lbl">{MISSION_NAMES[plan.kind]} · {targetName(game, plan.target)}</div>
        <button className="btn ghost small" onClick={props.onClose}>Cerrar</button>
      </div>
      {ids.length === 0 ? (
        <div className="muted small">{NO_SHIPS[plan.kind]}</div>
      ) : (
        <div className="picker">
          {ids.map((id) => (
            <label key={id} className="pick">
              <span>{shipName(id)} <span className="muted small">(de {available[id]})</span></span>
              <input type="number" min={0} max={available[id]} inputMode="numeric" value={sel[id] ?? "0"} onChange={(e) => setSel({ ...sel, [id]: e.target.value })} />
            </label>
          ))}
        </div>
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
        </div>
      )}

      {combat && v && v.ammoCapacity > 0 && (
        <div className="orders">
          <div className="lbl">Munición de los cañones · caben {num(v.ammoCapacity)} cargas</div>
          <label className="field">
            <span>Especial</span>
            <select className="sel" value={orders.ammo} onChange={(e) => { setOrders({ ...orders, ammo: e.target.value }); setSpecial(""); }}>
              {ammoChoices().map((a) => (
                <option key={a.type} value={a.type} disabled={a.type !== "estandar" && (planet.ammo[a.type] ?? 0) <= 0}>
                  {a.type === "estandar" ? "Ninguna (solo básica)" : `${a.name} (${num(planet.ammo[a.type] ?? 0)} en el polvorín)`}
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
          <label className="field">
            <span>Cargas básicas (depósito: {num(planet.ammoStock ?? 0)})</span>
            <input type="number" min={0} inputMode="numeric" placeholder={String(v.basicCharges)} value={basic} onChange={(e) => setBasic(e.target.value)} />
          </label>
          <div className="small muted">
            Lleva {num(v.ammoCharges)} especiales{orders.ammo !== "estandar" ? ` (${AMMO_TYPES[orders.ammo ?? "estandar"]?.name.toLowerCase()})` : ""} y {num(v.basicCharges)} básicas.
            Cada disparo de cañón gasta una; lo que sobre vuelve al depósito.
          </div>
          {v.basicShort && <div className="warn">El depósito no llega para llenar las naves: irán con menos munición básica.</div>}
          {v.basicCharges + v.ammoCharges < v.ammoCapacity * 0.2 && <div className="danger-note">Casi sin munición: los cañones harán mucho menos daño.</div>}
        </div>
      )}

      {(plan.kind === "transporte" || plan.kind === "despliegue") && (
        <div className="orders">
          <div className="lbl">Carga{v ? ` · bodega ${num(v.cargo)}` : ""}</div>
          <div className="picker">
            {(Object.keys(RES_NAMES) as (keyof Resources)[]).map((r) => (
              <label key={r} className="pick">
                <span>{RES_NAMES[r]} <span className="muted small">(hay {num(planet.resources[r])})</span></span>
                <input type="number" min={0} inputMode="numeric" value={cargo[r]} onChange={(e) => setCargo({ ...cargo, [r]: e.target.value })} />
              </label>
            ))}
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
                  : ` · vuelve en ${duration(v.travelMs + v.backMs)}`}
          {" "}· combustible <Amt r="helio3" n={v.fuel} />{v.cargo > 0 ? ` · bodega ${num(v.cargo)}` : ""}
          {v.damaged.length > 0 && <span className="bad"> · {v.damaged.length} van dañadas</span>}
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
  );
}

export function Movements({ game, planet, act, all }: { game: GameState; planet: Planet; act: Act; all?: boolean }) {
  const raids = all ? game.planets.flatMap((p) => incomingRaids(game, p.id)) : incomingRaids(game, planet.id);
  const missions = all ? game.missions : game.missions.filter((m) => m.planetId === planet.id || m.returnTo === planet.id);
  const from = (id: string) => game.planets.find((p) => p.id === id)?.name ?? id;
  if (raids.length === 0 && missions.length === 0)
    return all ? (
      <section className="panel">
        <div className="lbl">Movimientos</div>
        <div className="muted small">No hay flotas en vuelo. Envíalas desde Flotas (piratas, despliegues, transportes) o desde Galaxia (explorar, colonizar y minar).</div>
      </section>
    ) : null;
  return (
    <div className="panel">
      <div className="lbl">Movimientos{all ? " del imperio" : ""}</div>
      {raids.map((r) => (
        <div key={`r${r.id}`} className="move raid">
          <div className="qline">
            <span>⚠ Incursión de {game.nests.find((n) => n.id === r.nestId)?.name}{all ? ` → ${from(r.planetId)}` : ""}</span>
            <span className="mono">{duration(r.arriveAt - game.now)}</span>
          </div>
          <div className="small muted">{Object.entries(r.ships).map(([id, n]) => `${n} ${shipName(id).toLowerCase()}`).join(", ")}</div>
        </div>
      ))}
      {missions.map((m) => {
        const at = m.phase === "ida" ? m.arriveAt : m.phase === "vuelta" ? m.returnAt : m.tickAt ?? game.now;
        const n = Object.values(m.ships).reduce((a, x) => a + x, 0) + m.damaged.length;
        const mined = m.kind === "mineria" && m.phase === "orbita" ? minedSoFar(m, game.now) : 0;
        const status =
          m.phase === "ida" ? "De camino" : m.phase === "vuelta" ? `Volviendo${m.returnTo ? ` a ${from(m.returnTo)}` : ""}` : m.kind === "mineria" ? "Minando" : "En órbita: próximo punto de habitabilidad";
        return (
          <div key={m.id} className="move">
            <div className="qline">
              <span>{MISSION_NAMES[m.kind]} · {targetName(game, m.target)}</span>
              <span className="mono">{duration(at - game.now)}</span>
            </div>
            <div className="small muted">
              {all ? `Desde ${from(m.planetId)} · ` : ""}
              {status} · {n} {n === 1 ? "nave" : "naves"}
              {m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3 > 0 && <> · trae <Amts res={m.cargo} /></>}
            </div>
            {m.kind === "mineria" && m.phase === "orbita" && m.mining && (
              <>
                <div className="bar dep"><span style={{ width: `${(100 * mined) / Math.max(1, m.mining.hold)}%` }} /></div>
                <div className="small muted">
                  Mena {num(mined)} / {num(m.mining.hold)} · {m.mining.stance === "huir" ? "huye si hay piratas" : "combate si hay piratas"}
                </div>
              </>
            )}
            {m.phase !== "vuelta" && (
              <button className="btn ghost small" onClick={() => act((g, now) => recallMission(g, m.id, now))}>
                {m.kind === "mineria" && m.phase === "orbita" ? "Cortar la extracción y volver" : "Hacer volver"}
              </button>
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
        <b>⚠ Incursión pirata en {duration(r.arriveAt - game.now)}</b>
        <div className="small">
          {nest?.name} manda {total} naves contra {planet.name}. Combatirán tus naves atracadas y tus defensas; si pierdes, se
          llevan parte de tus recursos. {raids.length > 1 ? `Hay ${raids.length} incursiones en camino.` : ""}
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
          <div className="lbl mt">Rondas</div>
          <div className="tblwrap">
            <table className="tbl">
              <thead>
                <tr><th>Ronda</th><th>Tus naves</th><th>Tu moral</th><th>Enemigo</th><th>Su moral</th></tr>
              </thead>
              <tbody>
                {b.rounds.map((x) => (
                  <tr key={x.round}>
                    <td>{x.round === 0 ? "Inicio" : x.round}</td>
                    <td>{x[meKey].ships}</td>
                    <td>{Math.round(x[meKey].morale)}</td>
                    <td>{x[themKey].ships}</td>
                    <td>{Math.round(x[themKey].morale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="sides">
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
          Munición: {num(r.ammoUsed.shots)} disparos de cañón · gastadas {num(r.ammoUsed.basic)} básicas
          {r.ammoUsed.special > 0 ? ` y ${num(r.ammoUsed.special)} ${AMMO_TYPES[r.ammoUsed.type ?? ""]?.name.toLowerCase() ?? "especiales"}` : ""}
          {r.ammoUsed.shots > r.ammoUsed.basic + r.ammoUsed.special ? " · se quedaron sin munición" : ""}
        </div>
      )}
      {!b && r.kind === "defensa" && <div className="small">No había naves ni defensas para combatir.</div>}
      {r.loot && (
        <div className="small">
          {r.playerSide === "defensor" ? "Se llevaron" : "Botín"}: <Amts res={r.loot} />
          {r.playerSide === "atacante" && " (lo que cupo en las bodegas)"}
        </div>
      )}
      {r.mined && <div className="small">Mena en las bodegas: <Amts res={r.mined} /></div>}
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

function Losses({ title, side }: { title: string; side: SideResult }) {
  return (
    <div>
      <div className="lbl">{title}</div>
      <div className="tblwrap">
        <table className="tbl">
          <thead>
            <tr><th>Unidad</th><th>Inicio</th><th>Perdidas</th><th>Quedan</th></tr>
          </thead>
          <tbody>
            {Object.entries(side.byClass).map(([id, c]) => (
              <tr key={id}>
                <td><span className="uname"><UnitIcon id={id} />{shipName(id)}</span></td>
                <td>{c.destroyed + c.disabled + c.lostInRetreat + c.survived}</td>
                <td className={c.destroyed + c.lostInRetreat > 0 ? "bad" : ""}>{c.destroyed + c.lostInRetreat}</td>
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
