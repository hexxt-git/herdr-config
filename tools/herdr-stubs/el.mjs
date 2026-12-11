// A stand-in element for tests: every builder method returns the element itself and is recorded, children
// are kept in order, and `when(cond, fn)` applies fn as GPUI's does. `textOf(el)` reads back the text a view
// would draw, in order, so a test can check what's shown and where.
// Style calls Herdr rejects at draw time without a number ("expected a number, got nil"), which its load
// check can't see: a test that draws a view fails here instead.
const NUMERIC = new Set(["w", "h", "size", "p", "px", "py", "pl", "pr", "pt", "pb", "m", "mx", "my", "ml", "mr", "mt", "mb",
  "gap", "rounded", "text_size", "opacity", "flex_grow", "flex_shrink", "min_w", "max_w", "min_h", "max_h",
  "top", "left", "right", "bottom", "line_height"]);

export function el(kind = "div", ...args) {
  const node = { kind, args, calls: [], kids: [] };
  const proxy = new Proxy(node, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === "then" || typeof key === "symbol") return undefined;
      return (...a) => {
        if (NUMERIC.has(key) && a[0] === undefined) throw new Error(`${key}() needs a value`);
        target.calls.push([key, a]);
        if (key === "child" || key === "children") for (const x of a.flat(Infinity)) if (x !== null && x !== undefined && x !== false) target.kids.push(x);
        if (key === "when" && a[0]) a[1](proxy);
        return proxy;
      };
    },
  });
  return proxy;
}

// The strings an element tree would show, depth first.
export function textOf(node, out = []) {
  if (node === null || node === undefined || node === false) return out;
  if (typeof node === "string" || typeof node === "number") { out.push(String(node)); return out; }
  for (const k of node.kids ?? []) textOf(k, out);
  return out;
}

// Elements in a tree that had `method` called with `value` as its first argument (e.g. id).
export function find(node, method, value, out = []) {
  if (!node || typeof node !== "object") return out;
  if ((node.calls ?? []).some(([k, a]) => k === method && (value === undefined || a[0] === value))) out.push(node);
  for (const k of node.kids ?? []) find(k, method, value, out);
  return out;
}
