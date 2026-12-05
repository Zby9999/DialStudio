/** Follows the values DialKit kept in this browser, from another page. */
export function followCard(apply: (values: unknown) => void) {
  const raw = localStorage.getItem("dialkit:card-zh");
  if (raw) apply(JSON.parse(raw).values);
}

export const DESCRIPTION = "The card re-opens in the dialkit panel while tuning.";
