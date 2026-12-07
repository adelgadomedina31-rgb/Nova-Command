/**
 * Escaneos: qué trae el enemigo y qué conviene llevar contra él. Sirve para
 * los informes de espionaje de los nidos y para las incursiones que se acercan
 * a tus planetas (los sensores ven su composición al detectarlas).
 */
import { SHIELD_TYPES, type DamageType, type ShieldType } from "../data/damage";
import { SHIP_CLASSES, hullClassOf, type HullClass, type ShipTag } from "../data/ships";
import { FAMILIES, SIZES, burstOf, familyOf, isAntiFighter, isPointDefense, trackingOf, rangeOf, sizeOf, supplyOf, type SupplyId, type WeaponFamily, type WeaponRange, type WeaponSize } from "../data/weapons";

export interface ScanAdvice {
  /** Unidades por clase de casco (cazas aparte) y defensas por capa. */
  hulls: Record<"caza" | HullClass, number>;
  defenses: { orbital: number; ground: number; mines: number; shields: number };
  /** Potencia de fuego aproximada por alcance y por familia (daño por ronda). */
  fireByRange: Record<WeaponRange, number>;
  fireByFamily: Partial<Record<WeaponFamily, number>>;
  /** Escudo dominante y el tipo de daño que mejor lo atraviesa. */
  shield?: { type: ShieldType; weakTo: DamageType };
  /** Fuerza en puntos de tamaño (naves y defensas). */
  points: number;
  /** Lo que se ve, en frases cortas. */
  threats: string[];
  /** Qué llevar. */
  advice: string[];
}

const DAMAGE_NAMES: Record<DamageType, string> = { cinetico: "cinético (cañones y riel)", termico: "térmico (láser y plasma)", em: "EM (iónicos)", explosivo: "explosivo (misiles y torpedos)" };
const SHIELD_NAMES: Record<ShieldType, string> = { deflector: "deflectores", reactivo: "reactivos", disipador: "disipadores", ionico: "iónicos" };

