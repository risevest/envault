import type { StandardSchemaV1 } from "../src/types.js";

/** Build a minimal Standard Schema from a validate function. */
export function makeSchema(
  validate: StandardSchemaV1["~standard"]["validate"],
  vendor = "test",
): StandardSchemaV1 {
  return { "~standard": { version: 1, vendor, validate } };
}

/** Run `fn`, returning the thrown error's message. Fails if it does not throw. */
export function throwMessage(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected the function to throw, but it did not");
}

/** Await `promise`, returning the rejection message. Fails if it resolves. */
export async function rejectMessage(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected the promise to reject, but it resolved");
}
