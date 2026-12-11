// Amounts are integer cents everywhere; these only format and parse at the edges.
export function format(cents, currency = "EUR") {
  return new Intl.NumberFormat("en-IE", { style: "currency", currency }).format(cents / 100);
}

export function parse(value) {
  const cents = Math.round(Number(value) * 100);
  if (!Number.isFinite(cents) || cents < 0) throw new TypeError(`not an amount: ${value}`);
  return cents;
}