export function scanAdvice(ships: Record<string, number>, defenses: Record<string, number> = {}): ScanAdvice {
  const hulls: ScanAdvice["hulls"] = { caza: 0, S: 0, M: 0, L: 0, XL: 0 };
  const defs = { orbital: 0, ground: 0, mines: 0, shields: 0 };
  const fireByRange: Record<WeaponRange, number> = { largo: 0, medio: 0, corto: 0 };
  const fireByFamily: Partial<Record<WeaponFamily, number>> = {};
  const shieldPts: Partial<Record<ShieldType, number>> = {};
  let points = 0;
  const all = { ...ships, ...defenses };
  for (const [id, n] of Object.entries(all)) {
    const c = SHIP_CLASSES[id];
    if (!c || n <= 0) continue;
    if (c.immobile) {
      if (c.weapons.some((w) => w.round1Only)) defs.mines += n;
      else if (c.weapons.length === 0) defs.shields += n;
      else if (c.section === "orbital" || c.section === "espacial") defs.orbital += n;
      else defs.ground += n;
    } else if (c.tags.includes("caza")) hulls.caza += n;
    else if (c.combatant || c.weapons.length > 0) hulls[hullClassOf(c)] += n;
    if (c.combatant) points += c.sizePoints * n;
    shieldPts[c.shieldType] = (shieldPts[c.shieldType] ?? 0) + c.shield * n;
    for (const w of c.weapons) {
      const dmg = w.damage * w.shots * n;
      fireByRange[rangeOf(w)] += dmg;
      const f = familyOf(w);
      fireByFamily[f] = (fireByFamily[f] ?? 0) + dmg;
    }
  }
  const totalShips = hulls.caza + hulls.S + hulls.M + hulls.L + hulls.XL;
  const totalFire = fireByRange.largo + fireByRange.medio + fireByRange.corto;
  const threats: string[] = [];
  const advice: string[] = [];

  // Escudo dominante.
  let shield: ScanAdvice["shield"];
  const top = (Object.entries(shieldPts) as [ShieldType, number][]).sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] > 0) {
    const res = SHIELD_TYPES[top[0]];
    const weakTo = (Object.entries(res) as [DamageType, number][]).sort((a, b) => a[1] - b[1])[0]![0];
    shield = { type: top[0], weakTo };
    if (top[0] !== "deflector") {
      threats.push(`Escudos sobre todo ${SHIELD_NAMES[top[0]]}.`);
      advice.push(`Sus escudos ${SHIELD_NAMES[top[0]]} aguantan mal el daño ${DAMAGE_NAMES[weakTo]}: lleva armas de ese tipo o munición perforante.`);
    }
  }

  if (totalShips > 0 && hulls.caza / totalShips >= 0.4) {
    threats.push(`Muchos cazas (${hulls.caza}).`);
    advice.push("Contra cazas: antiaéreas, es decir, armas S (cañones rotativos, láseres de pulso, micromisiles), e interceptores. Los torpedos y las piezas L casi no les aciertan.");
  }
  if (hulls.L + hulls.XL > 0) {
    threats.push(`Naves de línea o capitales (${hulls.L + hulls.XL}).`);
    advice.push("Contra naves grandes: cañones de riel, torpedos y armas L (destructores Daga, cruceros de batalla). Sus subsistemas caen con impactos fuertes.");
  }
  if (hulls.M >= 3 && hulls.M >= hulls.S) advice.push("Muchas naves medianas: las piezas M (láser, plasma, cañón 120 mm) son las que mejor les van.");
  const missiles = (fireByFamily.misil ?? 0) + (fireByFamily.torpedo ?? 0);
  if (totalFire > 0 && missiles / totalFire >= 0.3) {
    threats.push(`El ${Math.round((100 * missiles) / totalFire)} % de su fuego son misiles y torpedos.`);
    advice.push("Mucho misil: la defensa de punto (cañones rotativos y láseres S) derriba parte en vuelo. Ponla en la línea o la vanguardia.");
  }
  if (totalFire > 0 && fireByRange.largo / totalFire >= 0.4) {
    threats.push("Mucho fuego de largo alcance: castiga durante la aproximación.");
    advice.push("Cruza rápido la aproximación con naves con buen casco delante (formación Martillo) o lleva tu propia artillería de largo alcance.");
  } else if (totalFire > 0 && fireByRange.corto / totalFire >= 0.5) {
    advice.push("Casi todo su fuego es de corto alcance: con artillería (riel, torpedos, L) en retaguardia le pegas antes de que llegue.");
  }
  if (defs.mines > 0) {
    threats.push(`Campo de minas (${defs.mines}).`);
    advice.push("Las minas saltan cuando llegas a la órbita: que lo primero que llegue sean naves baratas o con mucho casco.");
  }
  if (defs.shields > 0) {
    threats.push(`Escudo planetario (${defs.shields}).`);
    advice.push("Hay que tumbar el escudo planetario antes de alcanzar la superficie: plasma, iónicos y armas L.");
  }
  if (defs.orbital + defs.ground > 0) threats.push(`Defensas: ${defs.orbital} orbitales y ${defs.ground} de superficie.`);
  if (points > 0) advice.push(`Fuerza estimada: ${Math.round(points)} puntos de tamaño. Para ganar con pocas pérdidas lleva unas ${Math.ceil(points * 1.5)} (y con 3 veces más disparas tú primero).`);
  if (totalFire > 0) {
    const fams = (Object.entries(fireByFamily) as [WeaponFamily, number][]).sort((a, b) => b[1] - a[1]).slice(0, 3);
    threats.push(`Su fuego: ${fams.map(([f, d]) => `${FAMILIES[f].name.toLowerCase()} ${Math.round((100 * d) / totalFire)} %`).join(", ")}.`);
  }
  return { hulls, defenses: defs, fireByRange, fireByFamily, shield, points, threats, advice };
}

// ───────────────────────────── Ficha de una unidad ─────────────────────────────

