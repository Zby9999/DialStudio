// Print annotations in a compact form an agent can act on.
// usage: node marks.mjs <annotations.json> <root> [--json]

import { readFileSync } from 'node:fs';

const [file, root, flag] = process.argv.slice(2);
const store = JSON.parse(readFileSync(file, 'utf8'));

if (flag === '--json') {
  console.log(JSON.stringify(store, null, 2));
  process.exit(0);
}

const list = store.annotations ?? [];
console.log(`# ${store.asset} — ${list.length} 条标记`);
for (const a of list) {
  const world = a.world.map((n) => n.toFixed(4)).join(', ');
  const normal = a.normal.map((n) => n.toFixed(3)).join(', ');
  console.log('');
  console.log(`## ${a.id}  ${a.createdAt}`);
  console.log(`建议: ${a.text}`);
  console.log(`位置: world (${world})  法线 (${normal})`);
  console.log(`对象: ${a.object}  材质: ${a.material ?? '-'}  面: ${a.faceIndex}`);
  if (a.triangle) {
    console.log(`三角: [${a.triangle.join(', ')}]  重心: (${a.barycentric?.join(', ') ?? '-'})`);
  }
  if (a.crop) console.log(`截图: ${root}/${a.crop}`);
}
