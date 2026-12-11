// node --import ../../tools/register.mjs strip.test.mjs (npm test from the repo runs it)
// The change strip beside the editor: a mark must sit level with its lines and stay put when other changes
// come and go (it once jumped when a second change was made), and clicking it goes to that change.
import assert from "node:assert/strict";
import { state, theme } from "herdr";
import { find } from "herdr-test";
import { FileGit } from "./textgit.js";

state.settings.font_size = 10; // a line is 16 px tall
const gotos = [];
function strip({ total, changes, height = 800, wrap = false, lengths }) {
  const g = new FileGit({ v: {}, wrap, goto: line => gotos.push(line) });
  Object.assign(g, { total, changes, lengths });
  return { g, el: g.strip(theme(), height, 400) };
}
const marks = el => el.kids.map(k => ({ top: k.calls.find(c => c[0] === "top")[1][0], h: k.calls.find(c => c[0] === "h")[1][0] }));

{
  // A file shorter than the editor: marks sit on the line itself (16 px per line), not spread over the strip.
  const one = marks(strip({ total: 20, changes: [{ start: 5, count: 2, kind: "mod" }] }).el);
  assert.deepEqual(one, [{ top: 64, h: 32 }]);
  // Adding a change further down leaves the first where it was.
  const two = marks(strip({ total: 21, changes: [{ start: 5, count: 2, kind: "mod" }, { start: 18, count: 1, kind: "add" }] }).el);
  assert.equal(two[0].top, 64);
}

{
  // A long file is scaled to fit: the last line's mark is still inside the strip.
  const [last] = marks(strip({ total: 10000, changes: [{ start: 10000, count: 1, kind: "add" }], height: 500 }).el);
  assert.ok(last.top <= 498 && last.top > 490);
  // A deleted line is a thin tick, not a block.
  const [del] = marks(strip({ total: 100, changes: [{ start: 50, count: 0, kind: "del" }] }).el);
  assert.equal(del.h, 2);
}

{
  // With word wrap, a long line takes several rows, so a change after it sits lower than its line number says.
  const lengths = [400, 10, 10, 10];
  const plain = marks(strip({ total: 4, changes: [{ start: 3, count: 1, kind: "mod" }] }).el)[0].top;
  const wrapped = marks(strip({ total: 4, changes: [{ start: 3, count: 1, kind: "mod" }], wrap: true, lengths }).el)[0].top;
  assert.ok(wrapped > plain, `wrapped ${wrapped} should be below ${plain}`);
}

{
  // A click near a mark goes to that change's first line; a click elsewhere to the line under the pointer.
  const { el } = strip({ total: 20, changes: [{ start: 5, count: 2, kind: "mod" }] });
  const click = find(el, "on_mouse_down")[0].calls.find(c => c[0] === "on_mouse_down")[1][1];
  const cx = { notify() {} };
  click({ local_position: { y: 66 } }, cx);
  click({ local_position: { y: 16 * 12 + 3 } }, cx);
  assert.deepEqual(gotos, [5, 13]);
  // At 125% zoom the pointer position is in zoomed pixels.
  state.settings.zoom = 1.25;
  click({ local_position: { y: (16 * 12 + 3) * 1.25 } }, cx);
  assert.equal(gotos.at(-1), 13);
  state.settings.zoom = 1;
}

console.log("strip.test.mjs: ok");
