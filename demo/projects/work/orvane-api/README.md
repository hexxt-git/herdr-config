# orvane-api

Orders, payments and refunds for the Orvane storefront.

## Running

```sh
npm run dev     # http://localhost:3000
npm test
```

## Endpoints

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/orders` | Every order, newest first |
| `GET` | `/orders/:id` | One order |
| `POST` | `/orders/:id/refunds` | Refund part or all of a captured payment |

## Refunds

A refund can be any amount up to what is left after earlier refunds. Each one is
recorded on the order, and the order's status becomes `refunded` once nothing is left.

- [x] Full refunds
- [ ] Partial refunds
- [ ] Refund reasons in the dashboard
