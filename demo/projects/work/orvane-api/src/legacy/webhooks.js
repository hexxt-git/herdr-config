// The old provider's webhooks. Nothing has called these since the move to capture().
export function onCharge(event) {
  console.warn("legacy webhook ignored", event.type);
}
