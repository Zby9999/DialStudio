// The dev proxy (docs/adr/0004): the workbench and current-value files for projects whose dev server is
// not Vite. One small HTTP server on this computer that
//   - serves the workbench's host page at /__dialstudio, the same files the Vite plugin serves;
//   - keeps every Subject's file under `dialstudio/` (../vite/subject-files.ts, shared with Vite): pages
//     write through it and hear about changes made elsewhere (`mallestudio set`, a person, git) through it;
//   - puts the page half of that (client.ts) at the top of every HTML page it passes on;
//   - and for everything else either forwards the request, WebSocket upgrades included, to the project's
//     own dev server (Next.js: withDialKit starts it next to `next dev`), or serves the folder's files
//     itself (a site with no bundler: `mallestudio serve`). Such a site has no hot update, so when one of its
//     files changes (an edit, or `mallestudio add` declaring a control) its open pages reload (watchServedFiles).
// The host page and the page then come from one origin, so the host page reaches the page's store directly.
//
// Who may use it: the server listens on loopback only, refuses a peer that is not this computer and a Host
// that is not a loopback name (DNS rebinding), and takes a write only from a page of its own origin.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { consoleLogger, isLoopback, type Logger } from '../host/shared';
import { answerSubjectSync, keepSubjectWrite, parseSubjectWrite, type SubjectFiles } from '../vite/subject-files';
import { WORKBENCH_FILES, workbenchHtml } from '../workbench/html';
import { WORKBENCH_PATH } from '../workbench/protocol';
import { forwardedSources } from './cover-source';
import { sourceTiming } from '../vite/cover-source';
import { createStudioHost } from '../vite/studio';
import { MAX_SUBJECT_FILE, STUDIO_DIR, SUBJECT_CHANGED_EVENT, SUBJECT_SNAPSHOT_EVENT, SUBJECT_SYNC_EVENT, SUBJECT_WRITE_EVENT, isLoopbackHostname } from '../writer/protocol';

/** The largest write body: a Subject file as a JSON string inside the message (escaping can double it), plus the envelope. */
const MAX_WRITE_BODY = MAX_SUBJECT_FILE * 2 + 4096;
// A selection carries both the old and new texts of every Subject. Bound
// memory per request independently of the file count claimed by a client.
// parseSubjectWrite still checks each individual Subject.
const MAX_BATCH_BODY = 64 * 1024 * 1024;
import { EVENTS_PATH, SOURCE_CHANGED_EVENT, WRITE_PATH, proxyClientCode } from './client';

export interface DevProxyOptions {
  /** Project root: the Subject files are in its `dialstudio/` folder. */
  root: string;
  /** Port on this computer's loopback addresses. 0 or unset: a free one. A busy port is an error. */
  port?: number;
  /** Forward everything that is not the workbench's to this dev server (on 127.0.0.1, else ::1). */
  target?: { port: number };
  /** Or serve this folder's files (a site with no bundler). Exactly one of `target` and `serve`. */
  serve?: string;
  logger?: Logger;
}

export interface DevProxy {
  port: number;
  /** http://localhost:<port> */
  origin: string;
  /** The workbench's address. */
  workbench: string;
  close(): Promise<void>;
}

const PREFIX = `/${WORKBENCH_PATH}`;
/** How much of an HTML response is held back looking for <head> before it passes through unchanged. */
const HEAD_WINDOW = 64 * 1024;
const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer']);
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.htm': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.cjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.map': 'application/json', '.txt': 'text/plain', '.xml': 'application/xml',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.bmp': 'image/bmp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.riv': 'application/octet-stream',
};

declare const __dirname: string | undefined;
/** This package's dist/, in either module format (this file is built into dist/host/). */
const distDir = () => path.resolve(typeof __dirname === 'string' ? __dirname : path.dirname(fileURLToPath(import.meta.url)), '..');

