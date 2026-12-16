/**
 * Fase 4 · Almacenes por categoría y Bóveda subterránea: barras de cada
 * categoría (menas, intermedios, refinados y combustible), el panel de la
 * Bóveda (reparto y reserva de munición) y los indicadores de la cabecera.
 */
import { useState } from "react";
import {
  ITEM_NAMES, STORE_CATS, STORE_CAT_GOODS, STORE_CAT_NAMES, VAULT, VAULT_CATS, VAULT_CAT_GOODS, VAULT_CAT_NAMES, ammoReserveOf, setAmmoReserve, setVaultShares,
  storeCapacity, storeUsed, vaultAmmoReserve, vaultCapacity, vaultCatCapacity, vaultProtected, vaultShares,
  type GameState, type Planet, type StoreCat, type VaultCat,
} from "@nova/engine";
import { compact, num } from "./format";
import { GoodIcon } from "./res";
import type { Act } from "./common";

const fillOf = (p: Planet, c: StoreCat) => {
  const cap = storeCapacity(p, c);
  const have = storeUsed(p, c);
  return { cap, have, pct: cap > 0 ? Math.min(100, (100 * have) / cap) : 0, full: have >= cap - 0.5 };
};

/** Barras de las categorías de almacén; con `only`, solo esas, y con `detail`, bien por bien. */
export function StoreStock({ planet, only, detail = true }: { planet: Planet; only?: StoreCat[]; detail?: boolean }) {
  const cats = only ?? STORE_CATS;
  return (
    <div className="goods-stock">
      {cats.map((c) => {
        const f = fillOf(planet, c);
        const rows = STORE_CAT_GOODS[c].filter((g) => (planet.goods?.[g] ?? 0) >= 1);
        return (
          <div key={c} className="store-cat">
            <div className="gs-row small">
              <span><b>{STORE_CAT_NAMES[c]}</b></span>
              <span className={`bar thin ${f.full ? "full" : f.pct >= 85 ? "near" : ""}`}><span style={{ width: `${f.pct}%` }} /></span>
              <span className={`mono ${f.full ? "bad" : "muted"}`}>{num(f.have)} / {num(f.cap)}{f.full ? " · lleno" : ""}</span>
            </div>
            {detail && rows.length > 0 && (
              <div className="store-goods small muted">
                {rows.map((g) => (
                  <span key={g} className="store-good"><GoodIcon g={g} size={14} /> {ITEM_NAMES[g]} <span className="mono">{num(planet.goods?.[g] ?? 0)}</span></span>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {cats.some((c) => fillOf(planet, c).full) && (
        <div className="small warn-text">Con una categoría al 100 %, lo que la llena se frena (extractor de raros, plantas y mineros). Amplía su almacén, vende o gasta.</div>
      )}
    </div>
  );
}

/** Indicador compacto de las tres categorías de bienes para la cabecera. */
export function StoreChips({ planet }: { planet: Planet }) {
  const cats: StoreCat[] = ["menas", "intermedios", "refinados"];
  return (
    <div className="res store-chips" title="Almacenes de bienes: lo guardado frente al tope de cada categoría">
      <div className="res-txt">
        <div className="lbl">Almacenes</div>
        {cats.map((c) => {
          const f = fillOf(planet, c);
          return (
            <div key={c} className="chip-row small">
              <span className="chip-name">{STORE_CAT_NAMES[c].slice(0, 3)}</span>
              <span className={`bar thin ${f.full ? "full" : f.pct >= 85 ? "near" : ""}`}><span style={{ width: `${f.pct}%` }} /></span>
              <span className={`mono chip-val ${f.full ? "bad" : "muted"}`}>{compact(f.have)}/{compact(f.cap)}</span>
              <span className={`mono chip-pct ${f.full ? "bad" : "muted"}`}>{Math.round(f.pct)} %</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Panel de la Bóveda: capacidad, reparto por categoría, lo que protege y la reserva de munición. */
export function VaultPanel({ planet, act }: { game?: GameState; planet: Planet; act: Act }) {
  const cap = vaultCapacity(planet);
  const current = vaultShares(planet);
  const [draft, setDraft] = useState<Record<VaultCat, number> | null>(null);
  const shares = draft ?? current;
  const sum = VAULT_CATS.reduce((a, c) => a + (shares[c] ?? 0), 0);
  const caps = vaultCatCapacity(planet);
  const safe = vaultProtected(planet);
  const reserve = vaultAmmoReserve(planet);
  const [res, setRes] = useState<number | null>(null);
  if (cap <= 0) return null;
  const setOne = (c: VaultCat, v: number) => setDraft({ ...shares, [c]: Math.max(0, Math.min(100, Math.round(v))) });
  const save = () => {
    if (!draft) return;
    act((g, now) => setVaultShares(g, planet.id, draft, now));
    setDraft(null);
  };
  const guarded = (c: VaultCat) => {
    const goods = VAULT_CAT_GOODS[c];
    return goods.reduce((a, g) => a + (safe[g] ?? 0), 0);
  };
  return (
    <div className="vault-panel">
      <div className="small"><b>Capacidad {num(cap)}</b> <span className="muted">· lo que cabe aquí no se lo lleva un saqueo</span></div>
      <div className="vault-rows">
        {VAULT_CATS.map((c) => (
          <div key={c} className="vault-row small">
            <span>{VAULT_CAT_NAMES[c]}</span>
            <input
              type="number" min={0} max={100} step={5} value={shares[c]} inputMode="numeric"
              onChange={(e) => setOne(c, Number(e.target.value))} aria-label={`Parte de la Bóveda para ${VAULT_CAT_NAMES[c]}`}
            />
            <span className="mono muted">%</span>
            <span className="mono">{num(guarded(c))} / {num(draft ? Math.floor((cap * shares[c]) / 100) : caps[c])}</span>
          </div>
        ))}
      </div>
      <div className="vault-actions small">
        <span className={sum === 100 ? "muted" : "bad"}>Suma {sum} %{sum !== 100 ? " · debe ser 100" : ""}</span>
        <button className="btn small" onClick={() => setDraft({ ...VAULT.defaultShares })}>Por defecto</button>
        <button className="btn small pri" disabled={!draft || sum !== 100} onClick={save}>Guardar reparto</button>
      </div>
      <div className="pct">
        <div className="pct-head small">
          <span>Reserva de munición defensiva · {num(ammoReserveOf(planet, "proyectil"))} proyectiles, {num(ammoReserveOf(planet, "misil"))} misiles, {num(ammoReserveOf(planet, "celda"))} celdas</span>
          <b className="mono">{res ?? reserve} %</b>
        </div>
        <input
          type="range" min={0} max={VAULT.ammoReserveMax} step={5} value={res ?? reserve}
          style={{ ["--p" as string]: `${(100 * (res ?? reserve)) / VAULT.ammoReserveMax}%` }}
          onChange={(e) => setRes(Number(e.target.value))}
          onPointerUp={() => { if (res != null && res !== reserve) act((g, now) => setAmmoReserve(g, planet.id, res, now)); setRes(null); }}
          onKeyUp={() => { if (res != null && res !== reserve) act((g, now) => setAmmoReserve(g, planet.id, res, now)); setRes(null); }}
          aria-label="Reserva de munición defensiva en %"
        />
        <div className="small muted">Parte del depósito de munición básica que solo gastan las defensas: ni las flotas, ni el mercado, ni los transportes la tocan.</div>
      </div>
      <div className="small muted">Los búnkeres siguen protegiendo la ferrita, el silicio y el helio-3.</div>
    </div>
  );
}
