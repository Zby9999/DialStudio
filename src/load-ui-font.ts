import { UI_FONT_ATTRIBUTE, UI_FONT_HREF } from './ui-font';

/** Adds the interface font's stylesheet (src/ui-font.ts) to `doc` unless it is there already. Nothing without a document (SSR). */
export function loadUiFont(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): void {
  if (!doc?.head || doc.querySelector(`link[${UI_FONT_ATTRIBUTE}]`)) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = UI_FONT_HREF;
  link.setAttribute(UI_FONT_ATTRIBUTE, '');
  doc.head.append(link);
}