/** Where the page half goes: after <head ...>, else after <html ...>, else after the doctype, else first. */
export function injectionPoint(html: string): number {
  for (const pattern of [/<head(?:\s[^>]*)?>/i, /<html(?:\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    const m = pattern.exec(html);
    if (m) return m.index + m[0].length;
  }
  return 0;
}

export async function startDevProxy(options: DevProxyOptions): Promise<DevProxy> {
  if (!options.target === !options.serve) throw new Error('mallestudio proxy: give either target or serve');
  const logger = options.logger ?? consoleLogger;
  const root = path.resolve(options.root);
  const served = options.serve ? fs.realpathSync(path.resolve(options.serve)) : null;
  const streams = new Set<http.ServerResponse>();
  let port = 0;

  const broadcast = (event: string, data: unknown) => {
    const line = `data: ${JSON.stringify({ event, data })}\n\n`;
    for (const stream of streams) stream.write(line);
  };
  const studio = createStudioHost(root, watchSubjectFiles, (work, change) => {
    if (change) broadcast(SUBJECT_CHANGED_EVENT, { work, from: null, ...change });
  }, served);
  const stopWatchingSite = served ? watchServedFiles(served, path.join(root, STUDIO_DIR), logger, () => broadcast(SOURCE_CHANGED_EVENT, null)) : () => {};
  const keepAlive = setInterval(() => {
    for (const stream of streams) stream.write(': keep-alive\n\n');
  }, 25_000);
  keepAlive.unref();

  /** A loopback peer asking for a loopback name of this server; anything else is refused before it is read. */
  const allowed = (req: http.IncomingMessage): boolean => {
    if (!isLoopback(req.socket.remoteAddress)) return false;
    const host = req.headers.host;
    if (!host) return false;
    let url: URL;
    try {
      url = new URL(`http://${host}`);
    } catch {
      return false;
    }
    return isLoopbackHostname(url.hostname) && Number(url.port || 80) === port;
  };

  const sources = forwardedSources(fs.realpathSync(root));
  const htmlPrelude = () => `<script>${proxyClientCode(studio.defaults())}</script>`;

  const server = http.createServer((req, res) => {
    if (!allowed(req)) {
      res.writeHead(421, { 'content-type': 'text/plain' }).end('dialstudio: only this computer, by a local address, may use this server\n');
      req.resume();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;
    if (pathname === PREFIX || pathname.startsWith(PREFIX + '/')) {
      handleOwn(req, res, url);
      return;
    }
    if (served) serveFile(req, res, served, pathname, url.search, htmlPrelude, logger);
    else forward(req, res, options.target!.port, htmlPrelude, logger, sources);
  });

  const handleOwn = (req: http.IncomingMessage, res: http.ServerResponse, { pathname, searchParams }: URL) => {
    const send = (status: number, type: string, body: string | Buffer) => {
      res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (pathname === EVENTS_PATH && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(': connected\n\n');
      streams.add(res);
      res.once('close', studio.connect());
      res.on('close', () => streams.delete(res));
      return;
    }
    if (pathname === WRITE_PATH) {
      receiveWrite(req, res);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    if (pathname === PREFIX || pathname === PREFIX + '/') {
      send(200, 'text/html', workbenchHtml('/'));
      return;
    }
    const name = pathname.slice(PREFIX.length + 1);
    if (options.target && name.startsWith('sources/') && req.method === 'HEAD' &&
        req.headers['x-dialstudio-check'] && req.headers['sec-fetch-site'] === 'same-origin') {
      forward(req, res, options.target.port, htmlPrelude, logger, sources, name.slice('sources/'.length));
      return;
    }
    if (studio.serve(name, req.method, res, { selected: searchParams.has('work'), only: searchParams.get('only') })) return;
    const entry = Object.hasOwn(WORKBENCH_FILES, name) ? WORKBENCH_FILES[name] : undefined;
    if (!entry) {
      res.writeHead(404).end();
      return;
    }
    fs.promises.readFile(path.join(distDir(), entry[0])).then((body) => send(200, entry[1], body), (error) => {
      logger.error(`[mallestudio] couldn't serve the workbench's ${entry[0]}: ${error instanceof Error ? error.message : error}`);
      res.writeHead(500).end();
    });
  };

  /** A page keeps a Subject's file: only a JSON POST from a page of this origin (a cross-site form or fetch is refused). */
  const receiveWrite = (req: http.IncomingMessage, res: http.ServerResponse) => {
    const origin = req.headers.origin;
    if (req.method !== 'POST' || !/^application\/json\b/i.test(req.headers['content-type'] ?? '') || !origin || origin !== `http://${req.headers.host}`) {
      logger.warn(`[mallestudio] refused a Subject write from ${origin ?? 'a request without an Origin'}`);
      res.writeHead(403).end();
      req.resume();
      return;
    }
    const limit = req.headers['x-dialstudio-batch'] === '1' ? MAX_BATCH_BODY : MAX_WRITE_BODY;
    const chunks: Buffer[] = [];
    let size = 0;
    let aborted = false;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit && !aborted) {
        aborted = true;
        res.writeHead(413, { connection: 'close' }).end();
        req.destroy();
      } else if (!aborted) chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      res.writeHead(204).end();
      let message: unknown;
      try {
        message = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        logger.warn('[mallestudio] ignored a Subject write that is not JSON');
        return;
      }
      const { event, data } = (message ?? {}) as { event?: unknown; data?: unknown };
      const files = studio.forMessage(data);
      if (!files) {
        logger.warn('[mallestudio] ignored a message for an unknown or unsafe Work');
        return;
      }
      if (event === SUBJECT_SYNC_EVENT) {
        // The EventSource carries no page id, so the answer goes to every page and only the one it names takes it.
        answerSubjectSync(files, data, (snapshot) => broadcast(SUBJECT_SNAPSHOT_EVENT, snapshot), (text) => logger.error(`[mallestudio] ${text}`));
        return;
      }
      const write = event === SUBJECT_WRITE_EVENT ? parseSubjectWrite(data, files.work) : `unknown event ${JSON.stringify(event)}`;
      if (typeof write === 'string') {
        logger.warn(`[mallestudio] ignored a Subject write: ${write}`);
        return;
      }
      keepSubjectWrite(files, write, (change) => studio.publish(files.work, change), (text) => logger.error(`[mallestudio] ${text}`));
    });
  };

  // WebSocket upgrades (Next's hot updates) go to the dev server as raw bytes.
  server.on('upgrade', (req: http.IncomingMessage, socket: net.Socket, head: Buffer) => {
    // A browser always sends Origin with a WebSocket: only this origin's pages may open one (another site's page
    // could otherwise reach the dev server's socket through here). Next checks its own origins too.
    const origin = req.headers.origin;
    if (!allowed(req) || !options.target || (req.url ?? '').startsWith(PREFIX) || (origin !== undefined && origin !== `http://${req.headers.host}`)) {
      socket.destroy();
      return;
    }
    connectTarget(options.target.port, (error, upstream) => {
      if (error || !upstream) {
        socket.destroy();
        return;
      }
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      upstream.write(lines.join('\r\n') + '\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(socket).pipe(upstream);
      const end = () => {
        upstream.destroy();
        socket.destroy();
      };
      upstream.on('error', end);
      socket.on('error', end);
      upstream.on('close', end);
      socket.on('close', end);
    });
  });

  const extra = await listenLoopback(server, options.port ?? 0);
  port = (server.address() as net.AddressInfo).port;
  const origin = `http://localhost:${port}`;
  return {
    port,
    origin,
    workbench: `${origin}${PREFIX}`,
    close: async () => {
      clearInterval(keepAlive);
      studio.close();
      stopWatchingSite();
      for (const stream of streams) stream.end();
      streams.clear();
      await Promise.all([server, ...extra].map((s) => new Promise<void>((resolve) => {
        s.close(() => resolve());
        s.closeAllConnections?.();
      })));
    },
  };
}

/**
 * Listen on 127.0.0.1 and, on the same port, ::1, so `localhost` reaches this server whichever address the browser
 * tries first (and never another server that holds the same port on the other one). With port 0, a port free on both.
 */
async function listenLoopback(server: http.Server, wanted: number): Promise<http.Server[]> {
  const listen = (s: http.Server, port: number, host: string) => new Promise<void>((resolve, reject) => {
    s.once('error', reject);
    s.listen(port, host, () => {
      s.off('error', reject);
      resolve();
    });
  });
  for (let attempt = 0; ; attempt++) {
    await listen(server, wanted, '127.0.0.1');
    const port = (server.address() as net.AddressInfo).port;
    const v6 = http.createServer();
    for (const event of ['request', 'upgrade'] as const) v6.on(event, (...args: unknown[]) => server.emit(event, ...args));
    try {
      await listen(v6, port, '::1');
      return [v6];
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // No IPv6 loopback on this machine: 127.0.0.1 alone is localhost.
      if (code === 'EADDRNOTAVAIL' || code === 'EAFNOSUPPORT') return [];
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (wanted || attempt >= 5) throw error;
    }
  }
}

/** A connection to the dev server: 127.0.0.1, else ::1 (a dev server bound to `localhost` may have only that). */
function connectTarget(port: number, done: (error: Error | null, socket?: net.Socket) => void): void {
  const attempt = (hosts: string[]) => {
    const socket = net.connect({ port, host: hosts[0] });
    socket.once('connect', () => done(null, socket));
    socket.once('error', (error) => {
      if (hosts.length > 1) attempt(hosts.slice(1));
      else done(error);
    });
  };
  attempt(['127.0.0.1', '::1']);
}

/** Whether this response is a page the browser shows (a navigation or the stage), as opposed to data fetched by a script. */
function isDocument(req: http.IncomingMessage, type: string | undefined): boolean {
  if (!/^text\/html\b/i.test(type ?? '')) return false;
  const dest = req.headers['sec-fetch-dest'];
  return !dest || dest === 'document' || dest === 'iframe' || dest === 'frame';
}

/** Pass `body` on, with `prelude` inserted at the injection point of its first HEAD_WINDOW bytes. */
function injectInto(body: NodeJS.ReadableStream & { destroy?(): void }, res: http.ServerResponse, prelude: () => string, logger: Logger): void {
  let held: Buffer[] = [];
  let heldSize = 0;
  let done = false;
  const release = (inject: boolean) => {
    done = true;
    const bytes = Buffer.concat(held);
    held = [];
    if (!inject) {
      res.write(bytes);
      return;
    }
    // latin1 keeps one character per byte, so the offset found is a byte offset: a character split across chunks stays whole.
    const at = injectionPoint(bytes.toString('latin1'));
    res.write(Buffer.concat([bytes.subarray(0, at), Buffer.from(prelude(), 'utf8'), bytes.subarray(at)]));
  };
  // The browser went away: stop reading.
  res.on('close', () => body.destroy?.());
  res.on('drain', () => body.resume());
  body.on('data', (chunk: Buffer) => {
    if (done) {
      if (!res.write(chunk)) body.pause();
      return;
    }
    held.push(chunk);
    heldSize += chunk.length;
    const text = Buffer.concat(held).toString('latin1');
    if (/<head(?:\s[^>]*)?>/i.test(text) || /<body[\s>]/i.test(text)) release(true);
    else if (heldSize > HEAD_WINDOW) release(false);
  });
  body.on('end', () => {
    if (!done) release(true);
    res.end();
  });
  body.on('error', (error: Error) => {
    logger.warn(`[mallestudio] a page broke off while passing it on: ${error.message}`);
    res.destroy();
  });
}

function forward(req: http.IncomingMessage, res: http.ServerResponse, port: number, prelude: () => string,
  logger: Logger, sources: ReturnType<typeof forwardedSources>, check?: string): void {
  const headers: http.OutgoingHttpHeaders = {};
  const prior = check === undefined ? undefined : sources.lookup(check);
  if (check !== undefined && (!prior || req.headers.cookie || req.headers.authorization)) {
    res.writeHead(204).end();
    return;
  }
  if (prior) {
    headers.host = req.headers.host;
    Object.assign(headers, prior.headers);
  } else {
    for (const [name, value] of Object.entries(req.headers)) {
      if (!HOP_BY_HOP.has(name)) headers[name] = value;
    }
  }
  // Uncompressed, so a page can take the page half; this is a dev server on this computer.
  headers['accept-encoding'] = 'identity';
  const send = (hosts: string[]) => {
    const upstream = http.request({ host: hosts[0], port, method: prior ? 'GET' : req.method, path: prior?.url ?? req.url, headers }, (reply) => {
      if (prior) return prior.verify(reply, res, () => send(hosts));
      const out: http.OutgoingHttpHeaders = {};
      for (const [name, value] of Object.entries(reply.headers)) {
        if (!HOP_BY_HOP.has(name)) out[name] = value;
      }
      sources.observe(req, reply, out);
      const type = reply.headers['content-type'];
      if (req.method !== 'HEAD' && isDocument(req, type) && !reply.headers['content-encoding']) {
        delete out['content-length'];
        res.writeHead(reply.statusCode ?? 502, reply.statusMessage, out);
        injectInto(reply, res, prelude, logger);
        return;
      }
      res.writeHead(reply.statusCode ?? 502, reply.statusMessage, out);
      reply.pipe(res);
    });
    upstream.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED' && hosts.length > 1 && !res.headersSent) {
        send(hosts.slice(1));
        return;
      }
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(`dialstudio: the dev server on port ${port} did not answer (${error.code ?? error.message})\n`);
      } else res.destroy();
      if (error.code !== 'ECONNRESET') logger.warn(`[mallestudio] could not reach the dev server on port ${port}: ${error.message}`);
    });
    if (prior) {
      const cancel = () => upstream.destroy();
      res.once('close', cancel);
      upstream.once('close', () => res.off('close', cancel));
      upstream.end();
    } else req.pipe(upstream);
  };
  send(['127.0.0.1', '::1']);
}

