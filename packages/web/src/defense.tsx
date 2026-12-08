import { useState } from "react";
import {
  BUILDINGS, DOCKED_ORDER_TEXT, GROUND_LAYER, NEST_TYPES, OBJECTIVES, ORBITAL_LAYER, SHIP_CLASSES, SUPPLY, SUPPLY_IDS,
  bunkerCapacity, buildingRepairCost, defenseLayer, enqueueDefenseRepair, guardOf, guardPreview, incomingRaids, isWarship,
  repairBuilding, scanAdvice, setGuard, wreckQuote,
  type BuildingId, type Doctrine, type DockedOrder, type GameState, type Planet, type ScanAdvice,
  raidSourceName,
} from "@nova/engine";
import { CostLine, type Act } from "./common";
import { duration, num } from "./format";
import { Amts, UnitIcon } from "./res";
import { unitName } from "./army";
import { DOCTRINE_TEXT, ShipList } from "./military";
import { FormationPicker, slotsOf } from "./formations";

const MODE_TEXT = {
  todas: { name: "Toda la flota", text: "Todas las naves de combate atracadas forman la flota defensora." },
  seleccion: { name: "Selección", text: "Solo las naves que elijas. El resto sigue la orden de abajo." },
  ninguna: { name: "Solo defensas", text: "Ninguna nave sale a defender: pelean las defensas fijas." },
} as const;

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
  const warships = Object.entries(planet.ships).filter(([id, n]) => n > 0 && isWarship(id));
  const damagedWar = planet.damaged.filter((d) => isWarship(d.id)).length;
  const [sel, setSel] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(g.ships).map(([k, v]) => [k, String(v)])));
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
      {raids.map((r) => {
        const nest = game.nests.find((n) => n.id === r.nestId);
        const adv = scanAdvice(r.ships);
        return (
          <section key={r.id} className="panel alert-panel">
            <div className="card-head">
              <div className="lbl">⚠ Incursión en {duration(r.arriveAt - game.now)}</div>
              <span className="pill derrota">{OBJECTIVES[r.objective ?? "saqueo"].name}</span>
            </div>
            <div className="small">
              {raidSourceName(game, r)}{nest?.type ? ` · ${NEST_TYPES[nest.type].name}` : ""}. Tus sensores la han escaneado:
            </div>
            <ShipList ships={r.ships} />
            <ScanPanel advice={adv} title="Qué traen y qué te conviene" />
          </section>
        );
      })}

      <section className="panel">
        <div className="lbl">Flota defensora de {planet.name}</div>
        <div className="seg">
          {(Object.keys(MODE_TEXT) as (keyof typeof MODE_TEXT)[]).map((m) => (
            <button key={m} className={g.mode === m ? "on" : ""} onClick={() => set({ mode: m })}>{MODE_TEXT[m].name}</button>
          ))}
        </div>
        <div className="small muted">{MODE_TEXT[g.mode].text}</div>
        {g.mode === "seleccion" && (
          warships.length === 0 ? <div className="small muted">No hay naves de combate atracadas.</div> : (
            <div className="picker">
              {warships.map(([id, n]) => (
                <label key={id} className="pick">
                  <span className="uname"><UnitIcon id={id} />{unitName(id)} <span className="muted small">(de {n})</span></span>
                  <input
                    type="number" min={0} max={n} inputMode="numeric" value={sel[id] ?? "0"}
                    onChange={(e) => setSel({ ...sel, [id]: e.target.value })}
                    onBlur={() => set({ ships: Object.fromEntries(Object.entries({ ...sel }).map(([k, v]) => [k, Math.max(0, Math.floor(Number(v) || 0))])) })}
                  />
                </label>
              ))}
            </div>
          )
        )}
        {g.mode !== "ninguna" && (
          <>
            <div className="orders">
              <label className="field">
                <span>Munición al sonar la alarma · {g.ammoPct} %</span>
                <input type="range" min={0} max={100} step={5} value={g.ammoPct} onChange={(e) => set({ ammoPct: Number(e.target.value) })} />
              </label>
              <label className="field">
                <span>Hélix en los tanques · {g.fuelPct} %</span>
                <input type="range" min={0} max={100} step={5} value={g.fuelPct} onChange={(e) => set({ fuelPct: Number(e.target.value) })} />
              </label>
              <label className="field">
                <span>Doctrina</span>
                <select className="sel" value={g.doctrine} onChange={(e) => set({ doctrine: e.target.value as Doctrine })}>
                  {(Object.keys(DOCTRINE_TEXT) as Doctrine[]).map((d) => <option key={d} value={d}>{DOCTRINE_TEXT[d].name}</option>)}
                </select>
              </label>
            </div>
            <div className="lbl mt">Formación</div>
            <FormationPicker game={game} value={g.formation ?? "pantalla"} onChange={(id) => set({ formation: id })} act={act} slots={slotsOf(Object.keys(prev.ships))} />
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
