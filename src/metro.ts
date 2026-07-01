import fs from "node:fs";
import path from "node:path";
import { generateDts, generateModule, relativeImport } from "./codegen.js";
import { writeIfChanged } from "./io.js";
import { loadSchemaEnv } from "./load.js";
import type { RawEnv, ValidatedEnv, WithEnvConfig } from "./types.js";
import { validateEnvSync } from "./validate.js";

const DEFAULT_VIRTUAL_MODULE = "virtual:env";
const DEFAULT_DTS_FILE = "./env.d.ts";

/**
 * Wrap a Metro config so that importing the virtual env module resolves to a
 * generated file containing the validated values. Validation runs on the first
 * import of the virtual module and again whenever the schema file changes
 * (Metro's resolver is synchronous, so async inline schemas are not supported —
 * use `schemaFile` for those).
 */
export const withEnvConfig: WithEnvConfig = (config, options) => {
  const virtualModule = options.virtualModule ?? DEFAULT_VIRTUAL_MODULE;
  const dtsFile = options.dtsFile ?? DEFAULT_DTS_FILE;
  const projectRoot = config.projectRoot ?? process.cwd();

  if (options.schema && options.schemaFile) {
    throw new Error(
      "[envault] Provide either `schema` or `schemaFile`, not both.",
    );
  }
  if (!options.schema && !options.schemaFile) {
    throw new Error(
      "[envault] Provide either `schema` or `schemaFile` in withEnvConfig options.",
    );
  }

  const schemaPath = options.schemaFile
    ? path.resolve(projectRoot, options.schemaFile)
    : undefined;
  // Written under node_modules/.cache so the inlined values are never committed
  // (the directory is already ignored) — the technique Expo's Metro docs use for
  // resolving custom modules to real files.
  const generatedModule = path.resolve(
    projectRoot,
    "node_modules",
    ".cache",
    "envault",
    "env.js",
  );
  const dtsPath = path.resolve(projectRoot, dtsFile);

  let lastMtimeMs = -1;

  function writeDts(): void {
    if (schemaPath) {
      writeIfChanged(
        dtsPath,
        generateDts(relativeImport(dtsPath, schemaPath), virtualModule),
      );
    }
  }

  function revalidate(): void {
    let mtimeMs = 0;
    if (schemaPath) {
      try {
        mtimeMs = fs.statSync(schemaPath).mtimeMs;
      } catch {
        // Missing file surfaces as a clear error in loadSchemaEnv below.
      }
    }

    if (mtimeMs === lastMtimeMs && fs.existsSync(generatedModule)) {
      return;
    }

    const env: ValidatedEnv = schemaPath
      ? loadSchemaEnv(schemaPath, process.env as RawEnv)
      : validateEnvSync(options.schema!, process.env as RawEnv);

    writeIfChanged(generatedModule, generateModule(env));
    writeDts();
    lastMtimeMs = mtimeMs;
  }

  writeDts();

  const originalResolveRequest = config.resolver?.resolveRequest;

  return {
    ...config,
    resolver: {
      ...config.resolver,
      resolveRequest: (context, moduleName, platform) => {
        if (moduleName === virtualModule) {
          // Validate here, not at config-load time: Metro also loads the config
          // outside bundling (e.g. EAS Build's fingerprint step, before env vars
          // are injected), where validation would fail on env not yet present.
          revalidate();
          return { type: "sourceFile", filePath: generatedModule };
        }
        return originalResolveRequest
          ? originalResolveRequest(context, moduleName, platform)
          : context.resolveRequest(context, moduleName, platform);
      },
    },
  } as typeof config;
};

export { validateEnv, validateEnvSync } from "./validate.js";
export { loadSchemaEnv, clearSchemaCache } from "./load.js";
export { generateModule, generateDts, relativeImport } from "./codegen.js";
export type {
  MetroEnvOptions,
  MetroConfig,
  StandardSchemaV1,
  WithEnvConfig,
} from "./types.js";
