import fs from "node:fs";
import path from "node:path";

/**
 * Write `content` to `filePath` only when it differs from what is already
 * there, creating parent directories as needed. Returns whether a write
 * happened — avoids touching mtimes and re-triggering file watchers.
 */
export function writeIfChanged(filePath: string, content: string): boolean {
  try {
    if (fs.readFileSync(filePath, "utf8") === content) return false;
  } catch {
    // File does not exist yet — fall through and write it.
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
  return true;
}
