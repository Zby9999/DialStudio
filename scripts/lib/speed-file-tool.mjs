// One read or multi-edit issued by benchmark-speed.mjs. Each invocation starts
// a new Node process, just like a call to the installed CLI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { declaration } from './speed-source.mjs';

const request = JSON.parse(fs.readFileSync(0, 'utf8'));
const { tool, file, files } = request;
const read = name => {
  const source = fs.readFileSync(name, 'utf8');
  return request.subject ? source.match(declaration(request.subject))[0] : source;
};
if (tool === 'read') {
  process.stdout.write(files ? JSON.stringify(files.map(read)) : read(file));
} else {
  assert.equal(tool, 'edit');
  for (const { file: target, edits } of files ?? [request]) {
    let text = read(target);
    for (const [from, to] of edits) {
      assert.ok(text.includes(from), `missing edit target in ${target}: ${from}`);
      text = text.replaceAll(from, () => to);
    }
    fs.writeFileSync(target, text);
  }
  process.stdout.write('ok');
}
