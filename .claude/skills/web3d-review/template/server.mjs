// Local review server: serves the viewer, persists 3D annotations to disk.
// No dependencies. Binds to loopback only.

import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, unlink, stat, copyFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { basename, extname, join, normalize, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname);
const PUBLIC = join(ROOT, 'public');
const ANNOTATIONS = join(ROOT, 'annotations');
const SHOTS = join(ROOT, 'shots');

const portFlag = process.argv.indexOf('--port');
const PORT = portFlag > -1 ? Number(process.argv[portFlag + 1]) : 4173;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.md': 'text/markdown; charset=utf-8',
};

const assetSlug = (asset) => asset.replace(/[^a-zA-Z0-9._-]/g, '_');
const storePath = (asset) => join(ANNOTATIONS, `${assetSlug(asset)}.json`);

async function readStore(asset) {
  try {
    return JSON.parse(await readFile(storePath(asset), 'utf8'));
  } catch {
    return { asset, annotations: [] };
  }
}

async function writeStore(asset, store) {
  await mkdir(ANNOTATIONS, { recursive: true });
  await writeFile(storePath(asset), `${JSON.stringify(store, null, 2)}\n`, 'utf8');
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readBody(req, limitBytes = 8 * 1024 * 1024) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        rejectBody(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', rejectBody);
  });
}

// Crop PNGs arrive as data URLs and land next to the annotation JSON.
async function saveCrop(asset, id, dataUrl) {
  const match = /^data:image\/png;base64,(.+)$/s.exec(dataUrl || '');
  if (!match) return null;
  const dir = join(SHOTS, assetSlug(asset));
  await mkdir(dir, { recursive: true });
  const name = `${id}.png`;
  await writeFile(join(dir, name), Buffer.from(match[1], 'base64'));
  return `shots/${assetSlug(asset)}/${name}`;
}

async function readCurrent() {
  try {
    return JSON.parse(await readFile(join(PUBLIC, 'current.json'), 'utf8'));
  } catch {
    return {};
  }
}

// Keep public/assets in step with the project file. `view` copies once; everything
// after that (a re-export by the agent, a save from Blender) is picked up here.
const BLENDER = process.env.BLENDER_PATH || '/Applications/Blender.app/Contents/MacOS/Blender';
let exporting = false;

async function newerThan(source, target) {
  const [src, dst] = await Promise.all([stat(source), stat(target).catch(() => null)]);
  return !dst || src.mtimeMs > dst.mtimeMs;
}

async function syncAsset(name) {
  const current = await readCurrent();
  const source = current.source;
  const target = join(PUBLIC, 'assets', name);
  if (!source) return;

  try {
    if (basename(source) === name) {
      if (await newerThan(source, target)) await copyFile(source, target);
      return;
    }

    // A .blend is the source of a same-named .glb; saving it in Blender should be
    // enough to refresh the page, so run the exporter here.
    if (extname(source).toLowerCase() !== '.blend') return;
    if (name !== `${basename(source, '.blend')}.glb`) return;
    if (exporting || !(await newerThan(source, target))) return;

    exporting = true;
    try {
      await promisify(execFile)(
        BLENDER,
        [
          '-b', source, '--factory-startup', '--python-exit-code', '1',
          '-P', join(ROOT, 'tools', 'export_gltf.py'),
          '--', source, target,
        ],
        { timeout: 120_000 }
      );
    } catch (error) {
      console.error(`[export] ${error.message.split('\n')[0]}`);
    } finally {
      exporting = false;
    }
  } catch {
    // Missing source is not an error; serve what we have.
  }
}

