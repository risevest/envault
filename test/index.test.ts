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
    const p = plugin({ schema: makeSchema(() => ({ value: { VITE_FOO: "hello" } })) });
    await p.buildStart.call(buildContext);
    expect(p.load.handler.call({}, "\0virtual:env")).toBe(
      'export const env = {"VITE_FOO":"hello"};\n',
    );
  });

  it("matches only the resolved id in the load filter", async () => {
    const p = plugin({ schema: makeSchema(() => ({ value: { VITE_FOO: "hello" } })) });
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
    fs.writeFileSync(path.join(dir, ".env.local"), "VITE_MY_VAR=from_env_file\n");
    try {
      const p: any = vite({
        schema: makeSchema((v: any) => ({ value: { VITE_MY_VAR: v.VITE_MY_VAR } })),
      });
      expect(process.env.VITE_MY_VAR).toBeUndefined();

      const configResolved = p.configResolved.handler ?? p.configResolved;
      await configResolved.call({}, { mode: "development", envDir: dir });
      await p.buildStart.call(buildContext);

      expect(p.load.handler.call({}, "\0virtual:env")).toBe(
        'export const env = {"VITE_MY_VAR":"from_env_file"};\n',
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("envault plugin public-variable guard", () => {
  const secretSchema = () =>
    makeSchema(() => ({ value: { VITE_API_URL: "https://api", SECRET: "s3cr3t-value" } }));

  it("fails the build instead of inlining a variable without a public prefix", async () => {
    const p = plugin({ schema: secretSchema() });
    const message = await rejectMessage(p.buildStart.call(buildContext));
    expect(message).toContain("non-public variables into the bundle: SECRET.");
    expect(message).not.toContain("s3cr3t-value");
  });

  it("inlines a variable listed in clientAllowlist", async () => {
    const p = plugin({
      schema: makeSchema(() => ({ value: { VITE_A: "a", API_URL: "https://api" } })),
      clientAllowlist: ["API_URL"],
    });
    await p.buildStart.call(buildContext);
    expect(p.load.handler.call({}, "\0virtual:env")).toBe(
      'export const env = {"VITE_A":"a","API_URL":"https://api"};\n',
    );
  });

  it("honours a custom publicPrefix in place of the defaults", async () => {
    const ok = plugin({
      schema: makeSchema(() => ({ value: { APP_URL: "u" } })),
      publicPrefix: "APP_",
    });
    await ok.buildStart.call(buildContext);
    expect(ok.load.handler.call({}, "\0virtual:env")).toBe('export const env = {"APP_URL":"u"};\n');

    const rejected = plugin({
      schema: makeSchema(() => ({ value: { VITE_URL: "u" } })),
      publicPrefix: ["APP_"],
    });
    expect(await rejectMessage(rejected.buildStart.call(buildContext))).toContain(
      "bundle: VITE_URL.",
    );
  });

  it("inlines everything only with an explicit unsafeExposeAll: true", async () => {
    const p = plugin({ schema: secretSchema(), unsafeExposeAll: true });
    await p.buildStart.call(buildContext);
    expect(p.load.handler.call({}, "\0virtual:env")).toContain('"SECRET":"s3cr3t-value"');
  });

  it("keeps a server secret read from Vite's .env loader out of the module", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "envault-vite-"));
    fs.writeFileSync(path.join(dir, ".env.local"), "DB_PASSWORD=from_env_file_secret\n");
    try {
      const p: any = vite({
        schema: makeSchema((v: any) => ({ value: { DB_PASSWORD: v.DB_PASSWORD } })),
      });
      const configResolved = p.configResolved.handler ?? p.configResolved;
      await configResolved.call({}, { mode: "development", envDir: dir });
      const message = await rejectMessage(p.buildStart.call(buildContext));
      expect(message).toContain("bundle: DB_PASSWORD.");
      expect(message).not.toContain("from_env_file_secret");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
