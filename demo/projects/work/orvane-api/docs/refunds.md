# Refunds

Refunds return money from a captured payment. Amounts are integer cents.

- A refund can't exceed what is left after earlier refunds.
- The order's status is `partially_refunded` until nothing is left, then `refunded`.
- Refunds are final: there is no way to undo one.
