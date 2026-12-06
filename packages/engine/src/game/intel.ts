/**
 * Escaneos: qué trae el enemigo y qué conviene llevar contra él. Sirve para
 * los informes de espionaje de los nidos y para las incursiones que se acercan
 * a tus planetas (los sensores ven su composición al detectarlas).
 */
import { SHIELD_TYPES, type DamageType, type ShieldType } from "../data/damage";
import { SHIP_CLASSES, hullClassOf, type HullClass } from "../data/ships";
import { FAMILIES, familyOf, rangeOf, type WeaponFamily, type WeaponRange } from "../data/weapons";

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
    advice.push("Contra cazas: antiaéreas, interceptores y láseres de pulso. Los torpedos y las piezas L casi no les aciertan.");
  }
  if (hulls.L + hulls.XL > 0) {
    threats.push(`Naves de línea o capitales (${hulls.L + hulls.XL}).`);
    advice.push("Contra naves grandes: cañones de riel, torpedos y armas L (destructores Daga, cruceros de batalla). Sus subsistemas caen con impactos fuertes.");
  }
  if (hulls.M >= 3 && hulls.M >= hulls.S) advice.push("Muchas naves medianas: las piezas M (láser, plasma, cañón 120 mm) son las que mejor les van.");
  const missiles = (fireByFamily.misil ?? 0) + (fireByFamily.torpedo ?? 0);
  if (totalFire > 0 && missiles / totalFire >= 0.3) {
    threats.push(`El ${Math.round((100 * missiles) / totalFire)} % de su fuego son misiles y torpedos.`);
    advice.push("Mucho misil: la defensa de punto (antiaéreas y láseres S) derriba parte en vuelo. Ponlas en la línea o la vanguardia.");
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
