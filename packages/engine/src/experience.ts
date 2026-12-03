/**
 * Experiencia de pilotos y oficiales: niveles con 6 estrellas cada uno.
 * Cada estrella cuesta más que la anterior: XP = 100 · 1.35^(6·nivel + estrella).
 */
export const STARS_PER_LEVEL = 6;
export const XP_BASE = 100;
export const XP_GROWTH = 1.35;

export interface Experience {
  level: number;
  stars: number; // 0..5; al completar la 6.ª se sube de nivel (solo el nivel máximo puede quedar con 6)
  xp: number; // experiencia acumulada hacia la próxima estrella
}

export const PILOT_RANKS = ["Recluta", "Regular", "Experimentado", "Veterano", "Élite", "As"] as const;
export const PILOT_MAX_LEVEL = 5;
export const OFFICER_MAX_LEVEL = 10;

/** XP necesaria para ganar la estrella número `star` (1..6) del nivel `level`. */
export function xpForStar(level: number, star: number): number {
  return XP_BASE * XP_GROWTH ** (STARS_PER_LEVEL * level + star);
}

/** XP total para completar las 6 estrellas de un nivel. */
export function xpForLevel(level: number): number {
  let total = 0;
  for (let s = 1; s <= STARS_PER_LEVEL; s++) total += xpForStar(level, s);
  return total;
}

/** Añade experiencia y devuelve el nuevo estado. `maxLevel` limita el nivel (5 pilotos, 10 oficiales). */
export function addXp(exp: Experience, amount: number, maxLevel: number): Experience {
  let { level, stars, xp } = exp;
  xp += amount;
  for (;;) {
    if (level >= maxLevel && stars >= STARS_PER_LEVEL) {
      xp = 0; // nivel máximo completo
      break;
    }
    const need = xpForStar(level, stars + 1);
    if (xp < need) break;
    xp -= need;
    stars += 1;
    if (stars >= STARS_PER_LEVEL && level < maxLevel) {
      level += 1;
      stars = 0;
    }
  }
  return { level, stars, xp };
}

/**
 * Experiencia que la academia puede dar como máximo. La academia entrena
 * pilotos hasta Experimentado (nivel 2) y oficiales hasta nivel_academia / 2 (máx. 4).
 */
export function academyCap(kind: "piloto" | "oficial", academyLevel: number): number {
  return kind === "piloto" ? Math.min(2, academyLevel) : Math.min(4, Math.floor(academyLevel / 2));
}

/** Valor continuo para las fórmulas: nivel + estrellas/6. */
export const effectiveLevel = (e: Pick<Experience, "level" | "stars">) => e.level + e.stars / STARS_PER_LEVEL;

export const OFFICER_RANKS: { name: string; minLevel: number }[] = [
  { name: "Líder de escuadrón", minLevel: 1 },
  { name: "Capitán", minLevel: 3 },
  { name: "Comodoro", minLevel: 5 },
  { name: "Almirante", minLevel: 7 },
  { name: "Mariscal", minLevel: 10 },
];

/** El rango sale del nivel. */
export function officerRank(level: number): string {
  let rank = OFFICER_RANKS[0]!.name;
  for (const r of OFFICER_RANKS) if (level >= r.minLevel) rank = r.name;
  return rank;
}
