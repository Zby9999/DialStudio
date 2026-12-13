// The Work's own page supplies the pixels. A capture document uses the same first
// render as a live stage, with a read-only Subject bridge and no floating panel.
import { sourcesFor, type Picture } from './cover-cache';
import { createContext, destroyContext, domToJpeg, type Context } from 'modern-screenshot';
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
      if (signal.aborted || !doc?.body || doc.readyState !== 'complete' || doc.URL === 'about:blank') reject(new Error('The preview page did not load.'));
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

// Cloning a video seeks a second decoder and stretches the picture to the
// layout box. Draw the decoded frame at its natural aspect so object-fit still
// applies. Leave the decoder attached for the next Seed in a reusable page.
async function snapshotMovies(page: Document, restore: (() => void)[], signal: AbortSignal) {
  for (const movie of page.querySelectorAll('video')) {
    const style = page.defaultView!.getComputedStyle(movie);
    if (!movie.getClientRects().length || style.visibility === 'hidden' || style.opacity === '0') continue;
    const still = page.createElement('canvas');
    let source: HTMLVideoElement | HTMLImageElement = movie;
    if (movie.error || movie.readyState < movie.HAVE_CURRENT_DATA || !movie.videoWidth || !movie.videoHeight) {
      // Reject before publishing the revision if neither the frame nor its
      // poster can supply pixels. The next visit will try this Work again.
      if (!movie.poster) throw new Error('No video frame or poster available.');
      const poster = page.createElement('img');
      const cancel = () => poster.removeAttribute('src');
      signal.throwIfAborted();
      signal.addEventListener('abort', cancel, { once: true });
      try {
        poster.src = movie.poster;
        await poster.decode();
      } finally {
        signal.removeEventListener('abort', cancel);
      }
      source = poster;
    }
    still.width = 'videoWidth' in source ? source.videoWidth : source.naturalWidth;
    still.height = 'videoHeight' in source ? source.videoHeight : source.naturalHeight;
    still.getContext('2d')!.drawImage(source, 0, 0);
    for (const name of style) still.style.setProperty(name, style.getPropertyValue(name));
    const display = movie.style.display;
    const priority = movie.style.getPropertyPriority('display');
    movie.before(still);
    movie.style.setProperty('display', 'none', 'important');
    restore.push(() => {
      still.remove();
      movie.style.setProperty('display', display, priority);
    });
  }
}

// Keep only resource maps, never a document, canvas or clone. Identical
// @font-face text in different stylesheets can resolve to different URLs.
export type CaptureBatch = Map<string, Pick<Context, 'requests' | 'fontCssTexts' | 'defaultComputedStyles'>>;

export async function capture(doc: Document, edge: number, signal: AbortSignal, batch?: CaptureBatch, sources: Picture['sources'] = []): Promise<string> {
  const { innerWidth: width, innerHeight: height } = doc.defaultView!;
  const scale = Math.min(1, edge / Math.max(width, height));
  const backgroundColor = [doc.body, doc.documentElement].map(el => doc.defaultView!.getComputedStyle(el).backgroundColor)
    .find(color => color !== 'rgba(0, 0, 0, 0)') ?? '#fff';
  const timeout = 1800;
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
  const restore: (() => void)[] = [];
  try {
    await snapshotMovies(doc, restore, requestSignal);
    const context = await createContext(doc.body, {
      type: 'image/jpeg',
      // The renderer drops root margins. Without the page's own margin the cloned
      // body gets the browser's 8px inset, even for a full-bleed canvas.
      style: { margin: doc.defaultView!.getComputedStyle(doc.body).margin },
      onCreateForeignObjectSvg: batch ? shareImages : undefined,
      width, height, scale, quality: 0.92, backgroundColor, timeout,
      fetch: { requestInit: { cache: 'no-cache', signal: requestSignal } },
      filter: node => !(node.nodeType === 1 && (node as Element).matches('script, noscript, video, vite-error-overlay, nextjs-portal, .dialkit-timeline')),
    });
    const key = sources.length && JSON.stringify([doc.baseURI, sources.sort(), [...doc.styleSheets].map(sheet => sheet.href)]);
    if (batch && key) {
      const shared = batch.get(key);
      if (shared) Object.assign(context, shared);
      else batch.set(key, {
        requests: context.requests,
        fontCssTexts: context.fontCssTexts,
        defaultComputedStyles: context.defaultComputedStyles,
      });
    }
    let failed = false;
    context.log.warn = () => { failed = true; };
    try {
      const jpeg = await domToJpeg(context);
      if (batch && (failed || requestSignal.aborted)) {
        // A readable poster or fallback font may still make a usable
        // picture. Never persist it or reuse a failed embedding.
        if (key) batch.delete(key);
        sources.length = 0;
      }
      return jpeg;
    } finally {
      context.requests = new Map();
      context.fontCssTexts = new Map();
      context.defaultComputedStyles = new Map();
      destroyContext(context);
    }
  } finally {
    for (const reset of restore) reset();
  }
}

