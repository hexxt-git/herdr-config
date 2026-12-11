// `node --import ./tools/register.mjs some.test.mjs`: lets a test import mod files that use Herdr's modules
// ("herdr", "gpui-kit", "gpui-base"), which then get the stand-ins in tools/herdr-stubs; "herdr-test" gives
// tests textOf/find to read what a view drew. Also gives tests the per-mod localStorage Herdr provides.
import { register } from "node:module";

const stubs = new URL("./herdr-stubs/", import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
  const map = { herdr: "herdr.mjs", "gpui-kit": "gpui-kit.mjs", "gpui-base": "gpui-base.mjs", "herdr-test": "el.mjs", "fs/promises": "fs.mjs" };
  export async function resolve(specifier, context, next) {
    if (map[specifier]) return { url: ${JSON.stringify(stubs)} + map[specifier], shortCircuit: true };
    return next(specifier, context);
  }
`)}`);

const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: k => { store.delete(k); },
  clear: () => store.clear(),
};
