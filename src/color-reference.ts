// How a color control keeps a chosen color token (Ticket #23): the reference `var(--name)`. No DOM here, so the
// command line shares it with the page (src/color-tokens.ts reads the tokens themselves).

const REFERENCE = /^var\(\s*(--[A-Za-z0-9_-]+)\s*\)$/;
const NAME = /^--[A-Za-z0-9_-]+$/;

/** The value a token is kept as. */
export function tokenReference(name: string): string {
  return `var(${name})`;
}

/** The token a value refers to (`var(--brand)` → `--brand`), or null when it is not a reference. */
export function referencedToken(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return REFERENCE.exec(value.trim())?.[1] ?? null;
}

/** A token name as typed: `--brand` or `var(--brand)`. Null when it is neither. */
export function tokenNameOf(text: string): string | null {
  const trimmed = text.trim();
  return NAME.test(trimmed) ? trimmed : referencedToken(trimmed);
}

