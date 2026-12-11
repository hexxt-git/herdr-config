import { test } from "node:test";
import assert from "node:assert";
import { refundAll } from "../src/routes/orders.js";

test("a full refund returns everything captured", () => {
  const order = refundAll({ captured: 4500, refunded: 0, status: "paid" });
  assert.equal(order.refunded, 4500);
  assert.equal(order.status, "refunded");
});