/** Columnas de blancos de la ficha: cazas y cascos S, M, L y XL. */
export type TargetCol = "caza" | HullClass;
export const TARGET_NAMES: Record<TargetCol, string> = {
  caza: "cazas", S: "fragatas y naves ligeras", M: "destructores y cruceros", L: "naves de línea", XL: "capitales",
};
/** Preferencia de cada tamaño de arma por tamaño de blanco (la misma del combate). */
const SUIT_UI: Record<WeaponSize, Record<TargetCol, number>> = {
  S: { caza: 3, S: 2, M: 1, L: 0.6, XL: 0.4 },
  M: { caza: 0.7, S: 1.6, M: 2.4, L: 1.6, XL: 1.1 },
  L: { caza: 0.2, S: 0.6, M: 1.6, L: 3, XL: 3 },
};
/** Esquiva típica de cada columna (la de su etiqueta principal). */
const COL_EVASION: Record<TargetCol, number> = { caza: 0.6, S: 0.4, M: 0.22, L: 0.1, XL: 0.04 };
const COL_TAG: Record<TargetCol, ShipTag> = { caza: "caza", S: "ligera", M: "media", L: "grande", XL: "capital" };

export interface WeaponProfile {
  name: string;
  count: number;
  family: WeaponFamily;
  familyName: string;
  size: WeaponSize;
  range: WeaponRange;
  type: DamageType;
  /** Daño por disparo de la ficha y disparos por ronda. */
  damage: number;
  /** Proyectiles de cada ráfaga (el daño se reparte entre ellos). */
  burst: number;
  /** Línea de munición que gasta (null: minas). */
  supply: SupplyId | null;
  /** Daño por ronda (sin esquivas ni escudos). */
  perRound: number;
  /** Solo en la ronda 1 (minas). */
  round1Only?: boolean;
  /** Daño extra contra etiquetas (variantes y bombarderos) y disparo encadenado. */
  vsTags?: Partial<Record<ShipTag, number>>;
  rapidFire?: Partial<Record<ShipTag, number>>;
  /** Seguimiento (0..0,95): cuánto de la esquiva del blanco anula. */
  tracking: number;
  /** Papel por tamaño: las S hacen de antiaérea, las M son la batería principal y las L la artillería pesada. */
  role: string;
  /** Arma S: antiaérea (prefiere cazas). */
  antiFighter: boolean;
  /** Derriba misiles y torpedos en vuelo. */
  pointDefense: boolean;
}

export interface UnitProfile {
  weapons: WeaponProfile[];
  /** Daño por ronda de todas sus armas. */
  perRound: number;
  /** Daño útil esperado contra cada columna (relativo a su mejor columna = 1). */
  vs: Record<TargetCol, number>;
  /** Contra qué es buena (frases cortas). */
  goodVs: string[];
  /** Su debilidad (frases cortas). */
  weakVs: string[];
  /** Esquiva base (0..1). */
  evasion: number;
  hullClass: HullClass;
}

const DMG_SHORT: Record<DamageType, string> = { cinetico: "cinético", termico: "térmico", em: "electromagnético", explosivo: "explosivo" };

