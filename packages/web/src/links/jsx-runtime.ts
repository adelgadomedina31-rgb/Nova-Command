/**
 * Runtime de JSX del juego: el de React, más una cosa. Cualquier texto que
 * nombre una tecnología o un edificio («Sensores 4», «Alto Mando») sale como
 * enlace a su tarjeta, sin que cada pantalla tenga que acordarse. Vite lo usa
 * por `jsxImportSource` (vite.config.ts). Para que un texto no se enlace, ponle
 * `data-nolink` a un contenedor suyo.
 */
import * as R from "react/jsx-runtime";
import { wrap } from "./wrap";

export const Fragment = R.Fragment;
export const jsx: typeof R.jsx = (type, props, key) => R.jsx(type, wrap(type, props, false), key);
export const jsxs: typeof R.jsxs = (type, props, key) => R.jsxs(type, wrap(type, props, true), key);
