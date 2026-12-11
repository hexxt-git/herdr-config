import { orders as store } from "../lib/store.js";
import { json } from "../lib/http.js";

export async function orders(req, res) {
  const id = req.url.split("/")[2];
  if (!id) return json(res, 200, [...store.values()]);
  const order = store.get(id);
  return order ? json(res, 200, order) : json(res, 404, { error: "not found" });
}

// Full refunds only: the whole captured amount goes back.
export function refundAll(order) {
  order.refunded = order.captured;
  order.status = "refunded";
  return order;
}
