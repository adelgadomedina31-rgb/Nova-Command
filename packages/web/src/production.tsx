/**
 * Producción: Astillero (naves militares, civiles e industriales), Centro de
 * defensa (por tipo de defensa), Fábrica de munición (depósito básico y
 * munición especial) y Dique lunar (atraque y reparaciones en lunas).
 */
import { useState } from "react";
import {
  AMMO_BY_LOT, AMMO_LOT, AMMO_RECIPES, AMMO_TYPES, BASIC_AMMO, FACILITY_NAMES, PRODUCTION, PRODUCTION_BY_ID, SHIP_CLASSES, VARIANTS,
  ammoChoices, ammoFamilies, ammoStored, basicAmmoAway, basicRefillPerHour, basicStockCapacity, canProduce, dockCanRepair, energyBalance, enqueueProduction,
  enqueueRepair, fleetLimits, magazineCapacity, maxAffordable, moonSizeOf, productionLock, productionRequirements, repairFacility,
  repairQuote, setAmmoAuto, setDefenseAmmo, shipSpeed, shortageOf, unitCost, unitTimeMs, MOON_SIZE_NAMES,
  type FacilityId, type GameState, type Planet, type ShipClass,
} from "@nova/engine";
import { CostLine, ReqList, ShortageNote, queueLabel, type Act } from "./common";
import { unitArt } from "./res";
import { duration, num } from "./format";
import { CrewBadge, unitName } from "./army";

const SECTION: Record<string, string> = { planetaria: "superficie", orbital: "órbita", espacial: "sistema" };

function stats(c: ShipClass, game?: GameState): string {
  const w = c.weapons.map((x) => `${x.damage}×${x.shots}${x.round1Only ? " (ronda 1)" : ""}`).join(" + ");
  const parts = [`Casco ${num(c.hull)}`, `escudo ${num(c.shield)}`];
  if (w) parts.push(`armas ${w}`);
  if (!c.immobile) parts.push(`velocidad ${num(game ? shipSpeed(c.id, game.research) : c.speed)}`);
  if (c.cargo) parts.push(`bodega ${num(c.cargo)}`);
  if (c.mining) parts.push(`extrae ${num(c.mining.rate)}/h · mena ${num(c.mining.hold)}`);
  if (c.sizePoints && c.combatant && !c.immobile && !c.mining) parts.push(`tamaño ${c.sizePoints}`);
  if (c.section) parts.push(SECTION[c.section]!);
  return parts.join(" · ");
}

/* ───────────── Astillero: militar, civil e industrial ───────────── */

type ShipCat = "militar" | "civil" | "industrial";
const SHIP_CATS: { id: ShipCat; label: string; text: string }[] = [
  { id: "militar", label: "Militar", text: "Cazas, fragatas, destructores, cruceros y naves de línea." },
  { id: "civil", label: "Civil", text: "Sondas, cargueros y colonizadoras: exploración, transporte y expansión." },
  { id: "industrial", label: "Industrial", text: "Minería, reciclaje, energía y terraformación." },
];
const CIVIL = new Set(["sonda", "carguero_ligero", "colonizadora", "carguero_pesado", "transporte_rapido", "transporte_blindado", "granelero"]);
const SHIPYARDS: FacilityId[] = ["hangar", "astillero_pequeno", "astillero_mediano", "astillero_orbital"];

export function shipCategory(id: string): ShipCat {
  const c = SHIP_CLASSES[id]!;
  if (CIVIL.has(id)) return "civil";
  if (c.combatant && !c.mining) return "militar";
  return "industrial";
}

