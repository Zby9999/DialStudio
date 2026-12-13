// The Work's own page supplies the pixels. A capture document uses the same first
// render as a live stage, with a read-only Subject bridge and no floating panel.
import { domToJpeg } from 'modern-screenshot';
import { STAGE_ATTRIBUTE, STAGE_ASPECT_ATTRIBUTE } from './protocol';
import { parseStageAspect } from './aspect';

import type { StudioWork as Work } from '../studio/types';

export function previewPage(doc: Document, work: { id?: string; url: string }, width: number, height: number) {
  const frame = doc.createElement('iframe');
  frame.setAttribute(STAGE_ATTRIBUTE, '');
  frame.setAttribute('data-dialstudio-preview', '');
  if (work.id) frame.dataset.dialstudioWork = work.id;
  frame.inert = true;
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.className = 'dialstudio-capture';
  frame.width = String(Math.max(1, Math.round(width)));
  frame.height = String(Math.max(1, Math.round(height)));
  frame.src = work.url;
  return frame;
}

export function loaded(frame: HTMLIFrameElement, signal: AbortSignal): Promise<Document> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(), 12000);
    function finish() {
      clearTimeout(timer);
      frame.removeEventListener('load', finish);
      signal.removeEventListener('abort', finish);
      const doc = frame.contentDocument;
      if (signal.aborted || !doc?.body || doc.URL === 'about:blank') reject(new Error('The preview page did not load.'));
      else resolve(doc);
    }
    if (signal.aborted) return finish();
    frame.addEventListener('load', finish);
    signal.addEventListener('abort', finish);
  });
}

export const paint = (win: Window) => new Promise<void>(resolve =>
  win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve())));

export function sizeFor(aspect: number, edge: number) {
  return { width: Math.max(1, Math.round(edge * Math.min(1, aspect))), height: Math.max(1, Math.round(edge / Math.max(1, aspect))) };
}

export async function capture(doc: Document, edge: number): Promise<string> {
  const { innerWidth: width, innerHeight: height } = doc.defaultView!;
  const scale = Math.min(1, edge / Math.max(width, height));
  const backgroundColor = [doc.body, doc.documentElement].map(el => doc.defaultView!.getComputedStyle(el).backgroundColor)
    .find(color => color !== 'rgba(0, 0, 0, 0)') ?? '#fff';
  return domToJpeg(doc.body, {
    width, height, scale, quality: 0.92, backgroundColor, timeout: 1800,
    filter: node => !(node.nodeType === 1 && (node as Element).matches('script, noscript, vite-error-overlay, nextjs-portal, .dialkit-timeline')),
  });
}

export async function workCover(doc: Document, work: Work, signal: AbortSignal) {
  const fixed = parseStageAspect(work.aspect);
  const size = sizeFor(fixed ?? 16 / 10, 1024);
  const frame = previewPage(doc, work, size.width, size.height);
  const ready = loaded(frame, signal);
  const remove = () => frame.remove();
  signal.addEventListener('abort', remove, { once: true });
  doc.body.append(frame);
  try {
    const page = await ready;
    // An interrupted first read is read-only too, but its defaults must never
    // replace a real Cover. The queue will retry after removing this frame.
    if (frame.dataset.dialstudioSnapshot === 'retrying') return;
    if (frame.dataset.dialstudioSnapshot === 'withdrawn') throw new Error('Work withdrawn.');
    const aspect = parseStageAspect(page.documentElement.getAttribute(STAGE_ASPECT_ATTRIBUTE)) ?? fixed ?? 16 / 10;
    const dimensions = sizeFor(aspect, 1024);
    frame.width = String(dimensions.width);
    frame.height = String(dimensions.height);
    await paint(doc.defaultView!);
    if (signal.aborted) return;
    return { src: await capture(page, 768), aspect, revision: frame.dataset.dialstudioRevision };
  } finally {
    signal.removeEventListener('abort', remove);
    remove();
  }
}
