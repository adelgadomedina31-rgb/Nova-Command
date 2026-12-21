/**
 * Producción: Astillero (naves militares, civiles e industriales), Centro de
 * defensa (por tipo de defensa), Fábrica de munición (depósito básico y
 * munición especial) y Dique lunar (atraque y reparaciones en lunas).
 */
import { useState } from "react";
import {
  hangarOf, unitGoods, shipCargo, warshipAmmoHold, AMMO_BY_LOT, AMMO_LOT, AMMO_RECIPES, AMMO_TYPES, FACILITY_NAMES, PRODUCTION, PRODUCTION_BY_ID, SHIP_CLASSES, VARIANTS,
  BATTERY, ammoChoices, ammoFamilies, ammoStored, batteryCapacity, canProduce, depotCapacities, depotRefillPerHour, dischargeCells, cellChargeRate, cellChargerMax, setCellPct, productionRates, depotFree,
  CELL_DISCHARGE, SIZES, SUPPLY, SUPPLY_DEPOT, SUPPLY_IDS, FAMILIES, supplyOf, type SupplyId, type WeaponFamily, dockCanRepair, energyBalance, enqueueProduction,
  enqueueRepair, fleetLimits, magazineCapacity, maxAffordable, moonSizeOf, productionLock, productionRequirements, repairFacility,
  repairQuote, setAmmoAuto, setDefenseAmmo, shipSpeed, shortageOf, unitCost, unitTimeMs, MOON_SIZE_NAMES,
  hullClassOf, type HullClass, type FacilityId, type GameState, type Planet, type ShipClass,
  unitCostFactor, capitalYardLevels, biomeSpeed,
} from "@nova/engine";
import { CostLine, Fold, NumInput, PctSlider, QuickQty, ReqList, ShortageNote, queueLabel, type Act } from "./common";

import { Asterisk, Crosshair, Eye, Fuel, LayoutGrid, Pickaxe, Rocket, ShieldHalf, Swords, Truck, Waves, Zap, type LucideIcon } from "lucide-react";
import { Tabs } from "./tabs";
import { UnitArt } from "./cardart";
import { duration, num } from "./format";
import { CrewBadge, unitName } from "./army";
import { InfoTitle, WeaponSummary, useInfo } from "./info";
import { TreeBtn } from "./tree";

const SECTION: Record<string, string> = { planetaria: "superficie", orbital: "órbita", espacial: "sistema" };

function stats(c: ShipClass, game?: GameState): string {
  const w = c.weapons.map((x) => `${x.damage}×${x.shots}${x.round1Only ? " (ronda 1)" : ""}`).join(" + ");
  const parts = [`Casco ${num(c.hull)}`, `escudo ${num(c.shield)}`];
  if (w) parts.push(`armas ${w}`);
  if (!c.immobile) parts.push(`velocidad ${num(game ? shipSpeed(c.id, game.research) : c.speed)}`);
  if (shipCargo(c.id)) parts.push(`bodega ${num(shipCargo(c.id))}`);
  if (hangarOf(c.id)) parts.push(`hangar ${hangarOf(c.id)} cazas (viajan sin gastar hélix)`);
  if (warshipAmmoHold(c.id)) parts.push(`pañol ${num(warshipAmmoHold(c.id))} (munición recogida)`);
  if (c.mining) parts.push(`extrae ${num(c.mining.rate)}/h · mena ${num(c.mining.hold)}${c.mining.focus === "helio3" ? " · 70 % helio-3" : ""}`);
  const lg = c.logistics;
  if (lg?.ammo) parts.push(`munición para la flota ${num(lg.ammo.proyectil ?? 0)} proy. / ${num(lg.ammo.misil ?? 0)} mis. / ${num(lg.ammo.celda ?? 0)} celdas`);
  if (lg?.fuel) parts.push(`hélix para la flota ${num(lg.fuel)}`);
  if (c.repair?.hull) parts.push(`repara ${num(c.repair.hull)} de casco por ronda`);
  if (c.repair?.shield) parts.push(`proyecta ${num(c.repair.shield)} de escudo por ronda`);
  if (c.sizePoints && c.combatant && !c.immobile && !c.mining) parts.push(`tamaño ${c.sizePoints}`);
  if (c.section) parts.push(SECTION[c.section]!);
  return parts.join(" · ");
}

