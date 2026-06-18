import { describe, expect, it } from "bun:test";
import { validateEnv, validateEnvSync } from "../src/validate.js";
import { makeSchema, rejectMessage, throwMessage } from "./helpers.js";

describe("validateEnv", () => {
  it("returns the schema's output value", async () => {
    const schema = makeSchema(() => ({
      value: { API_URL: "https://api.example.com", PORT: 3000 },
    }));
    expect(await validateEnv(schema, { API_URL: "https://api.example.com" })).toEqual({
      API_URL: "https://api.example.com",
      PORT: 3000,
    });
  });

  it("awaits asynchronous validators", async () => {
    const schema = makeSchema(async () => ({ value: { A: 1 } }));
    expect(await validateEnv(schema, {})).toEqual({ A: 1 });
  });

  it("throws an exact message listing every issue with its path", async () => {
    const schema = makeSchema(() => ({
      issues: [
        { message: "Invalid url", path: ["API_URL"] },
        { message: "Required", path: ["SECRET"] },
      ],
    }));
    expect(await rejectMessage(validateEnv(schema, {}))).toBe(
      "[envault] Environment validation failed:\n  - API_URL: Invalid url\n  - SECRET: Required",
    );
  });

  it("omits the path when an issue has none", async () => {
    const schema = makeSchema(() => ({ issues: [{ message: "boom" }] }));
    expect(await rejectMessage(validateEnv(schema, {}))).toBe(
      "[envault] Environment validation failed:\n  - boom",
    );
  });

  it("joins nested path segments with dots, supporting object segments", async () => {
    const schema = makeSchema(() => ({
      issues: [{ message: "bad", path: ["A", { key: "B" }, 0] }],
    }));
    expect(await rejectMessage(validateEnv(schema, {}))).toBe(
      "[envault] Environment validation failed:\n  - A.B.0: bad",
    );
  });
});

describe("validateEnvSync", () => {
  it("returns the schema's output value", () => {
    const schema = makeSchema(() => ({ value: { PORT: 8080 } }));
    expect(validateEnvSync(schema, {})).toEqual({ PORT: 8080 });
  });

  it("throws an exact message when the schema validates asynchronously", () => {
    const schema = makeSchema(async () => ({ value: {} }));
    expect(throwMessage(() => validateEnvSync(schema, {}))).toBe(
      "[envault] This schema validates asynchronously, which is not supported in a synchronous context. Use `schemaFile`, or provide a synchronous schema.",
    );
  });

  it("throws the same formatted message as validateEnv on issues", () => {
    const schema = makeSchema(() => ({
      issues: [{ message: "Required", path: ["X"] }],
    }));
    expect(throwMessage(() => validateEnvSync(schema, {}))).toBe(
      "[envault] Environment validation failed:\n  - X: Required",
    );
  });
});