/** Ignore malformed or multipart ranges. Only a valid range with no matching bytes gets a 416. */
function byteRange(header: string, size: number): { start: number; end: number } | 'unsatisfiable' | undefined {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match) return;
  const [, first, last] = match;
  if (!first && !last) return;
  // Check the original bounds before rounding or clamping them to the file.
  if (first && last && BigInt(first) > BigInt(last)) return;
  const start = first ? Number(first) : Math.max(0, size - Number(last));
  if (start >= size) return 'unsatisfiable';
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  return { start, end };
}

/** A file of the served folder; a folder answers with its index.html. Dot-files and anything outside the folder are not served. */
function serveFile(req: http.IncomingMessage, res: http.ServerResponse, dir: string, pathname: string, search: string, prelude: () => string, logger: Logger): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }
  const notFound = () => {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : 'Not found\n');
  };
  let relative: string;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    notFound();
    return;
  }
  const segments = relative.split('/').filter(Boolean);
  if (segments.some((segment) => segment.startsWith('.') || segment.includes('\\') || segment.includes('\0'))) {
    notFound();
    return;
  }
  let file = path.join(dir, ...segments);
  let stat: fs.Stats;
  try {
    file = fs.realpathSync(file);
    if (file !== dir && !file.startsWith(dir + path.sep)) return notFound();
    stat = fs.statSync(file);
    if (stat.isDirectory()) {
      if (!pathname.endsWith('/')) {
        // Relative to the folder's own address: never a path that could read as another host (`//evil.example`).
        res.writeHead(301, { location: `${encodeURIComponent(segments[segments.length - 1] ?? '')}/${search}` }).end();
        return;
      }
      file = fs.realpathSync(path.join(file, 'index.html'));
      if (!file.startsWith(dir + path.sep)) return notFound();
      stat = fs.statSync(file);
    }
  } catch {
    notFound();
    return;
  }
  if (!stat.isFile()) return notFound();
  const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const textual = /^text\/|javascript|json|xml|svg/.test(type);
  const headers: http.OutgoingHttpHeaders = { 'content-type': textual ? `${type}; charset=utf-8` : type, 'cache-control': 'no-cache' };
  try { headers['server-timing'] = sourceTiming(file); } catch { return notFound(); }
  const document = isDocument(req, type);
  if (req.method !== 'HEAD' && document) {
    res.writeHead(200, headers);
    injectInto(fs.createReadStream(file), res, prelude, logger);
    return;
  }
  if (!document) headers['accept-ranges'] = 'bytes';
  // This server has no representation validators, so If-Range needs the complete file.
  const range = req.method === 'GET' && req.headers.range && !req.headers['if-range']
    ? byteRange(req.headers.range, stat.size) : undefined;
  if (range === 'unsatisfiable') {
    res.writeHead(416, { ...headers, 'content-range': `bytes */${stat.size}`, 'content-length': 0 }).end();
    return;
  }
  if (range) headers['content-range'] = `bytes ${range.start}-${range.end}/${stat.size}`;
  headers['content-length'] = range ? range.end - range.start + 1 : stat.size;
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(file, range);
  res.on('close', () => stream.destroy());
  stream.on('error', (error) => {
    logger.warn(`[mallestudio] couldn't read ${file}: ${error.message}`);
    res.destroy();
  }).pipe(res);
}

