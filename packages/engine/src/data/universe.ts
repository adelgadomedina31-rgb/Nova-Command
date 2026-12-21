/**
 * Universo de la fase 3, generado por procedimiento a partir de la semilla de
 * la partida (siempre el mismo para la misma partida, sin guardarlo).
 *
 * Estructura (documento: "Estructura del universo"): 9 galaxias de 499
 * sistemas, cada una en 5 regiones de unos 100 sistemas (45 regiones y
 * 4.491 sistemas), y cada región en constelaciones de 10 sistemas. Las
 * coordenadas siguen siendo las de OGame [galaxia:sistema:posición], así que
 * distancias, viajes y combustible no cambian.
 *
 * Cada sistema tiene una estrella, de 3 a 12 planetas en las posiciones 1 a
 * 15 con sus lunas, y a veces cinturones de asteroides con asteroides grandes.
 */
import type { PlanetTrait, ResourceId } from "./buildings";
import { createRng } from "../rng";
import { biomeOf, type BiomeId } from "./capital";

export const GALAXIES = 9;
export const SYSTEMS_PER_GALAXY = 499;
export const SYSTEMS_PER_REGION = 100;
export const SYSTEMS_PER_CONSTELLATION = 10;
export const POSITIONS = 15;

export type PlanetType = "templado" | "oceanico" | "arido" | "helado" | "volcanico" | "sin_atmosfera" | "gaseoso";
export type MoonType = "rocosa" | "helada" | "volcanica" | "metalica";
export type BodyKind = "planeta" | "luna" | "asteroide";
export type Security = "alta" | "baja" | "sin_ley";

export interface PlanetTypeDef {
  id: PlanetType;
  name: string;
  traits: PlanetTrait[];
  /** Habitabilidad de 0 a 100: con 60 o más se coloniza directamente. */
  hab: [number, number];
  /** Nivel de Terraformación que permite subir su habitabilidad (0: no se terraforma). */
  terraformLevel: number;
  /** Nivel de Terraformación que permite colonizarlo sin terraformar (cúpulas, estaciones). */
  domeLevel?: number;
  /** Bonos de producción de las minas. */
  bonus: Partial<Record<ResourceId, number>>;
  description: string;
}

export const PLANET_TYPES: Record<PlanetType, PlanetTypeDef> = {
  templado: {
    id: "templado", name: "Templado", traits: ["atmosfera", "agua"], hab: [45, 95], terraformLevel: 1, bonus: {},
    description: "Atmósfera respirable y agua: el mejor sitio para una colonia.",
  },
  oceanico: {
    id: "oceanico", name: "Oceánico", traits: ["atmosfera", "agua"], hab: [35, 70], terraformLevel: 2, bonus: { helio3: 0.15 },
    description: "Casi todo agua. Más helio-3.",
  },
  arido: {
    id: "arido", name: "Árido", traits: ["atmosfera"], hab: [30, 62], terraformLevel: 2, bonus: { ferrita: 0.15 },
    description: "Desierto rico en metales. Más ferrita.",
  },
  helado: {
    id: "helado", name: "Helado", traits: ["agua"], hab: [8, 35], terraformLevel: 3, bonus: { helio3: 0.3 },
    description: "Hielo y gases congelados. Mucho más helio-3.",
  },
  volcanico: {
    id: "volcanico", name: "Volcánico", traits: ["atmosfera"], hab: [5, 30], terraformLevel: 3, bonus: { ferrita: 0.2, silicio: 0.1 },
    description: "Lava y minerales en la superficie.",
  },
  sin_atmosfera: {
    id: "sin_atmosfera", name: "Sin atmósfera", traits: [], hab: [0, 15], terraformLevel: 0, domeLevel: 4, bonus: { silicio: 0.15 },
    description: "Roca desnuda. Con Terraformación 4 se coloniza bajo cúpulas.",
  },
  gaseoso: {
    id: "gaseoso", name: "Gigante gaseoso", traits: ["atmosfera"], hab: [0, 0], terraformLevel: 0, domeLevel: 5, bonus: { helio3: 0.5 },
    description: "Sin superficie. Con Terraformación 5 admite estaciones flotantes. Muchas lunas.",
  },
};

