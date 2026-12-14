/** Iconos de los recursos (arte generado por AD) y cantidades con su icono. */
import { GOODS, ITEM_NAMES, SHIP_CLASSES, isGood, type GoodId, type Goods, type ItemId, type Resources } from "@nova/engine";
import { num } from "./format";
import ferrita from "./img/ferrita.webp";
import silicio from "./img/silicio.webp";
import helio3 from "./img/helio3.webp";
import minaFerrita from "./img/mina_ferrita.webp";
import minaSilicio from "./img/mina_silicio.webp";
import extractorHelio3Luna from "./img/extractor_helio3_luna.webp";
import centralTermica from "./img/central_termica.webp";
import parqueEolico from "./img/parque_eolico.webp";
import hangar from "./img/hangar.webp";
import astilleroPequeno from "./img/astillero_pequeno.webp";
import centroDefensa from "./img/centro_defensa.webp";
import fabricaMunicion from "./img/fabrica_municion.webp";
import energia from "./img/energia.webp";
import uFragata from "./img/u_fragata.webp";
import uNaveMinera from "./img/u_nave_minera.webp";
import uCentinela from "./img/u_centinela.webp";
import uEnjambre from "./img/u_enjambre.webp";
import uSateliteSolar from "./img/u_satelite_solar.webp";
import iFragata from "./img/i_fragata.webp";

type Res = keyof Resources;
export const RES_ICON: Record<Res, string> = { ferrita, silicio, helio3 };
export const RES_NAME: Record<Res, string> = { ferrita: "Ferrita", silicio: "Silicio", helio3: "Helio-3" };
/** Ilustración de cada edificio (las que ya existen). */
export const BUILDING_ART: Partial<Record<string, string>> = {
  mina_ferrita: minaFerrita, mina_silicio: minaSilicio, central_termica: centralTermica, parque_eolico: parqueEolico,
  hangar, astillero_pequeno: astilleroPequeno, centro_defensa: centroDefensa, fabrica_municion: fabricaMunicion,
};
/** Ilustraciones que solo se usan cuando el edificio está en una luna. */
const MOON_BUILDING_ART: Partial<Record<string, string>> = { extractor_helio3: extractorHelio3Luna };
/** Ilustración de un edificio según dónde está (luna o planeta). */
export function buildingArt(id: string, kind: string): string | undefined {
  return (kind === "luna" ? MOON_BUILDING_ART[id] : undefined) ?? BUILDING_ART[id];
}
/** Ilustración de la tarjeta de fabricar (naves y defensas; las variantes usan la de su clase). */
const UNIT_ART: Partial<Record<string, string>> = {
  fragata: uFragata, nave_minera: uNaveMinera, centinela: uCentinela, enjambre: uEnjambre, satelite_solar: uSateliteSolar,
};
/** Icono pequeño sobre fondo transparente (informes de batalla y espionaje). */
const UNIT_ICON: Partial<Record<string, string>> = { fragata: iFragata };

const baseClass = (id: string) => SHIP_CLASSES[id]?.variantOf ?? id;
export const unitArt = (id: string): string | undefined => UNIT_ART[id] ?? UNIT_ART[baseClass(id)];
export const unitIcon = (id: string): string | undefined => UNIT_ICON[id] ?? UNIT_ICON[baseClass(id)];

/** Icono de una unidad si ya tiene arte (si no, nada: el nombre basta). */
export function UnitIcon({ id, size = 22 }: { id: string; size?: number }) {
  const src = unitIcon(id);
  if (!src) return null;
  return <img className="uicon" src={src} width={size} height={size} alt="" draggable={false} />;
}

/** Icono de la energía (arte de AD). */
export function EnergyIcon({ size = 44 }: { size?: number }) {
  return <img className="ricon" src={energia} width={size} height={size} alt="Energía" title="Energía" draggable={false} />;
}

/** Recurso que representa a cada edificio (para su icono junto al nombre). */
export const BUILDING_RES: Partial<Record<string, Res>> = {
  mina_ferrita: "ferrita", mina_silicio: "silicio", extractor_helio3: "helio3",
  almacen_ferrita: "ferrita", almacen_silicio: "silicio", tanque_helio3: "helio3",
};

