type Line = { name: string; price: number; quantity: number };

export function CheckoutSummary({ lines, shipping }: { lines: Line[]; shipping: number }) {
  const subtotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  return (
    <aside className="summary">
      <h2>Order summary</h2>
      {lines.map((line) => (
        <div key={line.name} className="line">
          <span>{line.name} × {line.quantity}</span>
          <span>{money(line.price * line.quantity)}</span>
        </div>
      ))}
      <div className="line">
        <span>Shipping</span>
        <span>{shipping ? money(shipping) : "Free"}</span>
      </div>
      <div className="total">
        <span>Total</span>
        <span>{money(subtotal + shipping)}</span>
      </div>
    </aside>
  );
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
