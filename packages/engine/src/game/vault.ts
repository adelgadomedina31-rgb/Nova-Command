/**
 * Fase 4 · Bóveda subterránea: bienes a salvo de saqueos y reserva de
 * munición defensiva. Reglas para «un atacante y un defensor»: valen igual
 * para piratas, civilizaciones y, más adelante, otros jugadores.
 */
import { VAULT, VAULT_CATS, VAULT_CAT_GOODS, type GoodId, type Goods, type VaultCat } from "../data/goods";
import { advance, intact } from "./economy";
import type { GameState, Planet, PlanetVault } from "./state";

const curve = (n: number) => n * 1.1 ** n;

/** Lo que cabe en la Bóveda en total (unidades de bienes), con su daño de bombardeo. */
export function vaultCapacity(p: Planet): number {
  const lvl = p.buildings.boveda ?? 0;
  if (lvl <= 0) return 0;
  return Math.floor(VAULT.factor * curve(lvl) * intact(p, "boveda"));
}

/** Reparto de la Bóveda (% por categoría) o el de por defecto. */
export const vaultShares = (p: Planet): Record<VaultCat, number> => ({ ...VAULT.defaultShares, ...(p.vault?.shares ?? {}) });

/** Reserva de munición defensiva (% del depósito de cada línea). */
export const vaultAmmoReserve = (p: Planet) => Math.max(0, Math.min(VAULT.ammoReserveMax, p.vault?.ammoReserve ?? VAULT.ammoReserve));

/** Capacidad de la Bóveda para cada categoría. */
export function vaultCatCapacity(p: Planet): Record<VaultCat, number> {
  const cap = vaultCapacity(p);
  const sh = vaultShares(p);
  const out = {} as Record<VaultCat, number>;
  for (const c of VAULT_CATS) out[c] = Math.floor((cap * (sh[c] ?? 0)) / 100);
  return out;
}

/**
 * Bienes a salvo en la Bóveda: dentro de cada categoría, si lo guardado cabe
 * entero, todo; si no, cada bien en proporción a lo que hay.
 */
export function vaultProtected(p: Planet): Goods {
  const out: Goods = {};
  const caps = vaultCatCapacity(p);
  for (const c of VAULT_CATS) {
    const cap = caps[c];
    if (cap <= 0) continue;
    const goods = VAULT_CAT_GOODS[c];
    const total = goods.reduce((a, g) => a + Math.max(0, p.goods?.[g] ?? 0), 0);
    if (total <= 0) continue;
    const k = Math.min(1, cap / total);
    for (const g of goods) {
      const n = Math.floor(Math.max(0, p.goods?.[g] ?? 0) * k);
      if (n > 0) out[g] = n;
    }
  }
  return out;
}

/** Lo que de un bien queda a la vista de un saqueador (lo que no está en la Bóveda). */
export const exposedGood = (p: Planet, g: GoodId, prot: Goods = vaultProtected(p)) => Math.max(0, Math.floor((p.goods?.[g] ?? 0) - (prot[g] ?? 0)));

type Result = { ok: true } | { ok: false; reason: string };

/** Cambia el reparto de la Bóveda. Los porcentajes deben sumar 100. */
export function setVaultShares(state: GameState, planetId: string, shares: Record<VaultCat, number>, nowMs: number): Result {
  advance(state, nowMs);
  const p = state.planets.find((x) => x.id === planetId);
  if (!p) return { ok: false, reason: "Ese asentamiento no existe" };
  const clean = {} as Record<VaultCat, number>;
  let sum = 0;
  for (const c of VAULT_CATS) {
    const v = Math.round(shares[c] ?? 0);
    if (!(v >= 0 && v <= 100)) return { ok: false, reason: "Cada parte va de 0 a 100 %" };
    clean[c] = v;
    sum += v;
  }
  if (sum !== 100) return { ok: false, reason: `El reparto debe sumar 100 % (ahora suma ${sum} %)` };
  p.vault = { ...currentVault(p), shares: clean };
  return { ok: true };
}

/** Cambia la reserva de munición defensiva (0 a 50 % del depósito de cada línea). */
export function setAmmoReserve(state: GameState, planetId: string, pct: number, nowMs: number): Result {
  advance(state, nowMs);
  const p = state.planets.find((x) => x.id === planetId);
  if (!p) return { ok: false, reason: "Ese asentamiento no existe" };
  const v = Math.round(pct);
  if (!(v >= 0 && v <= VAULT.ammoReserveMax)) return { ok: false, reason: `La reserva va de 0 a ${VAULT.ammoReserveMax} %` };
  p.vault = { ...currentVault(p), ammoReserve: v };
  return { ok: true };
}

const currentVault = (p: Planet): PlanetVault => ({ shares: vaultShares(p), ammoReserve: vaultAmmoReserve(p) });