export function ResIcon({ r, size = 18 }: { r: Res; size?: number }) {
  return <img className="ricon" src={RES_ICON[r]} width={size} height={size} alt={RES_NAME[r]} title={RES_NAME[r]} draggable={false} />;
}

/** "▣ 1.200" con el icono del recurso. */
export function Amt({ r, n, bad }: { r: Res; n: number; bad?: boolean }) {
  return (
    <span className={`amt ${bad ? "bad" : ""}`}>
      <ResIcon r={r} />
      {num(n)}
    </span>
  );
}

/** Varias cantidades seguidas (solo las que no son cero). */
export function Amts({ res }: { res: Partial<Resources> }) {
  return (
    <span className="amts">
      {(["ferrita", "silicio", "helio3"] as Res[])
        .filter((r) => (res[r] ?? 0) > 0)
        .map((r) => <Amt key={r} r={r} n={res[r]!} />)}
    </span>
  );
}

/* ───────────── Fase 5: bienes (raros y refinados) ───────────── */

const GOOD_STYLE: Record<GoodId, { color: string; shape: React.JSX.Element }> = {
  iridio: { color: "#9fc0dc", shape: <path d="M12 2.5l7.5 4.3v8.6L12 21.5l-7.5-6.1V6.8z M12 2.5v19 M4.5 6.8l15 8.6 M19.5 6.8l-15 8.6" /> },
  xenon: { color: "#b993ff", shape: <><circle cx="12" cy="12" r="4.2" /><ellipse cx="12" cy="12" rx="9.5" ry="3.6" /><ellipse cx="12" cy="12" rx="3.6" ry="9.5" /></> },
  cristal_plasma: { color: "#ff6fb4", shape: <path d="M12 2l6 7-6 13-6-13z M6 9h12 M9.5 9L12 22l2.5-13" /> },
  cobre: { color: "#e07b4a", shape: <path d="M5 16l3-9 5-2 6 4-1 8-7 3z M8 7l5 5 6-3 M13 12l-2 8" /> },
  titanita: { color: "#c8d2e0", shape: <path d="M4 15l4-9 8-1 4 7-4 8-9 0z M8 6l2 7 6-1 M10 13l-2 7 M16 12l4 0" /> },
  neodimio: { color: "#9ef07a", shape: <><path d="M5 15l3-8 7-2 5 5-2 8-8 2z" /><circle cx="12" cy="12" r="2.2" /></> },
  // Fase 3: bienes intermedios.
  lingote_cobre: { color: "#e8915e", shape: <path d="M3 16l3-6h12l3 6z M6 10l1.5-3h9L18 10 M3 16h18" /> },
  lingote_titanio: { color: "#d4dde9", shape: <path d="M3 16l3-6h12l3 6z M6 10l1.5-3h9L18 10 M8 13h8" /> },
  polvo_neodimio: { color: "#b6f59a", shape: <><path d="M4 19c2-4 5-6 8-6s6 2 8 6z" /><circle cx="9" cy="8" r="1" /><circle cx="13" cy="6" r="1" /><circle cx="15.5" cy="9.5" r="1" /><circle cx="11" cy="10.5" r="0.8" /></> },
  aleacion_bruta: { color: "#c99a55", shape: <path d="M4 17l2-7 5-3 6 2 3 6-5 4h-8z M6 10l5 3 6-4 M11 13l-2 6" /> },
  circuito_basico: { color: "#7fd9b0", shape: <><rect x="4" y="5" width="16" height="14" rx="1.5" /><path d="M7 9h4v3h6 M7 15h3v-3 M14 15h3" /><circle cx="17" cy="9" r="1.1" /></> },
  celda_bruta: { color: "#d9c95a", shape: <><rect x="6" y="6" width="12" height="13" rx="1.5" /><path d="M10 3.5h4V6 M9 10h6 M9 13h6 M9 16h6" /></> },
  placas_titanio: { color: "#b9c8de", shape: <path d="M3 9l9-4 9 4-9 4z M3 13l9 4 9-4 M3 17l9 4 9-4" /> },
  imanes: { color: "#ff7a7a", shape: <path d="M6 4h4v8a2 2 0 0 0 4 0V4h4v8a6 6 0 0 1-12 0z M6 8h4 M14 8h4" /> },
  aleaciones: { color: "#e2b062", shape: <path d="M3 17l3-8h12l3 8z M6 9l2-3h8l2 3" /> },
  componentes: { color: "#5fdca0", shape: <><rect x="6.5" y="6.5" width="11" height="11" rx="1.5" /><path d="M9 3.5v3M12 3.5v3M15 3.5v3M9 17.5v3M12 17.5v3M15 17.5v3M3.5 9h3M3.5 12h3M3.5 15h3M17.5 9h3M17.5 12h3M17.5 15h3" /></> },
  municion: { color: "#d9c27a", shape: <path d="M6 20V10c0-3 1.2-5 2-6 .8 1 2 3 2 6v10z M14 20V10c0-3 1.2-5 2-6 .8 1 2 3 2 6v10z M4.5 20h15 M6 13h4M14 13h4" /> },
  misiles: { color: "#ff8a6a", shape: <path d="M12 2.5c2 2 3 4.5 3 7.5v8h-6v-8c0-3 1-5.5 3-7.5z M9 14l-3 3v3h3 M15 14l3 3v3h-3 M10.5 21.5h3" /> },
  celda_energia: { color: "#6fd8ff", shape: <path d="M7 5h10v16H7z M10 2.5h4V5 M13 8l-3 5h4l-3 5" /> },
  bateria: { color: "#ffd84a", shape: <><rect x="4" y="7" width="15" height="11" rx="2" /><path d="M19 10.5h1.5v4H19 M12.5 9l-2.5 4h3.5l-2.5 4" /></> },
  helix: { color: "#4ff0c8", shape: <><path d="M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z" /><path d="M9.5 13.5c1.2-1 3.8-1 5 0M9.5 16.5c1.2-1 3.8-1 5 0" /></> },
};

