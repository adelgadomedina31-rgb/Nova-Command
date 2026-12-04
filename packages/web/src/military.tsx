import { useEffect, useState } from "react";
import {
  AMMO_BY_LOT, AMMO_LOT, AMMO_TYPES, PRODUCTION_BY_ID, VARIANTS, ammoChoices, ammoNeed, ammoStored, magazineCapacity,
  officerBusy, officerExp, officerTitle, setDefenseAmmo, shipSpeed, usesAmmo, type Doctrine, type FleetOrders,
  FACILITY_NAMES, MISSION_NAMES, PIRATE_TIERS, PRODUCTION, SHIP_CLASSES, TERRAINS, cancelLastProduction, canProduce,
  distance, energyBalance, enqueueProduction, enqueueRepair, fleetLimits, fleetPositions, incomingRaids, maxAffordable,
  planMission, productionLock, recallMission, repairQuote, sendMission, targetName, unitCost, unitTimeMs,
  type BattleReport, type FacilityId, type GameState, type MissionKind, type MissionTarget, type PirateNest, type Planet,
  type ShipClass, type SideResult,
} from "@nova/engine";
import { CostLine, QueueRow, type Act } from "./common";
import { clock, duration, num } from "./format";
import { Amt, Amts } from "./res";
import { CrewBadge, Stars, unitName } from "./army";

const shipName = unitName;
const coords = (c: { galaxy: number; system: number; position: number }) => `[${c.galaxy}:${c.system}:${c.position}]`;
const KIND_TEXT: Record<BattleReport["kind"], string> = {
  ataque: "Ataque", defensa: "Defensa", espionaje: "Espionaje", reciclaje: "Reciclaje", exploracion: "Exploración",
  colonizacion: "Colonización", terraformacion: "Terraformación",
};
const OUTCOME_TEXT: Record<BattleReport["outcome"], string> = { victoria: "Victoria", derrota: "Derrota", empate: "Empate", informe: "Informe" };

function ShipList({ ships, empty, planet }: { ships: Record<string, number>; empty?: string; planet?: Planet }) {
  const rows = Object.entries(ships).filter(([, n]) => n > 0);
  if (rows.length === 0) return <div className="muted small">{empty ?? "Nada."}</div>;
  return (
    <ul className="shiplist">
      {rows.map(([id, n]) => (
        <li key={id}>
          <span>{shipName(id)} {planet && <CrewBadge planet={planet} id={id} />}</span>
          <span className="mono">{num(n)}</span>
        </li>
      ))}
    </ul>
  );
}

/* ───────────── Astillero ───────────── */

export function ShipyardView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const [fac, setFac] = useState<FacilityId>("hangar");
  const lvl = planet.buildings[fac];
  const ratio = energyBalance(planet, game.research).ratio;
  return (
    <>
      <div className="subtabs">
        {(Object.keys(FACILITY_NAMES) as FacilityId[]).map((f) => (
          <button key={f} className={fac === f ? "on" : ""} onClick={() => setFac(f)}>
            {FACILITY_NAMES[f]}
            {planet.production[f].length > 0 && <span className="dot" />}
          </button>
        ))}
      </div>
      <section className="panel intro">
        <div className="lbl">{FACILITY_NAMES[fac]} · nivel {lvl}</div>
        {lvl === 0 && planet.kind !== "planeta" && fac !== "centro_defensa" ? (
          <div>Los astilleros y el hangar solo se construyen en planetas. Cambia de planeta arriba.</div>
        ) : lvl === 0 ? (
          <div>
            Todavía no tienes {FACILITY_NAMES[fac].toLowerCase()}. Constrúyelo en Planeta → {fac === "centro_defensa" ? "Defensa" : "Industria"}.
          </div>
        ) : (
          <div className="small">
            Fabrica una unidad tras otra; más nivel, más rápido. Se paga al encargar y cancelar devuelve lo que falta.
            {fac === "hangar" && ` Escuadrones de ${fleetLimits(planet).squadron} cazas.`}
            {fac === "centro_defensa" && " Las defensas combaten cuando llegan piratas y el 70 % de las destruidas se reconstruye sola."}
            {fac === "fabrica_municion" &&
              ` Lotes de ${AMMO_LOT} cargas. Polvorín: ${num(ammoStored(planet))} de ${num(magazineCapacity(planet))}. La munición estándar es gratis e ilimitada.`}
            {fac !== "centro_defensa" && fac !== "fabrica_municion" && fac !== "hangar" && " Cada clase de línea tiene variantes: elige una en la tarjeta."}
            {ratio < 1 && <span className="bad"> Falta energía: fabrica al {Math.round(ratio * 100)} %.</span>}
          </div>
        )}
      </section>
      <div className="cards">
        {PRODUCTION.filter((d) => d.facility === fac && !SHIP_CLASSES[d.id]?.variantOf).map((d) =>
          AMMO_BY_LOT[d.id] ? (
            <AmmoCard key={d.id} id={d.id} game={game} planet={planet} act={act} ratio={ratio} />
          ) : (
            <UnitCard key={d.id} id={d.id} role={d.role} game={game} planet={planet} act={act} ratio={ratio} />
          ),
        )}
      </div>
    </>
  );
}

