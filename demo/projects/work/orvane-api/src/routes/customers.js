import { customers as store, orders } from "../lib/store.js";
import { json } from "../lib/http.js";

export async function customers(req, res) {
  const id = req.url.split("/")[2];
  if (!id) return json(res, 200, [...store.values()]);
  const customer = store.get(id);
  if (!customer) return json(res, 404, { error: "not found" });
  const history = [...orders.values()].filter((o) => o.customer === id);
  return json(res, 200, { ...customer, orders: history.map((o) => o.id) });
}
