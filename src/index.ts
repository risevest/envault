import path from "node:path";
import { createUnplugin, type UnpluginOptions } from "unplugin";
import { generateDts, generateModule, relativeImport } from "./codegen.js";
import { selectPublicEnv } from "./expose.js";
import { writeIfChanged } from "./io.js";
import { clearSchemaCache, loadSchemaEnv } from "./load.js";
import type { EnvaultOptions, RawEnv, ValidatedEnv } from "./types.js";
import { validateEnv } from "./validate.js";

const DEFAULT_VIRTUAL_MODULE = "virtual:env";
const DEFAULT_DTS_FILE = "./env.d.ts";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const unplugin = createUnplugin((raw?: EnvaultOptions) => {
  const options = raw ?? {};
  const virtualModule = options.virtualModule ?? DEFAULT_VIRTUAL_MODULE;
  const dtsFile = options.dtsFile ?? DEFAULT_DTS_FILE;
  const resolvedId = `\0${virtualModule}`;

  let schemaPath: string | undefined;
  let moduleCode: string | undefined;
  let env: RawEnv = process.env as RawEnv;

  async function resolveEnv(): Promise<ValidatedEnv> {
    if (options.schema && options.schemaFile) {
      throw new Error(
        "[envault] Provide either `schema` or `schemaFile`, not both.",
      );
    }
    if (options.schema) {
      return validateEnv(options.schema, env);
    }
    if (options.schemaFile) {
      schemaPath = path.resolve(process.cwd(), options.schemaFile);
      return loadSchemaEnv(schemaPath, env);
    }
    throw new Error(
      "[envault] Provide either `schema` or `schemaFile` in plugin options.",
    );
  }

  function writeDts(): void {
    if (!schemaPath) return;
    const dtsPath = path.resolve(process.cwd(), dtsFile);
    const content = generateDts(relativeImport(dtsPath, schemaPath), virtualModule);
    writeIfChanged(dtsPath, content);
  }

  return {
    name: "envault",

    // Vite reads .env files into `import.meta.env`, never `process.env`, so take
    // the values from Vite's own loader (with the resolved mode and envDir).
    vite: {
      async configResolved(config) {
        const { loadEnv } = await import("vite");
        env = {
          ...(process.env as RawEnv),
          ...loadEnv(config.mode, config.envDir, ""),
        };
      },
    },

    async buildStart() {
      moduleCode = generateModule(selectPublicEnv(await resolveEnv(), options));
      writeDts();
      if (schemaPath) this.addWatchFile?.(schemaPath);
    },

    resolveId: {
      filter: { id: new RegExp(`^${escapeRegExp(virtualModule)}$`) },
      handler(id) {
        if (id === virtualModule) return resolvedId;
        return undefined;
      },
    },

    load: {
      filter: { id: new RegExp(`^${escapeRegExp(resolvedId)}$`) },
      handler(id) {
        if (id !== resolvedId) return undefined;
        if (moduleCode === undefined) {
          throw new Error(
            "[envault] Environment was not validated before load. This is a bug in envault.",
          );
        }
        return moduleCode;
      },
    },

    async watchChange(id) {
      if (!schemaPath || path.resolve(id) !== schemaPath) return;
      clearSchemaCache();
      try {
        moduleCode = generateModule(selectPublicEnv(await resolveEnv(), options));
        writeDts();
      } catch (error) {
        // Keep the last good module so the dev server stays up; surface the
        // error so the change is not silently ignored.
        console.error((error as Error).message);
      }
    },
  } satisfies UnpluginOptions;
});

/** Vite plugin (the default integration). */
export function envault(options?: EnvaultOptions) {
  return unplugin.vite(options ?? {});
}

export default envault;

export const vite = unplugin.vite;
export const rollup = unplugin.rollup;
export const rolldown = unplugin.rolldown;
export const webpack = unplugin.webpack;
export const rspack = unplugin.rspack;
export const esbuild = unplugin.esbuild;
export const bun = unplugin.bun;

export { validateEnv, validateEnvSync } from "./validate.js";
export { loadSchemaEnv, clearSchemaCache } from "./load.js";
export { generateModule, generateDts, relativeImport } from "./codegen.js";
export { selectPublicEnv, DEFAULT_PUBLIC_PREFIXES } from "./expose.js";
export type {
  EnvaultOptions,
  StandardSchemaV1,
  ValidatedEnv,
  RawEnv,
} from "./types.js";
