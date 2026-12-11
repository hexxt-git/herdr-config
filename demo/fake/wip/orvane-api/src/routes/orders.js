import { orders as store } from "../lib/store.js";
import { json, readBody } from "../lib/http.js";
import { parse } from "../lib/money.js";

export async function orders(req, res) {
  const [, , id, action] = req.url.split("/");
  if (!id) return json(res, 200, [...store.values()]);
  const order = store.get(id);
  if (!order) return json(res, 404, { error: "not found" });
  if (action === "refunds" && req.method === "POST") return refundRoute(req, res, order);
  return json(res, 200, order);
}

async function refundRoute(req, res, order) {
  try {
    const { amount } = await readBody(req);
    return json(res, 200, refund(order, parse(amount)));
  } catch (error) {
    return json(res, 422, { error: error.message });
  }
}

// Any amount up to what is left after earlier refunds.
export function refund(order, amount) {
  const left = order.captured - order.refunded;
  if (!(amount > 0) || amount > left) throw new RangeError("amount out of range");
  order.refunded += amount;
  order.status = order.refunded === order.captured ? "refunded" : "partially_refunded";
  return order;
}

export const refundAll = (order) => refund(order, order.captured - order.refunded);
