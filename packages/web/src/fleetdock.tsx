/**
 * Flota atracada: resumen de la fuerza del asentamiento y las naves
 * agrupadas por tipo (militar, transporte, minería, logística, otras) y,
 * dentro de cada tipo, por clase de casco S, M, L y XL. Cada nave es una
 * tarjeta con su arte, su tripulación y lo que aporta.
 */
import { Fold } from "./common";
import { SHIP_CLASSES, fleetLimits, fleetPositions, holdsOf, hullClassOf, unitProfile, ITEM_VOLUME, type GameState, type HullClass, type Planet } from "@nova/engine";
import { CrewBadge } from "./army";
import { InfoTitle } from "./info";
import { num, compact } from "./format";
import { unitArt, unitIcon, UnitIcon } from "./res";
import { CLASS_ORDER, HullChip, SHIP_CATS, shipCategory, type ShipCat } from "./production";

const CAT_ICON: Record<ShipCat, string> = { militar: "⚔", transporte: "📦", mineria: "⛏", logistica: "⛽", otras: "🛰" };
const CLASS_NAME: Record<HullClass, string> = { S: "Ligeras", M: "Medianas", L: "Grandes", XL: "Capitales" };

/** Lo que aporta una nave, en una línea corta según su tipo. */
function contribution(id: string): string {
  const c = SHIP_CLASSES[id]!;
  const parts: string[] = [];
  const p = unitProfile(id);
  if (p.perRound > 0) parts.push(`${num(p.perRound)} daño/ronda`);
  if (c.combatant && !c.mining) parts.push(`casco ${num(c.hull)}`);
  if (c.mining) parts.push(`extrae ${num(c.mining.rate)}/h`);
  if (c.logistics?.ammo) parts.push(`munición ${compact((c.logistics.ammo.proyectil ?? 0) + (c.logistics.ammo.misil ?? 0) + (c.logistics.ammo.celda ?? 0))}`);
  if (c.logistics?.fuel) parts.push(`hélix ${compact(c.logistics.fuel)}`);
  if (c.repair?.hull) parts.push(`repara ${num(c.repair.hull)}/ronda`);
  if (c.repair?.shield) parts.push(`escudo +${num(c.repair.shield)}/ronda`);
  if ((c.cargo ?? 0) > 0 && !c.logistics && !c.combatant) parts.push(`bodega ${compact(c.cargo!)}`);
  if (c.energyOut) parts.push(`+${num(c.energyOut)} energía`);
  if (parts.length === 0) parts.push(`casco ${num(c.hull)}`);
  return parts.join(" · ");
}

function Tile({ k, v, sub, pct }: { k: string; v: string; sub?: string; pct?: number }) {
  return (
    <div className="dk-tile">
      <div className="small muted">{k}</div>
      <div className="dk-tile-v">{v}</div>
      {pct != null && <div className={`bar thin ${pct > 1 ? "over" : ""}`}><span style={{ width: `${Math.min(100, pct * 100)}%` }} /></div>}
      {sub && <div className="small muted">{sub}</div>}
    </div>
  );
}

