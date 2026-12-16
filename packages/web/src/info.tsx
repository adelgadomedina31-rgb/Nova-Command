/**
 * Fichas detalladas: al pulsar el título de una tarjeta (nave, defensa,
 * edificio o investigación) se abre una ventana con su imagen, su historia,
 * sus estadísticas completas, su armamento y contra qué es buena o débil.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import {
  BUILDINGS, FACILITY_NAMES, FAMILIES, HOLD_NAMES, ITEM_VOLUME, PRODUCTION_BY_ID, RANGE_NAMES, SHIELD_TYPES, SHIP_CLASSES, SIZES, SUPPLY, TARGET_NAMES, TECHS,
  FUEL_RATE, FUEL_TANK_KM, buildCost, hangarOf, unitGoods, researchGoods, buildTimeMs, buildingRequirements, hullClassOf, productionRequirements, researchCost, researchTimeMs, shipHolds, shipSpeed,
  techRequirements, unitCost, unitProfile, unitTimeMs,
  type BuildingId, type DamageType, type GameState, type Planet, type TargetCol, type TechId,
} from "@nova/engine";
import { CostLine, GoToCtx, ReqList, useGoTo, type GoToKind } from "./common";
import { duration, num } from "./format";
import { buildingArt, unitArt, unitIcon } from "./res";
import { loreOf } from "./lore";

export type InfoSubject = { kind: "unidad"; id: string } | { kind: "edificio"; id: BuildingId } | { kind: "tecnologia"; id: TechId };

const InfoCtx = createContext<(s: InfoSubject) => void>(() => {});

/** Abre la ficha de algo (desde cualquier tarjeta). */
export const useInfo = () => useContext(InfoCtx);

type LevelFn = (id: BuildingId, level: number) => string;

export function InfoProvider(props: { game: GameState; planet: Planet; buildingEffect: LevelFn; buildingLevel: LevelFn; children: ReactNode }) {
  const [subject, setSubject] = useState<InfoSubject | null>(null);
  const parentGo = useGoTo();
  // Desde la ficha, un requisito cierra la ficha y lleva a su tarjeta.
  const go = parentGo ? (k: GoToKind, id: string) => { setSubject(null); parentGo(k, id); } : null;
  return (
    <InfoCtx.Provider value={setSubject}>
      {props.children}
      {subject && <GoToCtx.Provider value={go}><InfoModal subject={subject} game={props.game} planet={props.planet} buildingEffect={props.buildingEffect} buildingLevel={props.buildingLevel} onClose={() => setSubject(null)} /></GoToCtx.Provider>}
    </InfoCtx.Provider>
  );
}

/** Título de tarjeta que abre la ficha. */
export function InfoTitle({ subject, children }: { subject: InfoSubject; children: ReactNode }) {
  const open = useInfo();
  return (
    <button className="card-title info-title" onClick={() => open(subject)} title="Ver ficha completa">
      {children}
      <span className="info-i" aria-hidden>i</span>
    </button>
  );
}

const DMG_NAMES: Record<DamageType, string> = { cinetico: "Cinético", termico: "Térmico", em: "Electromagnético", explosivo: "Explosivo" };
const SHIELD_NAMES: Record<string, string> = { deflector: "deflector", reactivo: "reactivo", disipador: "disipador", ionico: "iónico" };
const COLS: TargetCol[] = ["caza", "S", "M", "L", "XL"];

function InfoModal(props: { subject: InfoSubject; game: GameState; planet: Planet; buildingEffect: LevelFn; buildingLevel: LevelFn; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.onClose]);
  const s = props.subject;
  return (
    <div className="modal-scrim" onClick={props.onClose}>
      <div className="modal info-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button className="btn ghost small info-close" onClick={props.onClose} aria-label="Cerrar">✕</button>
        {s.kind === "unidad" && <UnitInfo id={s.id} game={props.game} planet={props.planet} />}
        {s.kind === "edificio" && <BuildingInfo id={s.id} game={props.game} planet={props.planet} output={props.buildingLevel} />}
        {s.kind === "tecnologia" && <TechInfo id={s.id} game={props.game} planet={props.planet} />}
      </div>
    </div>
  );
}

