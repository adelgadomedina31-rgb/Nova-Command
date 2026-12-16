/** Poder o fuerza de algo del mapa, comparado con el tuyo (Fase 5c). */
import { REL_TEXT, powerText, type PowerSeen } from "@nova/engine";

const TONE: Record<PowerSeen["rel"], string> = {
  mucho_mas_debil: "good", mas_debil: "good", parejo: "warn", mas_fuerte: "bad", mucho_mas_fuerte: "bad",
};

export function PowerTag({ p, own, unknown }: { p: PowerSeen | null; own?: boolean; unknown?: string }) {
  if (!p) return unknown ? <div className="small muted pw-tag">Poder desconocido · {unknown}</div> : null;
  const name = p.kind === "poder" ? "Poder" : "Fuerza";
  const yours = p.kind === "poder" ? "tu poder" : "la fuerza de toda tu flota y defensas";
  return (
    <div className="small pw-tag" title={own ? undefined : `${name} ${powerText(p.value)} frente a ${yours}: ${powerText(p.mine)}`}>
      {name} <b className="mono">{p.approx ? "≈ " : ""}{powerText(p.value)}</b>
      {!own && <> · <span className={`chip pw-rel t-${TONE[p.rel]}`}>{REL_TEXT[p.rel]}</span></>}
    </div>
  );
}
