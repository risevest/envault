import { describe, expect, it } from "bun:test";
import path from "node:path";
import { generateDts, generateModule, relativeImport } from "../src/codegen.js";

describe("generateModule", () => {
  it("emits the exact env object module", () => {
    expect(
      generateModule({ API_URL: "https://api.example.com", PORT: 3000 }),
    ).toBe(
      'export const env = {"API_URL":"https://api.example.com","PORT":3000};\n',
    );
  });

  it("emits an empty object for an empty env", () => {
    expect(generateModule({})).toBe("export const env = {};\n");
  });

  it("quotes non-identifier keys so the module stays valid", () => {
    expect(generateModule({ "MY-VAR": "x" })).toBe(
      'export const env = {"MY-VAR":"x"};\n',
    );
  });

  it("serializes booleans, numbers, arrays and null exactly", () => {
    expect(generateModule({ A: true, B: 0, C: [1, "x"], D: null })).toBe(
      'export const env = {"A":true,"B":0,"C":[1,"x"],"D":null};\n',
    );
  });
});

describe("generateDts", () => {
  const expected = (virtualModule: string) =>
    'type Env = typeof import("./env.schema").default extends { "~standard": { types?: { output: infer O } } } ? O : Record<string, unknown>;\n' +
    `declare module "${virtualModule}" {\n` +
    "  export const env: Env;\n" +
    "}\n";

  it("emits the exact declaration for the default virtual module", () => {
    expect(generateDts("./env.schema", "virtual:env")).toBe(expected("virtual:env"));
  });

  it("uses a custom virtual module name", () => {
    expect(generateDts("./env.schema", "virtual:config")).toBe(
      expected("virtual:config"),
    );
  });

  it("defaults the virtual module name to virtual:env", () => {
    expect(generateDts("./env.schema")).toBe(expected("virtual:env"));
  });
});

describe("relativeImport", () => {
  it("strips a .ts extension and keeps the result relative", () => {
    const from = path.join("/project", "env.d.ts");
    const to = path.join("/project", "env.schema.ts");
    expect(relativeImport(from, to)).toBe("./env.schema");
  });

  it("walks up into a sibling directory", () => {
    const from = path.join("/project", "types", "env.d.ts");
    const to = path.join("/project", "config", "env.schema.mts");
    expect(relativeImport(from, to)).toBe("../config/env.schema");
  });

  it("leaves a .js extension untouched", () => {
    const from = path.join("/p", "env.d.ts");
    const to = path.join("/p", "env.schema.js");
    expect(relativeImport(from, to)).toBe("./env.schema.js");
  });
});
