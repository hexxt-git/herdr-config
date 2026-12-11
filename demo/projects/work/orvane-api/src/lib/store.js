// In-memory orders, payments and customers: enough for local development and tests.
export const orders = new Map([
  ["ord_1042", { id: "ord_1042", customer: "cus_88", total: 12900, captured: 12900, refunded: 0, status: "paid" }],
  ["ord_1043", { id: "ord_1043", customer: "cus_91", total: 4500, captured: 4500, refunded: 0, status: "paid" }],
  ["ord_1044", { id: "ord_1044", customer: "cus_88", total: 23800, captured: 0, refunded: 0, status: "pending" }],
]);

export const customers = new Map([
  ["cus_88", { id: "cus_88", name: "Mina Ortega", email: "mina@example.com" }],
  ["cus_91", { id: "cus_91", name: "Jonas Weber", email: "jonas@example.com" }],
]);

export const payments = [];
