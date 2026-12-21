import { createContext, useContext } from "react";

export type GoToKind = "edificio" | "tecnologia";
/** Lleva a la tarjeta de un edificio o una tecnología (cambia de pestaña y la centra en pantalla). */
export const GoToCtx = createContext<((kind: GoToKind, id: string) => void) | null>(null);
export const useGoTo = () => useContext(GoToCtx);
