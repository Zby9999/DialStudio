// The page's half of the dev proxy (index.ts): the same Subject file bridge the Vite plugin gives its
// pages (subjectBridgeCode in ../vite/client.ts), over HTTP instead of Vite's HMR socket. The proxy
// inlines it at the top of every page's <head>, so it runs before the page's own scripts and the
// files are there before any panel registers.
//
//   page → proxy: POST WRITE_PATH, `{ event, data }`, one at a time in the order sent
//                 (the server refuses a write whose base is out of date, so order matters as it does on a socket);
//   proxy → page: an EventSource on EVENTS_PATH, one `{ event, data }` per message. Each time it opens, the page
//                 asks for every Subject file (SUBJECT_SYNC_EVENT, by POST like a write); the answer comes to every
//                 page over the EventSource, addressed to the one that asked.
import { subjectBridgeCode } from '../vite/client';
import { WORKBENCH_PATH } from '../workbench/protocol';

export const EVENTS_PATH = `/${WORKBENCH_PATH}/events`;
export const WRITE_PATH = `/${WORKBENCH_PATH}/write`;
/** Sent when a served site's own files change (`mallestudio serve` only): the page reloads, as a bundler's dev server would. */
export const SOURCE_CHANGED_EVENT = 'dialstudio:source-changed';

export function proxyClientCode(subjects: Record<string, string>): string {
  return `(() => {
if (typeof window === 'undefined' || typeof EventSource !== 'function') return;
const channel = (() => {
  const listeners = new Map();
  const ready = [];
  // Only a live bridge calls ready(). Captures take no persistent HTTP connection.
  const connect = () => {
    const events = new EventSource(${JSON.stringify(EVENTS_PATH)});
    // Open: the server now sends this page every change. Also after a reconnect (the proxy restarted).
    events.onopen = () => { for (const listener of ready) listener(); };
    events.onmessage = (message) => {
      let parsed;
      try { parsed = JSON.parse(message.data); } catch { return; }
      for (const listener of listeners.get(parsed && parsed.event) || []) listener(parsed.data);
    };
  };
  // One write in flight at a time, so they land in the order sent. While the page is leaving, a write goes at
  // once (keepalive), since a chained one would never start.
  let chain = Promise.resolve();
  let leaving = false;
  window.addEventListener('pagehide', () => { leaving = true; });
  window.addEventListener('pageshow', () => { leaving = false; });
  const post = (body, batch) => fetch(${JSON.stringify(WRITE_PATH)}, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(batch && { 'x-dialstudio-batch': '1' }) },
    body,
    credentials: 'same-origin',
    cache: 'no-store',
    keepalive: body.length < 60000,
  }).then(response => {
    if (response.status === 413) console.error('[mallestudio] This selection is too large for the proxy. Changes were not saved.');
  }, () => {});
  return {
    send(event, data) {
      const body = JSON.stringify({ event, data });
      const batch = Array.isArray(data.edits);
      if (leaving) post(body, batch);
      else chain = chain.then(() => post(body, batch));
    },
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(listener);
    },
    ready(listener) {
      ready.push(listener);
      if (ready.length === 1) connect();
    },
  };
})();
channel.on(${JSON.stringify(SOURCE_CHANGED_EVENT)}, () => window.location.reload());
${subjectBridgeCode(subjects)}
})();
document.currentScript?.remove();
`;
}
