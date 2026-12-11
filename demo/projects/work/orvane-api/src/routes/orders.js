const store = new Map([
  ["ord_1042", { id: "ord_1042", total: 12900, captured: 12900, refunded: 0, status: "paid" }],
  ["ord_1043", { id: "ord_1043", total: 4500, captured: 4500, refunded: 0, status: "paid" }],
]);

export async function orders(req, res) {
  const id = req.url.split("/")[2];
  if (!id) return json(res, 200, [...store.values()]);
  const order = store.get(id);
  return order ? json(res, 200, order) : json(res, 404, { error: "not found" });
}

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}