export const MOON_TYPES: Record<MoonType, { name: string; bonus: Partial<Record<ResourceId, number>> }> = {
  rocosa: { name: "Luna rocosa", bonus: {} },
  helada: { name: "Luna helada", bonus: { helio3: 0.2 } },
  volcanica: { name: "Luna volcánica", bonus: { silicio: 0.2 } },
  metalica: { name: "Luna metálica", bonus: { ferrita: 0.2 } },
};

export const STAR_TYPES = [
  { id: "enana_roja", name: "Enana roja", color: "#ff8a6b", weight: 40 },
  { id: "amarilla", name: "Estrella amarilla", color: "#ffe08a", weight: 25 },
  { id: "naranja", name: "Estrella naranja", color: "#ffb36b", weight: 20 },
  { id: "blanca", name: "Estrella blanca", color: "#eaf2ff", weight: 10 },
  { id: "azul", name: "Gigante azul", color: "#8ab8ff", weight: 5 },
] as const;

export interface Body {
  /** Id dentro del sistema: p7 (planeta en la posición 7), p7l1 (su primera luna), a9-2 (asteroide grande). */
  id: string;
  kind: BodyKind;
  position: number;
  name: string;
  /** Tipo de planeta, de luna o "asteroide". */
  type: PlanetType | MoonType | "asteroide";
  /** Casillas máximas (las de una colonia crecen hasta aquí). */
  fields: number;
  /** Habitabilidad base 0..100 (lunas y asteroides: 0). */
  habitability: number;
  traits: PlanetTrait[];
  bonus: Partial<Record<ResourceId, number>>;
  /** Planeta al que orbita (lunas). */
  parent?: string;
  /** Fase 5: bioma del planeta (solo planetas; se ve al explorar). */
  biome?: BiomeId;
}

export interface StarSystem {
  galaxy: number;
  system: number;
  name: string;
  star: { id: string; name: string; color: string };
  region: number;
  constellation: number;
  /** Posición en el mapa 3D de la región (unidades del mapa). */
  xyz: [number, number, number];
  /** Terreno si se combate en este sistema. */
  terrainId: string;
  bodies: Body[];
}

export interface Region {
  galaxy: number;
  region: number;
  name: string;
  security: Security;
  firstSystem: number;
  lastSystem: number;
}

// ───────────── Nombres ─────────────

const SYL_A = ["Al", "Be", "Cor", "Da", "El", "Fen", "Gal", "Hel", "Ir", "Ka", "Lor", "Mi", "Nor", "Ori", "Pra", "Quel", "Ra", "Sel", "Tor", "Ur", "Vel", "Xan", "Yar", "Zer"];
const SYL_B = ["a", "e", "i", "o", "u", "ae", "ia", "eo", "an", "or", "is", "ul"];
const SYL_C = ["nis", "ros", "tar", "lon", "dra", "via", "mir", "thos", "ria", "ven", "kar", "sis", "rah", "nox"];
const GREEK = ["Alfa", "Beta", "Gamma", "Delta", "Épsilon", "Zeta", "Eta", "Theta", "Iota", "Kappa"];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV"];

function word(rng: ReturnType<typeof createRng>): string {
  return SYL_A[rng.int(SYL_A.length)]! + SYL_B[rng.int(SYL_B.length)]! + SYL_C[rng.int(SYL_C.length)]!;
}

const mix = (...xs: number[]) => {
  let h = 0x811c9dc5;
  for (const x of xs) {
    h ^= x >>> 0;
    h = Math.imul(h, 0x01000193) >>> 0;
    h ^= h >>> 13;
  }
  return h >>> 0;
};

export type MoonSize = "pequena" | "mediana" | "grande";
export const MOON_SIZE_NAMES: Record<MoonSize, string> = { pequena: "pequeña", mediana: "mediana", grande: "grande" };

/**
 * Tamaño de una luna (decide qué se puede levantar en ella): la mitad son
 * pequeñas, un tercio medianas y el resto grandes. Las de los gigantes
 * gaseosos tienden a ser mayores.
 */
export function moonSize(seed: number, galaxy: number, system: number, bodyId: string): MoonSize {
  let h = mix(seed, 0x300a, galaxy, system);
  for (let i = 0; i < bodyId.length; i++) h = mix(h, bodyId.charCodeAt(i));
  const roll = (h % 1000) / 1000;
  return roll < 0.5 ? "pequena" : roll < 0.83 ? "mediana" : "grande";
}

