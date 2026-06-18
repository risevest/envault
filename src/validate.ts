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

/** Render schema issues as one indented line each: `  - path: message`. */
export function formatIssues(issues: ReadonlyArray<Issue>): string {
  return issues
    .map((issue) => {
      const path = formatPath(issue.path);
      return path ? `  - ${path}: ${issue.message}` : `  - ${issue.message}`;
    })
    .join("\n");
}

export function validationError(issues: ReadonlyArray<Issue>): Error {
  return new Error(
    `[envault] Environment validation failed:\n${formatIssues(issues)}`,
  );
}

/** Validate `env` against an in-memory schema. Supports async schemas. */
export async function validateEnv(
  schema: StandardSchemaV1,
  env: RawEnv,
): Promise<ValidatedEnv> {
  const result = await schema["~standard"].validate(env);
  if (result.issues) throw validationError(result.issues);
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
  if (result.issues) throw validationError(result.issues);
  return result.value as ValidatedEnv;
}