function Hero({ art, glyph, title, chips }: { art?: string; glyph: string; title: string; chips: ReactNode }) {
  return (
    <div className={`info-hero ${art ? "has-art" : ""}`}>
      {art ? <img src={art} alt="" draggable={false} /> : <div className="info-glyph" aria-hidden>{glyph}</div>}
      <div className="info-hero-txt">
        <h2>{title}</h2>
        <div className="info-chips">{chips}</div>
      </div>
    </div>
  );
}

const initials = (name: string) => {
  const w = name.replace(/\(.*?\)/g, "").trim().split(/\s+/).filter((x) => x.length > 2);
  return w.length === 0 ? name.slice(0, 2) : w.length === 1 ? w[0]!.slice(0, 2) : (w[0]![0]! + w[1]![0]!).toUpperCase();
};

/** Requisitos: la lista solo si falta algo. */
function Reqs({ reqs }: { reqs: { label: string; ok: boolean; have?: number; need?: number }[] }) {
  if (reqs.length === 0 || reqs.every((r) => r.ok)) return <div className="small good">✓ Requisitos cumplidos{reqs.length > 0 ? `: ${reqs.map((r) => r.label).join(", ")}` : ""}.</div>;
  return <ReqList reqs={reqs} />;
}

function Stat({ k, v, sub }: { k: string; v: ReactNode; sub?: string }) {
  return (
    <div className="istat">
      <span className="istat-k">{k}</span>
      <b className="istat-v mono">{v}</b>
      {sub && <span className="istat-s">{sub}</span>}
    </div>
  );
}