export const regionOf = (system: number) => Math.min(5, Math.ceil(system / SYSTEMS_PER_REGION));
export const constellationOf = (system: number) => Math.ceil(system / SYSTEMS_PER_CONSTELLATION);

export function region(seed: number, galaxy: number, r: number, home?: HomeSpot): Region {
  const rng = createRng(mix(seed, 0x2e610, galaxy, r));
  const roll = rng.next();
  let security: Security;
  // En la tierra de nadie solo la región central (la del Centro Vanguardia) tiene algo de vigilancia.
  if (home && inNeutralZone(galaxy, home)) security = r === 3 ? "baja" : "sin_ley";
  else if (home && !isNatalHome(seed, home)) {
    // Partidas de antes del reparto: la seguridad que ya tenían.
    const isHome = home.galaxy === galaxy && regionOf(home.system) === r;
    security = isHome ? "alta" : roll < 0.45 ? "alta" : roll < 0.8 ? "baja" : "sin_ley";
  } else {
    security = galaxy !== NEUTRAL_GALAXY ? "alta" : r === 3 ? "baja" : "sin_ley";
  }
  const first = (r - 1) * SYSTEMS_PER_REGION + 1;
  return { galaxy, region: r, name: `${word(rng)} ${ROMAN[galaxy - 1]}`, security, firstSystem: first, lastSystem: Math.min(SYSTEMS_PER_GALAXY, first + SYSTEMS_PER_REGION - 1) };
}

/** Seguridad de un sistema: la de su región, salvo los de frontera, que son sin ley. */
export function systemSecurity(seed: number, c: { galaxy: number; system: number }, home: HomeSpot): Security {
  if (isNatalHome(seed, home) && systemRole(c) === "frontera") return "sin_ley";
  return region(seed, c.galaxy, regionOf(c.system), home).security;
}

// ───────────── Reparto entre jugadores ─────────────

export interface HomeSpot {
  galaxy: number;
  system: number;
  position: number;
}

/** Galaxia sin planetas natales: se disputa entre todos. */
export const NEUTRAL_GALAXY = 5;

/** Lo que vale (y lo que cuesta) la tierra de nadie. */
export const NEUTRAL = {
  /** Mena de cada asteroide y peso de la mena rara en sus cúmulos. */
  oreK: 2.5,
  rareK: 2,
  /** Botín, bienes y pagos de los sucesos. */
  lootK: 2,
  /** Riesgo de emboscada a los convoyes. */
  ambushK: 2,
} as const;

/** ¿Es tierra de nadie? (Una partida de antes con la capital en esa galaxia la conserva como era.) */
export const inNeutralZone = (galaxy: number, home: { galaxy: number }) => galaxy === NEUTRAL_GALAXY && home.galaxy !== NEUTRAL_GALAXY;

/** Para qué es cada sistema: un jugador, libre, mundos NPC y piratas, o frontera. */
export type SystemRole = "natal" | "libre" | "npc" | "frontera";

/**
 * Papel de un sistema. De cada 100: 50 natales, 30 libres, 15 para mundos NPC
 * y nidos, y 5 de frontera (sin ley). Los natales van en damero sobre filas de
 * 10, así que junto a cada jugador siempre hay sistemas sin dueño. En la
 * galaxia neutral no hay natales: esos sistemas quedan libres.
 */
export function systemRole(c: { galaxy: number; system: number }): SystemRole {
  const i = (c.system - 1) % SYSTEMS_PER_REGION;
  const row = Math.floor(i / 10);
  const col = i % 10;
  if ((row + col) % 2 === 1) return c.galaxy === NEUTRAL_GALAXY ? "libre" : "natal";
  const k = (row * 5 + Math.floor(col / 2)) % 10;
  return k === 4 ? "frontera" : k === 1 || k === 6 || k === 8 ? "npc" : "libre";
}

/** Planeta natal previsto para un jugador. Depende solo de la semilla: todos ven el mismo. */
export interface NatalSlot extends HomeSpot {
  region: number;
}

const slotCache = new Map<string, Map<number, NatalSlot>>();

