import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import envault, {
  envault as namedEnvault,
  rollup,
  vite,
} from "../src/index.js";
import { makeSchema, rejectMessage } from "./helpers.js";

const buildContext = { addWatchFile() {} };

function plugin(options: Parameters<typeof envault>[0]): any {
  return envault(options);
}

describe("envault plugin", () => {
  it("has the name 'envault'", () => {
    expect(plugin({ schema: makeSchema(() => ({ value: {} })) }).name).toBe(
      "envault",
    );
  });

  it("exposes the default export and the named export as the same factory", () => {
    expect(envault).toBe(namedEnvault);
  });

  it("resolves the default virtual module to its prefixed id", () => {
    const p = plugin({ schema: makeSchema(() => ({ value: {} })) });
    expect(p.resolveId.handler("virtual:env", undefined, { isEntry: false })).toBe(
      "\0virtual:env",
    );
  });

  it("returns undefined from resolveId for unrelated ids", () => {
    const p = plugin({ schema: makeSchema(() => ({ value: {} })) });
    expect(
      p.resolveId.handler("./other", undefined, { isEntry: false }),
    ).toBeUndefined();
  });

  it("matches only the configured id in the resolveId filter", () => {
    const p = plugin({ schema: makeSchema(() => ({ value: {} })) });
    expect(p.resolveId.filter.id.test("virtual:env")).toBe(true);
    expect(p.resolveId.filter.id.test("virtual:envXYZ")).toBe(false);
  });

  it("resolves a custom virtual module name and ignores the default", () => {
    const p = plugin({
      schema: makeSchema(() => ({ value: {} })),
      virtualModule: "virtual:config",
    });
    expect(
      p.resolveId.handler("virtual:config", undefined, { isEntry: false }),
    ).toBe("\0virtual:config");
    expect(
      p.resolveId.handler("virtual:env", undefined, { isEntry: false }),
    ).toBeUndefined();
  });

  it("loads the exact validated module after buildStart", async () => {
    const p = plugin({ schema: makeSchema(() => ({ value: { FOO: "hello" } })) });
    await p.buildStart.call(buildContext);
    expect(p.load.handler.call({}, "\0virtual:env")).toBe(
      'export const env = {"FOO":"hello"};\n',
    );
  });

  it("matches only the resolved id in the load filter", async () => {
    const p = plugin({ schema: makeSchema(() => ({ value: { FOO: "hello" } })) });
    await p.buildStart.call(buildContext);
    expect(p.load.filter.id.test("\0virtual:env")).toBe(true);
    expect(p.load.filter.id.test("virtual:env")).toBe(false);
    expect(p.load.handler.call({}, "some-other-id")).toBeUndefined();
  });

  it("throws the exact validation error during buildStart", async () => {
    const p = plugin({
      schema: makeSchema(() => ({
        issues: [{ message: "Required", path: ["API_URL"] }],
      })),
    });
    expect(await rejectMessage(p.buildStart.call(buildContext))).toBe(
      "[envault] Environment validation failed:\n  - API_URL: Required",
    );
  });

  it("throws the exact error when neither schema nor schemaFile is given", async () => {
    const p = plugin({});
    expect(await rejectMessage(p.buildStart.call(buildContext))).toBe(
      "[envault] Provide either `schema` or `schemaFile` in plugin options.",
    );
  });

  it("throws the exact error when both schema and schemaFile are given", async () => {
    const p = plugin({
      schema: makeSchema(() => ({ value: {} })),
      schemaFile: "./env.schema.ts",
    });
    expect(await rejectMessage(p.buildStart.call(buildContext))).toBe(
      "[envault] Provide either `schema` or `schemaFile`, not both.",
    );
  });

  it("exposes bundler factories as functions", () => {
    expect(typeof vite).toBe("function");
    expect(typeof rollup).toBe("function");
  });

  it("reads env from Vite's loader (.env files), which Vite keeps out of process.env", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "envault-vite-"));
    fs.writeFileSync(path.join(dir, ".env.local"), "MY_VAR=from_env_file\n");
    try {
      const p: any = vite({
        schema: makeSchema((v: any) => ({ value: { MY_VAR: v.MY_VAR } })),
      });
      expect(process.env.MY_VAR).toBeUndefined();

      const configResolved = p.configResolved.handler ?? p.configResolved;
      await configResolved.call({}, { mode: "development", envDir: dir });
      await p.buildStart.call(buildContext);

      expect(p.load.handler.call({}, "\0virtual:env")).toBe(
        'export const env = {"MY_VAR":"from_env_file"};\n',
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
