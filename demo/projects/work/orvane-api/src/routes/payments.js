import { orders, payments } from "../lib/store.js";
import { json, readBody } from "../lib/http.js";

// Captures an order's payment once the card provider confirms it.
export async function capture(req, res) {
  const { order: id, amount } = await readBody(req);
  const order = orders.get(id);
  if (!order) return json(res, 404, { error: "not found" });
  if (order.status !== "pending") return json(res, 409, { error: `order is ${order.status}` });
  order.captured = amount;
  order.status = "paid";
  payments.push({ order: id, amount, at: new Date().toISOString() });
  return json(res, 200, order);
}