const SECTION: Record<string, string> = { planetaria: "superficie", orbital: "órbita", espacial: "sistema" };

function stats(c: ShipClass, game?: GameState): string {
  const w = c.weapons.map((x) => `${x.damage}×${x.shots}${x.round1Only ? " (ronda 1)" : ""}`).join(" + ");
  const parts = [`Casco ${num(c.hull)}`, `escudo ${num(c.shield)}`];
  if (w) parts.push(`armas ${w}`);
  if (!c.immobile) parts.push(`velocidad ${num(game ? shipSpeed(c.id, game.research) : c.speed)}`);
  if (c.cargo) parts.push(`bodega ${num(c.cargo)}`);
  if (c.sizePoints && c.combatant && !c.immobile) parts.push(`tamaño ${c.sizePoints}`);
  if (c.section) parts.push(SECTION[c.section]!);
  return parts.join(" · ");
}

function UnitCard(props: { id: string; role: string; game: GameState; planet: Planet; act: Act; ratio: number }) {
  const { game, planet, act } = props;
  const [qty, setQty] = useState("1");
  const [pick, setPick] = useState(props.id);
  const id = pick;
  const variants = VARIANTS[props.id];
  const c = SHIP_CLASSES[id]!;
  const d = PRODUCTION_BY_ID[id]!;
  const lock = productionLock(planet, id, game.research);
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  const check = canProduce(game, planet.id, id, n);
  const have = d.facility === "centro_defensa" ? planet.defenses[id] ?? 0 : (planet.ships[id] ?? 0) + planet.damaged.filter((x) => x.id === id).length;
  const time = unitTimeMs(id, Math.max(1, planet.buildings[d.facility]), game.speed, props.ratio);
  return (
    <div className={`card ${lock ? "locked" : ""}`}>
      <div className="card-head">
        <div className="card-title">{c.name}</div>
        <div className="level">Tienes {num(have)}</div>
      </div>
      {variants && (
        <div className="variants" role="tablist" aria-label="Variantes">
          <button className={pick === props.id ? "on" : ""} onClick={() => setPick(props.id)}>Base</button>
          {variants.map((v) => (
            <button key={v.id} className={pick === v.id ? "on" : ""} onClick={() => setPick(v.id)} title={v.changes}>
              {v.name}
            </button>
          ))}
        </div>
      )}
      <div className="muted small">{id === props.id ? props.role : d.role}</div>
      {!c.immobile && c.combatant && have > 0 && <div className="small"><CrewBadge planet={planet} id={id} /></div>}
      {d.maxPerPlanet && <div className="small muted">Máximo {d.maxPerPlanet} por planeta.</div>}
      <div className="small statline">{stats(c, game)}</div>
      {lock ? (
        <div className="small lockmsg">🔒 {lock}</div>
      ) : (
        <>
          <CostLine cost={unitCost(id, n)} have={planet.resources} />
          <div className="small muted">⏱ {duration(time)} cada una{n > 1 ? ` · ${duration(time * n)} en total` : ""}</div>
          <div className="qty">
            <input type="number" min={1} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Cantidad" />
            <button className="btn ghost small" onClick={() => setQty(String(Math.max(1, maxAffordable(planet, id))))}>Máx.</button>
            <button
              className={`btn ${check.ok ? "pri" : ""}`}
              onClick={() => act((g, now) => enqueueProduction(g, planet.id, id, n, now))}
            >
              Fabricar
            </button>
          </div>
        </>
      )}
      {!lock && !check.ok && <div className="small why">{check.reason}</div>}
    </div>
  );
}

