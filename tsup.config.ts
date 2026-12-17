import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", stats: "src/stats/index.ts" },
  format: ["esm", "cjs"],
  target: "es2022",
  dts: true,
  clean: true,
  treeshake: true
});
