import { useState } from "react";
import { BlockadePanel } from "./blockade-ui";
import {
  BUILDINGS, DOCKED_ORDER_TEXT, GROUND_LAYER, NEST_TYPES, OBJECTIVES, ORBITAL_LAYER, SHIP_CLASSES, SUPPLY, SUPPLY_IDS,
  bunkerCapacity, buildingRepairCost, defenseLayer, enqueueDefenseRepair, guardOf, guardPreview, incomingRaids, guardEligible,
  fleetAllocation, fleetGroupsOf, groupMission, unassignedShips,
  repairBuilding, scanAdvice, setGuard, wreckQuote,
  type BuildingId, type Doctrine, type DockedOrder, type FleetGroup, type GameState, type Planet, type ScanAdvice,
  RAID_SIZE_NAMES, raidIntel, raidTitle, raidWho, sensorHint, type Raid,
  FIRE_ORDERS, FIRE_ORDER_TEXT, type FireOrder,
  POSTURES, TERRAINS, TERRAIN_EFFECTS, AMBUSH_SENSORS, postureAvailable, raidTerrain, siegeTerrainFor, type OrbitalPosture,
} from "@nova/engine";
import { CostLine, type Act } from "./common";
import { duration, num } from "./format";
import { Amts, UnitIcon } from "./res";
import { unitName } from "./army";
import { DOCTRINE_TEXT, MissionComposer, ShipList, type Plan } from "./military";
import { FormationPicker, slotsOf } from "./formations";
import { FleetGroupEditor, ShipChips } from "./fleetforce";
import { SquadronEditor } from "./squadrons";

/** Lo que tus sensores saben de una incursión (según el nivel con que la detectaron). */
export function RaidIntelBlock({ raid, chips, game }: { raid: Raid; chips?: boolean; game?: GameState }) {
  const intel = raidIntel(raid);
  const hint = sensorHint(intel.level);
  const ground = game ? raidTerrain(game, raid) : null;
  return (
    <>
      {intel.size && !intel.ships && <div className="small">Flota <b>{RAID_SIZE_NAMES[intel.size]}</b>.</div>}
      {ground && <TerrainLine terrainId={ground.terrainId} prefix="Combatiréis en" />}
      {intel.ships && (chips ? <ShipChips ships={intel.ships} /> : <ShipList ships={intel.ships} />)}
      {intel.ships && <ScanPanel advice={scanAdvice(intel.ships)} title="Qué traen y qué te conviene" />}
      {hint && <div className="small muted">{hint}</div>}
    </>
  );
}

/** Fase 2: un terreno de batalla con su efecto en una línea. */
export function TerrainLine({ terrainId, prefix }: { terrainId: string; prefix?: string }) {
  const t = TERRAINS[terrainId];
  if (!t) return null;
  return (
    <div className="small terrain-line">
      <span className={`chip terrain t-${t.id}`}>{prefix ? `${prefix}: ` : ""}{t.name}</span> <span className="muted">{TERRAIN_EFFECTS[t.id]}</span>
    </div>
  );
}

/** Fase 2: postura orbital de la defensa y el terreno en que se combatirá un asedio. */
function PosturePanel({ game, planet, set }: { game: GameState; planet: Planet; set: (patch: Parameters<typeof setGuard>[2]) => void }) {
  const g = guardOf(planet);
  const ground = siegeTerrainFor(game, planet);
  const available = postureAvailable(game, planet);
  const want: OrbitalPosture = g.orbitalPosture ?? "media";
  const sensors = game.research.sensores ?? 0;
  return (
    <section className="panel">
      <div className="lbl">Postura orbital y terreno</div>
      <div className="small muted">
        Dónde espera la defensa a una incursión. Terreno natural de {planet.name}: <b>{TERRAINS[ground.natural]?.name}</b>.
      </div>
      <div className="seg">
        {(Object.keys(POSTURES) as OrbitalPosture[]).map((k) => (
          <button key={k} className={want === k ? "on" : ""} disabled={!available && k !== "media"} onClick={() => set({ orbitalPosture: k })} title={POSTURES[k].text}>
            {POSTURES[k].name}
          </button>
        ))}
      </div>
      <div className="small">{POSTURES[ground.posture].text}</div>
      <TerrainLine terrainId={ground.terrainId} prefix="Se combatirá en" />
      {!available && <div className="small warn">Para elegir la postura necesitas Sensores 1 o un oficial en el planeta.</div>}
      <div className="small muted">
        {sensors >= AMBUSH_SENSORS
          ? "Tus Sensores permiten emboscar: con doctrina Emboscada en asteroides o nebulosa, tu flota golpea primero."
          : `La doctrina Emboscada solo golpea primero con Sensores ${AMBUSH_SENSORS} o más (tienes ${sensors}).`}
      </div>
    </section>
  );
}

