// List what a GLB contains without opening a browser.
// usage: node inspect_glb.mjs <model.glb>

import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('usage: node inspect_glb.mjs <model.glb>');
  process.exit(1);
}

const buffer = readFileSync(file);
const magic = buffer.readUInt32LE(0);
if (magic !== 0x46546c67) {
  console.error(`${file} is not a binary glTF (magic bytes mismatch)`);
  process.exit(1);
}

const jsonLength = buffer.readUInt32LE(12);
const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength));

const materials = (gltf.materials ?? []).map((m) => m.name ?? '(unnamed)');
const nodes = gltf.nodes ?? [];
const nodeName = (index) => nodes[index]?.name ?? `node${index}`;

const rows = [];
let totalTriangles = 0;
let totalVertices = 0;

for (const [meshIndex, mesh] of (gltf.meshes ?? []).entries()) {
  for (const [primIndex, primitive] of (mesh.primitives ?? []).entries()) {
    const position = gltf.accessors?.[primitive.attributes?.POSITION];
    const indices = primitive.indices != null ? gltf.accessors?.[primitive.indices] : null;
    const triangles = indices ? indices.count / 3 : (position?.count ?? 0) / 3;
    const vertices = position?.count ?? 0;
    totalTriangles += triangles;
    totalVertices += vertices;
    rows.push({
      label: `${mesh.name ?? `mesh${meshIndex}`}#${primIndex}`,
      mesh: mesh.name ?? `mesh${meshIndex}`,
      material: primitive.material != null ? materials[primitive.material] : '(none)',
      triangles: Math.round(triangles),
      vertices,
    });
  }
}

const primitives = rows.length;
console.log(`# ${file}`);
console.log(
  `${(gltf.meshes ?? []).length} mesh · ${primitives} primitives · ${nodes.length} nodes · ` +
    `${Math.round(totalTriangles).toLocaleString()} triangles · ` +
    `${totalVertices.toLocaleString()} vertices`
);
if (gltf.extensionsUsed?.length) console.log(`extensions: ${gltf.extensionsUsed.join(', ')}`);
console.log('');

const width = Math.max(...rows.map((r) => r.label.length), 12);
console.log('primitive'.padEnd(width), 'material'.padEnd(18), 'tris');
for (const row of rows) {
  console.log(String(row.label).padEnd(width), String(row.material).padEnd(18), String(row.triangles));
}
console.log('');
console.log('three.js splits one glTF primitive per mesh: <node>-mesh, <node>-mesh_1, <node>-mesh_2 …');
console.log('annotations record those names; group by material, not by object.');

const sceneNodes = gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? [];
if (sceneNodes.length) {
  console.log('');
  console.log(`scene roots: ${sceneNodes.map(nodeName).join(', ')}`);
}
