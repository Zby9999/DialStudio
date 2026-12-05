// A fixed aspect for the stage (Ticket #18; GLOSSARY: Stage). The aspect is the page's, not a Subject's value: the page
// declares it on its own root element (`<html data-dialstudio-aspect="3:4">`), and the workbench's host page sizes the
// stage to it (src/workbench/host.tsx). The attribute can be written in the HTML; `useStageAspect` (React) and
// `setStageAspect` (vanilla) write it from code. A page opened directly ignores it.
import { warnOnce } from '../store/shared';
import { STAGE_ASPECT_ATTRIBUTE } from './protocol';

const ASPECT = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/;

/** Width / height of an aspect written width:height (`"3:4"`, `"1.91:1"`), or null when the text is not one. */
export function parseStageAspect(text: string | null | undefined): number | null {
  const match = text == null ? null : ASPECT.exec(text);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? width / height : null;
}

/** What is not an aspect is said so, and declares none. */
export function notAnAspect(text: string): string {
  return `the stage aspect is width:height, such as "3:4"; ${JSON.stringify(text)} is not one, so it declares none`;
}

// What code declared, in order; the latest is on the root. `htmlAspect` is what the HTML said before the first one.
const declared: { value: string }[] = [];
let htmlAspect: string | null = null;

/** Declare the stage's aspect until the returned function runs. With several, the latest wins; once all are taken back, the root says what the HTML said. */
export function declareStageAspect(aspect: string | null | undefined): () => void {
  if (aspect == null || typeof document === 'undefined') return () => {};
  if (parseStageAspect(aspect) === null) {
    warnOnce(notAnAspect(String(aspect)));
    return () => {};
  }
  const entry = { value: aspect.trim() };
  if (!declared.length) htmlAspect = document.documentElement.getAttribute(STAGE_ASPECT_ATTRIBUTE);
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
  const value = declared.length ? declared[declared.length - 1].value : htmlAspect;
  if (value === null) root.removeAttribute(STAGE_ASPECT_ATTRIBUTE);
  else root.setAttribute(STAGE_ASPECT_ATTRIBUTE, value);
}
