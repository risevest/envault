import path from "node:path";
import type { ValidatedEnv } from "./types.js";

/**
 * Generate the source of the virtual env module. `JSON.stringify` quotes every
 * key, so variable names that are not valid identifiers (`MY-VAR`, `1PASSWORD`)
 * stay reachable via `env["MY-VAR"]` without breaking the module.
 */
export function generateModule(env: ValidatedEnv): string {
  return `export const env = ${JSON.stringify(env)};\n`;
}

/**
 * Generate the `.d.ts` that types the virtual module. The `env` type is
 * inferred from the schema's Standard Schema output, so the declaration tracks
 * the schema automatically.
 *
 * `schemaImport` is the module specifier used to reach the schema from the
 * generated file (see {@link relativeImport}).
 */
export function generateDts(
  schemaImport: string,
  virtualModule = "virtual:env",
): string {
  return (
    [
      `type Env = typeof import(${JSON.stringify(schemaImport)}).default extends { "~standard": { types?: { output: infer O } } } ? O : Record<string, unknown>;`,
      `declare module ${JSON.stringify(virtualModule)} {`,
      `  export const env: Env;`,
      `}`,
    ].join("\n") + "\n"
  );
}

/** Build a relative ESM import specifier from one file to another. */
export function relativeImport(fromFile: string, toFile: string): string {
  let specifier = path
    .relative(path.dirname(fromFile), toFile)
    .split(path.sep)
    .join("/")
    .replace(/\.[mc]?ts$/, "");
  if (!specifier.startsWith(".")) specifier = `./${specifier}`;
  return specifier;
}
