/**
 * Generador de números aleatorios con semilla (mulberry32).
 * Toda la aleatoriedad del motor pasa por aquí, para que una batalla o una
 * partida se pueda repetir exactamente con la misma semilla (pruebas,
 * repeticiones y, en el futuro, verificación en el servidor).
 */
export interface Rng {
  /** Número en [0, 1). */
  next(): number;
  /** Entero en [0, max). */
  int(max: number): number;
  /** true con probabilidad p. */
  chance(p: number): boolean;
}

export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (max) => Math.floor(next() * max),
    chance: (p) => next() < p,
  };
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
