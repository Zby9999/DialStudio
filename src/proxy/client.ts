// The page's half of the dev proxy (index.ts): the same Subject file bridge the Vite plugin gives its
// pages (subjectBridgeCode in ../vite/client.ts), over HTTP instead of Vite's HMR socket. The proxy
// inlines it at the top of every page's <head>, so it runs before the page's own scripts and the
// files are there before any panel registers.
//
//   page → proxy: POST WRITE_PATH, `{ event, data }`, one at a time in the order sent
//                 (the server refuses a write whose base is out of date, so order matters as it does on a socket);
//   proxy → page: an EventSource on EVENTS_PATH, one `{ event, data }` per message.
import { subjectBridgeCode } from '../vite/client';
import { WORKBENCH_PATH } from '../workbench/protocol';

export const EVENTS_PATH = `/${WORKBENCH_PATH}/events`;
export const WRITE_PATH = `/${WORKBENCH_PATH}/write`;
/** Sent when a served site's own files change (`dialstudio serve` only): the page reloads, as a bundler's dev server would. */
export const SOURCE_CHANGED_EVENT = 'dialstudio:source-changed';

export function proxyClientCode(subjects: Record<string, string>): string {
  return `(() => {
if (typeof window === 'undefined' || typeof EventSource !== 'function') return;
const channel = (() => {
  const listeners = new Map();
  const events = new EventSource(${JSON.stringify(EVENTS_PATH)});
  events.onmessage = (message) => {
    let parsed;
    try { parsed = JSON.parse(message.data); } catch { return; }
    for (const listener of listeners.get(parsed && parsed.event) || []) listener(parsed.data);
  };
  // One write in flight at a time, so they land in the order sent. While the page is leaving, a write goes at
  // once (keepalive), since a chained one would never start.
  let chain = Promise.resolve();
  let leaving = false;
  window.addEventListener('pagehide', () => { leaving = true; });
  window.addEventListener('pageshow', () => { leaving = false; });
  const post = (body) => fetch(${JSON.stringify(WRITE_PATH)}, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    credentials: 'same-origin',
    cache: 'no-store',
    keepalive: body.length < 60000,
  }).then(() => {}, () => {});
  return {
    send(event, data) {
      const body = JSON.stringify({ event, data });
      if (leaving) post(body);
      else chain = chain.then(() => post(body));
    },
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(listener);
    },
  };
})();
channel.on(${JSON.stringify(SOURCE_CHANGED_EVENT)}, () => window.location.reload());
${subjectBridgeCode(subjects)}
})();
document.currentScript?.remove();
`;
}
