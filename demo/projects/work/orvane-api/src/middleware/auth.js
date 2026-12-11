// Every request but the health check needs the shared API key.
export function authorized(req) {
  if (req.url === "/health") return true;
  return req.headers.authorization === `Bearer ${process.env.ORVANE_API_KEY}`;
}
