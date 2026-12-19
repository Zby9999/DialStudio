// The Next.js fixture's scratch copy (scripts/fixtures/next-host), shared by the Next.js tests: one copy at
// .test-projects/next-host, kept between runs for its node_modules; everything else in it is made afresh. The
// app's own dependencies (next, react, motion; pinned in its package-lock.json) are installed once, which needs the
// network the first time; the built package is copied in beside them as node_modules/mallestudio on every run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export function prepareNextFixture(root) {
  const fixture = path.join(root, 'scripts/fixtures/next-host');
  const project = path.join(root, '.test-projects/next-host');
  fs.mkdirSync(project, { recursive: true });
  for (const name of fs.readdirSync(project)) {
    if (name !== 'node_modules') fs.rmSync(path.join(project, name), { recursive: true, force: true });
  }
  fs.cpSync(fixture, project, { recursive: true });
  const modules = path.join(project, 'node_modules');
  // The lock file the installed modules came from: install again only when the fixture's changes.
  const stamp = path.join(modules, '.dialstudio-fixture-lock');
  const lock = fs.readFileSync(path.join(project, 'package-lock.json'), 'utf8');
  if (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== lock) {
    console.log('Installing the Next.js fixture\'s dependencies (once)…');
    const install = spawnSync('npm', ['ci', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: project, stdio: 'inherit' });
    assert.equal(install.status, 0, 'npm ci in the Next.js fixture (needs the network the first time)');
    fs.writeFileSync(stamp, lock);
  }
  // The package as a project gets it from npm: package.json and dist/.
  const pkg = path.join(modules, 'mallestudio');
  fs.rmSync(pkg, { recursive: true, force: true });
  fs.mkdirSync(pkg, { recursive: true });
  fs.copyFileSync(path.join(root, 'package.json'), path.join(pkg, 'package.json'));
  fs.cpSync(path.join(root, 'dist'), path.join(pkg, 'dist'), { recursive: true });
  // A port of its own each run: no workbench port saved from an earlier one.
  fs.rmSync(path.join(modules, '.cache/dialstudio'), { recursive: true, force: true });
  return { project, modules, next: path.join(modules, 'next/dist/bin/next') };
}