/** Lo esencial para la tarjeta (el resto, en la ficha). */
function cardStats(c: ShipClass, game: GameState): string {
  const parts = [`Casco ${num(c.hull)}`, `escudo ${num(c.shield)}`];
  if (!c.immobile) parts.push(`velocidad ${num(shipSpeed(c.id, game.research))}`);
  if (shipCargo(c.id)) parts.push(`bodega ${num(shipCargo(c.id))}`);
  if (c.holds?.combustible || c.logistics?.fuel) parts.push("lleva hélix");
  if (c.holds?.municion || c.logistics?.ammo) parts.push("lleva munición");
  if (c.mining) parts.push(`extrae ${num(c.mining.rate)}/h`);
  if (c.repair?.hull) parts.push(`repara ${num(c.repair.hull)}/ronda`);
  if (c.repair?.shield) parts.push(`escudo +${num(c.repair.shield)}/ronda`);
  if (c.energyOut) parts.push(`+${num(c.energyOut)} energía`);
  if (c.section) parts.push(SECTION[c.section]!);
  return parts.join(" · ");
}

/* ───────────── Astillero: militar, civil e industrial ───────────── */

export type ShipCat = "militar" | "transporte" | "mineria" | "logistica" | "otras";
export const SHIP_CATS: { id: ShipCat; label: string; text: string }[] = [
  { id: "militar", label: "Militar", text: "Cazas (S), fragatas y destructores (S y M), cruceros (M), naves de línea (L) y capitales (XL)." },
  { id: "transporte", label: "Transporte", text: "Cargueros S, M, L y XL para mena, materiales y baterías: más bodega, más lentos. Los L y XL tienen además pañol para munición. El hélix solo viaja en cisternas y naves de suministro." },
  { id: "mineria", label: "Minería", text: "Mineras S, M, L y XL. La draga de gas saca sobre todo helio-3; la de profundidad, raros." },
  { id: "logistica", label: "Logística", text: "Naves de munición (S, M y L), cisternas de hélix (S, M y L) y mixtas (L y XL): las únicas que llevan hélix; la munición de repuesto va mucho mejor aquí (1 carga = 1 hueco). Sin ellas, una flota solo lleva la munición de sus armas (una batalla) y llega a unos 60 sistemas. También aquí las naves que reparan casco y escudos en combate." },
  { id: "otras", label: "Otras", text: "Sondas, recicladores, colonizadoras, terraformadoras y satélites solares." },
];
const CAT_ICON: Record<ShipCat, LucideIcon> = { militar: Swords, transporte: Truck, mineria: Pickaxe, logistica: Fuel, otras: Eye };
const TRANSPORT = new Set(["carguero_ligero", "carguero_mediano", "carguero_pesado", "transporte_rapido", "transporte_blindado", "mercante_armado", "granelero", "carguero_colosal"]);
const SHIPYARDS: FacilityId[] = ["hangar", "astillero_pequeno", "astillero_mediano", "astillero_orbital"];
export const HULL_NAME: Record<HullClass, string> = { S: "Ligeras", M: "Medianas", L: "Grandes", XL: "Capitales" };
export const CLASS_ORDER: Record<HullClass, number> = { S: 0, M: 1, L: 2, XL: 3 };

export function shipCategory(id: string): ShipCat {
  const c = SHIP_CLASSES[id]!;
  if (TRANSPORT.has(id)) return "transporte";
  if (c.mining) return "mineria";
  if (c.logistics || c.repair) return "logistica";
  if (c.combatant && !c.civil) return "militar";
  return "otras";
}

/** Distintivo de clase de casco. */
export function HullChip({ id }: { id: string }) {
  const k = hullClassOf(SHIP_CLASSES[id]!);
  return <span className={`hull-chip h-${k.toLowerCase()}`} title={`Clase ${k}`}>{k}</span>;
}

