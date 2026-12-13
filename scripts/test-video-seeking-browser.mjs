// #153. Record original media locally, then scrub it in the real bundler-free workbench.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startDevProxy } from '../dist/host/index.js';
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

let browser, host;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const clip = await recordClip(browser);
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/vanilla-host'), project, { recursive: true });
  const vendor = path.join(project, 'vendor/dialstudio');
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
} finally {
  await browser?.close();
  await host?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