function slotMap(seed: number, galaxy: number): Map<number, NatalSlot> {
  const key = `${seed}:${galaxy}`;
  const hit = slotCache.get(key);
  if (hit) return hit;
  const out = new Map<number, NatalSlot>();
  for (let system = 1; system <= SYSTEMS_PER_GALAXY; system++) {
    if (systemRole({ galaxy, system }) !== "natal") continue;
    const { bodies } = rawSystem(seed, galaxy, system);
    const best = bodies.filter((b) => b.kind === "planeta" && b.type === "templado" && b.position >= 4 && b.position <= 9).sort((a, b) => b.habitability - a.habitability)[0];
    const belts = new Set(bodies.filter((b) => b.kind === "asteroide").map((b) => b.position));
    out.set(system, { galaxy, system, position: best?.position ?? [6, 5, 7, 4, 8, 9].find((p) => !belts.has(p))!, region: regionOf(system) });
  }
  if (slotCache.size > 100) slotCache.clear();
  slotCache.set(key, out);
  return out;
}

/** Los planetas natales de una galaxia: 50 por región, uno por sistema natal. */
export const natalSlots = (seed: number, galaxy: number): NatalSlot[] => [...slotMap(seed, galaxy).values()];

/** El planeta natal previsto en ese sistema, si lo hay. */
export function natalSlotAt(seed: number, c: { galaxy: number; system: number }): NatalSlot | undefined {
  return systemRole(c) === "natal" ? slotMap(seed, c.galaxy).get(c.system) : undefined;
}

/** Dónde caía el natal antes del reparto: al azar. Esas partidas conservan su universo tal como era. */
export function legacyHome(seed: number): HomeSpot {
  const rng = createRng(seed);
  return { galaxy: 1 + rng.int(GALAXIES), system: 1 + rng.int(SYSTEMS_PER_GALAXY), position: 4 + rng.int(9) };
}

const sameSpot = (a: HomeSpot, b: HomeSpot) => a.galaxy === b.galaxy && a.system === b.system && a.position === b.position;

/** ¿Ese natal salió del reparto (y no del azar de antes)? */
export function isNatalHome(seed: number, home: HomeSpot): boolean {
  return natalSlotAt(seed, home)?.position === home.position && !sameSpot(legacyHome(seed), home);
}

/**
 * Sitio para un jugador nuevo. `taken` son los natales ya ocupados. Las
 * regiones se llenan de una en una, para que quien llega a la vez tenga vecinos
 * de su mismo nivel; dentro de la región abierta, el sistema sale de `roll`
 * (0..1). Devuelve null si el universo está lleno.
 */
export function pickNatalSlot(seed: number, taken: readonly { galaxy: number; system: number }[], roll: number): NatalSlot | null {
  const old = legacyHome(seed);
  const used = new Set(taken.map((t) => systemKey(t.galaxy, t.system)));
  const regions: { g: number; r: number; order: number }[] = [];
  for (let g = 1; g <= GALAXIES; g++) {
    if (g !== NEUTRAL_GALAXY) for (let r = 1; r <= regionOf(SYSTEMS_PER_GALAXY); r++) regions.push({ g, r, order: mix(seed, 0x0de4, g, r) });
  }
  regions.sort((a, b) => a.order - b.order || a.g - b.g || a.r - b.r);
  for (const { g, r } of regions) {
    const free = natalSlots(seed, g).filter((s) => s.region === r && !sameSpot(s, old) && !used.has(systemKey(g, s.system)));
    if (free.length > 0) return free[Math.min(free.length - 1, Math.floor(roll * free.length))]!;
  }
  return null;
}

/** El sistema para NPC (mundos o nidos) más cercano a `system` que no esté en `used`. */
export function nearestNpcSystem(galaxy: number, system: number, used: ReadonlySet<number>): number {
  for (let d = 0; d < SYSTEMS_PER_GALAXY; d++) {
    for (const s of [system + d, system - d]) {
      if (s >= 1 && s <= SYSTEMS_PER_GALAXY && !used.has(s) && systemRole({ galaxy, system: s }) === "npc") return s;
    }
  }
  return system;
}

export function constellationName(seed: number, galaxy: number, c: number): string {
  return word(createRng(mix(seed, 0xc0, galaxy, c)));
}