export function ShipyardView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const [cat, setCat] = useState<ShipCat>("militar");
  const ratio = energyBalance(planet, game.research).ratio;
  const units = PRODUCTION.filter((d) => SHIPYARDS.includes(d.facility) && !SHIP_CLASSES[d.id]?.variantOf && shipCategory(d.id) === cat)
    .sort((a, b) => CLASS_ORDER[hullClassOf(SHIP_CLASSES[a.id]!)] - CLASS_ORDER[hullClassOf(SHIP_CLASSES[b.id]!)]);
  const busy = (c: ShipCat) => SHIPYARDS.some((f) => planet.production[f].some((q) => shipCategory(q.unitId) === c));
  return (
    <>
      <section className="panel intro">
        <div className="lbl">Astillero · {planet.name}</div>
        <div className="small">
          {SHIPYARDS.map((f) => `${FACILITY_NAMES[f]} ${planet.buildings[f]}`).join(" · ")}. Fabrica una unidad tras otra y cada una se paga al empezarla:
          puedes encargar aunque falten recursos y seguirá en cuanto lleguen.
          {ratio < 1 && <span className="bad"> Falta energía: fabrica al {Math.round(ratio * 100)} %.</span>}
        </div>
      </section>
      <Tabs
        label="Tipos de nave" value={cat} onChange={setCat}
        items={SHIP_CATS.map((c) => ({ id: c.id, label: c.label, icon: CAT_ICON[c.id], mark: busy(c.id) ? "busy" as const : undefined, markText: "Fabricando" }))}
      />
      <div className="muted small">{SHIP_CATS.find((c) => c.id === cat)!.text}</div>
      {SHIPYARDS.map((f) => {
        const list = units.filter((d) => d.facility === f);
        if (list.length === 0) return null;
        return (
          <section key={f}>
            <h2 className="branch">{FACILITY_NAMES[f]} <span className="lvl-chip">nivel {planet.buildings[f]}</span></h2>
            {(["S", "M", "L", "XL"] as HullClass[]).map((k) => {
              const sub = list.filter((d) => hullClassOf(SHIP_CLASSES[d.id]!) === k);
              if (sub.length === 0) return null;
              const owned = sub.reduce((a, d) => a + (planet.ships[d.id] ?? 0) + (VARIANTS[d.id] ?? []).reduce((b, v) => b + (planet.ships[v.id] ?? 0), 0), 0);
              const queued = planet.production[f].filter((q) => sub.some((d) => d.id === q.unitId || SHIP_CLASSES[q.unitId]?.variantOf === d.id)).length;
              return (
                <Fold key={k} className="sy-class" head={
                  <span className="sy-class-head">
                    <span className={`hull-chip h-${k.toLowerCase()}`}>{k}</span> {HULL_NAME[k]}
                    <span className="muted small">· {sub.length} {sub.length === 1 ? "modelo" : "modelos"}{owned ? ` · tienes ${num(owned)}` : ""}</span>
                    {queued > 0 && <span className="sy-busy small">en cola</span>}
                  </span>
                }>
                  <div className="cards">
                    {sub.map((d) => (
                      <UnitCard key={d.id} id={d.id} role={d.role} game={game} planet={planet} act={act} ratio={ratio} />
                    ))}
                  </div>
                </Fold>
              );
            })}
          </section>
        );
      })}
    </>
  );
}

/** Fase 8B: nombre de la pestaña del tipo base (fragatas y destructores: el de combate). */
const BASE_TAB: Record<string, string> = { fragata_escolta: "Escolta", destructor: "Escolta" };

/** Fase 10: tope de los botones rápidos: lo que alcanza a pagar ahora (al menos 1; con cola espera recursos), sin pasar del máximo por planeta. */
function unitQtyMax(planet: Planet, id: string, k: number, left?: number): number {
  const afford = Math.floor(maxAffordable(planet, id) / Math.max(1, k));
  const top = Math.max(1, afford);
  return left !== undefined ? Math.max(1, Math.min(top, left)) : top;
}

