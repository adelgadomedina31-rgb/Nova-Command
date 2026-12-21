/**
 * Munición en el envío de flotas: la básica que llevan a bordo (proyectiles,
 * misiles y celdas) y la especial del polvorín, mezclada por tipo de arma.
 *
 * Arte: si existe `img/municion/<tipo>.webp` (p. ej. `perforante.webp`,
 * `infrarrojo.webp`) o `img/municion/basica_<línea>.webp` (`basica_proyectil`,
 * `basica_misil`, `basica_celda`), se usa esa imagen; si no, un icono vectorial
 * con el color de su familia de armas.
 */
import { useMemo } from "react";
import {
  AMMO_BY_TYPE, AMMO_RECIPES, AMMO_TYPES, FAMILIES, SUPPLY, SUPPLY_IDS, ammoFamilies, ammoSlot, dockedSpecialCapacity, fleetAmmoCapacity, magazineCapacity, magazineFree, specialForDeparture, usesAmmoType,
  type Planet, type SupplyId, type Supplies, type WeaponFamily,
} from "@nova/engine";
import { num } from "./format";
import { NumInput } from "./common";
import { bestMix, type EnemyProfile } from "./assistant";

const ART: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob("./img/municion/*.webp", { eager: true, import: "default" }) as Record<string, string>).map(([path, url]) => [
    path.split("/").pop()!.replace(/\.webp$/, ""), url,
  ]),
);

/** Color de cada familia de armas (y de cada línea de munición básica). */
export const FAMILY_COLOR: Partial<Record<WeaponFamily, string>> = {
  proyectil: "#f3c14b", rotativo: "#f3c14b", riel: "#9fc0dc", laser: "#ff5f7e", plasma: "#c77dff",
  ionico: "#6fd8ff", misil: "#ff8a6a", torpedo: "#ffb35c", bomba: "#ff8a6a",
};
const LINE_COLOR: Record<SupplyId, string> = { proyectil: "#f3c14b", misil: "#ff8a6a", celda: "#6fd8ff" };

const SHAPES: Partial<Record<WeaponFamily | SupplyId, React.JSX.Element>> = {
  proyectil: <path d="M6 20V10c0-3 1.2-5 2-6 .8 1 2 3 2 6v10z M14 20V10c0-3 1.2-5 2-6 .8 1 2 3 2 6v10z M4.5 20h15 M6 13h4M14 13h4" />,
  riel: <path d="M3 12h13l4-3v6l-4-3 M6 9v6 M9 9v6 M3 9.5h3M3 14.5h3" />,
  laser: <path d="M7 5h10v16H7z M10 2.5h4V5 M9.5 9h5 M12 12v6 M10 15h4" />,
  plasma: <><circle cx="12" cy="12" r="5" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" /></>,
  ionico: <path d="M7 5h10v16H7z M10 2.5h4V5 M13 8l-3 5h4l-3 5" />,
  misil: <path d="M12 2.5c2 2 3 4.5 3 7.5v8h-6v-8c0-3 1-5.5 3-7.5z M9 14l-3 3v3h3 M15 14l3 3v3h-3 M10.5 21.5h3" />,
  torpedo: <path d="M2.5 12c2-2.5 5-3.5 9-3.5h6l4 3.5-4 3.5h-6c-4 0-7-1-9-3.5z M17.5 8.5v7 M7 10.5v3" />,
  celda: <path d="M7 5h10v16H7z M10 2.5h4V5 M13 8l-3 5h4l-3 5" />,
};

function Glyph({ shape, color, size, label }: { shape: React.JSX.Element | undefined; color: string; size: number; label: string }) {
  return (
    <svg className="am-glyph" viewBox="0 0 24 24" width={size} height={size} role="img" aria-label={label} style={{ color }}>
      <title>{label}</title>
      <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">{shape ?? SHAPES.proyectil}</g>
    </svg>
  );
}

/** Icono de un tipo de munición especial (su imagen si la hay). */
export function AmmoIcon({ type, size = 28 }: { type: string; size?: number }) {
  const a = AMMO_TYPES[type];
  const name = a?.name ?? type;
  if (ART[type]) return <img className="am-img" src={ART[type]} alt={name} width={size} height={size} />;
  const fam = a ? ammoFamilies(a)[0]! : "proyectil";
  const shape = SHAPES[fam === "rotativo" ? "proyectil" : fam === "bomba" ? "misil" : fam];
  return <Glyph shape={shape} color={FAMILY_COLOR[fam] ?? "#f3c14b"} size={size} label={name} />;
}

