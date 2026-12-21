/** Poder o fuerza de algo del mapa, comparado con el tuyo (Fase 5c). */
import { ADAPT_CAT_NAMES, REL_TEXT, SHIP_CLASSES, adaptSummary, powerText, type AdaptMemory, type PowerSeen } from "@nova/engine";

/** Recursos en corto: 17 M, 850 mil. */
export function worthText(x: number): string {
  if (x >= 1e6) return `${(x / 1e6).toLocaleString("es-ES", { maximumFractionDigits: x >= 1e7 ? 0 : 1 })} M`;
  if (x >= 1e3) return `${Math.round(x / 1e3).toLocaleString("es-ES")} mil`;
  return Math.round(x).toLocaleString("es-ES");
}

const TONE: Record<PowerSeen["rel"], string> = {
  mucho_mas_debil: "good", mas_debil: "good", parejo: "warn", mas_fuerte: "bad", mucho_mas_fuerte: "bad",
};

export function PowerTag({ p, own, unknown }: { p: PowerSeen | null; own?: boolean; unknown?: string }) {
  if (!p) return unknown ? <div className="small muted pw-tag">Poder desconocido · {unknown}</div> : null;
  const name = p.kind === "fuerza" ? "Fuerza" : "Poder";
  const yours = p.kind === "poder" ? "tu poder" : "la fuerza de toda tu flota y defensas";
  const what = p.kind === "pirata" ? " (solo flotas y defensas)" : "";
  const est = p.approx ? (p.kind === "pirata" ? " · estimado: espíalo para el dato exacto" : " · estimado") : "";
  const scale = p.kind === "poder" ? "" : " La fuerza crece despacio: cada 80 puntos más es el doble de flota.";
  const worth = p.worth ? ` Sus naves${p.kind === "pirata" ? " y defensas" : ""} valen ${p.approx ? "unos " : ""}${worthText(p.worth)} de recursos.` : "";
  return (
    <div className="small pw-tag" title={own ? undefined : `${name}${what} ${powerText(p.value)} frente a ${yours}: ${powerText(p.mine)}${est}.${worth}${scale}`}>
      {name} <b className="mono">{p.approx ? "≈ " : ""}{powerText(p.value)}</b>
      {p.worth ? <span className="muted"> ({p.approx ? "≈ " : ""}{worthText(p.worth)} en naves)</span> : null}
      {!own && <> · <span className={`chip pw-rel t-${TONE[p.rel]}`}>{REL_TEXT[p.rel]}</span></>}
    </div>
  );
}

/** Fase 9: contra qué se está armando un nido o una civilización (IA adaptativa). */
export function AdaptNote({ mem, tier }: { mem: AdaptMemory | undefined; tier: number }) {
  const list = adaptSummary(mem, tier);
  if (list.length === 0) return null;
  const parts = list.map((x) => `${SHIP_CLASSES[x.counter]?.name.toLowerCase() ?? x.counter} contra tus ${ADAPT_CAT_NAMES[x.cat]} (${Math.round(x.share * 100)} %)`);
  return (
    <div className="small adapt-line" title="Recuerdan las naves que te vieron en las batallas y dedican parte de su flota a contrarrestarlas. Si cambias tu mezcla, tardan unas batallas en darse cuenta.">
      🧠 Se arma contra ti: {parts.join(" · ")}
    </div>
  );
}
