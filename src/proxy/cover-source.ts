// Forwarded routes need not have a corresponding file. Fingerprint the actual
// response as it streams, before inserting the bridge. Keep the request URL
// on this host only. Discarding a receipt simply makes the next lookup miss.
import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';

function fingerprint(reply: IncomingMessage, done: (hash?: string) => void) {
  const digest = createHash('sha256').update(reply.headers['content-type'] ?? '');
  reply.on('data', chunk => digest.update(chunk));
  reply.on('end', () => done(reply.complete && reply.statusCode === 200 && !reply.headers['set-cookie']
    ? digest.digest('hex') : undefined));
}

export function forwardedSources() {
  const records = new Map<string, { url: string; accept: string; dest: string; hash: string }>();
  return {
    observe(req: IncomingMessage, reply: IncomingMessage, headers: OutgoingHttpHeaders) {
      const url = req.url;
      const dest = req.headers['sec-fetch-dest'];
      // Only replay normal page and subresource GETs. API requests, partial
      // streams and authenticated responses cannot be checked this way.
      if (!url?.startsWith('/') || req.method !== 'GET' || reply.statusCode !== 200 || req.headers.authorization ||
          req.headers.cookie || reply.headers['set-cookie'] || typeof dest !== 'string' ||
          !['iframe', 'script', 'style', 'font', 'image'].includes(dest)) return;
      const id = 'proxy-' + randomUUID();
      const accept = req.headers.accept ?? '*/*';
      headers['server-timing'] = ['dialstudio;desc=' + id, reply.headers['server-timing']].filter(Boolean).join(', ');
      fingerprint(reply, hash => {
        if (!hash) return;
        if (records.size >= 4096) records.delete(records.keys().next().value!);
        records.set(id, { url, accept, dest, hash });
      });
    },
    lookup(id: string) {
      const prior = records.get(id);
      if (!prior) return;
      return {
        url: prior.url,
        headers: { accept: prior.accept, 'sec-fetch-dest': prior.dest },
        verify(reply: IncomingMessage, res: ServerResponse) {
          reply.on('error', () => res.destroy());
          fingerprint(reply, hash => {
            if (hash === prior.hash) res.setHeader('Server-Timing', 'dialstudio;desc=' + id);
            res.writeHead(204).end();
          });
        },
      };
    },
  };
}