/** Escaneo: lo que trae el enemigo y qué conviene llevar. */
export function ScanPanel({ advice, title }: { advice: ScanAdvice; title?: string }) {
  const fire = advice.fireByRange;
  const total = fire.largo + fire.medio + fire.corto;
  return (
    <div className="scan">
      <div className="lbl">{title ?? "Escaneo y recomendaciones"}</div>
      <div className="scan-grid">
        {(["caza", "S", "M", "L", "XL"] as const).map((k) => (
          <div key={k} className={`scan-cell ${advice.hulls[k] > 0 ? "on" : ""}`}>
            <span className="scan-n">{advice.hulls[k]}</span>
            <span className="small muted">{k === "caza" ? "cazas" : `clase ${k}`}</span>
          </div>
        ))}
      </div>
      {total > 0 && (
        <div className="range-bar" title="Su fuego por alcance">
          <span className="r-largo" style={{ width: `${(100 * fire.largo) / total}%` }}>largo</span>
          <span className="r-medio" style={{ width: `${(100 * fire.medio) / total}%` }}>medio</span>
          <span className="r-corto" style={{ width: `${(100 * fire.corto) / total}%` }}>corto</span>
        </div>
      )}
      {advice.threats.length > 0 && (
        <ul className="scan-list threats">
          {advice.threats.map((t) => <li key={t}>{t}</li>)}
        </ul>
      )}
      <ul className="scan-list advice">
        {advice.advice.map((t) => <li key={t}>{t}</li>)}
      </ul>
    </div>
  );
}