function AmmoCard(props: { id: string; game: GameState; planet: Planet; act: Act; ratio: number }) {
  const { id, game, planet, act } = props;
  const [qty, setQty] = useState("1");
  const r = AMMO_BY_LOT[id]!;
  const a = AMMO_TYPES[r.type]!;
  const lock = productionLock(planet, id, game.research);
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  const check = canProduce(game, planet.id, id, n);
  const time = unitTimeMs(id, Math.max(1, planet.buildings.fabrica_municion), game.speed, props.ratio);
  const fx = [
    a.damage !== 1 && `daño ×${a.damage}`,
    a.penetration > 0 && `penetración ${Math.round(a.penetration * 100)} %`,
    a.accuracy !== 0 && `puntería ${a.accuracy > 0 ? "+" : ""}${Math.round(a.accuracy * 100)} %`,
    a.vsHull && `×${a.vsHull} contra casco`,
    a.damageType && "daño explosivo",
  ].filter(Boolean);
  return (
    <div className={`card ${lock ? "locked" : ""}`}>
      <div className="card-head">
        <div className="card-title">Munición {a.name.toLowerCase()}</div>
        <div className="level">{num(planet.ammo[r.type] ?? 0)} cargas</div>
      </div>
      <div className="muted small">{r.role}</div>
      <div className="small statline">{fx.join(" · ")}</div>
      {lock ? (
        <div className="small lockmsg">🔒 {lock}</div>
      ) : (
        <>
          <CostLine cost={unitCost(id, n)} have={planet.resources} />
          <div className="small muted">⏱ {duration(time)} cada lote de {AMMO_LOT}</div>
          <div className="qty">
            <input type="number" min={1} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Lotes" />
            <button className={`btn ${check.ok ? "pri" : ""}`} onClick={() => act((g, now) => enqueueProduction(g, planet.id, id, n, now))}>
              Fabricar
            </button>
          </div>
        </>
      )}
      {!lock && !check.ok && <div className="small why">{check.reason}</div>}
    </div>
  );
}

