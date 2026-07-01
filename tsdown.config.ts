import { defineConfig } from "tsdown";

// `unplugin`/`jiti` (dependencies) and node builtins are externalized by
// tsdown automatically. `vite` is only reached through a dynamic import in the
// Vite integration, so it must stay external rather than be bundled in.
export default defineConfig({
  external: ["vite"],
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
