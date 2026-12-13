import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { dialstudio, until } from './host-checks.mjs';
import { dragSize, listWorks, sizeSlider } from './studio-workbench.mjs';

// Two named workbenches running the same React module on the same Vite server.
export async function checkWorkCommands({ browser, base, project, cli }) {
  const file = id => path.join(project, 'dialstudio/works', id, 'hero.json');
  const read = id => JSON.parse(fs.readFileSync(file(id), 'utf8'));
  const source = () => fs.readFileSync(path.join(project, 'main.js'), 'utf8');
  const original = source();
  const command = (...args) => dialstudio(cli, project, ...args);
  const errors = [];
  async function open(id) {
    const page = await browser.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(new URL('__dialstudio?work=' + id, base).href);
    const stage = page.frameLocator('iframe[data-dialstudio-stage]');
    const gap = page.getByRole('slider', { name: 'Gap', exact: true });
    async function reaches(size, spacing) {
      await until(async () => {
        const { values } = read(id);
        return values.size === size && values.gap === spacing &&
          Number(await stage.locator('#size').innerText()) === size &&
          Number(await stage.locator('#gap').innerText()) === spacing &&
          Number(await sizeSlider(page).getAttribute('aria-valuenow')) === size &&
          Number(await gap.getAttribute('aria-valuenow')) === spacing;
      }, id + ' shows ' + size + '/' + spacing + ' on stage, in the sidebar and on disk');
    }
    await reaches(40, 8);
    return { page, reaches };
  }
  listWorks(project, 'day', 'night');
  const day = await open('day');
  const night = await open('night');
  const tuned = await dragSize(day.page, 0.76);
  await day.reaches(tuned, 8);
  command('batch', '--work', 'night', JSON.stringify([['set', 'hero.size', '27'], ['set', 'hero.gap', '19']]));
  await night.reaches(27, 19);
  await day.reaches(tuned, 8);
  for (const [key, size, gap] of [['z', 40, 8], ['Shift+z', 27, 19]]) {
    await night.page.keyboard.press('ControlOrMeta+' + key);
    await night.reaches(size, gap);
    await day.reaches(tuned, 8);
  }
  await day.page.keyboard.press('ControlOrMeta+z');
  await day.reaches(40, 8);
  await night.reaches(27, 19);
  await day.page.keyboard.press('ControlOrMeta+Shift+z');
  await day.reaches(tuned, 8);
  command('set', 'hero.size', '40', '--work=night');
  await night.reaches(40, 19);
  assert.equal(source(), original);
  console.log('✓ Named batch changes two visible controls in one undo step, separate from the other Work’s drag');

  // Stop the real CLI just after it reads the shared module. The workbench
  // saves a different literal in that module before the CLI can publish.
  const pause = path.join(project, '.pause.cjs');
  fs.writeFileSync(pause, `
    const fs = require('node:fs');
    const read = fs.readFileSync;
    fs.readFileSync = (file, ...args) => {
      const text = read(file, ...args);
      if (file === require('node:path').resolve('main.js')) {
        fs.readFileSync = read;
        fs.writeFileSync('.ready', '');
        const end = Date.now() + 15000;
        while (!fs.existsSync('.resume')) {
          if (Date.now() > end) throw new Error('Workbench did not save');
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
        }
      }
      return text;
    };
  `);
  const child = spawn(process.execPath, ['--require', pause, cli, 'save', 'hero', '--work=night'], { cwd: project });
  const finished = once(child, 'close');
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
  const save = day.page.locator('button[data-action="save"]');
  try {
    await until(() => fs.existsSync(path.join(project, '.ready')), 'CLI read the original module');
    await save.click();
    await until(() => source().includes('size: [' + tuned + ','), 'workbench saved the drag while CLI was running');
  } finally {
    fs.writeFileSync(path.join(project, '.resume'), '');
    await finished;
  }
  assert.equal(child.exitCode, 1, output);
  assert.match(output, /main\.js.*changed on disk/);
  await until(() => read('night').defaults.size === tuned, 'the other Work followed the new shared default');
  await day.reaches(tuned, 8);
  await night.reaches(tuned, 19);
  assert.equal(read('night').defaults.gap, 8);
  assert.equal(source(), original.replace('size: [40,', 'size: [' + tuned + ','));
  command('save', 'hero', '--work=night');
  await until(() => read('day').defaults.gap === 19, 'the CLI saved the other change on retry');
  assert.equal(source(), original.replace('size: [40,', 'size: [' + tuned + ',').replace('gap: [8,', 'gap: [19,'));
  await day.reaches(tuned, 19);
  await night.reaches(tuned, 19);
  console.log('✓ Concurrent workbench and CLI Save keep both edits after a stale-source refusal and retry');

  // Withdraw a Work after Save has scanned the source and is waiting for another publisher.
  await day.page.reload();
  await day.reaches(tuned, 19);
  const before = source();
  const next = await dragSize(day.page, 0.2);
  await day.reaches(next, 19);
  const guard = fs.mkdtempSync(path.join(project, '.dialstudio-publish-' + process.pid + '-'));
  try {
    await clickSaveWhileBusy(project, save, source, guard);
    listWorks(project, 'night');
  } finally {
    fs.rmdirSync(guard);
  }
  await until(async () => (await save.getAttribute('data-state')) === 'failed', 'Save reports the refusal');
  assert.match(await save.getAttribute('title') ?? await save.getAttribute('data-dial-title'), /Work .*no longer listed/);
  assert.equal(source(), before);
  assert.equal(read('day').defaults.size, tuned);
  await Promise.all([day.page.close(), night.page.close()]);
  assert.deepEqual(errors, []);
  console.log('✓ Withdrawing a Work while its Save waits leaves the shared source unchanged');
}