export function ProductionQueues({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const facs = (Object.keys(FACILITY_NAMES) as FacilityId[]).filter((f) => planet.production[f].length > 0);
  if (facs.length === 0) return null;
  return (
    <>
      {facs.map((f) => (
        <div key={f} className="panel">
          <div className="lbl">{FACILITY_NAMES[f]}</div>
          {planet.production[f].map((q, i) => (
            <QueueRow
              key={i}
              label={`${q.kind === "reparacion" ? "Reparar " : ""}${shipName(q.unitId)} ${q.done}/${q.count}`}
              start={q.nextAt !== null && q.unitMs !== null ? q.nextAt - q.unitMs : null}
              end={q.nextAt}
              now={game.now}
              index={i}
            />
          ))}
          <button className="btn ghost small" onClick={() => act((g, now) => cancelLastProduction(g, planet.id, f, now))}>
            Cancelar la última (devuelve lo que falta)
          </button>
        </div>
      ))}
    </>
  );
}

/* ───────────── Flotas ───────────── */

export type Plan = { kind: MissionKind; target: MissionTarget };

export function FleetView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const lim = fleetLimits(planet, game.research);
  const officers = game.officers.filter((o) => o.planetId === planet.id);
  const damagedBy: Record<string, number> = {};
  for (const d of planet.damaged) damagedBy[d.id] = (damagedBy[d.id] ?? 0) + 1;
  const orbitDebris = planet.debris.ferrita + planet.debris.silicio;
  return (
    <>
      <section className="panel">
        <div className="lbl">Flota atracada en {planet.name}</div>
        <ShipList ships={planet.ships} planet={planet} empty="No hay naves. Fabrícalas en la pestaña Astillero." />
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
              const avg = planet.damaged.filter((d) => d.id === id).reduce((a, d) => a + d.hull, 0) / n;
              return (
                <div key={id} className="repair">
                  <span>
                    {shipName(id)} × {n} <span className="muted small">(casco medio {Math.round(avg * 100)} %)</span>
                  </span>
                  <CostLine cost={q.cost} have={planet.resources} />
                  <button className="btn small" onClick={() => act((g, now) => enqueueRepair(g, planet.id, id, now))}>Reparar</button>
                </div>
              );
            })}
          </>
        )}
        <div className="lbl mt">Defensas</div>
        <ShipList ships={planet.defenses} empty="Sin defensas. Constrúyelas en el Centro de defensa." />
        {(planet.buildings.fabrica_municion > 0 || Object.keys(planet.ammo).length > 0) && (
          <label className="small row">
            Munición de las defensas y la guarnición
            <select className="sel" value={planet.defenseAmmo} onChange={(e) => act((g) => setDefenseAmmo(g, planet.id, e.target.value))}>
              {ammoChoices().map((a) => (
                <option key={a.type} value={a.type}>
                  {a.name}{a.type !== "estandar" ? ` (${num(planet.ammo[a.type] ?? 0)} cargas)` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="small muted mt">
          Límites: {lim.military} puestos de combate (una fragata o un escuadrón de {lim.squadron} cazas) · {lim.support} de apoyo
          (cargueros y recicladores; las sondas no cuentan) · {lim.attackMissions} {lim.attackMissions === 1 ? "ataque" : "ataques"} a la vez. Los astilleros
          y la Logística de flota los amplían.
        </div>
      </section>

      {plan && <MissionComposer game={game} planet={planet} plan={plan} act={act} onClose={() => setPlan(null)} />}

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
        <div className="small">Destruido. Reaparece más fuerte en {duration((nest.respawnAt ?? game.now) - game.now)}.</div>
      ) : nest.intel ? (
        <div className="small">
          <div className="muted">Visto por una sonda hace {duration(game.now - nest.intel.at)}:</div>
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
      {!dead && game.now < raidsFrom && <div className="small muted">Sin incursiones hasta dentro de {duration(raidsFrom - game.now)}.</div>}
      {debris > 0 && <div className="small">Escombros: <Amts res={nest.debris} /></div>}
      <div className="row">
        {!dead && <button className="btn pri small" onClick={() => onPlan("ataque")}>Atacar</button>}
        {!dead && <button className="btn small" onClick={() => onPlan("espionaje")}>Espiar</button>}
        {debris > 0 && <button className="btn small" onClick={() => onPlan("reciclaje")}>Reciclar</button>}
      </div>
    </div>
  );
}

const ALLOWED: Record<MissionKind, (c: ShipClass) => boolean> = {
  ataque: (c) => c.combatant || c.id === "carguero_ligero",
  espionaje: (c) => c.id === "sonda",
  reciclaje: (c) => c.id === "reciclador" || c.id === "carguero_ligero",
  exploracion: (c) => c.id === "sonda",
  colonizacion: (c) => c.id === "colonizadora",
  puesto: (c) => c.id === "colonizadora",
  terraformacion: (c) => c.id === "terraformadora",
};

const NO_SHIPS: Record<MissionKind, string> = {
  ataque: "No tienes naves de combate atracadas.",
  espionaje: "Necesitas sondas (Astillero pequeño + Sensores 1).",
  reciclaje: "Necesitas recicladores (Astillero pequeño 4).",
  exploracion: "Necesitas una sonda (Astillero pequeño + Sensores 1).",
  colonizacion: "Necesitas una colonizadora (Astillero pequeño 4, Terraformación 1).",
  puesto: "Necesitas una colonizadora (Astillero pequeño 4, Terraformación 1).",
  terraformacion: "Necesitas una terraformadora (Astillero mediano 2, Terraformación 1).",
};

/** Cuántas naves de cada tipo se proponen al abrir el compositor. */
function initialPick(kind: MissionKind, id: string, max: number, squadronSeats: number): number {
  if (kind === "ataque") return id === "caza_ligero" ? Math.min(max, squadronSeats) : 0;
  if (kind === "espionaje" || kind === "reciclaje") return max;
  return Math.min(1, max);
}

const DOCTRINE_TEXT: Record<Doctrine, { name: string; text: string }> = {
  asalto: { name: "Asalto", text: "Ataque directo. Gana a flanqueo, pierde contra defensa y emboscada." },
  defensa: { name: "Defensa", text: "Línea cerrada. Fuerte contra asalto, floja contra flanqueo." },
  emboscada: { name: "Emboscada", text: "En asteroides o nebulosa, golpe inicial ×1,5 en la ronda 1. Muy fuerte contra asalto." },
  flanqueo: { name: "Flanqueo", text: "Rodea al enemigo. Fuerte contra defensa, floja contra asalto." },
};

export function MissionComposer(props: { game: GameState; planet: Planet; plan: Plan; act: Act; onClose: () => void }) {
  const { game, planet, plan, act } = props;
  const available: Record<string, number> = {};
  for (const [id, n] of Object.entries(planet.ships)) available[id] = (available[id] ?? 0) + n;
  for (const d of planet.damaged) available[d.id] = (available[d.id] ?? 0) + 1;
  const ids = Object.keys(available).filter((id) => ALLOWED[plan.kind](SHIP_CLASSES[id]!));
  const [sel, setSel] = useState<Record<string, string>>(() => {
    const lim = fleetLimits(planet);
    const init: Record<string, string> = {};
    for (const id of ids) {
      const max = available[id]!;
      init[id] = String(initialPick(plan.kind, id, max, lim.squadron * lim.military));
    }
    return init;
  });
  const ships: Record<string, number> = {};
  for (const id of ids) ships[id] = Math.max(0, Math.min(available[id]!, Math.floor(Number(sel[id]) || 0)));
  const freeOfficers = game.officers.filter((o) => o.planetId === planet.id && !officerBusy(game, o)).sort((a, b) => b.xp - a.xp);
  const [orders, setOrders] = useState<FleetOrders>(() => ({ officerId: freeOfficers[0]?.id ?? null, doctrine: "asalto", ammo: "estandar" }));
  const sendOrders: FleetOrders = plan.kind === "ataque" ? orders : {};
  const check = planMission(game, planet.id, plan.kind, plan.target, ships, sendOrders);
  const pos = fleetPositions(planet, ships);
  const lim = fleetLimits(planet, game.research);
  const need = ammoNeed(ships);
  const terrain = plan.target.type === "nido" ? TERRAINS[game.nests.find((n) => n.id === (plan.target as { nestId: string }).nestId)?.terrainId ?? "abierto"] : undefined;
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
      {plan.kind === "ataque" && (
        <div className="small muted">Puestos de combate {pos.military}/{lim.military} · apoyo {pos.support}/{lim.support}</div>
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
          <label className="field">
            <span>Munición (cañones)</span>
            <select className="sel" value={orders.ammo} onChange={(e) => setOrders({ ...orders, ammo: e.target.value })}>
              {ammoChoices().map((a) => (
                <option key={a.type} value={a.type} disabled={a.type !== "estandar" && (planet.ammo[a.type] ?? 0) < Math.max(1, need)}>
                  {a.name}{a.type !== "estandar" ? ` (${num(planet.ammo[a.type] ?? 0)})` : ""}
                </option>
              ))}
            </select>
          </label>
          <div className="small muted">
            {DOCTRINE_TEXT[orders.doctrine ?? "asalto"].text}
            {orders.doctrine === "emboscada" && terrain && (terrain.allowsAmbush ? ` ${terrain.name}: la emboscada funciona aquí.` : ` ${terrain.name}: aquí no hay dónde emboscar.`)}
            {orders.ammo !== "estandar" && need > 0 && ` Gasta ${need} cargas.`}
            {orders.ammo !== "estandar" && need === 0 && " Ninguna nave elegida usa cañones."}
          </div>
        </div>
      )}
      {check.ok ? (
        <div className="small">
          Llega en {duration(check.value.travelMs)}
          {plan.kind === "colonizacion" || plan.kind === "puesto" ? " · la colonizadora se queda allí" : plan.kind === "terraformacion" ? " · se queda en órbita hasta llegar a 100" : ` · vuelve en ${duration(2 * check.value.travelMs)}`}
          {" "}· combustible <Amt r="helio3" n={check.value.fuel} />{check.value.cargo > 0 ? ` · bodega ${num(check.value.cargo)}` : ""}
          {check.value.damaged.length > 0 && <span className="bad"> · {check.value.damaged.length} van dañadas</span>}
        </div>
      ) : (
        <div className="small why">{check.reason}</div>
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
  const missions = all ? game.missions : game.missions.filter((m) => m.planetId === planet.id);
  const from = (id: string) => game.planets.find((p) => p.id === id)?.name ?? id;
  if (raids.length === 0 && missions.length === 0)
    return all ? (
      <section className="panel">
        <div className="lbl">Movimientos</div>
        <div className="muted small">No hay flotas en vuelo. Envíalas desde Flotas (piratas) o desde Galaxia (explorar y colonizar).</div>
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
        return (
          <div key={m.id} className="move">
            <div className="qline">
              <span>{MISSION_NAMES[m.kind]} · {targetName(game, m.target)}</span>
              <span className="mono">{duration(at - game.now)}</span>
            </div>
            <div className="small muted">
              {all ? `Desde ${from(m.planetId)} · ` : ""}
              {m.phase === "ida" ? "De camino" : m.phase === "vuelta" ? "Volviendo" : "En órbita: próximo punto de habitabilidad"} · {n} {n === 1 ? "nave" : "naves"}
              {m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3 > 0 && <> · trae <Amts res={m.cargo} /></>}
            </div>
            {m.phase !== "vuelta" && (
              <button className="btn ghost small" onClick={() => act((g, now) => recallMission(g, m.id, now))}>Hacer volver</button>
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

export function ReportsView({ game, rerender }: { game: GameState; rerender: () => void }) {
  const reports = [...game.reports].reverse();
  const [openId, setOpenId] = useState<number | null>(reports[0]?.id ?? null);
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
        <div className="muted small">Aquí aparecerán tus batallas, espionajes, reciclajes, exploraciones y colonias.</div>
      </section>
    );
  return (
    <div className="reports">
      <section className="panel replist">
        <div className="lbl">Informes</div>
        {reports.map((r) => (
          <button key={r.id} className={`repitem ${open?.id === r.id ? "on" : ""} ${r.read ? "" : "unread"}`} onClick={() => setOpenId(r.id)}>
            <span className={`pill ${r.outcome}`}>{r.outcome === "informe" ? KIND_TEXT[r.kind] : OUTCOME_TEXT[r.outcome]}</span>
            <span className="reptitle">{r.title}</span>
            <span className="mono muted small">{clock(r.at)}</span>
          </button>
        ))}
      </section>
      {open && <ReportDetail report={open} />}
    </div>
  );
}

function ReportDetail({ report: r }: { report: BattleReport }) {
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
        <span className={`pill big ${r.outcome}`}>{OUTCOME_TEXT[r.outcome]}</span>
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
      {!b && r.kind === "defensa" && <div className="small">No había naves ni defensas para combatir.</div>}
      {r.loot && (
        <div className="small">
          {r.playerSide === "defensor" ? "Se llevaron" : "Botín"}: <Amts res={r.loot} />
          {r.playerSide === "atacante" && " (lo que cupo en las bodegas)"}
        </div>
      )}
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
                <td>{shipName(id)}</td>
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