// ───────────── Sistemas ─────────────

const cache = new Map<string, StarSystem>();

/** Habitabilidad, casillas y tipo según la posición (cerca de la estrella, calor; lejos, frío), como en OGame. */
function planetTypeFor(rng: ReturnType<typeof createRng>, pos: number): PlanetType {
  const r = rng.next();
  if (pos <= 3) return r < 0.4 ? "volcanico" : r < 0.75 ? "sin_atmosfera" : "arido";
  if (pos <= 9) return r < 0.35 ? "templado" : r < 0.55 ? "oceanico" : r < 0.75 ? "arido" : r < 0.88 ? "sin_atmosfera" : "gaseoso";
  if (pos <= 12) return r < 0.35 ? "gaseoso" : r < 0.6 ? "helado" : r < 0.8 ? "oceanico" : "sin_atmosfera";
  return r < 0.5 ? "gaseoso" : r < 0.85 ? "helado" : "sin_atmosfera";
}

const FIELD_RANGE: [number, number][] = [
  [0, 0], [40, 80], [45, 90], [55, 100], [100, 180], [110, 190], [110, 200], [120, 210], [110, 190], [100, 180],
  [90, 170], [80, 160], [70, 150], [60, 130], [50, 120], [45, 110],
];

const between = (rng: ReturnType<typeof createRng>, [a, b]: [number, number]) => a + Math.round(rng.next() * (b - a));

/**
 * Genera un sistema. `home` (las coordenadas del planeta natal) garantiza
 * que el sistema natal tenga el planeta natal templado con una luna, otro
 * planeta colonizable y un cinturón con un asteroide grande.
 */
export function generateSystem(seed: number, galaxy: number, system: number, home?: { galaxy: number; system: number; position: number }): StarSystem {
  // El sistema de un jugador es igual lo mire quien lo mire; las partidas de antes conservan su universo.
  if (home && !isNatalHome(seed, home)) return rawSystem(seed, galaxy, system, home.galaxy === galaxy && home.system === system ? home : undefined);
  const slot = natalSlotAt(seed, { galaxy, system });
  return slot ? natalSystem(seed, slot) : rawSystem(seed, galaxy, system);
}

const natalCache = new Map<string, StarSystem>();
/** Asteroides grandes de un sistema natal: sitio para varios puestos avanzados. */
const NATAL_ASTEROIDS = 3;

/**
 * Sistema de un jugador, con lo mismo para todos: planeta natal templado de
 * 163 casillas con una luna, un segundo mundo habitable con alguna luna, a
 * veces un tercero y un cinturón con tres asteroides grandes.
 */
