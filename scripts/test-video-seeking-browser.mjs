// #153. Record original media locally, then scrub it in the real bundler-free workbench.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startDevProxy } from '../dist/host/index.js';
import { seedCover } from './lib/studio-workbench.mjs';
import { until } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'video-'));

async function recordClip(browser) {
  // Chrome's MP4 recorder writes the duration and seek index when recording stops.
  const encoder = await browser.newPage();
  const bytes = await encoder.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const ctx = canvas.getContext('2d');
    const recorder = new MediaRecorder(canvas.captureStream(20), { mimeType: 'video/mp4', videoKeyFrameIntervalCount: 4 });
    const result = new Promise((resolve, reject) => {
      recorder.ondataavailable = event => resolve(event.data);
      recorder.onerror = reject;
    });
    recorder.start();
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = ['red', 'green', 'blue'][Math.floor(i / 10)];
      ctx.fillRect(0, 0, 160, 90);
      ctx.fillStyle = 'white';
      ctx.fillRect(i * 5, 5, 8, 80);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    recorder.stop();
    return [...new Uint8Array(await (await result).arrayBuffer())];
  });
  await encoder.close();
  return Buffer.from(bytes);
}

async function checkRequests(origin, clip) {
  const size = clip.length;
  const empty = Buffer.alloc(0);
  const partial = (start, end) => `bytes ${start}-${end}/${size}`;
  for (const [range, status, body, contentRange = null, file = 'clip.mp4'] of [
    [undefined, 200, clip],
    ['bytes=128-191', 206, clip.subarray(128, 192), partial(128, 191)],
    ['bytes=128-', 206, clip.subarray(128), partial(128, size - 1)],
    ['bytes=-64', 206, clip.subarray(-64), partial(size - 64, size - 1)],
    [`bytes=1-${size}`, 206, clip.subarray(1), partial(1, size - 1)],
    [`bytes=-${size + 1}`, 206, clip, partial(0, size - 1)],
    [`bytes=${size}-`, 416, empty, `bytes */${size}`],
    ['bytes=-0', 416, empty, `bytes */${size}`],
    ['bytes=5-1', 200, clip],
    ['bytes=9007199254740993-9007199254740992', 200, clip],
    ['bytes=9007199254740992-9007199254740993', 416, empty, `bytes */${size}`],
    ['bytes=128-9007199254740993', 206, clip.subarray(128), partial(128, size - 1)],
    ['bytes=a-b', 200, clip],
    ['bytes=0-1,3-4', 200, clip],
    [undefined, 200, empty, null, 'empty.mp4'],
    ['bytes=0-', 416, empty, 'bytes */0', 'empty.mp4'],
  ]) {
    const response = await fetch(`${origin}/${file}`, { headers: range ? { range } : {} });
    assert.equal(response.status, status, range);
    assert.equal(response.headers.get('accept-ranges'), 'bytes');
    assert.equal(response.headers.get('content-type'), 'video/mp4');
    assert.equal(response.headers.get('cache-control'), 'no-cache');
    assert.equal(response.headers.get('content-range'), contentRange, range);
    assert.equal(response.headers.get('content-length'), String(body.length), range);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), body, range);
  }
  for (const headers of [{}, { range: 'bytes=128-191' }]) {
    const response = await fetch(origin + '/clip.mp4', { method: 'HEAD', headers });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-length'), String(size));
    assert.equal(response.headers.get('accept-ranges'), 'bytes');
    assert.equal(response.headers.get('content-range'), null);
    assert.equal((await response.arrayBuffer()).byteLength, 0);
  }
  const headers = { range: 'bytes=0-7' };
  for (const file of ['.hidden.mp4', 'outside.mp4']) {
    assert.equal((await fetch(`${origin}/${file}`, { headers })).status, 404);
  }
  const document = await fetch(origin + '/', { headers });
  assert.equal(document.status, 200);
  const html = await document.text();
  assert.match(html, /<head><script>.*\/__dialstudio\/events.*app\.js.*<\/html>/s);
}

