// Forwarded routes need not have a corresponding file. Fingerprint the actual
// response as it streams, before inserting the bridge. Keep the request URL
// on this host only. Discarding a receipt simply makes the next lookup miss.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import { sourceTiming } from '../vite/cover-source';

function fingerprint(reply: IncomingMessage, done: (hash?: string) => void) {
  const digest = createHash('sha256').update(reply.headers['content-type'] ?? '');
  reply.on('data', chunk => digest.update(chunk));
  reply.on('end', () => done(reply.complete && reply.statusCode === 200 && !reply.headers['set-cookie']
    ? digest.digest('hex') : undefined));
}

// A stylesheet imported from JavaScript can be served as a cached module.
// Use a file stamp only as evidence against reuse. Never serve the file or
// derive an upstream URL from it. Routes without a local file still work.
function stylesheetStamp(root: string, url: string) {
  try {
    const parts = decodeURIComponent(url.split('?')[0]).split('/').filter(Boolean);
    if (!parts.at(-1)?.endsWith('.css') || parts.some(p => p.startsWith('.') || p.includes('\\'))) return;
    const file = path.join(root, ...parts);
    if (fs.realpathSync(file) === file && fs.statSync(file).isFile()) return sourceTiming(file);
  } catch { /* A forwarded route may not map to the project tree. */ }
}

export function forwardedSources(root: string) {
  const records = new Map<string, { url: string; accept: string; dest: string; hash: string; stamp?: string }>();
  return {
    observe(req: IncomingMessage, reply: IncomingMessage, headers: OutgoingHttpHeaders) {
      const url = req.url;
      const dest = req.headers['sec-fetch-dest'];
      // Only replay normal page and subresource GETs. API requests, partial
      // streams and authenticated responses cannot be checked this way.
      if (!url?.startsWith('/') || req.method !== 'GET' || reply.statusCode !== 200 || req.headers.authorization ||
          req.headers.cookie || reply.headers['set-cookie'] || typeof dest !== 'string' ||
          !['iframe', 'script', 'style', 'font', 'image'].includes(dest)) return;
      const stamp = dest === 'script' || dest === 'style' ? stylesheetStamp(root, url) : undefined;
      const id = 'proxy-' + randomUUID();
      const accept = req.headers.accept ?? '*/*';
      headers['server-timing'] = ['dialstudio;desc=' + id, reply.headers['server-timing']].filter(Boolean).join(', ');
      fingerprint(reply, hash => {
        if (!hash) return;
        if (records.size >= 4096) records.delete(records.keys().next().value!);
        records.set(id, { url, accept, dest, hash, stamp });
      });
    },
    lookup(id: string) {
      const prior = records.get(id);
      if (!prior) return;
      let backoff = 8;
      return {
        url: prior.url,
        headers: { accept: prior.accept, 'sec-fetch-dest': prior.dest },
        verify(reply: IncomingMessage, res: ServerResponse, replay: () => void) {
          reply.on('error', () => res.destroy());
          fingerprint(reply, hash => {
            if (res.destroyed) return;
            if (prior.stamp && prior.stamp !== stylesheetStamp(root, prior.url)) {
              // If the upstream watcher is behind disk, recheck only this
              // receipt. Give up within the browser's validation deadline.
              if (hash === prior.hash && backoff <= 256) {
                setTimeout(() => { if (!res.destroyed) replay(); }, backoff);
                backoff *= 2;
                return;
              }
              res.setHeader('Server-Timing', 'dialstudio;desc=changed');
            } else if (hash === prior.hash) res.setHeader('Server-Timing', 'dialstudio;desc=' + id);
            res.writeHead(204).end();
          });
        },
      };
    },
  };
}
