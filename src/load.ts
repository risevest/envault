import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type { RawEnv, StandardSchemaV1, ValidatedEnv } from "./types.js";
import { validationError } from "./validate.js";

const NOT_A_SCHEMA = "__ENVAULT_NOT_A_SCHEMA__";

interface CacheEntry {
  key: string;
  value: ValidatedEnv;
}

const cache = new Map<string, CacheEntry>();

export function clearSchemaCache(): void {
  cache.clear();
}

function sha(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function stableEnvJson(env: RawEnv): string {
  return JSON.stringify(env, Object.keys(env).sort());
}

let jitiResolved: string | null | undefined;
function resolveJiti(): string | null {
  if (jitiResolved === undefined) {
    try {
      jitiResolved = createRequire(import.meta.url).resolve("jiti");
    } catch {
      jitiResolved = null;
    }
  }
  return jitiResolved;
}

/**
 * The child-process program. jiti loads the schema module (handling
 * TypeScript, ESM/CJS interop, and any project layout uniformly), then the env
 * read from stdin is validated and the result written to `outFile`. The schema
 * and its validation library never enter the parent (build) process.
 *
 * The env travels over stdin, never in the program text: the program is a
 * command-line argument, and arguments are readable by other local users
 * through `ps` and /proc/<pid>/cmdline.
 */
function buildScript(
  jitiPath: string,
  schemaFile: string,
  outFile: string,
): string {
  return `
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const { createJiti } = require(${JSON.stringify(jitiPath)});
const ENV = JSON.parse(fs.readFileSync(0, "utf8"));
const SCHEMA = ${JSON.stringify(schemaFile)};
const OUT = ${JSON.stringify(outFile)};

const jiti = createJiti(pathToFileURL(SCHEMA).href, { interopDefault: false });

jiti
  .import(SCHEMA, { default: true })
  .then((schema) => {
    if (!schema || typeof schema !== "object" || !("~standard" in schema)) {
      process.stderr.write(${JSON.stringify(NOT_A_SCHEMA)});
      process.exit(2);
    }
    return schema["~standard"].validate(ENV);
  })
  .then((result) => {
    const payload = result.issues
      ? { issues: result.issues.map((i) => ({
          message: String(i.message),
          path: i.path ? i.path.map((s) => (s && typeof s === "object" ? s.key : s)) : undefined,
        })) }
      : { value: result.value };
    fs.writeFileSync(OUT, JSON.stringify(payload), { mode: 0o600 });
  })
  .catch((err) => {
    process.stderr.write(String((err && err.stack) || err));
    process.exit(1);
  });
`;
}

/**
 * Load a schema module in a child process and validate `env` against it.
 * Results are cached on the schema file's content plus the env, so repeated
 * calls are free until either changes.
 */
export function loadSchemaEnv(schemaFile: string, env: RawEnv): ValidatedEnv {
  let source: string;
  try {
    source = fs.readFileSync(schemaFile, "utf8");
  } catch {
    throw new Error(`[envault] Schema file not found: "${schemaFile}".`);
  }

  const key = `${sha(source)}:${sha(stableEnvJson(env))}`;
  const cached = cache.get(schemaFile);
  if (cached && cached.key === key) return cached.value;

  const jitiPath = resolveJiti();
  if (jitiPath === null) {
    throw new Error(
      "[envault] Could not find jiti, which is required to load schema files. It is a dependency of envault — reinstall your dependencies, or pass the schema inline via the `schema` option.",
    );
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "envault-"));
  const outFile = path.join(tmpDir, "result.json");
  const script = buildScript(jitiPath, schemaFile, outFile);
  // Bun runs the program natively; Node only needs quiet startup.
  const flags = process.versions.bun ? [] : ["--no-warnings"];

  try {
    try {
      execFileSync(process.execPath, [...flags, "-e", script], {
        cwd: path.dirname(schemaFile),
        env: process.env,
        timeout: 60_000,
        input: JSON.stringify(env),
        stdio: ["pipe", "inherit", "pipe"],
      });
    } catch (err) {
      const stderr = (err as { stderr?: Buffer }).stderr?.toString().trim() ?? "";
      if (stderr.includes(NOT_A_SCHEMA)) {
        throw new Error(
          `[envault] Schema file "${schemaFile}" must default-export a Standard Schema object (an object with a "~standard" property).`,
        );
      }
      const detail = stderr || (err as Error).message || "unknown error";
      throw new Error(
        `[envault] Failed to load schema file "${schemaFile}":\n${detail}`,
      );
    }

    let payload: { value?: ValidatedEnv; issues?: StandardSchemaV1.Issue[] };
    try {
      payload = JSON.parse(fs.readFileSync(outFile, "utf8"));
    } catch {
      throw new Error(
        `[envault] Schema file "${schemaFile}" produced no validation result.`,
      );
    }

    if (payload.issues) throw validationError(payload.issues, env);

    const value = payload.value as ValidatedEnv;
    cache.set(schemaFile, { key, value });
    return value;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