/**
 * Follow a served site's own files (not `dialstudio/`, dot-files, `node_modules` or files being written aside), and
 * call `onChange` once a burst of changes settles. Where the platform cannot watch a folder tree, nothing reloads.
 */
function watchServedFiles(dir: string, studio: string, logger: Logger, onChange: () => void): () => void {
  const off = (why: string) => logger.warn(`[mallestudio] pages won't reload when the site's files change (${why}); reload them by hand`);
  const skip = [path.resolve(studio), fs.existsSync(studio) ? fs.realpathSync(studio) : null].filter(Boolean) as string[];
  let timer: NodeJS.Timeout | null = null;
  let watcher: fs.FSWatcher | null = null;
  try {
    watcher = fs.watch(dir, { recursive: true }, (_event, name) => {
      const file = name?.toString();
      if (!file || /\.tmp$|~$/.test(file) || file.split(/[\\/]/).some((part) => part.startsWith('.') || part === 'node_modules')) return;
      const full = path.resolve(dir, file);
      if (skip.some((folder) => full === folder || full.startsWith(folder + path.sep)) || path.relative(dir, full).split(path.sep)[0] === STUDIO_DIR) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(onChange, 100);
      timer.unref();
    });
    watcher.on('error', (error) => {
      watcher?.close();
      watcher = null;
      off(error.message);
    });
  } catch (error) {
    watcher = null;
    off(error instanceof Error ? error.message : String(error));
  }
  return () => {
    watcher?.close();
    if (timer) clearTimeout(timer);
  };
}

