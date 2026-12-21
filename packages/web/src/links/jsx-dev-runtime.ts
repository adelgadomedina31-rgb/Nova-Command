/** El mismo runtime para `vite dev` (ver jsx-runtime.ts). */
import * as R from "react/jsx-dev-runtime";
import { wrap } from "./wrap";

export const Fragment = R.Fragment;
export const jsxDEV: typeof R.jsxDEV = (type, props, key, isStatic, source, self) =>
  R.jsxDEV(type, wrap(type, props, isStatic), key, isStatic, source, self);
