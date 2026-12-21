import { createElement, type ReactNode } from "react";
import { linkParts } from "./names";
import { TextLinks } from "./text-links";

/** Etiquetas de texto corrido. Títulos, botones, campos y SVG no se tocan. */
const TAGS = new Set(["div", "span", "p", "li", "b", "strong", "em", "i", "small", "td", "dd"]);

const linked = (text: string, levelNext: boolean): ReactNode => {
  const parts = linkParts(text, levelNext);
  return parts ? createElement(TextLinks, { parts }) : text;
};

/** Cambia los textos hijos de una etiqueta que nombren una tecnología o un edificio. */
export function wrap<P>(type: unknown, props: P, many: boolean): P {
  if (typeof type !== "string" || !TAGS.has(type)) return props;
  const kids = (props as { children?: unknown }).children;
  if (typeof kids === "string") {
    const k = linked(kids, false);
    return k === kids ? props : { ...props, children: k };
  }
  if (!many || !Array.isArray(kids)) return props;
  let changed = false;
  const next = kids.map((k: unknown, i) => {
    if (typeof k !== "string") return k;
    const r = linked(k, typeof kids[i + 1] === "number");
    if (r !== k) changed = true;
    return r;
  });
  return changed ? { ...props, children: next } : props;
}