/** Icono vectorial de un bien (todavía sin arte). */
export function GoodIcon({ g, size = 18 }: { g: GoodId; size?: number }) {
  const st = GOOD_STYLE[g];
  return (
    <svg className="gicon" viewBox="0 0 24 24" width={size} height={size} aria-label={ITEM_NAMES[g]} role="img" style={{ color: st.color }}>
      <title>{ITEM_NAMES[g]}</title>
      <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">{st.shape}</g>
    </svg>
  );
}

/** Icono de cualquier cosa que se comercia. */
export function ItemIcon({ item, size = 18 }: { item: ItemId; size?: number }) {
  return isGood(item) ? <GoodIcon g={item} size={size} /> : <ResIcon r={item as Res} size={size} />;
}

export function ItemAmt({ item, n, bad }: { item: ItemId; n: number; bad?: boolean }) {
  return (
    <span className={`amt ${bad ? "bad" : ""}`} title={ITEM_NAMES[item]}>
      <ItemIcon item={item} />
      {num(n)}
    </span>
  );
}

/** Bienes con su icono (solo los que no son cero). */
export function GoodsLine({ goods }: { goods: Goods }) {
  return (
    <span className="amts">
      {GOODS.filter((g) => (goods[g] ?? 0) >= 1).map((g) => <ItemAmt key={g} item={g} n={Math.floor(goods[g]!)} />)}
    </span>
  );
}

/** Resumen de un convoy de comercio en su informe. */
export function TradeSummary({ t }: { t: NonNullable<import("@nova/engine").BattleReport["trade"]> }) {
  const line = (m: Partial<Record<ItemId, number>>) =>
    (Object.entries(m) as [ItemId, number][]).filter(([, n]) => n > 0).map(([it, n]) => <ItemAmt key={it} item={it} n={n} />);
  const sold = line(t.sold);
  const bought = line(t.bought);
  return (
    <div className="trade-sum">
      {sold.length > 0 && <div className="small">Vendido: <span className="amts">{sold}</span></div>}
      {bought.length > 0 && <div className="small">Comprado: <span className="amts">{bought}</span></div>}
      {t.contracts > 0 && <div className="small effect">Contratos cumplidos: +{num(t.contracts)} créditos</div>}
      <div className={`small ${t.credits >= 0 ? "effect" : ""}`}>Créditos {t.credits >= 0 ? "ganados" : "gastados"} en el mercado: {num(Math.abs(t.credits))}</div>
    </div>
  );
}