async function checkPlayback(browser, host) {
  const page = await browser.newPage();
  await page.goto(host.workbench);
  const video = page.frameLocator('iframe[data-dialstudio-stage]').locator('video');
  const bar = page.getByRole('toolbar', { name: 'Play bar' });
  await bar.getByRole('button', { name: 'Pause' }).click();
  const { x, y, width, height } = await bar.locator('[data-playbar=track]').boundingBox();
  const frames = [];
  for (const fraction of [0.15, 0.5, 0.85, 0.15]) {
    await page.mouse.move(x + width * 0.3, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width * fraction, y + height / 2, { steps: 8 });
    await page.mouse.up();
    const readout = await bar.locator('[data-playbar=time]').innerText();
    await until(() => video.evaluate(v => !v.seeking && v.readyState >= 2), 'the requested frame decoded');
    const media = await video.evaluate(v => ({
      time: v.currentTime, duration: v.duration, end: v.seekable.length ? v.seekable.end(0) : 0,
    }));
    console.log(readout, media);
    assert.ok(Math.abs(media.end - media.duration) < 0.01, 'the whole video is seekable');
    assert.ok(Math.abs(media.time / media.duration - fraction) < 0.01, 'the video followed the pointer');
    assert.ok(Math.abs(media.time - parseFloat(readout)) < 0.01, 'the video matches the Play bar');
    frames.push(await video.screenshot());
    assert.equal(await bar.locator('[data-playbar=time]').innerText(), readout, 'scrubbing stays paused');
  }
  assert.equal(new Set(frames.map(frame => frame.toString('base64'))).size, 3, 'three distinct video frames');
  assert.deepEqual(frames[3], frames[0], 'returning to the first position restores its frame');
}

