/** Iconos de los recursos (arte generado por AD) y cantidades con su icono. */
import { SHIP_CLASSES, type Resources } from "@nova/engine";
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