export function ShipyardView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const [cat, setCat] = useState<ShipCat>("militar");
  const ratio = energyBalance(planet, game.research).ratio;
  const units = PRODUCTION.filter((d) => SHIPYARDS.includes(d.facility) && !SHIP_CLASSES[d.id]?.variantOf && shipCategory(d.id) === cat);
  const busy = (c: ShipCat) => SHIPYARDS.some((f) => planet.production[f].some((q) => shipCategory(q.unitId) === c));
  return (
    <>
      <section className="panel intro">
        <div className="lbl">Astillero · {planet.name}</div>
        <div className="small">
          {SHIPYARDS.map((f) => `${FACILITY_NAMES[f]} ${planet.buildings[f]}`).join(" · ")}. Fabrica una unidad tras otra y cada una se paga al empezarla:
          puedes encargar aunque falten recursos y seguirá en cuanto lleguen. Escuadrones de {fleetLimits(planet).squadron} cazas.
          {ratio < 1 && <span className="bad"> Falta energía: fabrica al {Math.round(ratio * 100)} %.</span>}
        </div>
      </section>
      <div className="subtabs">
        {SHIP_CATS.map((c) => (
          <button key={c.id} className={cat === c.id ? "on" : ""} onClick={() => setCat(c.id)}>
            {c.label}{busy(c.id) && <span className="dot" />}
          </button>
        ))}
      </div>
      <div className="muted small">{SHIP_CATS.find((c) => c.id === cat)!.text}</div>
      {SHIPYARDS.map((f) => {
        const list = units.filter((d) => d.facility === f);
        if (list.length === 0) return null;
        return (
          <section key={f}>
            <h2 className="branch">{FACILITY_NAMES[f]} <span className="lvl-chip">nivel {planet.buildings[f]}</span></h2>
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

export function UnitCard(props: { id: string; role: string; game: GameState; planet: Planet; act: Act; ratio: number }) {
  const { game, planet, act } = props;
  const [qty, setQty] = useState("1");
  const [pick, setPick] = useState(props.id);
  const id = pick;
  const variants = VARIANTS[props.id];
  const c = SHIP_CLASSES[id]!;
  const d = PRODUCTION_BY_ID[id]!;
  const lock = productionLock(planet, id, game.research);
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  const check = canProduce(game, planet.id, id, n, { wait: true });
  const short = shortageOf(game, planet, unitCost(id, n));
  const canNow = Math.min(n, maxAffordable(planet, id));
  const art = unitArt(id);
  const have = d.facility === "centro_defensa" ? planet.defenses[id] ?? 0 : (planet.ships[id] ?? 0) + planet.damaged.filter((x) => x.id === id).length;
  const time = unitTimeMs(id, Math.max(1, planet.buildings[d.facility]), game.speed, props.ratio);
  return (
    <div className={`card ${lock ? "locked" : ""} ${art ? "has-art unit-art" : ""}`}>
      {art && (
        <div className="card-art">
          <img src={art} alt="" loading="lazy" draggable={false} />
        </div>
      )}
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
        <ReqList reqs={productionRequirements(planet, id, game.research)} />
      ) : (
        <>
          <CostLine cost={unitCost(id, n)} have={planet.resources} />
          <div className="small muted">⏱ {duration(time)} cada una{n > 1 ? ` · ${duration(time * n)} en total` : ""}</div>
          <div className="qty">
            <input type="number" min={1} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Cantidad" />
            <button className="btn ghost small" onClick={() => setQty(String(Math.max(1, maxAffordable(planet, id))))}>Máx.</button>
            <button
              className={`btn ${check.ok ? (short ? "queue" : "pri") : ""}`}
              disabled={!check.ok}
              onClick={() => act((g, now) => enqueueProduction(g, planet.id, id, n, now, { wait: true }))}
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
  { id: "cinetico", label: "Cañones y antiaérea", text: "Cinéticas: usan la munición del planeta.", match: (c) => c.weapons[0]?.type === "cinetico" },
  { id: "termico", label: "Láser y plasma", text: "Térmicas: sin munición, fuertes contra escudos deflectores.", match: (c) => c.weapons[0]?.type === "termico" },
  { id: "explosivo", label: "Misiles y torpedos", text: "Explosivas: mucho daño contra blancos grandes.", match: (c) => c.weapons[0]?.type === "explosivo" },
  { id: "em", label: "Iónicas", text: "EM: derriban escudos.", match: (c) => c.weapons[0]?.type === "em" },
];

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
      <div className="subtabs">
        <button className={group === "todas" ? "on" : ""} onClick={() => setGroup("todas")}>Todas</button>
        {DEF_GROUPS.map((g) => (
          <button key={g.id} className={group === g.id ? "on" : ""} onClick={() => setGroup(g.id)}>{g.label}</button>
        ))}
      </div>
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

const cost = (id: string) => {
  const c = SHIP_CLASSES[id]!.cost;
  return c.ferrita + c.silicio + c.helio3;
};

/* ───────────── Munición ───────────── */

export function AmmoView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const lvl = planet.buildings.fabrica_municion;
  const ratio = energyBalance(planet, game.research).ratio;
  const cap = basicStockCapacity(planet);
  const stock = planet.ammoStock ?? 0;
  const rate = basicRefillPerHour(planet, game.speed);
  const away = basicAmmoAway(game, planet);
  const full = stock + away >= cap - 0.5;
  return (
    <>
      <section className="panel intro">
        <div className="lbl">Fábrica de munición · {planet.name} · nivel {lvl}</div>
        <div className="small">
          {lvl === 0
            ? `Sin fábrica. ${planet.kind === "planeta" ? "La armería del planeta guarda un poco de munición básica; " : ""}construye la Fábrica de munición en Industria para ampliar el depósito, reponerlo más rápido y fabricar munición especial.`
            : `Dos líneas: la munición básica se repone sola en el depósito; la especial se encarga por lotes en su propia cola.${planet.kind === "luna" ? ` En una luna ${MOON_SIZE_NAMES[moonSizeOf(planet)]} la fábrica es más pequeña (la mitad de depósito).` : ""}`}
        </div>
      </section>

      <section className="panel">
        <div className="card-head">
          <div className="lbl">Munición básica (todas las armas)</div>
          <div className="level">{num(stock)} / {num(cap)} cargas</div>
        </div>
        <div className="bar ammo">
          <span style={{ width: `${cap > 0 ? (100 * stock) / cap : 0}%` }} />
          {away > 0 && <i className="away" style={{ left: `${(100 * stock) / cap}%`, width: `${(100 * Math.min(away, cap - stock)) / cap}%` }} />}
        </div>
        {away > 0 && <div className="small muted">{num(away)} cargas van a bordo de flotas: su hueco queda reservado para cuando vuelvan.</div>}
        <div className="small">
          {cap === 0
            ? "Aquí no hay depósito: las flotas que salgan de aquí irán sin munición básica."
            : full
              ? away > 0 ? "Depósito lleno contando lo que está fuera: la fábrica espera sin gastar nada." : "Depósito lleno: la fábrica espera sin gastar nada."
              : planet.ammoAuto
                ? `Reponiendo ${num(rate)} cargas por hora${ratio < 1 ? "" : ""}; cada carga cuesta ${BASIC_AMMO.cost.ferrita} de ferrita y ${BASIC_AMMO.cost.silicio} de silicio.`
                : "Reposición en pausa."}
        </div>
        <div className="small muted">
          Las flotas cargan de aquí al salir (lo justo para dos batallas) y devuelven lo que no disparan. Cada ráfaga de cualquier arma
          (cañones, riel, láseres, plasma, iónicos, misiles y torpedos) gasta una carga; si una flota se queda sin munición, todas sus armas
          disparan a medio gas y hacen mucho menos daño. Lo que vuelve nunca pasa del máximo: el excedente se desmonta y devuelve su ferrita y su silicio. Fabricarla es
          lento; si te falta, cómprala en el Mercado (o vende la que te sobre).
        </div>
        {cap > 0 && (
          <label className="small row">
            <input type="checkbox" checked={planet.ammoAuto !== false} onChange={(e) => act((g) => setAmmoAuto(g, planet.id, e.target.checked))} />
            Reponer el depósito automáticamente
          </label>
        )}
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
  { id: "proyectil", name: "Cañones y antiaéreas (proyectiles)" },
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
  const lock = productionLock(planet, id, game.research);
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  const check = canProduce(game, planet.id, id, n, { wait: true });
  const short = shortageOf(game, planet, unitCost(id, n));
  const time = unitTimeMs(id, Math.max(1, planet.buildings.fabrica_municion), game.speed, props.ratio);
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
      <div className="card-head">
        <div className="card-title">{a.name}</div>
        <div className="level">{num(planet.ammo[r.type] ?? 0)} cargas</div>
      </div>
      <div className="muted small">{r.role}</div>
      <div className="small statline">{fx.join(" · ")}</div>
      {lock ? (
        <ReqList reqs={productionRequirements(planet, id, game.research)} />
      ) : (
        <>
          <CostLine cost={unitCost(id, n)} have={planet.resources} />
          <div className="small muted">⏱ {duration(time)} cada lote de {AMMO_LOT}</div>
          <div className="qty">
            <input type="number" min={1} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Lotes" />
            <button
              className={`btn ${check.ok ? (short ? "queue" : "pri") : ""}`}
              disabled={!check.ok}
              onClick={() => act((g, now) => enqueueProduction(g, planet.id, id, n, now, { wait: true }))}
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
            ? " Sin dique la luna no puede recibir flotas. Constrúyelo en Luna → Industria (pide Base lunar 1)."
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
