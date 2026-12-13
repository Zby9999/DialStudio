// Pause the built CLI at a real source rename. The staged bytes, guard,
// competing writers and rename itself all use the regular filesystem.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { until } from './host-checks.mjs';

export async function duringPublication(cwd, source, args, compete) {
  const cli = path.resolve(import.meta.dirname, '../../dist/writer/cli.js');
  const pause = path.join(cwd, '.pause-rename.cjs');
  const ready = path.join(cwd, '.ready-rename');
  const resume = path.join(cwd, '.resume-rename');
  fs.writeFileSync(pause, `
    const fs = require('node:fs');
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (to === require('node:path').resolve(${JSON.stringify(source)})) {
        fs.writeFileSync('.ready-rename', '');
        const end = Date.now() + 15000;
        const wait = new Int32Array(new SharedArrayBuffer(4));
        while (!fs.existsSync('.resume-rename')) {
          if (Date.now() > end) throw new Error('Second writer did not run');
          Atomics.wait(wait, 0, 0, 2);
        }
      }
      return rename(from, to);
    };
  `);
  const first = promisify(execFile)(process.execPath, ['--require', pause, cli, ...args], { cwd });
  try {
    await Promise.race([
      until(() => fs.existsSync(ready), 'CLI reached its source rename'),
      first.then(() => { throw new Error('CLI finished before the source rename'); }),
    ]);
    return await compete();
  } finally {
    fs.writeFileSync(resume, '');
    await first;
  }
}
