import http from "node:http";
import { orders } from "./routes/orders.js";

const port = Number(process.env.PORT ?? 3000);

http.createServer(async (req, res) => {
  if (req.url?.startsWith("/orders")) return orders(req, res);
  res.writeHead(404).end();
}).listen(port, () => console.log(`orvane-api listening on http://localhost:${port}`));
