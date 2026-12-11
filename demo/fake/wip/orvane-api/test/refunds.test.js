import { test } from "node:test";
import assert from "node:assert";
import { refund } from "../src/routes/orders.js";

test("a partial refund leaves the rest", () => {
  const order = refund({ captured: 1000, refunded: 0 }, 400);
  assert.equal(order.status, "partially_refunded");
});

test("refunding more than is left fails", () => {
  assert.throws(() => refund({ captured: 1000, refunded: 800 }, 300), RangeError);
});
