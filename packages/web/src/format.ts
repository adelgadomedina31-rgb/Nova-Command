const nf = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });

export const num = (x: number) => nf.format(Math.floor(x));
/** 140.000 → 140 k · 2.500.000 → 2,5 M */
export const compact = (x: number) =>
  x >= 1e6 ? `${(x / 1e6).toLocaleString("es-ES", { maximumFractionDigits: 1 })} M` : x >= 1e4 ? `${Math.floor(x / 1000)} k` : nf.format(Math.floor(x));
export const signed = (x: number) => (x >= 0 ? "+" : "−") + nf.format(Math.abs(Math.round(x)));

/** 3 h 05 min · 42 s · 2 d 4 h */
export function duration(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${String(m).padStart(2, "0")} min`;
  if (m > 0) return `${m} min ${String(sec).padStart(2, "0")} s`;
  return `${sec} s`;
}

export function clock(ms: number): string {
  return new Date(ms).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
/** 0,5 · 12 · 3,5 (un decimal como mucho). */
export const dec = (x: number) => x.toLocaleString("es-ES", { maximumFractionDigits: 1 });