function natalSystem(seed: number, slot: NatalSlot): StarSystem {
  const key = `${seed}:${slot.galaxy}:${slot.system}`;
  const hit = natalCache.get(key);
  if (hit) return hit;
  const base = rawSystem(seed, slot.galaxy, slot.system);
  const rng = createRng(mix(seed, 0x4a7a1, slot.galaxy, slot.system));
  const worldName = (pos: number) => `${base.name} ${ROMAN[pos - 1]}`;
  const moonsOf = (pos: number) => base.bodies.filter((b) => b.parent === `p${pos}`);
  const temperate = (pos: number, hab: number, fields: number, biome: BiomeId | undefined): Body => ({
    id: `p${pos}`, kind: "planeta", position: pos, name: worldName(pos), type: "templado", fields, habitability: hab,
    traits: [...PLANET_TYPES.templado.traits], bonus: {}, biome,
  });
  const rockyMoon = (pos: number): Body => ({
    id: `p${pos}l1`, kind: "luna", position: pos, name: `Luna ${GREEK[0]} de ${worldName(pos)}`, type: "rocosa", fields: 1, habitability: 0, traits: [], bonus: {}, parent: `p${pos}`,
  });
  const planets = base.bodies.filter((b) => b.kind === "planeta" && b.position !== slot.position);
  const belt = base.bodies.find((b) => b.kind === "asteroide")?.position;

  const good = planets.filter((b) => b.type === "templado" && b.position >= 4 && b.position <= 9 && b.habitability >= 60).sort((a, b) => b.fields - a.fields)[0];
  const spots = [4, 5, 6, 7, 8, 9].filter((p) => p !== slot.position && p !== belt);
  const second = good
    ? { ...good, fields: Math.max(good.fields, 120) }
    : (() => {
      const pos = spots[rng.int(spots.length)]!;
      return temperate(pos, 62 + rng.int(20), 120 + rng.int(40), biomeOf(seed, slot.galaxy, slot.system, `p${pos}`, "templado"));
    })();
  const secondMoons = good && moonsOf(second.position).length > 0 ? moonsOf(second.position) : [rockyMoon(second.position)];
  const others = planets.filter((b) => b.position !== second.position);
  const third = others.length > 0 && rng.next() < 0.5 ? others[rng.int(others.length)]! : undefined;

  const taken = new Set([slot.position, second.position, third?.position]);
  const beltPos = belt ?? [10, 11, 3, 12, 2, 13].find((p) => !taken.has(p))!;
  const asteroids: Body[] = Array.from({ length: NATAL_ASTEROIDS }, (_, i) => ({
    id: `a${beltPos}-${i + 1}`, kind: "asteroide", position: beltPos, name: `Asteroide ${base.name}-${beltPos}${String.fromCharCode(97 + i)}`,
    type: "asteroide", fields: 8 + rng.int(7), habitability: 0, traits: [], bonus: { ferrita: 0.3, silicio: 0.3 },
  }));
  const groups: Body[][] = [
    [temperate(slot.position, 100, 163, "equilibrado"), rockyMoon(slot.position)],
    [second, ...secondMoons],
    third ? [third, ...moonsOf(third.position)] : [],
    asteroids,
  ];
  const bodies = groups.filter((g) => g.length > 0).sort((a, b) => a[0]!.position - b[0]!.position).flat();
  const result = { ...base, bodies };
  if (natalCache.size > 5000) natalCache.clear();
  natalCache.set(key, result);
  return result;
}

