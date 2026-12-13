/** A single grammar for the manifest and the stage's aspect attribute. */
export function parseAspect(text: unknown) {
  if (typeof text !== 'string') return null;
  const match = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!match) return null;
  const ratio = Number(match[1]) / Number(match[2]);
  if (!Number.isFinite(ratio) || ratio <= 0) return null;
  return { normalized: match[1] + ':' + match[2], ratio };
}
