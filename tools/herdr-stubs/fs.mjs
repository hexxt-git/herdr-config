// Test stand-in for Herdr's "fs/promises", which adds exists() to Node's.
import { access } from "node:fs/promises";
export * from "node:fs/promises";
export const exists = path => access(path).then(() => true, () => false);