/** Icono de una línea de munición básica. */
export function SupplyIcon({ line, size = 28 }: { line: SupplyId; size?: number }) {
  const key = `basica_${line}`;
  if (ART[key]) return <img className="am-img" src={ART[key]} alt={SUPPLY[line].name} width={size} height={size} />;
  return <Glyph shape={SHAPES[line]} color={LINE_COLOR[line]} size={size} label={SUPPLY[line].name} />;
}

/** Munición básica a bordo, por línea, con su icono y lo lleno que va. */
export function BasicAmmoCards({ have, cap }: { have: Supplies; cap: Supplies }) {
  const lines = SUPPLY_IDS.filter((l) => cap[l] > 0);
  return (
    <div className="am-basic">
      {lines.map((l) => {
        const f = cap[l] > 0 ? Math.min(1, have[l] / cap[l]) : 0;
        const pct = Math.round(f * 100);
        const st = f >= 0.999 ? "full" : f < 0.5 ? "low" : "mid";
        return (
          <div key={l} className={`am-bcard ${st}`} style={{ ["--c" as string]: LINE_COLOR[l] }}>
            <div className="am-ring" style={{ ["--p" as string]: `${pct}%` }}>
              <span className="am-ring-in"><SupplyIcon line={l} size={26} /></span>
            </div>
            <div className="am-bcard-txt">
              <b>{SUPPLY[l].name}</b>
              <span className="mono">{num(have[l])} <span className="muted">/ {num(cap[l])}</span></span>
              <span className={`am-state ${st}`}>{st === "full" ? "Llena" : st === "low" ? `Baja · ${pct} %` : `${pct} %`}</span>
            </div>
          </div>
        );
      })}
      <div className="am-note small muted">
        Una carga no es una bala: en un arma S (antiaérea) es una cinta entera de disparos pequeños; un cañón L gasta varias cargas por cada proyectil.
        Las armas M, L y los torpedos no disparan a blancos que casi no pueden tocar (como cazas lejanos), para no gastar munición cara.
      </div>
    </div>
  );
}

/**
 * Munición especial elegida: cargas por tipo, escritas por el jugador. Un tipo
 * sin tocar lleva lo que ya tienen a bordo las naves que salen.
 */
export type AmmoPicks = Record<string, string>;

export interface Slot {
  id: string;
  name: string;
  color: string;
  types: string[];
}

/** Huecos de munición especial (uno por tipo de arma) que usa la flota elegida. */
export function useAmmoSlots(ships: Record<string, number>): Slot[] {
  const key = Object.entries(ships).filter(([, n]) => n > 0).map(([id]) => id).sort().join(",");
  return useMemo(() => slotsOfKey(key), [key]);
}

/** Lo mismo sin hook (para las demás flotas de un envío). */
export const ammoSlotsOf = (ships: Record<string, number>): Slot[] => slotsOfKey(Object.entries(ships).filter(([, n]) => n > 0).map(([id]) => id).sort().join(","));

function slotsOfKey(key: string): Slot[] {
  {
    const ids = key ? key.split(",") : [];
    const bySlot = new Map<string, string[]>();
    for (const type of Object.keys(AMMO_BY_TYPE)) {
      if (!ids.some((id) => usesAmmoType(id, type))) continue;
      const s = ammoSlot(type);
      bySlot.set(s, [...(bySlot.get(s) ?? []), type]);
    }
    return [...bySlot.entries()].map(([id, types]) => {
      return {
        id, types,
        name: FAMILIES[id as WeaponFamily]?.name ?? id,
        color: FAMILY_COLOR[id as WeaponFamily] ?? "#f3c14b",
      };
    });
  }
}

/** Cuántas cargas de un tipo puede llevar la flota: las que caben, de lo que hay a bordo y en el polvorín. */
function available(planet: Planet, ships: Record<string, number>, type: string) {
  const aboard = specialForDeparture(planet, ships, [], type);
  const stock = Math.floor(planet.ammo[type] ?? 0);
  const room = fleetAmmoCapacity(ships, [], type);
  return { aboard, stock, room, max: Math.min(room, aboard + stock) };
}

/** Cargas de cada tipo de un hueco: lo escrito, o lo que ya va a bordo; nunca más de lo que hay ni de lo que cabe entre todas. */
function slotLoads(picks: AmmoPicks, s: Slot, planet: Planet, ships: Record<string, number>): { loads: Record<string, number>; room: number; used: number } {
  const room = Math.max(0, ...s.types.map((t) => fleetAmmoCapacity(ships, [], t)));
  const loads: Record<string, number> = {};
  let used = 0;
  for (const t of s.types) {
    const av = available(planet, ships, t);
    const raw = picks[t];
    const want = raw === undefined ? av.aboard : Math.max(0, Math.floor(Number(raw) || 0));
    const n = Math.max(0, Math.min(want, av.max, room - used));
    if (n > 0) loads[t] = n;
    used += n;
  }
  return { loads, room, used };
}

