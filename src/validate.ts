import type { RawEnv, StandardSchemaV1, ValidatedEnv } from "./types.js";

type Issue = StandardSchemaV1.Issue;

function formatPath(path: Issue["path"]): string {
  if (!path || path.length === 0) return "";
  return path
    .map((segment) =>
      typeof segment === "object" && segment !== null
        ? String(segment.key)
        : String(segment),
    )
    .join(".");
}

const REDACTED = "[redacted]";

// Validators often echo the input: `received "abc"`, `(was 'abc')`.
const QUOTED_RECEIVED =
  /\b(received|was|got|value|input)(\s*[:=]?\s*)(["'`])(.*?)\3/gi;

// An env value this long is treated as possibly secret wherever it shows up.
const LONG_VALUE = 16;

/**
 * A validator message with received values removed, so a failed build never
 * prints an env value (a secret, say) to the terminal or a CI log. Removes the
 * value of the variable the issue is about, any env value of 16 or more
 * characters, and any quoted value after "received", "was", "got", "value" or
 * "input".
 */
export function redactMessage(
  message: string,
  env: RawEnv = {},
  key?: string,
): string {
  let out = String(message);
  const values = Object.entries(env)
    .filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === "string" &&
        entry[1].length > 0 &&
        (entry[0] === key || entry[1].length >= LONG_VALUE),
    )
    .map(([, value]) => value)
    .sort((a, b) => b.length - a.length);
  for (const value of values) {
    // Whole tokens only, so a short value such as "c" leaves other words intact.
    const pattern = new RegExp(
      `(?<![A-Za-z0-9_])${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`,
      "g",
    );
    out = out.replace(pattern, REDACTED);
  }
  return out.replace(QUOTED_RECEIVED, `$1$2$3${REDACTED}$3`);
}

/**
 * Render schema issues as one indented line each: `  - path: message`, with
 * received values removed from each message (see {@link redactMessage}).
 */
export function formatIssues(
  issues: ReadonlyArray<Issue>,
  env: RawEnv = {},
): string {
  return issues
    .map((issue) => {
      const path = formatPath(issue.path);
      const first = issue.path?.[0];
      const key =
        typeof first === "object" && first !== null
          ? String(first.key)
          : first === undefined
            ? undefined
            : String(first);
      const message = redactMessage(issue.message, env, key);
      return path ? `  - ${path}: ${message}` : `  - ${message}`;
    })
    .join("\n");
}

export function validationError(
  issues: ReadonlyArray<Issue>,
  env: RawEnv = {},
): Error {
  return new Error(
    `[envault] Environment validation failed:\n${formatIssues(issues, env)}`,
  );
}

/** Validate `env` against an in-memory schema. Supports async schemas. */
export async function validateEnv(
  schema: StandardSchemaV1,
  env: RawEnv,
): Promise<ValidatedEnv> {
  const result = await schema["~standard"].validate(env);
  if (result.issues) throw validationError(result.issues, env);
  return result.value as ValidatedEnv;
}

/**
 * Validate `env` against an in-memory schema synchronously. Throws if the
 * schema validates asynchronously (it cannot be awaited in a sync context such
 * as Metro's resolver).
 */
export function validateEnvSync(
  schema: StandardSchemaV1,
  env: RawEnv,
): ValidatedEnv {
  const result = schema["~standard"].validate(env);
  if (result instanceof Promise) {
    throw new Error(
      "[envault] This schema validates asynchronously, which is not supported in a synchronous context. Use `schemaFile`, or provide a synchronous schema.",
    );
  }
  if (result.issues) throw validationError(result.issues, env);
  return result.value as ValidatedEnv;
}