// Observe the development server's own marker before releasing the competing writer.
export async function clickSaveWhileBusy(project, save, source, guard = '') {
  const before = source();
  let waiting = false;
  const watcher = fs.watch(project, (_, name) => {
    if (name?.startsWith('.dialstudio-publish-' + process.pid + '-') && name !== path.basename(guard)) waiting = true;
  });
  try {
    await save.click();
    await until(async () => waiting || source() !== before || await save.getAttribute('data-state') === 'failed', 'Save reached the project guard');
    assert.ok(waiting, await save.getAttribute('title') ?? await save.getAttribute('data-dial-title') ?? 'Save bypassed the guard');
    assert.equal(source(), before, 'Save waits for the source guard');
  } finally {
    watcher.close();
  }
}

export const heroControls = '{ size: [40, 0, 100, 1], gap: [8, 0, 32, 1] }';
export const heroConfig = `export const settings = ${heroControls};\n`;

// A Vite extension change and a standalone alias change both redirect a
// loaded import without touching either the declaring module or its config.
export async function checkRedirectedImport(page, project, work, { redirect, restore, target = 'config.js', other, reason }) {
  const read = name => fs.readFileSync(path.join(project, name), 'utf8');
  const shown = page.frameLocator('iframe[data-dialstudio-stage]').locator('#size');
  const subject = () => JSON.parse(read(`dialstudio/works/${work}/hero.json`));
  await until(async () => subject().values.size === 40 && await shown.innerText() === '40', 'the Work loaded the imported config');
  const size = await dragSize(page, 0.75);
  await until(async () => subject().values.size === size && Number(await shown.innerText()) === size, 'the Work kept its drag');
  const save = page.locator('button[data-action="save"]');
  const guard = fs.mkdtempSync(path.join(project, '.dialstudio-publish-' + process.pid + '-'));
  try {
    await clickSaveWhileBusy(project, save, () => read(target), guard);
    redirect();
  } finally {
    fs.rmdirSync(guard);
  }
  await until(async () => await save.getAttribute('data-state') === 'failed' || read(target) !== heroConfig,
    'Save reported the result after import resolution changed');
  assert.equal(read(target), heroConfig);
  assert.equal(read(other), heroConfig);
  assert.match(await save.getAttribute('title') ?? await save.getAttribute('data-dial-title'), reason);
  assert.equal(subject().defaults.size, 40);
  assert.equal(subject().values.size, size);
  assert.equal(await sizeSlider(page).getAttribute('aria-valuenow'), String(size));
  restore();
  await save.click();
  await until(() => read(target) === heroConfig.replace('[40,', '[' + size + ','), 'retry saved the original config');
  await page.close();
  console.log(`A named workbench refuses a redirect from ${target} to ${other}, keeps its drag and saves once the import is restored.`);
}
