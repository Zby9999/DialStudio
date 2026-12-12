// One read or multi-edit issued by benchmark-speed.mjs. Each invocation starts
// a new Node process, just like a call to the installed CLI.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { tool, file, edits } = JSON.parse(fs.readFileSync(0, 'utf8'));
let text = fs.readFileSync(file, 'utf8');
if (tool === 'read') {
  process.stdout.write(text);
} else {
  assert.equal(tool, 'edit');
  for (const [from, to] of edits) {
    assert.ok(text.includes(from), `missing edit target in ${file}: ${from}`);
    text = text.replaceAll(from, () => to);
  }
  fs.writeFileSync(file, text);
  process.stdout.write('ok');
}