// The same decoded movie letterboxed in a square Work. The page chooses a
// still after metadata arrives, without using a Dialstudio loading attribute.
async function checkMovieCover(browser, project, address) {
  const moviePage = preload => `<!doctype html>
    <html><head><style>
      body { margin: 0; background: #203060 }
      video { display: block; width: 100vw; height: 100vh; object-fit: contain }
    </style></head><body>
    <video muted playsinline preload="${preload}" src="/clip.mp4"></video>`;
  fs.writeFileSync(path.join(project, 'movie.html'), moviePage('metadata') + `
    <script src="/vendor/mallestudio/browser.global.js"></script>
    <script>
      const movie = document.querySelector('video');
      const reel = DialKit.createDialKit('Reel', { frame: { type: 'seed', default: 7 } }, { id: 'reel' });
      function drawFrame() {
        if (movie.duration) movie.currentTime = movie.duration * (reel.values.frame % 2 ? 0.5 : 0.85);
      }
      movie.addEventListener('loadedmetadata', drawFrame);
      reel.subscribe(drawFrame, true);
    </script></body></html>`);
  fs.writeFileSync(path.join(project, 'still.html'), moviePage('none') + '</body></html>');
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
    works: [
      { id: 'movie', title: 'Movie', url: '/movie.html', aspect: '1:1' },
      { id: 'still', title: 'Still', url: '/still.html', aspect: '1:1' },
    ],
  }));
  const page = await browser.newPage();
  await page.goto(address);
  const cover = page.getByRole('button', { name: 'Movie' }).locator('img');
  const checkFrame = async (image, middle) => {
    const png = await image.screenshot({ timeout: 8000 });
    const colors = await page.evaluate(async bytes => {
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      return [0.1, 0.5, 0.9].map(y => [...ctx.getImageData(bitmap.width * 0.25, bitmap.height * y, 1, 1).data].slice(0, 3));
    }, new Uint8Array(png));
    console.log('Movie Cover top, middle and bottom', colors);
    for (const [i, expected] of [[32, 48, 96], middle, [32, 48, 96]].entries()) {
      assert.ok(colors[i].every((v, j) => Math.abs(v - expected[j]) < 10), 'square Cover keeps the movie aspect and decoded middle frame');
    }
  };
  await checkFrame(cover, [0, 128, 0]);
  await checkFrame(page.getByRole('button', { name: 'Still' }).locator('img'), [255, 0, 0]);
  await cover.click();
  for (const [seed, color] of [[7, [0, 128, 0]], [8, [0, 0, 255]]]) {
    const image = await seedCover(page.getByRole('listbox'), seed);
    await checkFrame(image, color);
  }
  // Change the revision and damage only the scratch page's video URL.
  // A failed recapture must keep the last good picture and remain retryable.
  const source = path.join(project, 'movie.html');
  const html = fs.readFileSync(source, 'utf8');
  const file = path.join(project, 'dialstudio/works/movie/reel.json');
  const back = page.getByRole('button', { name: 'Back to Multiview' });
  await page.getByRole('option', { name: 'Seed 008' }).click();
  await until(() => JSON.parse(fs.readFileSync(file, 'utf8')).values.frame === 8, 'movie Seed saved');
  const original = await page.locator('[data-work="movie"] img').getAttribute('src');
  async function recapture(url) {
    const response = page.waitForResponse(r => new URL(r.url()).pathname === url, { timeout: 8000 });
    await back.click();
    await response;
    await page.locator('iframe[data-dialstudio-preview]').waitFor({ state: 'detached', timeout: 8000 });
  }
  fs.writeFileSync(source, html.replace('/clip.mp4', '/empty.mp4'));
  await recapture('/empty.mp4');
  await checkFrame(cover, [0, 128, 0]);
  assert.equal(await cover.getAttribute('src'), original, 'a failed movie must not replace the previous picture');
  fs.writeFileSync(source, html.replace('/clip.mp4', '/empty.mp4').replace('<video ', '<video poster="/empty.mp4" '));
  await page.getByRole('button', { name: 'Still' }).click();
  await recapture('/movie.html');
  assert.equal(await cover.getAttribute('src'), original, 'a damaged poster must not replace the picture either');
  fs.writeFileSync(source, html);
  await page.getByRole('button', { name: 'Still' }).click();
  await recapture('/movie.html');
  await checkFrame(cover, [0, 0, 255]);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).values.frame, 8);

  const poster = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="yellow"/></svg>';
  fs.writeFileSync(path.join(project, 'poster.svg'), poster);
  fs.writeFileSync(source, moviePage('auto').replace('/clip.mp4', '/empty.mp4').replace('<video ', '<video poster="/poster.svg" '));
  await page.reload();
  await checkFrame(cover, [255, 255, 0]);
  await page.close();
}

let browser, host;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const clip = await recordClip(browser);
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/vanilla-host'), project, { recursive: true });
  const vendor = path.join(project, 'vendor/mallestudio');
  fs.mkdirSync(vendor, { recursive: true });
  for (const file of ['browser.global.js', 'styles.css']) fs.copyFileSync(path.join(root, 'dist/vanilla', file), path.join(vendor, file));
  fs.writeFileSync(path.join(project, 'clip.mp4'), clip);
  fs.writeFileSync(path.join(project, 'empty.mp4'), '');
  fs.writeFileSync(path.join(project, '.hidden.mp4'), clip);
  fs.symlinkSync(import.meta.filename, path.join(project, 'outside.mp4'));
  // The site's clock draws the video. Only the workbench's Play bar drives this clock.
  fs.appendFileSync(path.join(project, 'app.js'), `
    const movie = document.body.appendChild(document.createElement('video'));
    movie.onloadedmetadata = () => DialKit.createPlaybar({
      duration: movie.duration,
      onTime(time) { movie.currentTime = time; },
    });
    movie.src = 'clip.mp4';
  `);
  host = await startDevProxy({ root: project, serve: project });
  await checkPlayback(browser, host);
  await checkRequests(host.origin, clip);
  await checkMovieCover(browser, project, host.workbench);
} finally {
  await browser?.close();
  await host?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
