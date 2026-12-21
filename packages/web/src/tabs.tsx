/**
 * Pestañas de una pantalla: icono, nombre y un dato corto. En escritorio se
 * reparten el ancho; en el móvil van en cuadrícula, todas a la vista.
 */
import type { LucideIcon } from "lucide-react";

export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  /** Dato corto bajo el nombre («3 de 5»). */
  note?: string;
  /** Punto de aviso: algo en marcha (cian) o que pide atención (ámbar). */
  mark?: "busy" | "warn";
  markText?: string;
}

export function Tabs<T extends string>({ items, value, onChange, label }: { items: TabItem<T>[]; value: T; onChange: (id: T) => void; label: string }) {
  return (
    <div className="xtabs" role="group" aria-label={label}>
      {items.map((t) => (
        <button key={t.id} type="button" aria-pressed={t.id === value} className={`xtab ${t.id === value ? "on" : ""}`} onClick={() => onChange(t.id)}>
          {t.icon && <t.icon className="ico-l" size={20} aria-hidden />}
          <span className="xtab-txt">
            <span className="xtab-label">{t.label}</span>
            {t.note && <span className="xtab-note mono">{t.note}</span>}
          </span>
          {t.mark && <span className={`xtab-mark ${t.mark}`} role="img" aria-label={t.markText} title={t.markText} />}
        </button>
      ))}
    </div>
  );
}
