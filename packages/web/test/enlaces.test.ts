/** Nombres de tecnologías y edificios que se enlazan solos dentro de los textos. */
import { describe, expect, it } from "vitest";
import { BUILDINGS, TECHS } from "@nova/engine";
import { linkParts, type NameLink } from "../src/links/names";
import { wrap } from "../src/links/wrap";

const links = (t: string, next = false) => (linkParts(t, next) ?? []).filter((p): p is NameLink => typeof p !== "string");

describe("enlaces en los textos", () => {
  it("encuentra tecnologías y edificios con su nivel y conserva el texto entero", () => {
    const t = "Necesitas sondas (Astillero pequeño 2 + Sensores 1).";
    expect(links(t).map((l) => [l.kind, l.id, l.text])).toEqual([
      ["edificio", "astillero_pequeno", "Astillero pequeño 2"],
      ["tecnologia", "sensores", "Sensores 1"],
    ]);
    expect(linkParts(t)!.map((p) => (typeof p === "string" ? p : p.text)).join("")).toBe(t);
  });

  it("todo edificio y toda tecnología, también los que se añadan, se enlazan con su nivel", () => {
    for (const b of Object.values(BUILDINGS)) expect(links(`Pide ${b.name} 3.`)[0]?.id).toBe(b.id);
    for (const t of Object.values(TECHS)) expect(links(`Pide ${t.name} 3.`)[0]?.id).toBe(t.id);
  });

  it("las palabras corrientes solo cuentan con nivel o tras «Investiga»", () => {
    expect(linkParts("Escudos: 300 puntos")).toBeNull();
    expect(links("Pide Escudos 3")).toHaveLength(1);
    expect(links("Pide Escudos ", true)).toHaveLength(1);
    expect(links("Investiga Guerra electrónica y suma fragatas")).toHaveLength(1);
    expect(linkParts("Sensores y guerra electrónica")).toBeNull();
    expect(linkParts("sube los sensores")).toBeNull();
    expect(linkParts("Puerto comercial de la Liga")).toBeNull(); // un mundo vecino, no el edificio
  });

  it("prefiere el nombre largo y no parte cantidades", () => {
    expect(links("Astillero Capital y Complejo de Alto Mando").map((l) => l.id)).toEqual(["astillero_capital", "alto_mando"]);
    expect(links("Laboratorio 12")[0]!.text).toBe("Laboratorio 12");
    expect(links("Embajada 1.200 créditos")[0]!.text).toBe("Embajada");
  });

  it("solo toca el texto corrido: ni botones ni títulos ni componentes", () => {
    const props = { children: "Sube el Alto Mando" };
    expect(wrap("div", props, false)).not.toBe(props);
    for (const tag of ["button", "h2", "option", "text", () => null]) expect(wrap(tag, props, false)).toBe(props);
  });
});
