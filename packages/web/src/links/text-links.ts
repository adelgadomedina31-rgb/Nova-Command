/** Un texto con sus tecnologías y edificios convertidos en enlaces (ver jsx-runtime.ts). */
import { createElement, type KeyboardEvent, type MouseEvent } from "react";
import { useGoTo } from "./goto";
import type { NameLink, TextPart } from "./names";

/** Dentro de un botón, enlace o desplegable manda su propio clic: ahí el nombre se queda como texto. */
const HOSTS = "button, a, summary, select, [role=button], [data-nolink]";

/** Se activa al montarse, cuando ya se sabe dónde ha caído. */
function arm(el: HTMLSpanElement | null) {
  if (!el || el.closest(HOSTS)) return;
  el.dataset.on = "1";
  el.tabIndex = 0;
  el.setAttribute("role", "link");
}

function NameLinkView({ link }: { link: NameLink }) {
  const go = useGoTo();
  if (!go) return link.text;
  const open = (e: MouseEvent<HTMLSpanElement> | KeyboardEvent<HTMLSpanElement>) => {
    if (e.currentTarget.dataset.on !== "1") return;
    e.preventDefault();
    e.stopPropagation();
    go(link.kind, link.id);
  };
  return createElement("span", {
    className: "nlink", ref: arm, title: `Ir a ${link.name}`,
    onClick: open, onKeyDown: (e: KeyboardEvent<HTMLSpanElement>) => e.key === "Enter" && open(e),
  }, link.text);
}

export function TextLinks({ parts }: { parts: TextPart[] }) {
  // Un solo <span>: en una fila flexible el texto sigue contando como una pieza.
  return createElement("span", null, ...parts.map((p, i) => (typeof p === "string" ? p : createElement(NameLinkView, { key: i, link: p }))));
}
