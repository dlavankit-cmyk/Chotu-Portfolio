import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { deskSave } from "./dev/desk-save.ts";

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), deskSave()],
  // one script file, so the preview can be published as a single page
  // and the font inside the styles, for the same reason
  build: { assetsInlineLimit: 65536, rolldownOptions: { output: { codeSplitting: false } }, chunkSizeWarningLimit: 1200 },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