// Page load can precede a font request, a video seek or the first render of a scene.
// The author can hold capture until the drawing is complete. Use the host's clock
// so discarding the frame cannot strand a waiter in a detached document.
export function drawingDeadline() {
  return Date.now() + 15000;
}

export async function waitForArtwork(page: Document, host: Window, signal: AbortSignal, deadline: number, phase: 'fonts' | 'scene' = 'scene') {
  while (!signal.aborted) {
    await paint(host);
    if (signal.aborted) return;
    if (Date.now() >= deadline) throw new Error('The artwork did not finish drawing.');
    if (phase === 'fonts') {
      if (page.fonts.status === 'loaded') return;
      continue;
    }
    const loading = page.documentElement.hasAttribute('data-dialstudio-loading');
    let decoding = false;
    for (const video of page.querySelectorAll('video')) {
      if (!video.currentSrc || video.error || !video.getClientRects().length) continue;
      if (video.seeking) decoding = true;
      if (video.readyState < video.HAVE_CURRENT_DATA && !video.poster) {
        // A paused, posterless movie can defer even its first frame indefinitely.
        if (video.preload !== 'auto') video.preload = 'auto';
        decoding = true;
      }
    }
    if (!loading && !decoding && page.fonts.status === 'loaded') return;
  }
}

export async function workCover(doc: Document, work: Work, signal: AbortSignal, batch: CaptureBatch, release: () => void) {
  const fixed = parseStageAspect(work.aspect);
  const size = sizeFor(fixed ?? 16 / 10, 1024);
  const frame = previewPage(doc, work, size.width, size.height);
  const ready = loaded(frame, signal);
  const remove = () => frame.remove();
  signal.addEventListener('abort', remove, { once: true });
  doc.body.append(frame);
  let page: Document | undefined;
  try {
    page = await ready;
    // An interrupted first read is read-only too, but its defaults must never
    // replace a real Cover. The queue will retry after removing this frame.
    if (frame.dataset.dialstudioSnapshot === 'retrying') return;
    if (frame.dataset.dialstudioSnapshot === 'withdrawn') throw new Error('Work withdrawn.');
    const deadline = drawingDeadline();
    await waitForArtwork(page, doc.defaultView!, signal, deadline);
    if (signal.aborted) return;
    const aspect = parseStageAspect(page.documentElement.getAttribute(STAGE_ASPECT_ATTRIBUTE)) ?? fixed ?? 16 / 10;
    const dimensions = sizeFor(aspect, 1024);
    if (dimensions.width !== size.width || dimensions.height !== size.height) {
      frame.width = String(dimensions.width);
      frame.height = String(dimensions.height);
      await waitForArtwork(page, doc.defaultView!, signal, deadline);
      if (signal.aborted) return;
    }
    if (page !== frame.contentDocument) return;
    if (!page.querySelector('canvas, video')) release();
    const sources = sourcesFor(page);
    const src = await capture(page, 768, signal, batch, sources);
    if (page.documentElement.hasAttribute('data-dialstudio-loading') || page !== frame.contentDocument) return;
    const reusable = frame.dataset.dialstudioWorker === undefined;
    return { src, aspect, sources, revision: frame.dataset.dialstudioRevision, reusable };
  } catch (error) {
    // A development server can replace the document mid-snapshot.
    if (!page || page === frame.contentDocument) throw error;
  } finally {
    signal.removeEventListener('abort', remove);
    remove();
  }
}

// A repeated raster otherwise expands to several copies of its complete
// base64 payload in the serialized SVG. Keep one lossless source per clone.
function shareImages(svg: SVGSVGElement) {
  const groups = new Map<string, HTMLImageElement[]>();
  for (const image of svg.querySelectorAll('img')) {
    const src = image.getAttribute('src');
    if (!src || src.length < 65536 || image.srcset || image.style.content || image.closest('picture') ||
        !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(src)) continue;
    const group = groups.get(src) ?? [];
    group.push(image);
    groups.set(src, group);
  }
  let index = 0;
  for (const [src, images] of groups) {
    if (images.length < 2) continue;
    const name = 'dialstudio-raster-' + index++;
    if (svg.getElementsByClassName(name).length) continue;
    const style = svg.ownerDocument.createElementNS(svg.namespaceURI, 'style');
    style.textContent = '.' + name + ' { content: url("' + src + '") !important }';
    svg.prepend(style);
    for (const image of images) {
      image.removeAttribute('src');
      image.classList.add(name);
    }
  }
}
