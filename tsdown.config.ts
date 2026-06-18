import { defineConfig } from "tsdown";

// `unplugin`/`jiti` (dependencies) and node builtins are externalized by
// tsdown automatically, so no manual `external` list is needed.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/vite.ts",
    "src/rollup.ts",
    "src/rolldown.ts",
    "src/webpack.ts",
    "src/rspack.ts",
    "src/esbuild.ts",
    "src/bun.ts",
    "src/metro.ts",
  ],
  platform: "node",
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
});
