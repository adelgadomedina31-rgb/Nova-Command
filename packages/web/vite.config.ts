import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./": el juego funciona desde cualquier carpeta (GitHub Pages, la app empaquetada o un archivo suelto).
export default defineConfig({
  base: "./",
  // Los textos que nombran una tecnología o un edificio se enlazan solos (src/links/jsx-runtime.ts).
  plugins: [react({ jsxImportSource: "@nova-links" })],
  resolve: { alias: { "@nova-links": fileURLToPath(new URL("./src/links", import.meta.url)) } },
  build: { outDir: "dist", assetsDir: "assets", sourcemap: false },
});