/**
 * Follow the work's folder for changes made outside any page. The folder may not exist yet (no Subject kept so far)
 * or go away (a git checkout): it is looked for again every half second until it can be watched.
 */
function watchSubjectFiles(files: SubjectFiles, report: (file: string) => void): () => void {
  let watcher: fs.FSWatcher | null = null;
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  const scan = () => {
    // Everything there now, against what was last known: covers events missed while not watching.
    let names: string[] = [];
    try {
      if (!files.safe()) return;
      names = fs.readdirSync(files.dir);
    } catch {
      return;
    }
    for (const name of names) report(path.join(files.dir, name));
  };
  const start = () => {
    if (stopped) return;
    try {
      if (!files.safe()) return;
      watcher = fs.watch(files.dir, (_event, name) => {
        if (name) report(path.join(files.dir, name.toString()));
        else scan();
      });
    } catch {
      timer = setTimeout(start, 500);
      timer.unref();
      return;
    }
    watcher.on('error', () => {
      watcher?.close();
      watcher = null;
      timer = setTimeout(start, 500);
      timer.unref();
    });
    scan();
  };
  files.baseline();
  start();
  return () => {
    stopped = true;
    watcher?.close();
    if (timer) clearTimeout(timer);
  };
}

/**
 * startDevProxy on the port this project's proxy used last (node_modules/.cache/dialstudio/workbench.json), so the
 * workbench keeps its address across restarts (Next restarts its server when next.config changes). A port given in
 * `options` wins; with neither, or when the saved one stays busy for ~1.5s, a free one.
 */
export async function startSavedDevProxy(options: DevProxyOptions): Promise<DevProxy> {
  const modules = path.join(path.resolve(options.root), 'node_modules');
  const file = fs.existsSync(modules) ? path.join(modules, '.cache', 'dialstudio', 'workbench.json') : null;
  let saved: number | undefined;
  try {
    const parsed = JSON.parse(fs.readFileSync(file ?? '', 'utf8')) as { port?: unknown };
    if (typeof parsed.port === 'number' && Number.isInteger(parsed.port) && parsed.port > 0 && parsed.port < 65536) saved = parsed.port;
  } catch { /* none yet */ }
  let proxy: DevProxy | null = null;
  if (!options.port && saved) {
    for (let attempt = 0; !proxy && attempt < 10; attempt++) {
      try {
        proxy = await startDevProxy({ ...options, port: saved });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
  }
  proxy ??= await startDevProxy(options);
  if (file) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ port: proxy.port }) + '\n');
    } catch { /* read-only node_modules: another port next time */ }
  }
  return proxy;
}
