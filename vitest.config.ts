import { defineConfig } from "vitest/config";

export default defineConfig({
  // Las simulaciones Monte Carlo de combate tardan unos segundos en máquinas lentas.
  test: { include: ["packages/*/test/**/*.test.ts"], testTimeout: 30_000 },
});
