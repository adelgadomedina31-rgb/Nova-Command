/**
 * Munición en el envío de flotas: la básica que llevan a bordo (proyectiles,
 * misiles y celdas) y la especial del polvorín, una por tipo de arma.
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

const SHAPES: Partial<Record<WeaponFamily | SupplyId, JSX.Element>> = {
  proyectil: <path d="M6 20V10c0-3 1.2-5 2-6 .8 1 2 3 2 6v10z M14 20V10c0-3 1.2-5 2-6 .8 1 2 3 2 6v10z M4.5 20h15 M6 13h4M14 13h4" />,
  riel: <path d="M3 12h13l4-3v6l-4-3 M6 9v6 M9 9v6 M3 9.5h3M3 14.5h3" />,
  laser: <path d="M7 5h10v16H7z M10 2.5h4V5 M9.5 9h5 M12 12v6 M10 15h4" />,
  plasma: <><circle cx="12" cy="12" r="5" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" /></>,
  ionico: <path d="M7 5h10v16H7z M10 2.5h4V5 M13 8l-3 5h4l-3 5" />,
  misil: <path d="M12 2.5c2 2 3 4.5 3 7.5v8h-6v-8c0-3 1-5.5 3-7.5z M9 14l-3 3v3h3 M15 14l3 3v3h-3 M10.5 21.5h3" />,
  torpedo: <path d="M2.5 12c2-2.5 5-3.5 9-3.5h6l4 3.5-4 3.5h-6c-4 0-7-1-9-3.5z M17.5 8.5v7 M7 10.5v3" />,
  celda: <path d="M7 5h10v16H7z M10 2.5h4V5 M13 8l-3 5h4l-3 5" />,
};

function Glyph({ shape, color, size, label }: { shape: JSX.Element | undefined; color: string; size: number; label: string }) {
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

/** Elección de munición especial de un tipo de arma: el tipo y cuántas cargas. */
export interface SpecialPick {
  type: string;
  /** Cantidad escrita ("" = todas las que caben y haya). */
  n: string;
}

interface Slot {
  id: string;
  name: string;
  color: string;
  types: string[];
}

/** Huecos de munición especial (uno por tipo de arma) que usa la flota elegida. */
export function useAmmoSlots(ships: Record<string, number>): Slot[] {
  const key = Object.entries(ships).filter(([, n]) => n > 0).map(([id]) => id).sort().join(",");
  return useMemo(() => {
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
  }, [key]);
}

/** Cuántas cargas de un tipo puede llevar la flota: las que caben, de lo que hay a bordo y en el polvorín. */
function available(planet: Planet, ships: Record<string, number>, type: string) {
  const aboard = specialForDeparture(planet, ships, [], type);
  const stock = Math.floor(planet.ammo[type] ?? 0);
  const room = fleetAmmoCapacity(ships, [], type);
  return { aboard, stock, room, max: Math.min(room, aboard + stock) };
}

/** La elección de un tipo de arma: la del jugador o, si no ha tocado nada, la que ya llevan a bordo. */
function pickOf(picks: Record<string, SpecialPick>, s: Slot, planet: Planet, ships: Record<string, number>): SpecialPick {
  const p = picks[s.id];
  if (p) return p;
  const onBoard = s.types.find((t) => specialForDeparture(planet, ships, [], t) > 0);
  return { type: onBoard ?? "estandar", n: "" };
}

/** Pasa las elecciones por tipo de arma a las órdenes de la flota. */
export function picksToLoads(picks: Record<string, SpecialPick>, slots: Slot[], planet: Planet, ships: Record<string, number>): Record<string, number | undefined> {
  const out: Record<string, number | undefined> = {};
  for (const s of slots) {
    const p = pickOf(picks, s, planet, ships);
    if (p.type === "estandar") continue;
    // Nunca más de lo que cabe y hay: la casilla no deja pasarse.
    const { max } = available(planet, ships, p.type);
    out[p.type] = p.n.trim() === "" ? undefined : Math.min(max, Math.max(0, Math.floor(Number(p.n) || 0)));
  }
  return out;
}

const RECIPE = Object.fromEntries(AMMO_RECIPES.map((r) => [r.type, r]));