function UnitInfo({ id, game, planet }: { id: string; game: GameState; planet: Planet }) {
  const c = SHIP_CLASSES[id]!;
  const d = PRODUCTION_BY_ID[id];
  const base = c.variantOf;
  const prof = unitProfile(id);
  const hc = hullClassOf(c);
  const holds = shipHolds(id);
  const lore = loreOf(id, base);
  const res = SHIELD_TYPES[c.shieldType];
  const facLvl = d ? Math.max(1, planet.buildings[d.facility]) : 1;
  const maxVs = Math.max(...COLS.map((x) => prof.vs[x]));
  return (
    <>
      <Hero
        art={unitArt(id) ?? unitIcon(id)} glyph={initials(c.name)} title={c.name}
        chips={
          <>
            {!c.immobile && <span className={`hull-chip h-${hc.toLowerCase()}`}>{hc}</span>}
            {c.immobile ? <span className="chip">Defensa{c.section ? ` · ${c.section === "orbital" ? "órbita" : c.section === "espacial" ? "sistema" : "superficie"}` : ""}</span> : <span className="chip">{c.combatant && !c.civil ? "Nave de combate" : "Nave de apoyo"}</span>}
            {c.variant && <span className="chip good-chip">Variante {c.variant.name}</span>}
            {d && <span className="chip">{FACILITY_NAMES[d.facility]} {d.level}</span>}
          </>
        }
      />
      {d?.role && <p className="info-role">{d.role}</p>}
      {lore && <p className="info-lore">{lore}</p>}
      {c.variant && <p className="small muted">Variante de {SHIP_CLASSES[base!]?.name}: {c.variant.changes}</p>}

      <h3 className="info-h">Estadísticas</h3>
      <div className="istats">
        <Stat k="Casco" v={num(c.hull)} />
        <Stat k="Escudo" v={num(c.shield)} sub={c.shield > 0 ? SHIELD_NAMES[c.shieldType] : undefined} />
        <Stat k="Blindaje" v={`${num(prof.armor)} mm`} sub="lo que no lo perfora apenas daña el casco" />
        {!c.immobile && <Stat k="Velocidad" v={num(shipSpeed(id, game.research))} />}
        {!c.immobile && <Stat k="Esquiva" v={`${Math.round(prof.evasion * 100)} %`} sub="contra armas que no siguen" />}
        {c.accuracy ? <Stat k="Precisión" v={`+${Math.round(c.accuracy * 100)} %`} /> : null}
        {!c.immobile && c.combatant && <Stat k="Tamaño" v={c.sizePoints} sub="puntos de frente" />}
        <Stat k="Firma" v={c.signature} sub="tamaño ante explosiones" />
        {!c.immobile && <Stat k="Consumo" v={num((c.fuel ?? 0) * FUEL_RATE)} sub="hélix por 1.000 km" />}
        {hangarOf(id) > 0 && <Stat k="Hangar" v={hangarOf(id)} sub="cazas a bordo: viajan sin gastar hélix" />}
        {!c.immobile && <Stat k="Tanques" v={num((c.fuel ?? 0) * FUEL_TANK_KM)} sub="hélix propio" />}
        {holds.general > 0 && <Stat k={HOLD_NAMES.general} v={num(holds.general)} sub="mena y materiales" />}
        {holds.combustible > 0 && <Stat k={HOLD_NAMES.combustible} v={num(holds.combustible / ITEM_VOLUME.helix)} sub="hélix" />}
        {holds.municion > 0 && <Stat k={HOLD_NAMES.municion} v={num(holds.municion)} sub="volumen de munición" />}
        {c.energyUse ? <Stat k="Energía" v={`−${num(c.energyUse)}`} /> : null}
        {c.energyOut ? <Stat k="Energía" v={`+${num(c.energyOut)}`} /> : null}
        {c.repair?.hull ? <Stat k="Repara casco" v={num(c.repair.hull)} sub="por ronda" /> : null}
        {c.repair?.shield ? <Stat k="Proyecta escudo" v={num(c.repair.shield)} sub="por ronda" /> : null}
        {c.mining ? <Stat k="Extracción" v={`${num(c.mining.rate)}/h`} sub={`mena ${num(c.mining.hold)}`} /> : null}
        {c.logistics?.fuel ? <Stat k="Hélix para la flota" v={num(c.logistics.fuel)} sub="en sus tanques" /> : null}
        {c.logistics?.ammo ? <Stat k="Munición para la flota" v={`${num(c.logistics.ammo.proyectil ?? 0)} / ${num(c.logistics.ammo.misil ?? 0)} / ${num(c.logistics.ammo.celda ?? 0)}`} sub="proyectiles / misiles / celdas" /> : null}
      </div>
      {c.shield > 0 && (
        <div className="resists">
          {(Object.keys(res) as DamageType[]).map((t) => (
            <div key={t} className="resist">
              <span className="small">{DMG_NAMES[t]}</span>
              <div className="bar thin"><span style={{ width: `${res[t] * 100}%` }} /></div>
              <span className="small mono">{Math.round(res[t] * 100)} %</span>
            </div>
          ))}
          <div className="small muted">Resistencias del escudo {SHIELD_NAMES[c.shieldType]}.</div>
        </div>
      )}

      {prof.weapons.length > 0 && (
        <>
          <h3 className="info-h">Armamento · {num(prof.perRound)} de daño por ronda</h3>
          <div className="wtable-wrap">
            <table className="wtable">
              <thead>
                <tr><th>Arma</th><th>Tam.</th><th>Alcance</th><th>Daño</th><th title="Penetración de blindaje">Perfora</th><th>Ráfaga</th><th>Seguimiento</th><th>Munición</th><th>Por ronda</th></tr>
              </thead>
              <tbody>
                {prof.weapons.map((w) => (
                  <tr key={w.name + w.damage}>
                    <td>
                      <b>{w.count}× {w.name}</b>
                      <div className="small muted">{FAMILIES[w.family].name} · {DMG_NAMES[w.type].toLowerCase()}{w.round1Only ? " · solo al llegar" : ""}{w.onlyTags?.includes("defensa") ? " · solo contra defensas" : ""}</div>
                      {(w.antiFighter || w.pointDefense) && (
                        <div className="wroles">
                          {w.antiFighter && <span className="wrole aa">antiaérea</span>}
                          {w.pointDefense && <span className="wrole pd">defensa de punto</span>}
                        </div>
                      )}
                    </td>
                    <td><span className={`wsize s-${w.size.toLowerCase()}`}>{w.size}</span><div className="small muted">{SIZES[w.size].name}</div></td>
                    <td className="small">{RANGE_NAMES[w.range]}</td>
                    <td className="mono">{num(w.damage)}</td>
                    <td className="mono" title="Blindaje que atraviesa (mm equivalentes)">{num(w.pen)} mm</td>
                    <td className="mono">{w.burst}</td>
                    <td className="mono" title="Cuánto anula la esquiva de un blanco ágil">{Math.round(w.tracking * 100)} %</td>
                    <td className="small">
                      {w.supply ? (
                        <>
                          {SUPPLY[w.supply].name} · {SIZES[w.size].charges} {SIZES[w.size].charges === 1 ? "carga" : "cargas"}/ráfaga
                          <div className="muted">
                            {w.burst >= SIZES[w.size].charges ? `1 carga = ${Math.round(w.burst / SIZES[w.size].charges)} disparos` : `${+(SIZES[w.size].charges / w.burst).toFixed(1)} cargas por disparo`}
                            {(w.size !== "S" || w.family === "torpedo" || w.family === "bomba") && " · no dispara en vano"}
                          </div>
                        </>
                      ) : "—"}
                    </td>
                    <td className="mono">{num(w.perRound)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="small muted wlegend">
            <span><span className="wsize s-s">S</span> {SIZES.S.role}</span>
            <span><span className="wsize s-m">M</span> {SIZES.M.role}</span>
            <span><span className="wsize s-l">L</span> {SIZES.L.role}</span>
          </div>
          <h3 className="info-h">Eficacia por blanco</h3>
          <div className="vsbars">
            {COLS.map((col) => (
              <div key={col} className="vsbar">
                <span className="small">{TARGET_NAMES[col]}</span>
                <div className="bar"><span style={{ width: `${maxVs > 0 ? (100 * prof.vs[col]) / maxVs : 0}%` }} /></div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="info-sw">
        <div className="info-good">
          <h3 className="info-h">Buena contra</h3>
          {prof.goodVs.length > 0 ? <ul>{prof.goodVs.map((x) => <li key={x}>{x}</li>)}</ul> : <div className="small muted">No está hecha para combatir.</div>}
        </div>
        <div className="info-bad">
          <h3 className="info-h">Su debilidad</h3>
          <ul>{prof.weakVs.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      </div>

      {d && (
        <>
          <h3 className="info-h">Fabricación y requisitos</h3>
          <CostLine cost={unitCost(id, 1)} have={planet.resources} goods={unitGoods(id)} haveGoods={{ ...planet.goods, municion: planet.depot?.proyectil ?? 0, misiles: planet.depot?.misil ?? 0, celda_energia: planet.depot?.celda ?? 0 }} />
          <div className="small muted">⏱ {duration(unitTimeMs(id, facLvl, game.speed, 1))} cada una en {FACILITY_NAMES[d.facility]} {facLvl}</div>
          <Reqs reqs={productionRequirements(planet, id, game.research, game)} />
        </>
      )}
    </>
  );
}

function BuildingInfo({ id, game, planet, output }: { id: BuildingId; game: GameState; planet: Planet; output: LevelFn }) {
  const d = BUILDINGS[id];
  const lvl = planet.buildings[id] ?? 0;
  const lore = loreOf(id);
  const levels = [lvl + 1, lvl + 2, lvl + 3, lvl + 4, lvl + 5];
  return (
    <>
      <Hero art={buildingArt(id, planet.kind)} glyph={initials(d.name)} title={d.name} chips={<><span className="chip">Nivel {lvl}</span><span className="chip">{KIND_NAMES[d.kind]}</span></>} />
      <p className="info-role">{d.description}</p>
      {lore && <p className="info-lore">{lore}</p>}
      <h3 className="info-h">Rendimiento por nivel</h3>
      <div className="wtable-wrap">
        <table className="wtable lvl-table">
          <thead><tr><th>Nivel</th><th>Rinde</th><th>Coste y obra</th></tr></thead>
          <tbody>
            <tr className="lvl-now">
              <td className="mono">{lvl}<span className="lvl-tag">actual</span></td>
              <td className="small">{output(id, lvl)}</td>
              <td className="small muted">—</td>
            </tr>
            {levels.map((n) => (
              <tr key={n}>
                <td className="mono">{n}</td>
                <td className="small">{output(id, n)}</td>
                <td>
                  <CostLine cost={buildCost(id, n)} have={planet.resources} />
                  <div className="small mono muted">⏱ {duration(buildTimeMs(id, n, planet.buildings.fabrica_robots, game.speed, game.research.automatizacion))}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="info-h">Requisitos</h3>
      <Reqs reqs={buildingRequirements(planet, id, game.research, game)} />
    </>
  );
}

const KIND_NAMES: Record<string, string> = { mina: "Extracción", energia: "Energía", almacen: "Almacenaje", industria: "Industria", ciencia: "Ciencia", defensa: "Defensa" };

function TechInfo({ id, game, planet }: { id: TechId; game: GameState; planet: Planet }) {
  const d = TECHS[id];
  const lvl = game.research[id];
  const lore = loreOf(id);
  return (
    <>
      <Hero glyph={initials(d.name)} title={d.name} chips={<span className="chip">Nivel {lvl}</span>} />
      <p className="info-role">{d.effect}</p>
      {lore && <p className="info-lore">{lore}</p>}
      <h3 className="info-h">Próximos niveles</h3>
      <div className="wtable-wrap">
        <table className="wtable">
          <thead><tr><th>Nivel</th><th>Coste</th><th>Tiempo</th></tr></thead>
          <tbody>
            {[lvl + 1, lvl + 2, lvl + 3, lvl + 4].map((n) => (
              <tr key={n}>
                <td className="mono">{n}</td>
                <td><CostLine cost={researchCost(id, n)} have={planet.resources} goods={researchGoods(id, n)} haveGoods={planet.goods} /></td>
                <td className="small mono">{duration(researchTimeMs(id, n, planet.buildings.laboratorio, game.speed, 1))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="info-h">Requisitos</h3>
      <Reqs reqs={techRequirements(game, planet.id, id)} />
    </>
  );
}

/** Resumen del armamento para la tarjeta: piezas por tamaño y contra qué es buena. */
export function WeaponSummary({ id }: { id: string }) {
  const p = unitProfile(id);
  if (p.weapons.length === 0 && p.goodVs.length === 0) return null;
  return (
    <div className="wsum">
      {p.weapons.length > 0 && (
        <div className="wsum-arms">
          {p.weapons.map((w) => (
            <span key={w.name + w.damage} className="warm" title={`${FAMILIES[w.family].name} · ${RANGE_NAMES[w.range]} · ${num(w.perRound)} de daño por ronda${w.antiFighter ? " · antiaérea" : ""}${w.pointDefense ? " · defensa de punto" : ""}`}>
              <span className={`wsize s-${w.size.toLowerCase()}`}>{w.size}</span>{w.count}× {w.name}
            </span>
          ))}
        </div>
      )}
      {p.goodVs.length > 0 && <div className="small wsum-good"><b>Buena contra:</b> {p.goodVs.join(", ")}</div>}
    </div>
  );
}
