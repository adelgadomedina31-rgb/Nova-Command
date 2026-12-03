import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./": el juego funciona desde cualquier carpeta (GitHub Pages, la app empaquetada o un archivo suelto).
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: { outDir: "dist", assetsDir: "assets", sourcemap: false },
});
