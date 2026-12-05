// A fixed aspect for the stage (Ticket #18; GLOSSARY: 舞台). The aspect is the page's, not a Subject's value: the page
// declares it on its own root element (`<html data-dialstudio-aspect="3:4">`), and the workbench's host page sizes the
// stage to it (src/workbench/host.tsx). The attribute can be written in the HTML; `useStageAspect` (React) and
// `setStageAspect` (vanilla) write it from code. A page opened directly ignores it.
import { warnOnce } from '../store/shared';
import { STAGE_ASPECT_ATTRIBUTE } from './protocol';

/** Width:height, as `"3:4"` or `"3/4"`, or width / height as a number (`0.75`). */
export type StageAspect = string | number;

/** Width / height of an aspect as written in the attribute, or null when it is not one. */
export function parseStageAspect(text: string | null | undefined): number | null {
  if (text == null) return null;
  const parts = text.split(/[:/]/);
  if (parts.length > 2 || parts.some((part) => part.trim() === '')) return null;
  const [width, height = 1] = parts.map(Number);
  const ratio = width / height;
  return width > 0 && height > 0 && Number.isFinite(ratio) ? ratio : null;
}

// What code declared, in order; the latest is on the root. `before` is what the HTML said before the first one.
const declared: { value: string }[] = [];
let before: string | null = null;

/** Declare the stage's aspect until the returned function runs. With several, the latest wins; once all are taken back, the root says what the HTML said. */
export function declareStageAspect(aspect: StageAspect | null | undefined): () => void {
  if (aspect == null || typeof document === 'undefined') return () => {};
  const value = String(aspect).trim();
  if (parseStageAspect(value) === null) {
    warnOnce(`the stage aspect is width:height, such as "3:4", or a number above 0; got ${JSON.stringify(aspect)}, so the stage keeps its size`);
    return () => {};
  }
  const entry = { value };
  if (!declared.length) before = document.documentElement.getAttribute(STAGE_ASPECT_ATTRIBUTE);
  declared.push(entry);
  writeRoot();
  return () => {
    const at = declared.indexOf(entry);
    if (at < 0) return;
    declared.splice(at, 1);
    writeRoot();
  };
}

function writeRoot(): void {
  const root = document.documentElement;
  const value = declared.length ? declared[declared.length - 1].value : before;
  if (value === null) root.removeAttribute(STAGE_ASPECT_ATTRIBUTE);
  else root.setAttribute(STAGE_ASPECT_ATTRIBUTE, value);
}
