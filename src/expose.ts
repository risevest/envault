import type { EnvaultOptions, ValidatedEnv } from "./types.js";

/** Name prefixes that mark a variable as safe to ship in client code. */
export const DEFAULT_PUBLIC_PREFIXES: readonly string[] = [
  "VITE_",
  "EXPO_PUBLIC_",
  "PUBLIC_",
];

type ExposeOptions = Pick<
  EnvaultOptions,
  "publicPrefix" | "clientAllowlist" | "unsafeExposeAll"
>;

/**
 * The part of a validated env that may be inlined into a bundle. Every key must
 * carry a public prefix or be listed in `clientAllowlist`; any other key fails
 * the build, naming the keys but never their values, so a server secret in the
 * schema cannot ship in browser or app code. `unsafeExposeAll: true` lifts the
 * check for bundles that never reach a client.
 */
export function selectPublicEnv(
  env: ValidatedEnv,
  options: ExposeOptions = {},
): ValidatedEnv {
  if (options.unsafeExposeAll === true) return env;
  const prefixes =
    options.publicPrefix === undefined
      ? DEFAULT_PUBLIC_PREFIXES
      : ([] as string[]).concat(options.publicPrefix);
  if (prefixes.some((p) => typeof p !== "string" || p.length === 0)) {
    throw new Error(
      "[envault] `publicPrefix` must be a non-empty string or a list of them.",
    );
  }
  const allowed = new Set(options.clientAllowlist ?? []);
  const rejected = Object.keys(env).filter(
    (key) => !allowed.has(key) && !prefixes.some((p) => key.startsWith(p)),
  );
  if (rejected.length > 0) {
    throw new Error(
      `[envault] Refusing to inline non-public variables into the bundle: ${rejected.join(", ")}.\n` +
        `Only names starting with ${prefixes.join(", ")} or listed in \`clientAllowlist\` are exposed. ` +
        "Rename them, list them in `clientAllowlist`, or set `unsafeExposeAll: true` for a bundle that never reaches a client.",
    );
  }
  return env;
}
