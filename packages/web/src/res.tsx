/** Iconos de los recursos (arte generado por AD) y cantidades con su icono. */
import type { Resources } from "@nova/engine";
import { num } from "./format";
import ferrita from "./img/ferrita.webp";
import silicio from "./img/silicio.webp";
import helio3 from "./img/helio3.webp";
import minaFerrita from "./img/mina_ferrita.webp";
import minaSilicio from "./img/mina_silicio.webp";
import extractorHelio3Luna from "./img/extractor_helio3_luna.webp";

type Res = keyof Resources;
export const RES_ICON: Record<Res, string> = { ferrita, silicio, helio3 };
export const RES_NAME: Record<Res, string> = { ferrita: "Ferrita", silicio: "Silicio", helio3: "Helio-3" };
/** Ilustración de cada edificio (las que ya existen). */
export const BUILDING_ART: Partial<Record<string, string>> = { mina_ferrita: minaFerrita, mina_silicio: minaSilicio };
/** Ilustraciones que solo se usan cuando el edificio está en una luna. */
const MOON_BUILDING_ART: Partial<Record<string, string>> = { extractor_helio3: extractorHelio3Luna };
/** Ilustración de un edificio según dónde está (luna o planeta). */
export function buildingArt(id: string, kind: string): string | undefined {
  return (kind === "luna" ? MOON_BUILDING_ART[id] : undefined) ?? BUILDING_ART[id];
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
