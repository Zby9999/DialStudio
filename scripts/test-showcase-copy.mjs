// The tests' copy of the showcase (#93): the Subject files take their structure from the working tree, so a control
// added on a branch is tested, and their values from the last commit, so values the user tuned and has not committed
// never reach a test. A control with no committed value starts at its default. The real files are only read.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyShowcase } from './lib/showcase-server.mjs';

const checkout = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-showcase-copy-'));
const works = path.join(checkout, 'showcase/dialstudio/works/default');
const git = (...args) => {
  const result = spawnSync('git', args, { cwd: checkout, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
};
const writeSubject = (key, file) => fs.writeFileSync(path.join(works, `${key}.json`), JSON.stringify(file, null, 2) + '\n');
const subject = (values, defaults, structure, retired) => ({ values, defaults, structure, declared: { size: { type: 'slider' } }, ...(retired ? { retired } : {}) });

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

const copies = [];
try {
  fs.mkdirSync(works, { recursive: true });
  fs.mkdirSync(path.join(checkout, 'dist'));
  fs.writeFileSync(path.join(checkout, 'showcase/page.tsx'), 'export {};\n');
  writeSubject('card', subject({ size: 80, radius: 4, gone: 7 }, { size: 64, radius: 12, gone: 1 }, ['size', 'radius', 'gone']));
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'committed');

  // The user tunes values; the branch adds a control and a Subject; nothing is committed.
  // A control was removed too, its tuned value moved to `retired` in the working tree.
  writeSubject('card', subject({ size: 99, radius: 1, tint: '#ff0000' }, { size: 64, radius: 12, tint: '#000000' }, ['size', 'radius', 'tint'], { gone: { value: 9 } }));
  writeSubject('fresh', subject({ size: 5 }, { size: 10 }, ['size']));
  const before = fs.readFileSync(path.join(works, 'card.json'));

  const copy = copyShowcase({ from: checkout });
  copies.push(copy.scratch);
  const read = (key) => JSON.parse(fs.readFileSync(path.join(copy.works, `${key}.json`), 'utf8'));

  test('values come from the last commit, not the working tree', () => {
    assert.equal(read('card').values.size, 80);
    assert.equal(read('card').values.radius, 4);
  });

  test('a control added since the commit is there, at its default', () => {
    assert.deepEqual(read('card').structure, ['size', 'radius', 'tint']);
    assert.equal(read('card').defaults.tint, '#000000');
    assert.equal(read('card').values.tint, '#000000');
  });

  test('a removed control has no value, and no uncommitted retired value comes along', () => {
    assert.deepEqual(Object.keys(read('card').values), ['size', 'radius', 'tint']);
    assert.equal(read('card').retired, undefined);
  });

  test('a Subject with no commit starts at its defaults', () => {
    assert.deepEqual(read('fresh').values, { size: 10 });
  });

  test('the rest of the showcase is copied as it is, and the real files are untouched', () => {
    assert.equal(fs.readFileSync(path.join(copy.showcase, 'page.tsx'), 'utf8'), 'export {};\n');
    assert.ok(fs.existsSync(copy.dist));
    assert.deepEqual(fs.readFileSync(path.join(works, 'card.json')), before);
  });
} finally {
  fs.rmSync(checkout, { recursive: true, force: true });
  for (const scratch of copies) fs.rmSync(scratch, { recursive: true, force: true });
}

console.log(`\n${passed} passed`);