async function handleApi(req, res, url) {
  const asset = url.searchParams.get('asset');

  // The page polls this so a re-export shows up without restarting the viewer.
  if (req.method === 'GET' && url.pathname === '/api/asset-version') {
    const current = await readCurrent();
    if (current.asset) await syncAsset(current.asset);
    const served = join(PUBLIC, 'assets', current.asset || '');
    try {
      const info = await stat(served);
      return sendJson(res, 200, { asset: current.asset, mtimeMs: info.mtimeMs, size: info.size });
    } catch {
      return sendJson(res, 200, { asset: current.asset || null, mtimeMs: 0, size: 0 });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/annotations') {
    if (!asset) return sendJson(res, 400, { error: 'asset is required' });
    return sendJson(res, 200, await readStore(asset));
  }

  if (req.method === 'POST' && url.pathname === '/api/annotations') {
    const payload = JSON.parse(await readBody(req));
    if (!payload.asset || typeof payload.text !== 'string') {
      return sendJson(res, 400, { error: 'asset and text are required' });
    }
    const store = await readStore(payload.asset);
    const nextIndex = store.annotations.length
      ? Math.max(...store.annotations.map((a) => Number(a.id.replace(/\D/g, '')) || 0)) + 1
      : 1;
    const id = `a${nextIndex}`;
    const crop = await saveCrop(payload.asset, id, payload.crop);
    const annotation = {
      id,
      text: payload.text,
      createdAt: new Date().toISOString(),
      world: payload.world,
      local: payload.local,
      normal: payload.normal,
      object: payload.object,
      material: payload.material ?? null,
      faceIndex: payload.faceIndex,
      triangle: payload.triangle,
      barycentric: payload.barycentric,
      uv: payload.uv ?? null,
      screen: payload.screen,
      camera: payload.camera,
      crop,
    };
    store.annotations.push(annotation);
    await writeStore(payload.asset, store);
    return sendJson(res, 201, annotation);
  }

  // Editing an existing mark keeps its point, its crop and its id; only the
  // text moves, so re-saving a card never leaves a duplicate behind.
  if (req.method === 'PATCH' && url.pathname === '/api/annotations') {
    const payload = JSON.parse(await readBody(req));
    if (!payload.asset || !payload.id || typeof payload.text !== 'string') {
      return sendJson(res, 400, { error: 'asset, id and text are required' });
    }
    const store = await readStore(payload.asset);
    const annotation = store.annotations.find((a) => a.id === payload.id);
    if (!annotation) return sendJson(res, 404, { error: `no annotation ${payload.id}` });
    annotation.text = payload.text;
    annotation.updatedAt = new Date().toISOString();
    await writeStore(payload.asset, store);
    return sendJson(res, 200, annotation);
  }

  if (req.method === 'DELETE' && url.pathname === '/api/annotations') {
    const id = url.searchParams.get('id');
    if (!asset || !id) return sendJson(res, 400, { error: 'asset and id are required' });
    const store = await readStore(asset);
    const target = store.annotations.find((a) => a.id === id);
    store.annotations = store.annotations.filter((a) => a.id !== id);
    await writeStore(asset, store);
    if (target?.crop) await unlink(join(ROOT, target.crop)).catch(() => {});
    return sendJson(res, 200, { ok: true, removed: id });
  }

  return sendJson(res, 404, { error: 'unknown endpoint' });
}

async function serveAsset(res, pathname) {
  await syncAsset(basename(pathname));
  return serveStatic(res, PUBLIC, pathname);
}

function serveStatic(res, baseDir, pathname) {
  const rel = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  const filePath = join(baseDir, rel === '/' ? 'index.html' : rel);
  if (!filePath.startsWith(baseDir)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  const stream = createReadStream(filePath);
  stream.on('error', () => {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
  });
  stream.once('open', () => {
    res.writeHead(200, {
      'content-type': MIME[extname(filePath)] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    stream.pipe(res);
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (url.pathname.startsWith('/shots/')) return serveStatic(res, ROOT, url.pathname);
    if (url.pathname.startsWith('/assets/')) return await serveAsset(res, url.pathname);
    if (url.pathname.startsWith('/annotations/')) {
      return serveStatic(res, ROOT, url.pathname);
    }
    return serveStatic(res, PUBLIC, url.pathname);
  } catch (error) {
    sendJson(res, 500, { error: String(error?.message || error) });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`viewer   http://127.0.0.1:${PORT}/index.html`);
  console.log(`marks    http://127.0.0.1:${PORT}/api/annotations?asset=<asset.glb>`);
  console.log(`store    ${ANNOTATIONS}`);
});
