// Test stand-in for "gpui-kit".
import { el } from "./el.mjs";

export class View {}
export const div = () => el("div");
export const svg = path => el("svg", path);
export const image = path => el("image", path);
export const uniform_list = (id, count, key, render) => el("uniform_list", id, count, key, render);

function builder(kind, width) {
  const ops = [[kind, width]];
  const b = new Proxy({}, {
    get(_t, key) {
      if (key === "build") return () => ({ ops });
      return (...a) => { ops.push([key, ...a]); return b; };
    },
  });
  return b;
}
export const PathBuilder = { fill: () => builder("fill"), stroke: width => builder("stroke", width) };
export const Background = {
  solid: c => ({ solid: c }), stop: (c, p) => ({ c, p }), linear_gradient: (...a) => ({ gradient: a }),
  pattern_slash: (...a) => ({ pattern: a }), checkerboard: (...a) => ({ checker: a }),
};