export function GuardView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const g = guardOf(planet);
  const prev = guardPreview(game, planet);
  const raids = incomingRaids(game, planet.id);
  const damagedWar = prev.damagedCount;
  const [edit, setEdit] = useState<FleetGroup | "nueva" | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const groupsHere = fleetGroupsOf(game, planet.id);
  const alloc = fleetAllocation(game, planet.id);
  const chosen = new Set(g.mode === "flotas" ? g.groups ?? [] : g.mode === "ninguna" ? [] : groupsHere.map((x) => x.id));
  const loose = Object.fromEntries(Object.entries(unassignedShips(game, planet.id)).filter(([id]) => guardEligible(id)));
  const looseOn = g.unassigned !== false || (g.mode !== "flotas" && g.mode !== "ninguna");
  const toggle = (id: number) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    set({ mode: "flotas", groups: [...next] });
  };
  const set = (patch: Parameters<typeof setGuard>[2]) => act((x) => setGuard(x, planet.id, patch));
  const defs = Object.entries(planet.defenses).filter(([, n]) => n > 0);
  const orbital = Object.fromEntries(defs.filter(([id]) => defenseLayer(id) === ORBITAL_LAYER));
  const ground = Object.fromEntries(defs.filter(([id]) => defenseLayer(id) === GROUND_LAYER));
  const wrecked = Object.entries(planet.wrecked ?? {}).filter(([, n]) => n > 0);
  const damagedB = (Object.entries(planet.buildingDamage ?? {}) as [BuildingId, number][]).filter(([, d]) => d > 0);
  const bunk = bunkerCapacity(planet);
  const hasBunker = bunk.ferrita + bunk.silicio + bunk.helio3 > 0;
  const longRangeDefs = defs.filter(([id]) => SHIP_CLASSES[id]!.weapons.some((w) => /riel|torpedo|pesad|capital|400 mm/i.test(w.name))).length;
  return (
    <>
      <BlockadePanel game={game} planet={planet} act={act} />
      {raids.map((r) => {
        const nest = game.nests.find((n) => n.id === r.nestId);
        const known = raidIntel(r);
        return (
          <section key={r.id} className="panel alert-panel">
            <div className="card-head">
              <div className="lbl">⚠ Incursión en {duration(r.arriveAt - game.now)}</div>
              {known.objective && <span className="pill derrota">{OBJECTIVES[known.objective].name}</span>}
            </div>
            <div className="small">
              {raidWho(r)}{known.source && nest?.type ? ` · ${NEST_TYPES[nest.type].name}` : ""}. Lo que ven tus sensores:
            </div>
            <RaidIntelBlock raid={r} game={game} />
            <div className="row">
              <button className="btn pri" onClick={() => setPlan({ kind: "ataque", target: { type: "incursion", raidId: r.id, planetId: r.planetId } })}>Interceptar en el espacio</button>
              <span className="small muted">Sal a su encuentro con una flota: si gana, la incursión no llega a {planet.name}.</span>
            </div>
          </section>
        );
      })}

      {plan && <MissionComposer key={JSON.stringify(plan)} game={game} planet={planet} plan={plan} act={act} onClose={() => setPlan(null)} />}
      <PosturePanel game={game} planet={planet} set={set} />
      <section className="panel">
        <div className="lbl">Flota defensora de {planet.name}</div>
        <div className="small muted">
          Elige qué flotas organizadas salen a defender, como en un ataque. Van con sus naves de reparación, escudos y logística (reparan,
          proyectan escudo y reparten munición). Los cargueros y las mineras siguen la orden del resto de la flota.
        </div>
        <div className="seg">
          <button className={g.mode !== "ninguna" ? "on" : ""} onClick={() => set({ mode: "flotas" })}>Flotas elegidas</button>
          <button className={g.mode === "ninguna" ? "on" : ""} onClick={() => set({ mode: "ninguna" })}>Solo defensas</button>
        </div>
        {g.mode !== "ninguna" && (
          <div className="guard-fleets">
            {groupsHere.map((grp) => {
              const away = groupMission(game, grp.id);
              const here = alloc[grp.id] ?? {};
              const on = chosen.has(grp.id);
              return (
                <div key={grp.id} className={`guard-fleet ${on ? "on" : ""} ${away ? "away" : ""}`}>
                  <label className="gf-head">
                    <input type="checkbox" checked={on} disabled={!!away} onChange={() => toggle(grp.id)} />
                    <b>{grp.name}</b>
                    <span className="small muted">{away ? "fuera: no defiende" : `${num(Object.values(here).reduce((a, n) => a + n, 0))} naves atracadas`}</span>
                    <button className="btn small ghost" onClick={(e) => { e.preventDefault(); setEdit(grp); }}>Editar</button>
                  </label>
                  {!away && <ShipChips ships={here} flagship={grp.flagship} />}
                </div>
              );
            })}
            <div className={`guard-fleet ${looseOn ? "on" : ""}`}>
              <label className="gf-head">
                <input type="checkbox" checked={looseOn} onChange={() => set({ mode: "flotas", groups: [...chosen], unassigned: !looseOn })} />
                <b>Naves sin flota</b>
                <span className="small muted">{num(Object.values(loose).reduce((a, n) => a + n, 0))} de combate y apoyo</span>
              </label>
              {Object.keys(loose).length > 0 && <ShipChips ships={loose} />}
            </div>
            <button className="btn small pri" onClick={() => setEdit("nueva")}>+ Crear flota</button>
          </div>
        )}
        {g.mode === "ninguna" && <div className="small muted">Ninguna nave sale a defender: pelean las defensas fijas.</div>}
        {edit && (
          <FleetGroupEditor
            game={game} planet={planet} act={act} group={edit === "nueva" ? undefined : edit}
            onClose={() => {
              // La flota recién creada desde aquí queda elegida para defender.
              if (edit === "nueva") {
                const known = new Set(groupsHere.map((x) => x.id));
                act((x) => {
                  const fresh = fleetGroupsOf(x, planet.id).filter((y) => !known.has(y.id)).map((y) => y.id);
                  return fresh.length > 0 ? setGuard(x, planet.id, { mode: "flotas", groups: [...chosen, ...fresh] }) : true;
                });
              }
              setEdit(null);
            }}
          />
        )}
        {g.mode !== "ninguna" && (
          <>
            <div className="orders">
              <label className="field">
                <span>Munición al sonar la alarma · {g.ammoPct} %</span>
                <input type="range" min={0} max={100} step={5} value={g.ammoPct} onChange={(e) => set({ ammoPct: Number(e.target.value) })} />
              </label>
              <label className="field">
                <span>Hélix en los tanques · {g.fuelPct} % (como mínimo, el de un combate completo)</span>
                <input type="range" min={0} max={100} step={5} value={g.fuelPct} onChange={(e) => set({ fuelPct: Number(e.target.value) })} />
              </label>
              <label className="field">
                <span>Doctrina</span>
                <select className="sel" value={g.doctrine} onChange={(e) => set({ doctrine: e.target.value as Doctrine })}>
                  {(Object.keys(DOCTRINE_TEXT) as Doctrine[]).map((d) => <option key={d} value={d}>{DOCTRINE_TEXT[d].name}</option>)}
                </select>
              </label>
              <label className="field" title={FIRE_ORDER_TEXT[g.fireOrder ?? "equilibrado"].text}>
                <span>Orden de fuego</span>
                <select className="sel" value={g.fireOrder ?? "equilibrado"} onChange={(e) => set({ fireOrder: e.target.value as FireOrder })}>
                  {FIRE_ORDERS.map((x) => <option key={x} value={x}>{FIRE_ORDER_TEXT[x].name}</option>)}
                </select>
              </label>
            </div>
            <div className="lbl mt">Formación</div>
            <FormationPicker game={game} value={g.formation ?? "pantalla"} onChange={(id) => set({ formation: id })} act={act} slots={slotsOf(Object.keys(prev.ships))} />
            <SquadronEditor title="Estrategia de escuadrones ante cualquier ataque" classes={Object.keys(prev.ships)} value={g.squadrons} onChange={(next) => set({ squadrons: next })} />
            <div className="guard-sum">
              <div><b className="mono">{num(prev.count)}</b><span className="small muted">naves{damagedWar > 0 ? ` (${damagedWar} dañadas)` : ""}</span></div>
              <div>
                <b className="mono">{num(Math.min(prev.fuelWant, prev.fuelHave))}</b>
                <span className="small muted">de {num(prev.tank)} de hélix · el planeta tiene {num(prev.fuelHave)}</span>
              </div>
              {SUPPLY_IDS.filter((l) => prev.cap[l] > 0).map((l) => (
                <div key={l}>
                  <b className="mono">{num(prev.share[l])} → {num(Math.max(prev.share[l], Math.min(prev.target[l], prev.share[l] + prev.depot[l])))}</b>
                  <span className="small muted">{SUPPLY[l].name.toLowerCase()} (objetivo {num(prev.target[l])})</span>
                </div>
              ))}
            </div>
            <div className="small muted">
              Al sonar la alarma la flota completa su munición desde el depósito hasta el {g.ammoPct} % y carga hélix del planeta. Cada ronda de
              combate gasta un poco en maniobras; si se desmoraliza y le queda hélix para el salto, huye a otro sistema y vuelve después. Sin
              hélix no puede huir y rinde menos. Lo que sobra vuelve al planeta.
            </div>
            {prev.fuelWant > prev.fuelHave && <div className="warn">No hay hélix suficiente en el planeta para llenar los tanques al {g.fuelPct} %.</div>}
          </>
        )}
      </section>

      <section className="panel">
        <div className="lbl">Resto de la flota atracada · {num(prev.restCount)} naves</div>
        <div className="small muted">Naves que no forman la flota defensora (también cargueros, mineras y sondas).</div>
        <div className="order-cards">
          {(Object.keys(DOCKED_ORDER_TEXT) as DockedOrder[]).map((o) => {
            const disabled = o === "luna" && !prev.moon;
            return (
              <button key={o} className={`order-card ${g.others === o ? "on" : ""}`} disabled={disabled} onClick={() => set({ others: o })}>
                <b>{DOCKED_ORDER_TEXT[o].name}</b>
                <span className="small">{DOCKED_ORDER_TEXT[o].text}</span>
                {o === "huir" && prev.restCount > 0 && <span className="small muted">Salto: {num(prev.fleeCost)} de hélix</span>}
                {o === "luna" && <span className="small muted">{prev.moon ? `A ${prev.moon.name}` : "Sin luna con dique lunar"}</span>}
              </button>
            );
          })}
        </div>
        {g.others === "atracada" && prev.restCount > 0 && (
          <div className="danger-note">
            Si la flota defensora y las defensas caen, la flota atracada no podrá defenderse: está sin uso y vulnerable en los astilleros, y lo
            más probable es que también se pierda (entre el 40 y el 80 %).
          </div>
        )}
      </section>

      <section className="panel">
        <div className="lbl">Capas de la defensa</div>
        <div className="small muted">
          El atacante tiene que abrirse paso capa a capa. Las defensas fijas disparan desde la órbita o la superficie en cuanto tienen alcance; las
          de largo alcance empiezan durante la aproximación.
        </div>
        <ol className="layers">
          <li className="layer l-approach">
            <b>Aproximación</b>
            <span className="small">Disparan solo las armas de largo alcance (riel, torpedos, misiles M/L, piezas L) y luego las de alcance medio. Tienes {longRangeDefs} tipo{longRangeDefs === 1 ? "" : "s"} de defensa de largo alcance.</span>
          </li>
          <li className="layer l-fleet">
            <b>1 · Flota defensora</b>
            <span className="small">{g.mode === "ninguna" ? "Sin flota: el enemigo pasa directo a la órbita." : `${num(prev.count)} naves.`}</span>
          </li>
          {g.others === "reserva" && (
            <li className="layer l-reserve">
              <b>2 · Reserva</b>
              <span className="small">Las naves de combate restantes entran cuando cae la flota defensora.</span>
            </li>
          )}
          <li className="layer l-orbit">
            <b>{g.others === "reserva" ? "3" : "2"} · Órbita: minas, escudos y defensas orbitales</b>
            {Object.keys(orbital).length > 0 ? <ShipList ships={orbital} /> : <span className="small muted">Nada en órbita.</span>}
          </li>
          <li className="layer l-ground">
            <b>{g.others === "reserva" ? "4" : "3"} · Superficie: defensas terrestres</b>
            {Object.keys(ground).length > 0 ? <ShipList ships={ground} /> : <span className="small muted">Sin defensas de tierra.</span>}
          </li>
          <li className="layer l-final">
            <b>Final · Saqueo, bombardeo o destrucción de defensas</b>
            <span className="small">
              Si cae todo, el enemigo cumple su objetivo. {hasBunker ? <>A salvo en búnkeres: <Amts res={bunk} /></> : "Sin búnkeres: todo lo almacenado está expuesto."}
            </span>
          </li>
        </ol>
      </section>

      {wrecked.length > 0 && (
        <section className="panel">
          <div className="lbl">Defensas derribadas</div>
          <div className="small muted">No se pierden del todo: el Centro de defensa las levanta por una parte de su coste.</div>
          {wrecked.map(([id]) => {
            const q = wreckQuote(planet, id);
            return (
              <div key={id} className="repair">
                <span className="uname"><UnitIcon id={id} />{unitName(id)} × {q.count}</span>
                <CostLine cost={q.cost} have={planet.resources} />
                <button className="btn small pri" onClick={() => act((x, now) => enqueueDefenseRepair(x, planet.id, id, now, { wait: true }))}>Reparar</button>
              </div>
            );
          })}
        </section>
      )}

      {damagedB.length > 0 && (
        <section className="panel">
          <div className="lbl">Edificios dañados</div>
          {damagedB.map(([id, d]) => (
            <div key={id} className="repair">
              <span>{BUILDINGS[id].name} <span className="muted small">(rinde al {Math.round(100 - 100 * d)} %)</span></span>
              <CostLine cost={buildingRepairCost(planet, id)} have={planet.resources} />
              <button className="btn small pri" onClick={() => act((x, now) => repairBuilding(x, planet.id, id, now))}>Reparar</button>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
