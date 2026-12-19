// Translate the synthetic Skill projects to DialKit's nested, label-keyed declarations.
// Each offline baseline starts with the fixture's current values in source and no browser state.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Script } from 'node:vm';
import { parse } from '@babel/parser';
import { configValue, declaration, readConfig, receiverFor, sourceFile } from './speed-source.mjs';

function translated({ subjects, sources }) {
  const result = { ...sources };
  for (const [id, { structure, declared, values }] of Object.entries(subjects)) {
    const file = sourceFile(id);
    const receiver = receiverFor(id);
    let text = result[file].replace("'mallestudio", "'dialkit");
    const entries = [];
    const grouped = new Set(structure.sections.flatMap(section => section.controls));
    function entry(key, section) {
      const label = structure.controls[key].label;
      const access = (section ? [section, label] : [label]).map(name => `[${JSON.stringify(name)}]`).join('');
      text = text.replace(new RegExp(`\\b${receiver}\\.${key}\\b`, 'g'), receiver + access);
      return `"${label}": ${JSON.stringify(configValue(declared.controls[key], values[key]))}`;
    }
    for (const key in declared.controls) if (!grouped.has(key)) entries.push(entry(key));
    for (const section of structure.sections) {
      const rows = section.controls.map(key => entry(key, section.label));
      if (section.collapsed) rows.unshift('"_collapsed": true');
      entries.push(`"${section.label}": {${rows.join(', ')}}`);
    }
    const config = `{\n    ${entries.join(',\n    ')}\n  }`;
    result[file] = text.replace(declaration(id), `$1${config}$3`);
  }
  return result;
}

export function prepareUpstream(dir, before) {
  for (const [file, text] of Object.entries(translated(before))) fs.writeFileSync(path.join(dir, file), text);
}

// Both releases cache their store under the same global Symbol. Load each published
// self-contained CommonJS store in a fresh realm so neither can reuse the other.
export function upstream(version) {
  const alias = 'dialkit-' + version.replaceAll('.', '');
  const file = createRequire(import.meta.url).resolve(alias + '/store');
  const pkg = JSON.parse(fs.readFileSync(path.resolve(file, '../../../package.json'), 'utf8'));
  assert.equal(pkg.name, 'dialkit');
  assert.equal(pkg.version, version);
  const bundle = new Script(fs.readFileSync(file, 'utf8'), { filename: file });
  return (sources, expected, subject) => {
    // Source equality also catches stale reads after a move or rename.
    assert.deepEqual(sources, translated(expected));
    const module = {};
    bundle.runInNewContext({ module, queueMicrotask });
    const { DialStore } = module.exports;
    for (const file of new Set(Object.keys(expected.subjects).map(sourceFile))) {
      parse(sources[file], { sourceType: 'module', plugins: ['jsx', 'typescript'] });
    }
    for (const [id, { declared, values, structure }] of Object.entries(expected.subjects)) {
      const config = readConfig(sources[sourceFile(id)], id);
      DialStore.registerPanel(id, declared.label, config);
      const { controls, values: actual } = structuredClone(DialStore.getPanel(id));
      const groups = controls.filter(control => control.type === 'folder');
      assert.deepEqual(groups.map(group => group.label), structure.sections.map(section => section.label));
      for (const [index, section] of structure.sections.entries()) {
        const group = groups[index];
        assert.equal(group.defaultOpen, !section.collapsed);
        assert.deepEqual(group.children.map(child => child.label), section.controls.map(key => structure.controls[key].label));
      }
      const rows = controls.flatMap(control => control.children ?? control);
      assert.equal(rows.length, Object.keys(values).length);
      for (const [key, value] of Object.entries(values)) {
        const section = structure.sections.find(section => section.controls.includes(key));
        const label = structure.controls[key].label;
        const keyPath = section ? section.label + '.' + label : label;
        const row = rows.find(control => control.path === keyPath);
        assert.equal(actual[keyPath], value);
        const spec = declared.controls[key];
        assert.equal(row.type, spec.type);
        if (row.type === 'slider') assert.deepEqual([row.min, row.max, row.step], [spec.min, spec.max, spec.step]);
      }
    }
    return DialStore.getPanel(subject);
  };
}