/** Munición especial: un bloque por tipo de arma, con fichas para elegir y la cantidad. */
export function SpecialAmmoPanel({
  planet, ships, slots, picks, setPicks,
}: {
  planet: Planet;
  ships: Record<string, number>;
  slots: Slot[];
  picks: Record<string, SpecialPick>;
  setPicks: (p: Record<string, SpecialPick>) => void;
}) {
  if (slots.length === 0) return null;
  const set = (slot: string, p: SpecialPick) => setPicks({ ...picks, [slot]: p });
  return (
    <div className="am-special">
      {slots.map((s) => {
        const pick = pickOf(picks, s, planet, ships);
        const r = pick.type !== "estandar" ? available(planet, ships, pick.type) : undefined;
        const max = r ? r.max : 0;
        const value = pick.n.trim() === "" ? max : Math.min(max, Math.max(0, Math.floor(Number(pick.n) || 0)));
        return (
          <div key={s.id} className="am-slot" style={{ ["--c" as string]: s.color }}>
            <div className="am-slot-head">
              <AmmoIcon type={s.types[0]!} size={20} />
              <b>{s.name}</b>
              <span className="am-slot-sel">{pick.type === "estandar" ? "Solo básica" : `${AMMO_TYPES[pick.type]?.name} · ${num(value)}`}</span>
            </div>
            <div className="am-tiles" role="radiogroup" aria-label={`Munición para ${s.name}`}>
              <button type="button" role="radio" aria-checked={pick.type === "estandar"} className={`am-tile basic ${pick.type === "estandar" ? "on" : ""}`} onClick={() => set(s.id, { type: "estandar", n: "" })}>
                <span className="am-tile-ico"><Glyph shape={<path d="M5 12h14" />} color="#8d9bb8" size={26} label="Básica" /></span>
                <b>Básica</b>
                <span className="small muted">Sin especial</span>
              </button>
              {[...s.types].sort((a, b) => Number(available(planet, ships, b).max > 0) - Number(available(planet, ships, a).max > 0)).map((type) => {
                const av = available(planet, ships, type);
                const stock = av.stock + av.aboard;
                const rec = RECIPE[type];
                return (
                  <button
                    type="button" role="radio" aria-checked={pick.type === type} key={type}
                    className={`am-tile ${pick.type === type ? "on" : ""} ${stock <= 0 ? "empty" : ""}`}
                    disabled={stock <= 0}
                    title={rec?.role}
                    onClick={() => set(s.id, { type, n: "" })}
                  >
                    <span className="am-tile-ico"><AmmoIcon type={type} size={30} /></span>
                    <b>{AMMO_TYPES[type]?.name}</b>
                    <span className={`small ${stock > 0 ? "" : "muted"}`}>
                      {stock <= 0 ? `Sin existencias${rec ? ` · fábrica ${rec.factory}` : ""}` : av.aboard > 0 ? `${num(av.aboard)} a bordo · ${num(av.stock)} polvorín` : `${num(av.stock)} en polvorín`}
                    </span>
                    {av.aboard > 0 && <span className="am-badge">A bordo</span>}
                  </button>
                );
              })}
            </div>
            {pick.type !== "estandar" && (
              <div className="am-qty">
                {RECIPE[pick.type] && <div className="small muted am-role">{RECIPE[pick.type]!.role}</div>}
                <div className="am-qty-row">
                  <input
                    type="range" min={0} max={Math.max(1, max)} step={1} value={value} disabled={max <= 0}
                    onChange={(e) => set(s.id, { type: pick.type, n: e.target.value })}
                    aria-label="Cargas especiales"
                    style={{ ["--p" as string]: `${max > 0 ? Math.round((value / max) * 100) : 0}%` }}
                  />
                  <input
                    className="am-num" type="number" min={0} max={max} inputMode="numeric" value={pick.n.trim() === "" ? String(max) : pick.n}
                    onChange={(e) => set(s.id, { type: pick.type, n: e.target.value })} aria-label="Cargas"
                  />
                  <button type="button" className="btn small ghost" onClick={() => set(s.id, { type: pick.type, n: "" })}>Máx</button>
                </div>
                {r && <div className="small muted">Caben {num(r.room)} en estas armas · {r.aboard > 0 ? `${num(r.aboard)} ya a bordo (se usan primero) · ` : ""}{num(r.stock)} en el polvorín</div>}
              </div>
            )}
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