/** El sistema tal como sale de la semilla, sin contar con los jugadores (`home`: natal de una partida anterior a los sectores). */
function rawSystem(seed: number, galaxy: number, system: number, home?: { galaxy: number; system: number; position: number }): StarSystem {
  const key = `${seed}:${galaxy}:${system}:${home ? `${home.galaxy}:${home.system}:${home.position}` : ""}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const rng = createRng(mix(seed, 0x5157, galaxy, system));
  const isHome = !!home && home.galaxy === galaxy && home.system === system;

  // Estrella.
  let pick = rng.next() * 100;
  let star: (typeof STAR_TYPES)[number] = STAR_TYPES[0];
  for (const s of STAR_TYPES) {
    pick -= s.weight;
    if (pick <= 0) {
      star = s;
      break;
    }
  }
  const name = word(rng);

  // Posición en el mapa: las constelaciones forman nubes dentro de un disco por región.
  const c = constellationOf(system);
  const crng = createRng(mix(seed, 0xc0c0, galaxy, c));
  const angle = crng.next() * Math.PI * 2;
  const radius = 20 + crng.next() * 80;
  const cx = Math.cos(angle) * radius;
  const cz = Math.sin(angle) * radius;
  const cy = (crng.next() - 0.5) * 30;
  const xyz: [number, number, number] = [
    Math.round((cx + (rng.next() - 0.5) * 22) * 10) / 10,
    Math.round((cy + (rng.next() - 0.5) * 14) * 10) / 10,
    Math.round((cz + (rng.next() - 0.5) * 22) * 10) / 10,
  ];

  // Posiciones ocupadas.
  const nPlanets = 3 + rng.int(10);
  const positions = new Set<number>();
  if (isHome) positions.add(home.position);
  while (positions.size < nPlanets) positions.add(1 + rng.int(POSITIONS));
  const free = [...Array(POSITIONS).keys()].map((i) => i + 1).filter((p) => !positions.has(p));
  const belts = new Set<number>();
  const nBelts = isHome ? 1 : rng.next() < 0.45 ? 1 + (rng.next() < 0.25 ? 1 : 0) : 0;
  while (belts.size < Math.min(nBelts, free.length)) belts.add(free[rng.int(free.length)]!);

  // Planeta colonizable garantizado en el sistema natal.
  let guaranteed = -1;
  if (isHome) {
    const opts = [...positions].filter((p) => p !== home.position && p >= 4 && p <= 9);
    guaranteed = opts.length > 0 ? opts[rng.int(opts.length)]! : -1;
    if (guaranteed < 0) {
      const cand = [4, 5, 6, 7, 8, 9].filter((p) => p !== home.position && !belts.has(p));
      guaranteed = cand[rng.int(cand.length)]!;
      positions.add(guaranteed);
    }
  }

  const bodies: Body[] = [];
  for (const pos of [...positions, ...belts].sort((a, b) => a - b)) {
    if (belts.has(pos)) {
      const n = isHome ? 2 : 1 + rng.int(4);
      for (let i = 1; i <= n; i++) {
        bodies.push({
          id: `a${pos}-${i}`, kind: "asteroide", position: pos, name: `Asteroide ${name}-${pos}${String.fromCharCode(96 + i)}`,
          type: "asteroide", fields: 8 + rng.int(7), habitability: 0, traits: [],
          bonus: { ferrita: 0.3, silicio: 0.3 },
        });
      }
      continue;
    }
    let type = planetTypeFor(rng, pos);
    let hab = between(rng, PLANET_TYPES[type].hab);
    let fields = between(rng, FIELD_RANGE[pos]!);
    if (isHome && pos === home.position) {
      type = "templado";
      hab = 100;
      fields = 163;
    } else if (pos === guaranteed) {
      type = "templado";
      hab = 62 + rng.int(20);
      fields = Math.max(fields, 120);
    }
    if (type === "gaseoso") fields = Math.round(fields * 0.6);
    const pid = `p${pos}`;
    bodies.push({
      id: pid, kind: "planeta", position: pos, name: `${name} ${ROMAN[pos - 1]}`, type, fields, habitability: hab,
      traits: [...PLANET_TYPES[type].traits], bonus: { ...PLANET_TYPES[type].bonus },
      biome: isHome && pos === home.position ? "equilibrado" : biomeOf(seed, galaxy, system, pid, type),
    });
    const maxMoons = type === "gaseoso" ? 8 : 3;
    let moons = rng.next() < (type === "gaseoso" ? 0.9 : 0.55) ? 1 + rng.int(maxMoons) : 0;
    if (isHome && pos === home.position) moons = 1;
    if (isHome && pos === guaranteed) moons = Math.max(moons, 1);
    const MT: MoonType[] = ["rocosa", "rocosa", "helada", "volcanica", "metalica"];
    for (let i = 1; i <= moons; i++) {
      const mt = isHome && pos === home.position ? "rocosa" : MT[rng.int(MT.length)]!;
      bodies.push({
        id: `${pid}l${i}`, kind: "luna", position: pos, name: `Luna ${GREEK[i - 1]} de ${name} ${ROMAN[pos - 1]}`,
        type: mt, fields: 1, habitability: 0, traits: [], bonus: { ...MOON_TYPES[mt].bonus }, parent: pid,
      });
    }
  }

  const terrainId = star.id === "azul" ? "estrella" : belts.size > 0 && rng.next() < 0.5 ? "asteroides" : rng.next() < 0.12 ? "nebulosa" : "abierto";
  const result: StarSystem = {
    galaxy, system, name, star: { id: star.id, name: star.name, color: star.color }, region: regionOf(system), constellation: c, xyz, terrainId, bodies,
  };
  if (cache.size > 5000) cache.clear();
  cache.set(key, result);
  return result;
}

/** Todos los sistemas de una región (para el mapa). */
export function regionSystems(seed: number, galaxy: number, r: number, home?: { galaxy: number; system: number; position: number }): StarSystem[] {
  const reg = region(seed, galaxy, r, home);
  const out: StarSystem[] = [];
  for (let s = reg.firstSystem; s <= reg.lastSystem; s++) out.push(generateSystem(seed, galaxy, s, home));
  return out;
}

export function findBody(sys: StarSystem, bodyId: string): Body | undefined {
  return sys.bodies.find((b) => b.id === bodyId);
}

/** Clave única de un cuerpo en el universo. */
export const bodyKey = (galaxy: number, system: number, bodyId: string) => `${galaxy}:${system}:${bodyId}`;
export const systemKey = (galaxy: number, system: number) => `${galaxy}:${system}`;
