import { defineConfig } from "vite";
// Preserve :dir() on mixed-language names and records with dir="auto".
export default defineConfig({
  base: "./",
  build: { cssTarget: ["chrome120", "safari16.4", "firefox120"] },
});
