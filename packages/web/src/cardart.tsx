/**
 * Cabecera ilustrada de las tarjetas (U1). Todas las tarjetas de edificios,
 * naves y defensas llevan la misma cabecera 16:8: el arte de AD si existe y,
 * si no, una silueta generada con los colores de la paleta. En cuanto se
 * añade el `.webp` a `res.tsx`, la silueta se sustituye sola.
 */
import type { ReactNode } from "react";
import {
  Anchor, BatteryCharging, Boxes, Crown, Drill, Cpu, Lock, Factory, Flame, FlaskConical, Layers, Magnet, Fuel, Handshake, Landmark, Bomb, Pickaxe, Rocket, Wrench, ShieldHalf, Warehouse, Zap, type LucideIcon,
} from "lucide-react";
import { BUILDINGS, SHIP_CLASSES, hullClassOf, type BuildingId } from "@nova/engine";
import { buildingArt, unitArt } from "./res";

const KIND_ICON: Record<string, LucideIcon> = {
  mina: Pickaxe, energia: Zap, almacen: Warehouse, industria: Factory, astillero: Rocket, municion: Bomb, ciencia: FlaskConical, defensa: ShieldHalf, diplomacia: Handshake,
};
const ID_ICON: Partial<Record<string, LucideIcon>> = {
  fundicion: Flame, laminadora: Layers, planta_electromagnetica: Magnet, fabrica_componentes: Cpu,
  planta_helix: Fuel, deposito_helix: Fuel, planta_baterias: BatteryCharging, banco_baterias: BatteryCharging, puerto_comercial: Landmark,
  almacen_menas: Boxes, almacen_intermedios: Boxes, almacen_refinados: Boxes, boveda: Lock, cargador_celdas: BatteryCharging,
  alto_mando: Crown, centro_colonial: Landmark, centro_avanzada: Landmark, base_lunar: Landmark, astillero_capital: Anchor, extractor_menas: Drill, dique_reparacion: Wrench,
};
const KIND_TINT: Record<string, string> = {
  mina: "#ff9a3c", energia: "#ffd36b", almacen: "#8fa6c9", industria: "#ff9a3c", astillero: "#5fb4ff", municion: "#f3c14b", ciencia: "#35d0e6", defensa: "#ff6b6b", diplomacia: "#4fd18b",
};
const KIND_TAG: Record<string, string> = {
  mina: "Extracción", energia: "Energía", almacen: "Almacén", industria: "Industria", astillero: "Astillero", municion: "Munición", ciencia: "Ciencia", defensa: "Defensa", diplomacia: "Diplomacia",
};

/** Siluetas de casco por clase (vista lateral, proa a la derecha). */
const HULL_PATH: Record<string, string> = {
  caza: "M20 50 L58 40 L80 50 L58 60 Z M34 44 L28 30 L44 42 Z M34 56 L28 70 L44 58 Z",
  S: "M12 50 L30 40 L70 42 L88 50 L70 58 L30 60 Z M30 40 L36 32 L54 34 L52 41 Z",
  M: "M8 50 L22 38 L64 36 L92 50 L64 64 L22 62 Z M30 36 L38 26 L58 28 L56 37 Z M24 50 L60 50",
  L: "M4 50 L14 36 L70 32 L96 50 L70 68 L14 64 Z M22 32 L30 20 L60 22 L58 33 Z M22 68 L30 78 L52 76 L50 67 Z M18 50 L74 50",
  XL: "M2 50 L8 34 L30 28 L80 28 L98 50 L80 72 L30 72 L8 66 Z M28 28 L34 14 L70 14 L66 28 Z M28 72 L34 86 L62 86 L58 72 Z M14 44 L88 44 M14 56 L88 56",
};
const TURRET_PATH = "M18 78 L82 78 L74 62 L26 62 Z M34 62 L34 48 L66 48 L66 62 Z M50 50 L88 26 L91 31 L56 54 Z";

function Generated({ tint, tag, children }: { tint: string; tag: string; children: ReactNode }) {
  return (
    <div className="card-art generated" style={{ ["--tint" as string]: tint }}>
      <span className="art-tag">{tag}</span>
      {children}
    </div>
  );
}

/** Cabecera de una tarjeta de edificio. */
export function BuildingArt({ id, kind, onClick }: { id: BuildingId; kind: string; onClick?: () => void }) {
  const art = buildingArt(id, kind);
  if (art) {
    return (
      <div className="card-art clickable" onClick={onClick}>
        <img src={art} alt="" loading="lazy" draggable={false} />
      </div>
    );
  }
  const k = BUILDINGS[id].kind;
  const Ico = ID_ICON[id] ?? KIND_ICON[k] ?? Factory;
  return (
    <div className="clickable" onClick={onClick}>
      <Generated tint={KIND_TINT[k] ?? "#35d0e6"} tag={KIND_TAG[k] ?? "Edificio"}>
        <Ico className="ico-l" strokeWidth={1.2} aria-hidden />
      </Generated>
    </div>
  );
}

/** Cabecera de una tarjeta de nave o defensa. */
export function UnitArt({ id, onClick }: { id: string; onClick?: () => void }) {
  const art = unitArt(id);
  if (art) {
    return (
      <div className="card-art clickable" onClick={onClick}>
        <img src={art} alt="" loading="lazy" draggable={false} />
      </div>
    );
  }
  const c = SHIP_CLASSES[id];
  const fixed = !!c?.immobile;
  const hull = c ? (c.tags.includes("caza") ? "caza" : hullClassOf(c)) : "M";
  const civil = !!c && (c.civil || !c.combatant);
  const tint = fixed ? "#ff6b6b" : civil ? "#35d0e6" : "#ff9a3c";
  const tag = fixed ? "Defensa" : hull === "caza" ? "Caza" : `Clase ${hull}`;
  return (
    <div className="clickable" onClick={onClick}>
      <Generated tint={tint} tag={tag}>
        <svg viewBox="0 0 100 100" aria-hidden>
          <path d={fixed ? TURRET_PATH : HULL_PATH[hull] ?? HULL_PATH.M} fill="currentColor" fillOpacity={0.16} stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" />
        </svg>
      </Generated>
    </div>
  );
}
