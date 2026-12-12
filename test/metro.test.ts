import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearSchemaCache } from "../src/load.js";
import { withEnvConfig } from "../src/metro.js";
import type { MetroConfig } from "../src/types.js";
import { makeSchema, throwMessage } from "./helpers.js";

const dirs: string[] = [];

function tmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "envault-test-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  clearSchemaCache();
});

const SCHEMA_SOURCE = `export default { "~standard": { version: 1, vendor: "t", validate: (v) => ({ value: { EXPO_PUBLIC_FOO: String(v.EXPO_PUBLIC_FOO ?? "bar") } }) } };`;

function projectWithSchema(): string {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, "env.schema.mjs"), SCHEMA_SOURCE);
  return dir;
}

function generatedPath(dir: string): string {
  return path.join(dir, "node_modules", ".cache", "envault", "env.js");
}

describe("withEnvConfig (Metro)", () => {
  it("writes the generated module at config-load time (so Metro can map it before bundling) and resolves to it", () => {
    const dir = projectWithSchema();
    const config = withEnvConfig(
      { projectRoot: dir } as MetroConfig,
      { schemaFile: "env.schema.mjs" },
    );
    const generated = generatedPath(dir);

    expect(fs.readFileSync(generated, "utf8")).toBe(
      'export const env = {"EXPO_PUBLIC_FOO":"bar"};\n',
    );

    const resolved = config.resolver!.resolveRequest!(
      { originModulePath: path.join(dir, "app.ts") } as any,
      "virtual:env",
      "ios",
    );
    expect(resolved).toEqual({ type: "sourceFile", filePath: generated });
  });

  it("does not fail at config-load time when env is invalid — it validates when the module is resolved", () => {
    const dir = tmpDir();
    const config = withEnvConfig({ projectRoot: dir } as MetroConfig, {
      schema: makeSchema(() => ({
        issues: [{ message: "Required", path: ["API_URL"] }],
      })),
    });

    expect(fs.existsSync(generatedPath(dir))).toBe(true);
    expect(fs.readFileSync(generatedPath(dir), "utf8")).toMatch(/^throw new Error/);

    expect(
      throwMessage(() =>
        config.resolver!.resolveRequest!(
          { originModulePath: path.join(dir, "app.ts") } as any,
          "virtual:env",
          "ios",
        ),
      ),
    ).toBe("[envault] Environment validation failed:\n  - API_URL: Required");
  });

  it("writes the .d.ts at config-load time, so types exist before the first bundle", () => {
    const dir = projectWithSchema();
    withEnvConfig(
      { projectRoot: dir } as MetroConfig,
      { schemaFile: "env.schema.mjs" },
    );
    expect(fs.existsSync(path.join(dir, "env.d.ts"))).toBe(true);
  });

  it("delegates unrelated module ids to the original resolver", () => {
    const dir = projectWithSchema();
    let delegated: string | undefined;
    const config = withEnvConfig(
      {
        projectRoot: dir,
        resolver: {
          resolveRequest: ((_ctx: any, name: string) => {
            delegated = name;
            return { type: "sourceFile", filePath: "/delegated" };
          }) as any,
        },
      } as any,
      { schemaFile: "env.schema.mjs" },
    );

    config.resolver!.resolveRequest!(
      { originModulePath: path.join(dir, "app.ts") } as any,
      "react-native",
      "ios",
    );
    expect(delegated).toBe("react-native");
  });

  it("resolves the virtual module directly without delegating, even when an original resolver exists", () => {
    const dir = projectWithSchema();
    let originalCalls = 0;
    const config = withEnvConfig(
      {
        projectRoot: dir,
        resolver: {
          resolveRequest: ((_ctx: any, name: string) => {
            originalCalls++;
            return { type: "sourceFile", filePath: "/delegated/" + name };
          }) as any,
        },
      } as any,
      { schemaFile: "env.schema.mjs" },
    );

    const resolved = config.resolver!.resolveRequest!(
      { originModulePath: path.join(dir, "app.ts") } as any,
      "virtual:env",
      "ios",
    );
    expect(resolved).toEqual({ type: "sourceFile", filePath: generatedPath(dir) });
    expect(originalCalls).toBe(0);
  });

  it("writes under node_modules/.cache (never the project root, so it can't be committed)", () => {
    const dir = projectWithSchema();
    withEnvConfig(
      { projectRoot: dir } as MetroConfig,
      { schemaFile: "env.schema.mjs" },
    );
    expect(fs.existsSync(generatedPath(dir))).toBe(true);
    expect(fs.existsSync(path.join(dir, ".envault"))).toBe(false);
  });

  it("supports an inline synchronous schema", () => {
    const dir = tmpDir();
    withEnvConfig(
      { projectRoot: dir } as MetroConfig,
      { schema: makeSchema(() => ({ value: { EXPO_PUBLIC_A: 1 } })) },
    );
    expect(fs.readFileSync(generatedPath(dir), "utf8")).toBe(
      'export const env = {"EXPO_PUBLIC_A":1};\n',
    );
  });

  it("throws when neither schema nor schemaFile is provided", () => {
    const dir = tmpDir();
    expect(throwMessage(() => withEnvConfig({ projectRoot: dir }, {} as any))).toBe(
      "[envault] Provide either `schema` or `schemaFile` in withEnvConfig options.",
    );
  });
});

describe("withEnvConfig (Metro) public-variable guard", () => {
  it("never writes a non-public variable into the generated module", () => {
    const dir = tmpDir();
    const config = withEnvConfig({ projectRoot: dir } as MetroConfig, {
      schema: makeSchema(() => ({
        value: { EXPO_PUBLIC_API_URL: "https://api", SECRET: "s3cr3t-value" },
      })),
    });
    expect(fs.readFileSync(generatedPath(dir), "utf8")).not.toContain("s3cr3t-value");
    const message = throwMessage(() =>
      config.resolver!.resolveRequest!(
        { originModulePath: path.join(dir, "app.ts") } as any,
        "virtual:env",
        "ios",
      ),
    );
    expect(message).toContain("non-public variables into the bundle: SECRET.");
    expect(message).not.toContain("s3cr3t-value");
    expect(fs.readFileSync(generatedPath(dir), "utf8")).not.toContain("s3cr3t-value");
  });
});