/** Pasa la munición elegida a las órdenes de la flota (cargas por tipo). */
export function picksToLoads(picks: AmmoPicks, slots: Slot[], planet: Planet, ships: Record<string, number>): Record<string, number | undefined> {
  const out: Record<string, number | undefined> = {};
  for (const s of slots) Object.assign(out, slotLoads(picks, s, planet, ships).loads);
  return out;
}

const RECIPE = Object.fromEntries(AMMO_RECIPES.map((r) => [r.type, r]));

/**
 * Munición especial mezclada: por cada tipo de arma, varias municiones a la
 * vez con su cantidad (p. ej. 15 perforantes y 15 explosivas). En combate,
 * cada arma dispara en cada ráfaga la que más daño hace a su blanco.
 */
export function SpecialAmmoPanel({
  planet, ships, slots, picks, setPicks,
}: {
  planet: Planet;
  ships: Record<string, number>;
  slots: Slot[];
  picks: AmmoPicks;
  setPicks: (p: AmmoPicks) => void;
}) {
  if (slots.length === 0) return null;
  return (
    <div className="am-special">
      {slots.map((s) => {
        const cur = slotLoads(picks, s, planet, ships);
        const free = Math.max(0, cur.room - cur.used);
        const setN = (t: string, n: number) => setPicks({ ...picks, [t]: String(Math.max(0, Math.floor(n))) });
        const loaded = s.types.filter((t) => (cur.loads[t] ?? 0) > 0);
        return (
          <div key={s.id} className="am-slot" style={{ ["--c" as string]: s.color }}>
            <div className="am-slot-head">
              <AmmoIcon type={s.types[0]!} size={20} />
              <b>{s.name}</b>
              <span className="am-slot-sel">{loaded.length === 0 ? "Solo básica" : `${num(cur.used)} / ${num(cur.room)} cargas especiales`}</span>
            </div>
            <div className="am-mix" title="Reparto de la munición especial en estas armas">
              {loaded.map((t) => {
                const fam = AMMO_TYPES[t] ? ammoFamilies(AMMO_TYPES[t]!)[0]! : "proyectil";
                return <span key={t} style={{ width: `${(100 * cur.loads[t]!) / Math.max(1, cur.room)}%`, ["--c" as string]: FAMILY_COLOR[fam] ?? s.color }} className={`am-mix-${s.types.indexOf(t) % 4}`} title={`${AMMO_TYPES[t]?.name}: ${num(cur.loads[t]!)}`}>{cur.loads[t]! / Math.max(1, cur.room) >= 0.18 ? AMMO_TYPES[t]?.name : ""}</span>;
              })}
              {free > 0 && <i style={{ width: `${(100 * free) / Math.max(1, cur.room)}%` }}>{free / Math.max(1, cur.room) >= 0.15 ? "básica" : ""}</i>}
            </div>
            <div className="am-tiles mix">
              {[...s.types].sort((a, b) => Number(available(planet, ships, b).max > 0) - Number(available(planet, ships, a).max > 0)).map((type) => {
                const av = available(planet, ships, type);
                const stock = av.stock + av.aboard;
                const rec = RECIPE[type];
                const n = cur.loads[type] ?? 0;
                const cap = Math.min(av.max, n + free);
                return (
                  <div key={type} className={`am-tile ${n > 0 ? "on" : ""} ${stock <= 0 ? "empty" : ""}`} title={rec?.role}>
                    <button type="button" className="am-tile-main" disabled={stock <= 0} onClick={() => setN(type, n > 0 ? 0 : cap)} aria-pressed={n > 0}>
                      <span className="am-tile-ico"><AmmoIcon type={type} size={30} /></span>
                      <b>{AMMO_TYPES[type]?.name}</b>
                      <span className={`small ${stock > 0 ? "" : "muted"}`}>
                        {stock <= 0 ? `Sin existencias${rec ? ` · fábrica ${rec.factory}` : ""}` : av.aboard > 0 ? `${num(av.aboard)} a bordo · ${num(av.stock)} polvorín` : `${num(av.stock)} en polvorín`}
                      </span>
                    </button>
                    {stock > 0 && (
                      <div className="am-step">
                        <button type="button" className="btn small ghost" disabled={n <= 0} onClick={() => setN(type, n - 5)} aria-label="Menos">−</button>
                        <NumInput className="am-num" min={0} max={cap} value={n} onChange={(s) => setN(type, Math.min(cap, Number(s) || 0))} aria-label={`Cargas de ${AMMO_TYPES[type]?.name}`} />
                        <button type="button" className="btn small ghost" disabled={n >= cap} onClick={() => setN(type, Math.min(cap, n + 5))} aria-label="Más">+</button>
                        <button type="button" className="btn small ghost" disabled={n >= cap} onClick={() => setN(type, cap)}>Todo</button>
                      </div>
                    )}
                    {av.aboard > 0 && <span className="am-badge">A bordo</span>}
                  </div>
                );
              })}
            </div>
            <div className="small muted">
              Caben {num(cur.room)} cargas especiales en estas armas{free > 0 && cur.used > 0 ? `; quedan ${num(free)}` : ""}. Puedes mezclar varias: en cada ráfaga cada arma
              dispara la que más daño hace a su blanco (la perforante contra escudos, la expansiva contra casco desnudo…) y, si la básica le rinde igual, guarda la especial.
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Munición especial a bordo de las naves atracadas: recargar lo que falta o bajarla al polvorín. */
export function SpecialAboardPanel({
  planet, onReload, onUnload, onToggle,
}: {
  planet: Planet;
  onReload: (type: string) => void;
  onUnload: (type?: string) => void;
  onToggle: (on: boolean) => void;
}) {
  const aboard = Object.entries(planet.specialAboard ?? {}).filter(([, n]) => n > 0);
  const free = magazineFree(planet);
  const cap = magazineCapacity(planet);
  return (
    <div className="am-aboard">
      <div className="am-head">
        <div className="lbl">Munición especial a bordo</div>
        <span className="small muted">polvorín {num(cap - free)} / {num(cap)}</span>
      </div>
      {aboard.length === 0 ? (
        <div className="small muted">Ninguna. La que traigan las flotas al volver se queda aquí, en sus naves.</div>
      ) : (
        <div className="am-aboard-list">
          {aboard.map(([type, n]) => {
            const room = dockedSpecialCapacity(planet, type);
            const f = room > 0 ? Math.min(1, n / room) : 0;
            const stock = Math.floor(planet.ammo[type] ?? 0);
            const fam = AMMO_TYPES[type] ? ammoFamilies(AMMO_TYPES[type]!)[0]! : "proyectil";
            return (
              <div key={type} className="am-arow" style={{ ["--c" as string]: FAMILY_COLOR[fam] ?? "#f3c14b" }}>
                <span className="am-tile-ico"><AmmoIcon type={type} size={28} /></span>
                <div className="am-arow-txt">
                  <b>{AMMO_TYPES[type]?.name}</b>
                  <div className="am-abar"><span style={{ width: `${Math.round(f * 100)}%` }} /></div>
                  <span className="small mono">{num(n)} / {num(room)} · {num(stock)} en polvorín</span>
                </div>
                <div className="am-arow-acts">
                  <button className="btn small" disabled={n >= room || stock <= 0} onClick={() => onReload(type)}>Recargar</button>
                  <button className="btn small ghost" disabled={free <= 0} onClick={() => onUnload(type)} title={free <= 0 ? "El polvorín está lleno" : undefined}>Al polvorín</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {aboard.length > 0 && free <= 0 && <div className="warn small">El polvorín está lleno: no se puede bajar más munición.</div>}
      <label className="am-toggle">
        <input type="checkbox" checked={!!planet.specialToMagazine} onChange={(e) => onToggle(e.target.checked)} />
        <span>Al volver una flota, bajar su munición especial al polvorín <span className="muted">(si cabe; si no, se queda a bordo)</span></span>
      </label>
    </div>
  );
}

/**
 * Fase 10 · Asistente: munición especial óptima contra lo que sabes del
 * enemigo, hueco a hueco, con lo que hay a bordo y en el polvorín.
 */
export function optimalPicks(planet: Planet, ships: Record<string, number>, slots: Slot[], profile: EnemyProfile): { picks: AmmoPicks; chosen: Record<string, number> } {
  const picks: AmmoPicks = {};
  const chosen: Record<string, number> = {};
  for (const s of slots) {
    const room = Math.max(0, ...s.types.map((t) => fleetAmmoCapacity(ships, [], t)));
    const mix = bestMix(s.types, profile, room, (t) => available(planet, ships, t).max);
    for (const t of s.types) picks[t] = String(mix[t] ?? 0);
    Object.assign(chosen, mix);
  }
  return { picks, chosen };
}