/** Ficha de combate de una nave o defensa: armas, daño, contra qué es buena y su punto débil. */
export function unitProfile(id: string): UnitProfile {
  const c = SHIP_CLASSES[id]!;
  const groups = new Map<string, WeaponProfile>();
  for (const w of c.weapons) {
    const f = familyOf(w);
    const key = `${w.name}|${w.damage}`;
    const prev = groups.get(key);
    if (prev) {
      prev.count += w.shots;
      prev.perRound += w.damage * w.shots;
      continue;
    }
    groups.set(key, {
      name: w.name, count: w.shots, family: f, familyName: FAMILIES[f].name, size: sizeOf(w), range: rangeOf(w), type: w.type,
      damage: w.damage, burst: burstOf(w), supply: supplyOf(f), perRound: w.damage * w.shots, round1Only: w.round1Only, vsTags: w.vsTags, rapidFire: w.rapidFire,
      tracking: trackingOf(w), role: SIZES[sizeOf(w)].role, antiFighter: isAntiFighter(w), pointDefense: isPointDefense(w),
    });
  }
  const weapons = [...groups.values()].sort((a, b) => b.perRound - a.perRound);
  const perRound = weapons.reduce((a, w) => a + (w.round1Only ? 0 : w.perRound), 0) || weapons.reduce((a, w) => a + w.perRound, 0);
  const cols: TargetCol[] = ["caza", "S", "M", "L", "XL"];
  const raw = {} as Record<TargetCol, number>;
  for (const col of cols) {
    let v = 0;
    for (const w of weapons) {
      const tag = COL_TAG[col];
      const hit = 1 - COL_EVASION[col] * (1 - w.tracking);
      let k = SUIT_UI[w.size][col] * hit;
      if (w.antiFighter && col === "caza") k *= 2;
      if ((w.family === "torpedo" || w.family === "bomba") && col === "caza") k *= 0.25;
      k *= Math.max(1, w.vsTags?.[tag] ?? 1);
      const rf = w.rapidFire?.[tag];
      if (rf && rf > 1) k *= rf;
      v += w.perRound * k;
    }
    raw[col] = v;
  }
  const top = Math.max(...cols.map((x) => raw[x]));
  const vs = {} as Record<TargetCol, number>;
  for (const col of cols) vs[col] = top > 0 ? raw[col] / top : 0;
  const goodVs: string[] = [];
  if (top > 0) for (const col of cols) if (vs[col] >= 0.75) goodVs.push(TARGET_NAMES[col]);
  if (weapons.some((w) => w.pointDefense)) goodVs.push("misiles y torpedos (defensa de punto)");
  if (weapons.some((w) => w.family === "bomba" || (w.vsTags?.defensa ?? 0) > 1)) goodVs.push("defensas planetarias");
  if (c.repair?.hull) goodVs.push("mantener viva la flota (repara casco)");
  if (c.repair?.shield) goodVs.push("reforzar escudos de primera línea");
  if (c.logistics) goodVs.push("abastecer a la flota lejos de casa");
  if (c.mining) goodVs.push("extraer mena");
  if ((c.cargo ?? 0) > 0 && !c.combatant) goodVs.push("transportar carga");

  const hc = hullClassOf(c);
  const weakVs: string[] = [];
  if (c.weapons.length === 0 && !c.immobile) weakVs.push("indefensa: necesita escolta");
  if (c.immobile) { /* las defensas: ver abajo */ }
  else if (c.tags.includes("caza")) weakVs.push("armas S (cañones rotativos y láseres de pulso), que siguen bien a los cazas");
  else if (hc === "S") weakVs.push("armas S en masa, enjambres de cazas y baterías medianas");
  else if (hc === "M") weakVs.push("artillería mediana y cañones de riel");
  else weakVs.push("torpedos, bombarderos y artillería pesada");
  const res = SHIELD_TYPES[c.shieldType];
  const low = (Object.keys(res) as DamageType[]).sort((a, b) => res[a] - res[b])[0]!;
  if (c.shield > 0) weakVs.push(`daño ${DMG_SHORT[low]}: su escudo solo resiste un ${Math.round(res[low] * 100)} %`);
  if (c.immobile) weakVs.push("no se mueve: las armas de largo alcance la castigan antes de que llegue a disparar");
  if (!c.immobile && weapons.length > 0 && weapons.every((w) => w.range === "corto")) weakVs.push("solo dispara de cerca: pierde las rondas de aproximación");
  return { weapons, perRound, vs, goodVs, weakVs, evasion: c.immobile ? 0 : Math.max(...c.tags.map((t) => EVASION_UI[t] ?? 0)), hullClass: hc };
}

const EVASION_UI: Partial<Record<ShipTag, number>> = { caza: 0.6, ligera: 0.4, apoyo: 0.25, media: 0.22, grande: 0.1, capital: 0.04, defensa: 0 };