export function DockedFleet({ game, planet, damagedBy }: { game: GameState; planet: Planet; damagedBy: Record<string, number> }) {
  const ships = Object.entries(planet.ships).filter(([, n]) => n > 0);
  if (ships.length === 0 && Object.keys(damagedBy).length === 0) {
    return <div className="muted small">{planet.kind === "planeta" ? "No hay naves. Fabrícalas en el Astillero." : "No hay naves aquí."}</div>;
  }
  const all: Record<string, number> = Object.fromEntries(ships);
  for (const [id, n] of Object.entries(damagedBy)) all[id] = (all[id] ?? 0) + n;
  const lim = fleetLimits(planet, game.research);
  const pos = fleetPositions(planet, all);
  let fire = 0;
  let hull = 0;
  let total = 0;
  for (const [id, n] of Object.entries(all)) {
    const c = SHIP_CLASSES[id];
    if (!c) continue;
    total += n;
    hull += c.hull * n;
    if (c.combatant) fire += unitProfile(id).perRound * n;
  }
  const holds = holdsOf(all);

  const byCat = SHIP_CATS.map((cat) => {
    const ids = Object.keys(all).filter((id) => SHIP_CLASSES[id] && shipCategory(SHIP_CLASSES[id]!.variantOf ?? id) === cat.id);
    const classes = (["S", "M", "L", "XL"] as HullClass[])
      .map((k) => ({ k, ids: ids.filter((id) => hullClassOf(SHIP_CLASSES[id]!) === k).sort((a, b) => SHIP_CLASSES[a]!.name.localeCompare(SHIP_CLASSES[b]!.name)) }))
      .filter((g) => g.ids.length > 0)
      .sort((a, b) => CLASS_ORDER[a.k] - CLASS_ORDER[b.k]);
    const count = ids.reduce((a, id) => a + all[id]!, 0);
    return { ...cat, classes, count };
  }).filter((c) => c.count > 0);

  return (
    <div className="dock">
      <div className="dk-tiles">
        <Tile k="Naves" v={num(total)} sub={`${byCat.length} ${byCat.length === 1 ? "tipo" : "tipos"}`} />
        <Tile k="Puestos militares por flota" v={num(lim.military)} sub={`las atracadas ocupan ${num(pos.roles.militar)} · escuadrones de ${lim.squadron} cazas`} />
        <Tile k="Puestos de apoyo por flota" v={`${num(lim.logistics)} · ${num(lim.transport)}`} sub={`logísticos y de transporte en flotas de combate (atracadas: ${num(pos.roles.logistico)} · ${num(pos.roles.transporte)})`} />
        <Tile k="Potencia de fuego" v={compact(fire)} sub="daño por ronda" />
        <Tile k="Casco total" v={compact(hull)} />
        {holds.general + holds.combustible + holds.municion > 0 && (
          <Tile k="Bodegas" v={compact(holds.general)} sub={`hélix ${compact(holds.combustible / ITEM_VOLUME.helix)} · munición ${compact(holds.municion)}`} />
        )}
      </div>

      {byCat.map((cat) => (
        <div key={cat.id} className="dk-cat">
          <div className="dk-cat-head">
            <span className="dk-cat-ico" aria-hidden>{CAT_ICON[cat.id]}</span>
            <b>{cat.label}</b>
            <span className="muted small">{num(cat.count)} {cat.count === 1 ? "nave" : "naves"}</span>
          </div>
          {cat.classes.map((g) => (
            <Fold key={g.k} className="dk-class" head={<span className="dk-class-head small"><span className={`hull-chip h-${g.k.toLowerCase()}`}>{g.k}</span> {CLASS_NAME[g.k]} <span className="muted">· {num(g.ids.reduce((a, id) => a + (all[id] ?? 0), 0))} naves</span></span>}>
              <div className="dk-grid">
                {g.ids.map((id) => {
                  const c = SHIP_CLASSES[id]!;
                  const art = unitArt(id);
                  const dmg = damagedBy[id] ?? 0;
                  return (
                    <div key={id} className="dk-card">
                      <div className="dk-thumb" style={art ? { backgroundImage: `url(${art})` } : undefined}>
                        {!art && (unitIcon(id) ? <UnitIcon id={id} size={34} /> : <span className="dk-glyph" aria-hidden>{CAT_ICON[cat.id]}</span>)}
                        {!art && <HullChip id={id} />}
                      </div>
                      <div className="dk-body">
                        <div className="dk-top">
                          <InfoTitle subject={{ kind: "unidad", id }}>{c.variant ? SHIP_CLASSES[c.variantOf!]!.name : c.name}</InfoTitle>
                          <span className="dk-count mono">×{num(all[id]!)}</span>
                        </div>
                        <div className="dk-tags">
                          {c.variant && <span className="dk-variant">{c.variant.name}</span>}
                          <CrewBadge planet={planet} id={id} />
                          {dmg > 0 && <span className="dk-dmg">{dmg} dañada{dmg === 1 ? "" : "s"}</span>}
                        </div>
                        <div className="small muted">{contribution(id)}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Fold>
          ))}
        </div>
      ))}
    </div>
  );
}
