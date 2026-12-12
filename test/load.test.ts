import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearSchemaCache, loadSchemaEnv } from "../src/load.js";
import { throwMessage } from "./helpers.js";

const dirs: string[] = [];

function tmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "envault-test-"));
  dirs.push(dir);
  return dir;
}

function writeSchema(source: string, name = "env.schema.ts"): string {
  const dir = tmpDir();
  const file = path.join(dir, name);
  fs.writeFileSync(file, source);
  return file;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  clearSchemaCache();
});

const TS_SCHEMA = `
const schema = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate(value: unknown) {
      const env = value as Record<string, string | undefined>;
      if (!env.FOO) return { issues: [{ message: "FOO is required", path: ["FOO"] }] };
      return { value: { FOO: env.FOO, PORT: Number(env.PORT ?? "3000") } };
    },
  },
};
export default schema;
`;

describe("loadSchemaEnv", () => {
  it("loads a .ts schema and returns the exact validated env", () => {
    const file = writeSchema(TS_SCHEMA);
    expect(loadSchemaEnv(file, { FOO: "hello", PORT: "8080" })).toEqual({
      FOO: "hello",
      PORT: 8080,
    });
  });

  it("applies schema defaults for omitted variables", () => {
    const file = writeSchema(TS_SCHEMA);
    expect(loadSchemaEnv(file, { FOO: "hi" })).toEqual({ FOO: "hi", PORT: 3000 });
  });

  it("loads a plain .mjs (ESM) schema", () => {
    const file = writeSchema(
      `export default { "~standard": { version: 1, vendor: "t", validate: () => ({ value: { OK: 1 } }) } };`,
      "env.schema.mjs",
    );
    expect(loadSchemaEnv(file, {})).toEqual({ OK: 1 });
  });

  it("throws the exact validation message when the schema reports issues", () => {
    const file = writeSchema(TS_SCHEMA);
    expect(throwMessage(() => loadSchemaEnv(file, {}))).toBe(
      "[envault] Environment validation failed:\n  - FOO: FOO is required",
    );
  });

  it("throws when the default export is not a Standard Schema", () => {
    const file = writeSchema(`export default { not: "a schema" };`, "bad.ts");
    expect(throwMessage(() => loadSchemaEnv(file, {}))).toBe(
      `[envault] Schema file "${file}" must default-export a Standard Schema object (an object with a "~standard" property).`,
    );
  });

  it("throws when the schema file does not exist", () => {
    const missing = path.join(tmpDir(), "nope.ts");
    expect(throwMessage(() => loadSchemaEnv(missing, {}))).toBe(
      `[envault] Schema file not found: "${missing}".`,
    );
  });

  it("returns the cached object for identical schema + env", () => {
    const file = writeSchema(TS_SCHEMA);
    const first = loadSchemaEnv(file, { FOO: "x" });
    const second = loadSchemaEnv(file, { FOO: "x" });
    expect(second).toBe(first);
  });

  it("revalidates when the env changes", () => {
    const file = writeSchema(TS_SCHEMA);
    expect(loadSchemaEnv(file, { FOO: "x" })).toEqual({ FOO: "x", PORT: 3000 });
    expect(loadSchemaEnv(file, { FOO: "y" })).toEqual({ FOO: "y", PORT: 3000 });
  });

  it("loads a .ts schema that imports another local TypeScript module", () => {
    const dir = tmpDir();
    fs.writeFileSync(
      path.join(dir, "shape.ts"),
      `export const port = (v: string | undefined): number => Number(v ?? "3000");`,
    );
    const file = path.join(dir, "env.schema.ts");
    fs.writeFileSync(
      file,
      `import { port } from "./shape";
const schema = { "~standard": { version: 1, vendor: "t",
  validate(v: any) { return { value: { PORT: port(v.PORT) } }; } } };
export default schema;`,
    );
    expect(loadSchemaEnv(file, { PORT: "7777" })).toEqual({ PORT: 7777 });
  });
});

describe("loadSchemaEnv secret handling", () => {
  it("never puts env values on the child process command line", () => {
    const marker = "cmdline-secret-7f3a9c2e1b";
    // The schema reads its own command line the way another local user would.
    const file = writeSchema(`
import { execFileSync } from "node:child_process";
export default { "~standard": { version: 1, vendor: "t", validate: (v: any) => ({
  value: { FOO: v.FOO, CMDLINE: execFileSync("ps", ["-ww", "-o", "args=", "-p", String(process.pid)]).toString() },
}) } };`);
    const result = loadSchemaEnv(file, { FOO: marker }) as { FOO: string; CMDLINE: string };
    expect(result.FOO).toBe(marker);
    expect(result.CMDLINE).toContain("jiti");
    expect(result.CMDLINE).not.toContain(marker);
  });

  it("strips received values from validator messages", () => {
    const file = writeSchema(`
export default { "~standard": { version: 1, vendor: "t", validate: (v: any) => ({
  issues: [{ message: 'Invalid URL: Received "' + v.API_URL + '"', path: ["API_URL"] },
           { message: "must be 'a' or 'b' (was '" + v.MODE + "')", path: ["MODE"] }],
}) } };`);
    const message = throwMessage(() =>
      loadSchemaEnv(file, { API_URL: "postgres://user:hunter2-pw@db", MODE: "zz" }),
    );
    expect(message).toBe(
      "[envault] Environment validation failed:\n" +
        '  - API_URL: Invalid URL: Received "[redacted]"\n' +
        "  - MODE: must be 'a' or 'b' (was '[redacted]')",
    );
  });
});
