import assert from 'node:assert/strict';

export async function throttle(page, cpu = 1) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8, latency: 150,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  return cdp;
}

// Installed before navigation, including in the real same-origin stage.
export function measure() {
  if (self !== top) {
    if (frameElement?.matches('[data-dialstudio-stage]:not([data-dialstudio-preview])')) {
      window.stageCLS = 0;
      observe('layout-shift', e => {
        if (!e.hadRecentInput) window.stageCLS += e.value;
        if (e.startTime >= window.keyboardStart) window.keyboardShifts += e.value;
      });
      document.addEventListener('DOMContentLoaded', () => {
        const read = () => document.querySelector('output')?.value;
        window.initial = [read()];
        requestAnimationFrame(() => window.initial.push(read()));
      });
    }
    return;
  }
  const metrics = window.metrics = { cls: 0, shifts: [], loaf: [], latency: [], frames: [] };
  function observe(type, record) {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) throw Error('Missing ' + type);
    new PerformanceObserver(list => list.getEntries().forEach(record)).observe({ type, buffered: true });
  }
  observe('layout-shift', e => {
    if (e.startTime >= metrics.keyboardStart) metrics.keyboardShifts += e.value;
    if (e.hadRecentInput) return;
    metrics.cls += e.value;
    metrics.shifts.push([e.startTime, e.sources.map(s => [s.node?.className, s.previousRect, s.currentRect])]);
  });
  observe('largest-contentful-paint', e => { metrics.lcp = e.startTime; });
  observe('long-animation-frame', e => {
    metrics.loaf.push({ start: e.startTime, render: e.renderStart, duration: e.duration,
      blocking: e.blockingDuration, input: e.firstUIEventTimestamp, scripts: e.scripts.length });
  });

  // Input timestamp through the next rendered frame, including queueing.
  const sample = e => {
    if (e.type === 'pointermove' && !e.buttons) return;
    requestAnimationFrame(() => requestAnimationFrame(() => metrics.latency.push(performance.now() - e.timeStamp)));
  };
  for (const type of ['pointermove', 'click', 'keydown']) addEventListener(type, sample, true);

  const style = el => {
    const css = getComputedStyle(el);
    return [css.backgroundColor, css.color, el.getAttribute('data-theme')];
  };
  window.snapshot = () => ({
    root: [document.documentElement, document.body, document.querySelector('#dialstudio-workbench')].map(style),
    fonts: Array.from(document.fonts, f => [f.family, f.weight, f.status]),
    work: new URL(location.href).searchParams.get('work'),
  });
  window.surfaces = () => {
    const stage = document.querySelector('[data-dialstudio-stage]:not([data-dialstudio-preview])');
    const sidebar = document.querySelector('[data-dialstudio-sidebar]');
    if (stage && sidebar) return [stage.dataset.dialstudioWork, style(stage.parentElement.parentElement), style(sidebar)];
  };
  observe('paint', e => {
    if (e.name === 'first-contentful-paint') metrics.fcp = snapshot();
  });
  document.addEventListener('DOMContentLoaded', () => {
    metrics.dcl = snapshot();
    requestAnimationFrame(() => { metrics.frame = snapshot(); });
    // Named Works mount after studio.json. Capture their first rendered frame.
    function frame(t) {
      metrics.frames.push(t);
      metrics.firstSurfaces ??= surfaces();
      const sidebar = document.querySelector('[data-dialstudio-sidebar]');
      if (sidebar) metrics.firstWidth ??= sidebar.getBoundingClientRect().width;
      const slider = document.querySelector('[role=slider][aria-label=Size]');
      if (slider) metrics.firstSize ??= slider.getAttribute('aria-valuenow');
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}

export async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}

export async function read(page) {
  await settle(page);
  const metrics = await page.evaluate(() => window.metrics);
  const stage = page.locator('[data-dialstudio-stage]:not([data-dialstudio-preview])');
  assert.equal(await stage.evaluate(el => el.contentWindow.stageCLS), 0, 'Stage CLS must be zero');
  assert.equal(metrics.cls, 0, 'CLS must be zero ' + JSON.stringify(metrics.shifts));
  assert.ok(metrics.frames.length >= 2 && metrics.lcp > 0 && metrics.fcp, 'Missing paint metrics');
  return metrics;
}

function percentile(values, p) {
  assert.ok(values.length && values.every(n => Number.isFinite(n) && n > 0), 'Missing or invalid samples');
  return values.toSorted((a, b) => a - b)[Math.ceil(p * values.length / 100) - 1];
}

export async function performanceGate(page) {
  const { latency, lcp, cls, loaf, frames } = await read(page);
  // Chrome can count waiting for the render-blocking CSS as part of the
  // first frame. Read completed Resource Timing here: observer delivery can
  // precede the resource entry or follow the first rAF. Charge all queueing,
  // scripting, blocking and rendering, and every subsequent frame in full.
  const css = await page.evaluate(() => performance.getEntriesByName(
    new URL('/__dialstudio/styles.css', location.href).href)[0]?.toJSON());
  assert.equal(css?.renderBlockingStatus, 'blocking');
  const first = loaf[0];
  const transfer = first && first.start < frames[0] && first.render <= frames[0] &&
    first.input === 0 && first.scripts === 0 && first.blocking === 0
    ? Math.max(0, Math.min(first.render, css.responseEnd) - Math.max(first.start, css.responseStart)) : 0;
  const intervals = frames.slice(1).map((t, i) => t - frames[i]);
  const hz = 1000 / percentile(intervals, 50);
  const p95 = percentile(latency, 95), p99 = percentile(latency, 99);
  console.log('performance', { samples: latency.length, p95, p99, lcp, cls, loaf: loaf.length,
    firstLoaf: first ?? null, stylesheetTransfer: transfer,
    longestFrame: Math.max(0, ...loaf.map(f => f.duration)),
    maxBlocking: Math.max(0, ...loaf.map(f => f.blocking)), medianHz: hz, headlessCeilingHz: 60 });
  assert.ok(latency.length >= 15 && p95 <= 200 && p99 <= 500, 'Interaction latency budget (ms)');
  assert.ok(lcp <= 10000, 'Slow 4G LCP budget (ms)');
  for (const frame of loaf) {
    const { duration, blocking } = frame;
    assert.ok(duration >= 50 && duration < 10000 && blocking >= 0 && blocking < 500 &&
      duration - (frame === first ? transfer : 0) < 500, 'Long frame budget (ms): ' + JSON.stringify({ duration, blocking, transfer }));
  }
  assert.ok(intervals.length >= 60 && hz >= 55 && hz <= 61, 'Expected a 60 Hz headless display');
}
