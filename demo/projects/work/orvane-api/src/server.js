import http from "node:http";
import { authorized } from "./middleware/auth.js";
import { orders } from "./routes/orders.js";
import { customers } from "./routes/customers.js";
import { capture } from "./routes/payments.js";

const port = Number(process.env.PORT ?? 3000);

http.createServer(async (req, res) => {
  if (!authorized(req)) return res.writeHead(401).end();
  if (req.url === "/health") return res.writeHead(200).end("ok");
  if (req.url?.startsWith("/orders")) return orders(req, res);
  if (req.url?.startsWith("/customers")) return customers(req, res);
  if (req.url === "/payments/capture" && req.method === "POST") return capture(req, res);
  res.writeHead(404).end();
}).listen(port, () => console.log(`orvane-api listening on http://localhost:${port}`));