export function UnitCard(props: { id: string; role: string; game: GameState; planet: Planet; act: Act; ratio: number }) {
  const { game, planet, act } = props;
  const [qty, setQty] = useState("1");
  const [pick, setPick] = useState(props.id);
  const id = pick;
  const variants = VARIANTS[props.id];
  const c = SHIP_CLASSES[id]!;
  const d = PRODUCTION_BY_ID[id]!;
  const lock = productionLock(planet, id, game.research, game);
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  // Fase 5: una nave capital hecha en una colonia cuesta ×4.
  const k = unitCostFactor(game, planet, id);
  const check = canProduce(game, planet.id, id, n, { wait: true });
  const short = shortageOf(game, planet, unitCost(id, n * k));
  const canNow = Math.min(n, Math.floor(maxAffordable(planet, id) / k));
  const have = d.facility === "centro_defensa" ? planet.defenses[id] ?? 0 : (planet.ships[id] ?? 0) + planet.damaged.filter((x) => x.id === id).length;
  const time = unitTimeMs(id, Math.max(1, planet.buildings[d.facility]) + capitalYardLevels(game, planet, id), game.speed, props.ratio);
  const info = useInfo();
  return (
    <div className={`card ${lock ? "locked" : ""} has-art unit-art`}>
      <TreeBtn kind="unidad" id={id} />
      <UnitArt id={id} onClick={() => info({ kind: "unidad", id })} />
      <div className="card-head">
        <InfoTitle subject={{ kind: "unidad", id }}>{!c.immobile && <HullChip id={id} />}{c.name}</InfoTitle>
        <div className="level">Tienes {num(have)}</div>
      </div>
      {variants && (
        <div className="variants" role="tablist" aria-label="Variantes">
          <button className={pick === props.id ? "on" : ""} onClick={() => setPick(props.id)}>{BASE_TAB[props.id] ?? "Base"}</button>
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
      <div className="small statline">{cardStats(c, game)}</div>
      <WeaponSummary id={id} />
      {lock ? (
        <ReqList reqs={productionRequirements(planet, id, game.research, game)} />
      ) : (
        <>
          {k > 1 && <div className="small warn">Nave capital fuera de la capital: cuesta ×{k}.</div>}
          <CostLine cost={unitCost(id, n * k)} have={planet.resources} goods={unitGoods(id)} n={n * k} haveGoods={planet.goods} />
          <div className="small muted">⏱ {duration(time)} cada una{n > 1 ? ` · ${duration(time * n)} en total` : ""}</div>
          <div className="qty">
            <NumInput min={1} value={qty} onChange={(s) => setQty(s)} aria-label="Cantidad" />
            <QuickQty value={qty} onChange={setQty} min={1} max={unitQtyMax(planet, id, k, d.maxPerPlanet ? d.maxPerPlanet - have : undefined)} label={c.name} />
            <button
              className={`btn ${check.ok ? (short ? "queue" : "pri") : ""}`}
              disabled={!check.ok}
              onClick={() => act((g, now) => { const r = enqueueProduction(g, planet.id, id, n, now, { wait: true }); if (r.ok) setQty("1"); return r; })}
            >
              {queueLabel(short != null, "Fabricar")}
            </button>
          </div>
          {check.ok && short && <ShortageNote s={short} />}
          {check.ok && short && canNow > 0 && <div className="small muted">Empieza ya con {num(canNow)} y sigue cuando lleguen los recursos.</div>}
        </>
      )}
      {!lock && !check.ok && <div className="small why">{check.reason}</div>}
    </div>
  );
}

/* ───────────── Centro de defensa, por tipo ───────────── */

const DEF_GROUPS: { id: string; label: string; text: string; match: (c: ShipClass) => boolean }[] = [
  { id: "escudo", label: "Escudos planetarios", text: "Blancos enormes que absorben disparos. Uno de cada por planeta.", match: (c) => c.weapons.length === 0 },
  { id: "minas", label: "Minas", text: "Solo dañan a la llegada del enemigo (ronda 1).", match: (c) => c.weapons.some((w) => w.round1Only) },
  { id: "cinetico", label: "Cañones y rotativos", text: "Cinéticas: usan la munición del planeta.", match: (c) => c.weapons[0]?.type === "cinetico" },
  { id: "termico", label: "Láser y plasma", text: "Térmicas: sin munición, fuertes contra escudos deflectores.", match: (c) => c.weapons[0]?.type === "termico" },
  { id: "explosivo", label: "Misiles y torpedos", text: "Explosivas: mucho daño contra blancos grandes.", match: (c) => c.weapons[0]?.type === "explosivo" },
  { id: "em", label: "Iónicas", text: "EM: derriban escudos.", match: (c) => c.weapons[0]?.type === "em" },
];

const DEF_ICON: Record<string, LucideIcon> = { todas: LayoutGrid, escudo: ShieldHalf, minas: Asterisk, cinetico: Crosshair, termico: Zap, explosivo: Rocket, em: Waves };

export function defenseGroup(id: string): string {
  const c = SHIP_CLASSES[id]!;
  return DEF_GROUPS.find((g) => g.match(c))?.id ?? "cinetico";
}

export function DefenseView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const [group, setGroup] = useState<string>("todas");
  const lvl = planet.buildings.centro_defensa;
  const ratio = energyBalance(planet, game.research).ratio;
  const defs = PRODUCTION.filter((d) => d.facility === "centro_defensa").sort((a, b) => a.level - b.level || cost(a.id) - cost(b.id));
  const total = Object.values(planet.defenses).reduce((a, n) => a + n, 0);
  return (
    <>
      <section className="panel intro">
        <div className="lbl">Centro de defensa · {planet.name} · nivel {lvl}</div>
        {lvl === 0 ? (
          <div className="small">Todavía no hay Centro de defensa aquí. Constrúyelo en {planet.kind === "luna" ? "Luna" : "Planeta"} → Defensa.</div>
        ) : (
          <div className="small">
            {num(total)} defensas instaladas. Combaten cuando llegan piratas y el 70 % de las destruidas se reconstruye sola. Su nivel decide cuáles puedes levantar.
            {ratio < 1 && <span className="bad"> Falta energía: rinden al {Math.round(ratio * 100)} %.</span>}
          </div>
        )}
        {(planet.buildings.fabrica_municion > 0 || Object.keys(planet.ammo).length > 0) && (
          <label className="small row">
            Munición especial de las defensas
            <select className="sel" value={planet.defenseAmmo} onChange={(e) => act((g) => setDefenseAmmo(g, planet.id, e.target.value))}>
              {ammoChoices().map((a) => (
                <option key={a.type} value={a.type}>
                  {a.name}{a.type !== "estandar" ? ` (${num(planet.ammo[a.type] ?? 0)} cargas)` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>
      <Tabs
        label="Tipos de defensa" value={group} onChange={setGroup}
        items={[{ id: "todas", label: "Todas" }, ...DEF_GROUPS.map((g) => ({ id: g.id, label: g.label }))].map((g) => ({
          ...g, icon: DEF_ICON[g.id],
          note: num(defs.filter((d) => g.id === "todas" || defenseGroup(d.id) === g.id).reduce((a, d) => a + (planet.defenses[d.id] ?? 0), 0)),
        }))}
      />
      {DEF_GROUPS.filter((g) => group === "todas" || group === g.id).map((g) => {
        const list = defs.filter((d) => defenseGroup(d.id) === g.id);
        if (list.length === 0) return null;
        const have = list.reduce((a, d) => a + (planet.defenses[d.id] ?? 0), 0);
        return (
          <section key={g.id}>
            <h2 className="branch">{g.label} <span className="lvl-chip">{num(have)} instaladas</span></h2>
            <div className="muted small group-text">{g.text}</div>
            <div className="cards">
              {list.map((d) => (
                <UnitCard key={d.id} id={d.id} role={d.role} game={game} planet={planet} act={act} ratio={ratio} />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

const RES_LABEL: Record<string, string> = { ferrita: "ferrita", silicio: "silicio", helio3: "helio-3" };
/** Familias de armas que tira cada línea del depósito. */
const SUPPLY_FAMILIES = Object.fromEntries(
  SUPPLY_IDS.map((l) => [l, (Object.keys(FAMILIES) as WeaponFamily[]).filter((f) => supplyOf(f) === l).map((f) => FAMILIES[f].name.toLowerCase()).join(", ")]),
) as Record<SupplyId, string>;

const fmtBat = (n: number) => n.toLocaleString("es", { maximumFractionDigits: 2 });

const cost = (id: string) => {
  const c = SHIP_CLASSES[id]!.cost;
  return c.ferrita + c.silicio + c.helio3;
};

/** Bienes del asentamiento contando la munición básica del depósito (sin la reserva defensiva de la Bóveda). */
export const withDepot = (p: Planet) => ({ ...p.goods, municion: depotFree(p, "proyectil"), misiles: depotFree(p, "misil"), celda_energia: depotFree(p, "celda") });

/* ───────────── Munición ───────────── */

export function AmmoView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const lvl = planet.buildings.fabrica_municion;
  const ratio = energyBalance(planet, game.research).ratio;
  const caps = depotCapacities(planet);
  const depot = planet.depot ?? { proyectil: 0, misil: 0, celda: 0 };
  const battery = planet.goods?.bateria ?? 0;
  const batCap = batteryCapacity(planet);
  // Con el estado completo, como la vista Energía: cuenta lo que gasta de verdad el cargador.
  const balance = productionRates(planet, { speed: game.speed, research: game.research, state: game }).energy;
  const cellRate = cellChargeRate(planet, balance, game.speed);
  const charger = planet.buildings.cargador_celdas ?? 0;
  const [cells, setCells] = useState("");
  return (
    <>
      <section className="panel intro">
        <div className="lbl">Arsenal · {planet.name} · nivel {lvl}</div>
        <div className="small">
          {lvl === 0
            ? `Sin fábrica. ${planet.kind === "planeta" ? "La armería del planeta guarda un poco de cada munición; " : ""}construye el Arsenal en Planeta → Munición y celdas para ampliar el depósito, reponerlo más rápido y fabricar munición especial.`
            : `El depósito tiene tres líneas que se reponen solas; la munición especial se encarga por lotes en su propia cola.${planet.kind === "luna" ? ` En una luna ${MOON_SIZE_NAMES[moonSizeOf(planet)]} la fábrica es más pequeña (la mitad de depósito).` : ""}`}
        </div>
      </section>

      <section className="panel">
        <div className="lbl">Depósito de munición</div>
        {SUPPLY_IDS.map((l) => {
          const cap = caps[l];
          const have = depot[l];
          const d = SUPPLY_DEPOT[l];
          const rate = depotRefillPerHour(planet, l, game.speed);
          const full = have >= cap - 0.5;
          const costTxt = (Object.entries(d.cost) as [string, number][]).filter(([, n]) => n > 0).map(([r, n]) => `${n} de ${RES_LABEL[r]}`).join(" y ");
          return (
            <div key={l} className="supply-row">
              <div className="card-head">
                <div><b>{SUPPLY[l].name}</b> <span className="muted small">· {SUPPLY_FAMILIES[l]}</span></div>
                <div className="level">{num(have)} / {num(cap)}</div>
              </div>
              <div className={`bar ammo ${l}`}><span style={{ width: `${cap > 0 ? (100 * have) / cap : 0}%` }} /></div>
              <div className="small muted">
                {cap === 0
                  ? "Aquí no hay depósito."
                  : full
                    ? "Lleno: la fábrica espera sin gastar nada."
                    : planet.ammoAuto === false
                      ? "Reposición en pausa."
                      : l === "celda"
                        ? `El Cargador de celdas carga ${num(cellRate)} por hora con la energía que sobra · cada una cuesta ${costTxt} y ${d.energy} de energía. No gasta baterías.`
                        : `Repone ${num(rate)} por hora · cada una cuesta ${costTxt}.`}
                {l === "celda" && cap > 0 && !full && planet.ammoAuto !== false && cellRate <= 1e-9 && <span className="warn"> Ahora no se cargan: {(planet.buildings.cargador_celdas ?? 0) === 0 && planet.kind !== "planeta" ? "construye el Cargador de celdas" : "no sobra energía en la red"}.</span>}
              </div>
            </div>
          );
        })}
        <div className="small muted mt">
          Las naves no se reabastecen solas: en Flotas, «Repostar munición» sube a bordo lo que quieras de aquí. Las armas S disparan más
          ráfagas y gastan {SIZES.S.charges} por ráfaga; las M, {SIZES.M.charges}; las L, {SIZES.L.charges}. Sin munición, las armas
          disparan a medio gas. Lo que no cabe se desmonta y devuelve sus recursos. Fabricar es lento: si te falta, compra en el Mercado
          (o vende lo que te sobre).
        </div>
        {(caps.proyectil > 0 || caps.misil > 0 || caps.celda > 0) && (
          <label className="small row">
            <input type="checkbox" checked={planet.ammoAuto !== false} onChange={(e) => act((g) => setAmmoAuto(g, planet.id, e.target.checked))} />
            Reponer el depósito automáticamente
          </label>
        )}
        <div className="battery-box mt">
          <div className="card-head">
            <div><b>Baterías</b> <span className="muted small">· {BATTERY.energy} de energía cada una</span></div>
            <div className="level">{num(battery)} / {num(batCap)}</div>
          </div>
          <div className="bar battery"><span style={{ width: `${batCap > 0 ? (100 * battery) / batCap : 0}%` }} /></div>
          <div className="row small mt">
            <NumInput min={0} placeholder="Celdas" value={cells} onChange={(s) => setCells(s)} style={{ width: 90 }} />
            <button className="btn small" disabled={depot.celda < 1 || battery >= batCap}
              onClick={() => act((g) => dischargeCells(g, planet.id, Math.floor(Number(cells) || depot.celda)))}>
              Descargar celdas en las baterías
            </button>
          </div>
          <div className="small muted">Cada celda devuelve {SUPPLY_DEPOT.celda.energy * CELL_DISCHARGE} de energía ({fmtBat((SUPPLY_DEPOT.celda.energy * CELL_DISCHARGE) / BATTERY.energy)} baterías; se pierde una cuarta parte).</div>
        </div>
      </section>

      <section className="panel">
        <div className="lbl">Celdas de energía · Cargador nivel {charger}</div>
        <div className="etiles">
          <div className={`etile ${cellRate > 0 ? "good" : ""}`}><div className="small muted">Cargando</div><div className="etile-v">{num(cellRate)}/h</div><div className="small muted">hasta {num(cellChargerMax(planet, game.speed))} celdas/h</div></div>
          <div className="etile"><div className="small muted">Energía que usa</div><div className="etile-v">{num(balance.cells ?? 0)}</div><div className="small muted">solo de la que sobra</div></div>
          <div className="etile"><div className="small muted">Celdas guardadas</div><div className="etile-v">{num(depot.celda)}</div><div className="small muted">de {num(caps.celda)}</div></div>
        </div>
        <PctSlider label="Ritmo del Cargador de celdas" value={planet.cellPct ?? 100} onCommit={(v) => act((g, now) => setCellPct(g, planet.id, v, now))} />
        <div className="small muted">
          {charger === 0
            ? `Sin Cargador${planet.kind === "planeta" ? ", la armería del planeta carga unas pocas por hora" : " no se cargan celdas"}. Constrúyelo en ${planet.kind === "luna" ? "Luna" : "Planeta"} → Munición y celdas (pide Arsenal 1).`
            : "Son la munición de láseres, plasma y armas iónicas. Cada una gasta 2 de energía y 3 de silicio; con el depósito lleno no gasta nada."}
        </div>
      </section>

      <h2 className="branch">
        Munición especial <span className="lvl-chip">polvorín {num(ammoStored(planet))} / {num(magazineCapacity(planet))}</span>
      </h2>
      <div className="muted small group-text">
        Por lotes de {AMMO_LOT} cargas. Cada tipo sirve a una familia de armas; se elige al enviar una flota o para las defensas del planeta.
      </div>
      {AMMO_GROUPS.map((g) => {
        const list = AMMO_RECIPES.filter((r) => ammoGroup(r.type) === g.id);
        if (list.length === 0) return null;
        return (
          <div key={g.id}>
            <h3 className="sub-branch">{g.name}</h3>
            <div className="cards">
              {list.map((r) => (
                <AmmoCard key={r.lotId} id={r.lotId} game={game} planet={planet} act={act} ratio={ratio} />
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Grupos de la munición especial, por las armas que la usan. */
const AMMO_GROUPS: { id: string; name: string }[] = [
  { id: "proyectil", name: "Cañones, rotativos y riel (proyectiles)" },
  { id: "riel", name: "Cañones de riel" },
  { id: "laser", name: "Láseres (células de enfoque)" },
  { id: "plasma", name: "Plasma (cargas)" },
  { id: "ionico", name: "Cañones iónicos (células)" },
  { id: "misil", name: "Misiles y bombas (cabezas)" },
  { id: "torpedo", name: "Torpedos" },
];
const ammoGroup = (type: string) => {
  const f = ammoFamilies(AMMO_TYPES[type]!);
  return f.includes("proyectil") ? "proyectil" : f[0]!;
};

function AmmoCard(props: { id: string; game: GameState; planet: Planet; act: Act; ratio: number }) {
  const { id, game, planet, act } = props;
  const [qty, setQty] = useState("1");
  const r = AMMO_BY_LOT[id]!;
  const a = AMMO_TYPES[r.type]!;
  const lock = productionLock(planet, id, game.research, game);
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  const check = canProduce(game, planet.id, id, n, { wait: true });
  const short = shortageOf(game, planet, unitCost(id, n));
  const time = unitTimeMs(id, Math.max(1, planet.buildings.fabrica_municion), game.speed, props.ratio) / biomeSpeed(planet, "fabrica_municion");
  const fx = [
    a.damage !== 1 && `daño ×${a.damage}`,
    a.penetration > 0 && `penetración ${Math.round(a.penetration * 100)} %`,
    a.accuracy !== 0 && `puntería ${a.accuracy > 0 ? "+" : ""}${Math.round(a.accuracy * 100)} %`,
    a.vsHull && `×${a.vsHull} contra casco`,
    a.vsShield && `×${a.vsShield} contra escudos`,
    a.damageType && "daño explosivo",
  ].filter(Boolean);
  return (
    <div className={`card ${lock ? "locked" : ""}`}>
      <TreeBtn kind="unidad" id={id} />
      <div className="card-head">
        <div className="card-title">{a.name}</div>
        <div className="level">{num(planet.ammo[r.type] ?? 0)} cargas</div>
      </div>
      <div className="muted small">{r.role}</div>
      <div className="small statline">{fx.join(" · ")}</div>
      {lock ? (
        <ReqList reqs={productionRequirements(planet, id, game.research, game)} />
      ) : (
        <>
          <CostLine cost={unitCost(id, n)} have={planet.resources} goods={unitGoods(id)} n={n} haveGoods={withDepot(planet)} />
          <div className="small muted">⏱ {duration(time)} cada lote de {AMMO_LOT} · transforma {AMMO_LOT} cargas básicas del depósito</div>
          <div className="qty">
            <NumInput min={1} value={qty} onChange={(s) => setQty(s)} aria-label="Lotes" />
            <QuickQty value={qty} onChange={setQty} min={1} max={Math.max(1, maxAffordable(planet, id))} label={a.name} />
            <button
              className={`btn ${check.ok ? (short ? "queue" : "pri") : ""}`}
              disabled={!check.ok}
              onClick={() => act((g, now) => { const r = enqueueProduction(g, planet.id, id, n, now, { wait: true }); if (r.ok) setQty("1"); return r; })}
            >
              {queueLabel(short != null, "Fabricar")}
            </button>
          </div>
          {check.ok && short && <ShortageNote s={short} />}
        </>
      )}
      {!lock && !check.ok && <div className="small why">{check.reason}</div>}
    </div>
  );
}

/* ───────────── Dique lunar ───────────── */

export function DockView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const lvl = planet.buildings.dique_lunar ?? 0;
  const size = moonSizeOf(planet);
  const damagedBy: Record<string, number> = {};
  for (const d of planet.damaged) damagedBy[d.id] = (damagedBy[d.id] ?? 0) + 1;
  const docked = Object.entries(planet.ships).filter(([, n]) => n > 0);
  return (
    <>
      <section className="panel intro">
        <div className="lbl">Dique lunar · {planet.name} · nivel {lvl}</div>
        <div className="small">
          Luna {MOON_SIZE_NAMES[size]}: el dique llega hasta el nivel {size === "pequena" ? 3 : size === "mediana" ? 6 : 10}.
          {lvl === 0
            ? " Sin dique la luna no puede recibir flotas. Constrúyelo en Luna → Astilleros (pide Base lunar 1)."
            : " Tus flotas pueden estacionarse aquí, volver aquí de sus misiones y salir con el helio-3 y la munición de la luna. No fabrica naves."}
        </div>
        <ul className="dock-steps small">
          <li className={lvl >= 1 ? "ok" : ""}>Nivel 1: atraque, reabastecimiento de helio-3 y munición.</li>
          <li className={lvl >= 2 ? "ok" : ""}>Nivel 2: reparación de cazas, fragatas y naves de apoyo.</li>
          <li className={lvl >= 4 && size !== "pequena" ? "ok" : ""}>
            Nivel 4 (lunas medianas y grandes): reparación de destructores y cruceros.{size === "pequena" && " Esta luna es pequeña."}
          </li>
        </ul>
      </section>
      <section className="panel">
        <div className="lbl">Naves atracadas</div>
        {docked.length === 0 ? (
          <div className="muted small">Ninguna. Manda una flota aquí desde Flotas → Mover flota.</div>
        ) : (
          <ul className="shiplist">
            {docked.map(([id, n]) => (
              <li key={id}><span>{unitName(id)}</span><span className="mono">{num(n)}</span></li>
            ))}
          </ul>
        )}
      </section>
      {Object.keys(damagedBy).length > 0 && (
        <section className="panel">
          <div className="lbl">Dañadas</div>
          {Object.entries(damagedBy).map(([id, n]) => {
            const q = repairQuote(planet, id);
            const can = dockCanRepair(planet, id);
            return (
              <div key={id} className="repair">
                <span>{unitName(id)} × {n}</span>
                <CostLine cost={q.cost} have={planet.resources} />
                <button className="btn small" disabled={!can} title={can ? "" : "El dique no puede repararla todavía"} onClick={() => act((g, now) => enqueueRepair(g, planet.id, id, now, { wait: true }))}>
                  {can ? "Reparar" : "No se puede aquí"}
                </button>
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}

export { repairFacility };
