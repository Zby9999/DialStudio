// Run after npm run build. `mallestudio migrate` on Next.js and Vite stub aliases (#121) and code once left by hand (#99)
// (scripts/fixtures/migrate-cases, synthetic): a config built at run time, values not read by name (handed on whole,
// under another name, taken apart), a DialKit build kept in the project and loaded by a script tag, and code that
// reads DialKit's `dialkit:` localStorage. Each is reported with its file, line and fix; --write fixes what it can.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-migrate-cases-')));
let project;
const fresh = () => {
  project = path.join(scratch, `project-${Math.random().toString(36).slice(2)}`);
  fs.cpSync(path.join(root, 'scripts/fixtures/migrate-cases'), project, { recursive: true });
};
const read = (file) => fs.readFileSync(path.join(project, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(project, file));
const planFile = 'dialstudio/migrate-plan.json';

function run(args) {
  const result = spawnSync(process.execPath, [cli, 'migrate', ...args], { cwd: project, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

/** Plan, then give every control the English key a person would. */
const KEYS = {
  lens: { '外形.圆角': 'radius', 透明: 'clear' },
  pen: { '笔触.粗细': 'width', '笔触.颜色': 'color', 虚线: 'dashed' },
  grid: { '间距.横向': 'gapX', '间距.纵向': 'gapY' },
  desk: { '光.亮度': 'brightness', '光.颜色': 'color' },
};
function planned() {
  run(['dialkit-export.json']);
  const data = JSON.parse(read(planFile));
  for (const [id, keys] of Object.entries(KEYS)) for (const [from, key] of Object.entries(keys)) data.panels[id].controls[from].key = key;
  fs.writeFileSync(path.join(project, planFile), JSON.stringify(data, null, 2));
}

let passed = 0;
function test(name, body) {
  fresh();
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

function migrateProject() {
  planned();
  const result = run(['dialkit-export.json', '--write']);
  assert.equal(result.code, 0, result.err);
  return result.out;
}

function keptConfig(file, config = read(file)) {
  fs.writeFileSync(path.join(project, file), config);
  const out = migrateProject();
  assert.equal(read(file), config);
  return out;
}

try {
  test('a CommonJS TypeScript Vite config gets plugin setup guidance alongside its alias edits', () => {
    fs.renameSync(path.join(project, 'vite.config.mjs'), path.join(project, 'vite.config.cts'));
    const out = migrateProject();
    assert.match(out, /vite\.config: add dialkit\(\) from mallestudio\/vite/);
    assert.match(out, /vite\.config\.cts.*dialkit/);
  });

  test('webpack exact matches get actionable advice for assignments and alias tables', () => {
    const out = keptConfig('next.config.js', `module.exports = {
  webpack(config) {
    config.resolve.alias['dialkit$'] = './src/standin.ts';
    config.resolve.alias = { ...config.resolve.alias, 'dialkit/styles.css$': './blank.css' };
    return config;
  }
};`);
    assert.match(out, /next\.config\.js:3: alias for dialkit\$.*standin\.ts.*remove.*mallestudio/);
    assert.match(out, /next\.config\.js:4: alias for dialkit\/styles\.css\$.*blank\.css.*mallestudio\/styles\.css.*remove/);
    assert.doesNotMatch(out, /check it by hand|mallestudio\$/);
  });

  test('a plugin can use the same object as a parameter and as its Vite alias table', () => {
    const out = keptConfig('vite.config.mjs', `const shared = { dialkit: './src/standin.ts' };
export default compose(shared, { resolve: { alias: shared } });
`);
    assert.match(out, /vite\.config\.mjs:1: alias for dialkit .*standin\.ts.*mallestudio.*remove/);
  });

  test('a conditional config return is reported without treating nested helpers as configs', () => {
    const out = keptConfig('vite.config.mjs', `export default ({ command }) => {
  function sample() { return { resolve: { alias: { dialkit: './example.ts' } } }; }
  if (command === 'build') return { resolve: { alias: { dialkit: './src/standin.ts' } } };
  return {};
};
`);
    assert.match(out, /vite\.config\.mjs:3: alias for dialkit .*standin\.ts.*mallestudio.*remove/);
    assert.doesNotMatch(out, /example\.ts/);
  });

  test('an external linked component still needs its old package imports', () => {
    const component = path.join(scratch, 'linked-widget.ts');
    const source = "export { DialRoot } from 'dialkit';\n";
    fs.writeFileSync(component, source);
    fs.symlinkSync(component, path.join(project, 'src/widget.ts'));
    const out = keptConfig('vite.config.mjs');
    assert.equal(fs.readFileSync(component, 'utf8'), source);
    assert.match(out, /package\.json: .*keep dialkit.*until/);
    assert.match(out, /alias for dialkit .*remaining imports/);
  });

  test('an external stylesheet can still depend on a local alias, directly or through a linked folder', () => {
    const folder = path.join(scratch, 'linked-styles');
    fs.mkdirSync(folder);
    const file = path.join(folder, 'panel.css');
    const css = "@import 'dialkit/styles.css';\n";
    fs.writeFileSync(file, css);
    for (const [target, name] of [[file, 'theme.css'], [folder, 'theme']]) {
      fresh();
      fs.symlinkSync(target, path.join(project, 'src', name));
      const out = keptConfig('vite.config.mjs');
      assert.equal(fs.readFileSync(file, 'utf8'), css);
      assert.match(out, /src\/theme.*stylesheet.*dialkit/);
      assert.match(out, /package\.json: .*keep dialkit/);
    }
  });

  test('a conditional import through local names still needs the package and its aliases', () => {
    const source = `const name = 'dialkit';
const fallback = preferLocal ? fallback : './local.js';
const target = name;
export const load = () => import(usePanel ? target : fallback);
`;
    fs.writeFileSync(path.join(project, 'src/indirect.js'), source);
    const out = keptConfig('vite.config.mjs');
    assert.equal(read('src/indirect.js'), source);
    assert.match(out, /indirect\.js:4: .*import.*mallestudio/);
    assert.match(out, /package\.json: .*keep dialkit.*until/);
  });

  test('keep comments inside an alias entry along with the mapping', () => {
    const out = keptConfig('vite.config.mjs', "export default { resolve: { alias: { dialkit: /* release builds */ './src/standin.ts' } } };");
    assert.match(out, /vite\.config\.mjs:1: alias for dialkit .*remove.*mallestudio/);
  });

  test('only a single, unmodified CommonJS export can authorize an edit', () => {
    const exportConfig = "module.exports = { turbopack: { resolveAlias: { dialkit: './src/standin.ts' } } };";
    for (const mutation of ['module.exports = other;', 'module.exports.turbopack.resolveAlias.mallestudio = other;']) {
      fresh();
      const out = keptConfig('next.config.cjs', `${exportConfig}\n${mutation}\n`);
      assert.match(out, /next\.config\.cjs:1: alias for dialkit .*Check .*mallestudio.*remove/);
    }
  });

  test('mutable key expressions cannot establish that an exported table is conflict-free', () => {
    const out = keptConfig('vite.config.mjs', `const names = { entry: 'icons' };
names.entry = 'mallestudio';
export default { resolve: { alias: {
  ['dialkit']: './src/standin.ts',
  [names.entry]: './custom.ts',
} } };
`);
    assert.match(out, /vite\.config\.mjs:4: alias for dialkit .*Check .*mallestudio.*remove/);
  });

  test('an unreadable module may still import DialKit, so keep the aliases pending a syntax fix', () => {
    fs.writeFileSync(path.join(project, 'src/unfinished.ts'), "import 'dialkit/styles.css';\nconst broken = ;\n");
    const out = keptConfig('vite.config.mjs');
    assert.match(out, /unfinished\.ts:2: .*fix.*imports.*mallestudio/);
    assert.match(out, /package\.json: .*keep dialkit.*until/);
  });

  test('a local JavaScript alias target is not reported as a vendored build to delete', () => {
    const code = 'export const useDialKit = () => ({});\n';
    fs.writeFileSync(path.join(project, 'src/dialkit-local.js'), code);
    fs.writeFileSync(path.join(project, 'vite.config.mjs'), "export default { resolve: { alias: { dialkit: './src/dialkit-local.js' } } };");
    const out = migrateProject();
    assert.match(out, /vite\.config\.mjs:1: .*dialkit-local\.js.*mallestudio/);
    assert.doesNotMatch(out, /dialkit-local\.js: a copy|delete .*dialkit-local\.js/);
    assert.equal(read('src/dialkit-local.js'), code);
  });

  test('duplicate keys and conflicting parent aliases are not removed', () => {
    const out = keptConfig('vite.config.mjs', `export default { resolve: { alias: {
  'dialkit/vanilla/styles.css': './blank.css',
  'mallestudio/vanilla': other,
  'dialkit/store': './src/standin.ts',
  ['dialkit/store']: chooseFile(),
} } };
`);
    assert.match(out, /vite\.config\.mjs:2: .*existing alias for mallestudio\/vanilla/);
    assert.match(out, /vite\.config\.mjs:4: .*Check .*mallestudio\/store.*remove/);
  });

  test('overrides above the table and shared objects make the exported aliases report-only', () => {
    const table = "{ dialkit: './src/standin.ts' }";
    for (const config of [
      `export default { resolve: { alias: ${table} }, ...settings };`,
      `export default { resolve: { alias: ${table}, [field]: other } };`,
      `export default { resolve: { alias: ${table}, alias: other } };`,
      `export default { ...(enabled && { resolve: { alias: ${table} } }) };`,
      `const rules = ${table}; useElsewhere(rules); export default { resolve: { alias: rules } };`,
      `export const rules = ${table}; export default { resolve: { alias: rules } };`,
      `const config = { resolve: { alias: ${table} } }; config.resolve.alias.mallestudio = file; export default config;`,
    ]) {
      fresh();
      const out = keptConfig('vite.config.mjs', config);
      assert.match(out, /vite\.config\.mjs:1: alias for dialkit .*Check .*mallestudio.*remove/);
    }
  });

  test('imports built at run time retain the aliases they may still use', () => {
    const source = [
      'export const load = (name) => import(`dialkit/${name}`);',
      "export const find = (name) => require.resolve('dialkit/' + name);",
      "const entry = 'dialkit';",
      'export const open = () => import(entry);',
    ].join('\n');
    fs.writeFileSync(path.join(project, 'src/lazy.js'), source);
    const out = keptConfig('vite.config.mjs');
    assert.equal(read('src/lazy.js'), source);
    for (const line of [1, 2, 4]) assert.match(out, new RegExp(`lazy.js:${line}: .*import.*mallestudio`));
    assert.doesNotMatch(out, /check it by hand|replace the dialkit dependency/);
  });

  test('literal package imports move, including templates, resolvers and types, but project loaders stay intact', () => {
    const source = [
      'const lazy = () => import(`dialkit/vanilla`);',
      "const css = require.resolve('dialkit/styles.css');",
      "const path = import.meta.resolve('dialkit');",
      "type Store = typeof import('dialkit/store');",
      "import kit = require('dialkit');",
      "function local(require: (id: string) => unknown) { return require('dialkit'); }",
    ];
    fs.writeFileSync(path.join(project, 'src/imports.ts'), source.join('\n'));
    const out = migrateProject();
    assert.equal(read('src/imports.ts'), [...source.slice(0, -1).map((line) => line.replace('dialkit', 'mallestudio')), source.at(-1)].join('\n'));
    assert.doesNotMatch(out, /src\/imports\.ts:[1-5]:/);
  });

  test('an unsupported subpath imported after the config file in scan order still needs its parent alias', () => {
    const source = "export { custom } from 'dialkit/custom';\n";
    fs.writeFileSync(path.join(project, 'z.ts'), source);
    const out = keptConfig('vite.config.mjs', "export default { resolve: { alias: { dialkit: './src/standin.ts' } } };\n");
    assert.equal(read('z.ts'), source);
    assert.match(out, /z\.ts:1: .*dialkit\/custom.*project/);
    assert.match(out, /vite\.config\.mjs:1: alias for dialkit .*dialkit\/custom.*remove/);
    assert.match(out, /package\.json: .*keep dialkit.*until/);
  });

  test('a stylesheet still importing DialKit keeps its alias and dependency until that import moves', () => {
    const css = `/* @import 'dialkit/ignore.css'; */
@import 'dialkit/styles.css' screen;
@import url("dialkit/vanilla/styles.css");@import"dialkit/styles.css";
.message::before { content: "@import 'dialkit/styles.css'" }
`;
    fs.writeFileSync(path.join(project, 'src/theme.css'), css);
    const out = keptConfig('vite.config.mjs');
    assert.equal(read('src/theme.css'), css);
    assert.match(out, /src\/theme\.css:2: .*dialkit\/styles\.css.*mallestudio\/styles\.css/);
    assert.match(out, /src\/theme\.css:3: .*dialkit\/vanilla\/styles\.css.*mallestudio\/vanilla\/styles\.css/);
    assert.match(out, /src\/theme\.css:3: .*dialkit\/styles\.css.*mallestudio\/styles\.css/);
    assert.doesNotMatch(out, /src\/theme\.css:[14]:|replace the dialkit dependency/);
    assert.match(out, /vite\.config\.mjs:6: alias for dialkit\/styles\.css .*remove.*mallestudio\/styles\.css/);
    assert.match(out, /package\.json: .*keep dialkit.*until/);
  });

  test('alias advice and rewritten imports agree with the published host and browser entries', () => {
    const entries = ['vite', 'next', 'writer', 'webpack', 'vanilla/browser.js'];
    const imports = entries.map((name) => `import 'dialkit/${name}';\n`).join('');
    fs.writeFileSync(path.join(project, 'src/hosts.ts'), imports);
    const out = keptConfig('vite.config.mjs', `export default { resolve: { alias: {
${entries.map((name) => `  'dialkit/${name}': chooseFile(),`).join('\n')}
} } };
`);
    for (const name of entries) {
      assert.ok(out.split('\n').some((line) => line.includes(`alias for dialkit/${name} `) && line.includes(`mallestudio/${name} `)), out);
    }
    assert.equal(read('src/hosts.ts'), imports.replaceAll('dialkit/', 'mallestudio/'));
    assert.match(out, /vite\.config: add dialkit\(\) from mallestudio\/vite/);
  });

  test('replacing all aliases in a webpack hook reports only writes to its own options', () => {
    const out = keptConfig('next.config.cjs', `module.exports = {
  webpack: (options) => {
    other.resolve.alias = { dialkit: './unrelated.ts' };
    options.resolve.alias = {
      ...options.resolve.alias,
      dialkit: './src/standin.ts',
      'dialkit/styles.css': './blank.css',
    };
    return options;
  },
};
`);
    assert.match(out, /next\.config\.cjs:6: alias for dialkit .*standin\.ts.*mallestudio.*remove/);
    assert.match(out, /next\.config\.cjs:7: alias for dialkit\/styles\.css .*blank\.css.*mallestudio\/styles\.css.*remove/);
    assert.doesNotMatch(out, /next\.config\.cjs:3:|check it by hand/);
  });

  test('a Next config passed through a plugin factory gets advice without rewriting its inputs', () => {
    const out = keptConfig('next.config.ts', `const base = {
  turbopack: { resolveAlias: useFallback ? {
    dialkit: './src/standin.ts',
    'dialkit/styles.css': './blank.css',
  } : {} },
};
const load = addPlugin(base);
export default async function setup(options) {
  const config = await load(options);
  return debug ? { ...config, logging: true } : config;
}
`);
    assert.match(out, /next\.config\.ts:3: alias for dialkit .*standin\.ts.*mallestudio.*remove/);
    assert.match(out, /next\.config\.ts:4: alias for dialkit\/styles\.css .*blank\.css.*mallestudio\/styles\.css.*remove/);
    assert.doesNotMatch(out, /check it by hand/);
  });

  test('conditional spreads in a named Next config get locations and fixes without evaluating the conditions', () => {
    const out = keptConfig('next.config.ts', `const config = {
  turbopack: { resolveAlias: {
    ...(enabled && { dialkit: './src/standin.ts' }),
    ...(enabled ? { 'dialkit/styles.css': './blank.css' } : {}),
  } },
} satisfies NextConfig;
export default config;
`);
    assert.match(out, /next\.config\.ts:3: alias for dialkit .*standin\.ts.*mallestudio.*remove/);
    assert.match(out, /next\.config\.ts:4: alias for dialkit\/styles\.css .*blank\.css.*mallestudio\/styles\.css.*remove/);
    assert.doesNotMatch(out, /check it by hand/);
  });

  test('an unknown key, spread or matcher can override alias resolution, so --write defers to the owner', () => {
    for (const table of [
      "{ dialkit: './src/standin.ts', [name]: file }",
      "{ ...other, dialkit: './src/standin.ts' }",
      "[...other, { find: 'dialkit', replacement: './src/standin.ts' }]",
      "[{ find: /studio/, replacement: file }, { find: 'dialkit', replacement: './src/standin.ts' }]",
    ]) {
      fresh();
      const out = keptConfig('vite.config.mjs', `export default { resolve: { alias: ${table} } };\n`);
      assert.match(out, /vite\.config\.mjs:1: alias for dialkit .*Check .*mallestudio.*remove/);
    }
  });

  test('computed keys participate in Dialstudio alias conflicts', () => {
    const out = keptConfig('vite.config.mjs', `const oldName = 'dialkit';
export default { resolve: { alias: {
  [oldName]: './src/standin.ts',
  [\`dialkit/styles.css\`]: './blank.css',
  ['mallestudio']: './custom.ts',
} } };
`);
    assert.match(out, /vite\.config\.mjs:3: alias for dialkit .*existing alias for mallestudio.*remove/);
    assert.match(out, /vite\.config\.mjs:4: alias for dialkit\/styles\.css .*existing alias for mallestudio.*remove/);
    assert.doesNotMatch(out, /check it by hand/);
  });

  test('only the exported Vite config owns aliases, even with matching objects beside it or inside a plugin', () => {
    const config = `import { defineConfig as vite } from 'vite';
const example = { resolve: { alias: { dialkit: './src/standin.ts' } } };
const config = vite(() => ({
  plugins: [{ resolve: { alias: { dialkit: './src/standin.ts' } } }],
  resolve: { alias: {
    dialkit: './src/standin.ts',
  } },
}));
export default config;
`;
    fs.writeFileSync(path.join(project, 'vite.config.mjs'), config);
    const out = migrateProject();
    assert.equal(read('vite.config.mjs'), config.replace("    dialkit: './src/standin.ts',\n", ''));
    assert.match(out, /vite\.config\.mjs:6: removed.*alias for dialkit/);
    assert.doesNotMatch(out, /vite\.config\.mjs:[24]:/);
  });

  test('Vite alias arrays keep unrelated entries when the DialKit stubs are removed', () => {
    planned();
    const config = read('vite.config.mjs');
    const dry = run(['dialkit-export.json']);
    assert.match(dry.out, /vite\.config\.mjs:4: will remove.*alias.*dialkit.*standin\.ts.*mallestudio/);
    assert.match(dry.out, /vite\.config\.mjs:6: will remove.*alias.*dialkit\/styles\.css.*blank\.css.*mallestudio\/styles\.css/);
    assert.equal(read('vite.config.mjs'), config);
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    assert.equal(read('vite.config.mjs'), config.replace(/^.*find: 'dialkit.*\n/gm, ''));
  });

  test('conditional Turbopack aliases to local stubs are reported in the plan and removed only with --write', () => {
    const config = `const enabled = process.env.SHOW_CONTROLS;
export default {
  turbopack: {
    resolveAlias: enabled ? {} : {
      dialkit: './standins/controls.ts',
      icons: './icons.ts', // keep this alias
      'dialkit/styles.css': './standins/dialkit.css'
    }
  }
};
`;
    fs.writeFileSync(path.join(project, 'next.config.ts'), config);
    fs.mkdirSync(path.join(project, 'standins'));
    fs.writeFileSync(path.join(project, 'standins/controls.ts'), 'export const DialRoot = () => null;\n');
    fs.writeFileSync(path.join(project, 'standins/dialkit.css'), '');
    planned();
    const dry = run(['dialkit-export.json']);
    assert.equal(dry.code, 0, dry.err);
    assert.equal(read('next.config.ts'), config);
    assert.match(dry.out, /changes next\.config\.ts/);
    assert.match(dry.out, /next\.config\.ts:5: .*remove.*alias.*dialkit.*standins\/controls\.ts.*mallestudio/);
    assert.match(dry.out, /next\.config\.ts:7: .*remove.*alias.*dialkit\/styles\.css.*standins\/dialkit\.css.*mallestudio\/styles\.css/);
    assert.doesNotMatch(dry.out, /check it by hand/);
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /next\.config\.ts:5: removed.*alias.*dialkit.*standins\/controls\.ts.*mallestudio/);
    assert.equal(read('next.config.ts'), config.replace("      dialkit: './standins/controls.ts',\n", '').replace("      'dialkit/styles.css': './standins/dialkit.css'\n", ''));
    assert.equal(read('standins/controls.ts'), 'export const DialRoot = () => null;\n');
  });

  test('Next webpack hook assignments get a fix without deleting executable code', () => {
    const config = `module.exports = {
  webpack(options) {
    options.resolve.alias.dialkit = './src/standin.ts';
    options.resolve.alias['dialkit/styles.css'] = './blank.css';
    return options;
  }
};
`;
    const out = keptConfig('next.config.js', config);
    assert.match(out, /next\.config\.js:3: alias for dialkit.*standin\.ts.*remove.*mallestudio/);
    assert.match(out, /next\.config\.js:4: alias for dialkit\/styles\.css.*blank\.css.*remove.*mallestudio\/styles\.css/);
    assert.doesNotMatch(out, /check it by hand/);
  });

  test('Vite removes local aliases in resolve.alias, leaving other uses of the same strings visible', () => {
    const config = `const sample = { alias: { dialkit: './src/empty.ts' }, label: 'dialkit' };
export default { resolve: { alias: {
  'dialkit/vanilla': './src/empty.ts',
  'icons': './src/icons',
} } };
`;
    fs.writeFileSync(path.join(project, 'vite.config.mjs'), config);
    fs.writeFileSync(path.join(project, 'src/empty.ts'), 'export {};\n');
    const out = migrateProject();
    assert.match(out, /vite\.config\.mjs:3: removed.*alias.*dialkit\/vanilla.*empty\.ts.*mallestudio\/vanilla/);
    assert.match(out, /vite\.config\.mjs:1: mentions "dialkit"; check it by hand/);
    assert.equal(read('vite.config.mjs'), config.replace("  'dialkit/vanilla': './src/empty.ts',\n", ''));
  });

  test('aliases with run-time targets, a custom resolver or an unknown entry stay with specific instructions', () => {
    const config = `export default { resolve: { alias: [
  { find: 'dialkit', replacement: chooseStub() },
  { find: 'dialkit/styles.css', replacement: './blank.css', customResolver: css },
  { find: 'dialkit/other', replacement: './src/standin.ts' },
] } };
`;
    const out = keptConfig('vite.config.mjs', config);
    assert.match(out, /vite\.config\.mjs:2: alias for dialkit.*chooseStub\(\).*remove.*mallestudio/);
    assert.match(out, /vite\.config\.mjs:3: alias for dialkit\/styles\.css.*blank\.css.*remove.*mallestudio\/styles\.css/);
    assert.match(out, /vite\.config\.mjs:4: alias for dialkit\/other.*standin\.ts.*no matching.*mallestudio/);
    assert.doesNotMatch(out, /check it by hand/);
  });

  test('Vite reports a path expression without running it or treating its path as a second task', () => {
    const config = `import path from 'node:path';
export default { resolve: { alias: {
  dialkit: path.resolve(__dirname, 'src/dialkit-stub.ts'),
} } };
`;
    const out = keptConfig('vite.config.mjs', config);
    assert.match(out, /vite\.config\.mjs:3: alias for dialkit.*path\.resolve.*dialkit-stub\.ts.*remove.*mallestudio/);
    assert.doesNotMatch(out, /check it by hand/);
  });

  test('an exact Vite regular expression with a URL target gets one action and stays unchanged', () => {
    const config = `import { fileURLToPath } from 'node:url';
export default { resolve: { alias: [
  { find: /^dialkit$/, replacement: fileURLToPath(new URL('./dialkit-stub.ts', import.meta.url)) },
] } };
`;
    const out = keptConfig('vite.config.mjs', config);
    assert.match(out, /vite\.config\.mjs:3: alias for dialkit.*fileURLToPath.*dialkit-stub\.ts.*remove.*mallestudio/);
    assert.doesNotMatch(out, /check it by hand/);
  });

  test('an existing Dialstudio alias is reported and neither mapping is overwritten', () => {
    const config = `export default { resolve: { alias: {
  dialkit: './src/standin.ts',
  mallestudio: './src/implementation.ts',
} } };
`;
    const out = keptConfig('vite.config.mjs', config);
    assert.match(out, /vite\.config\.mjs:2: alias for dialkit.*existing.*mallestudio.*remove/);
  });

  test('an alias pointing outside the project through a link is left to the owner', () => {
    const outside = path.join(scratch, 'external.ts');
    fs.writeFileSync(outside, 'export const value = 1;\n');
    fs.symlinkSync(outside, path.join(project, 'src/linked.ts'));
    const config = "export default { turbopack: { resolveAlias: { dialkit: './src/linked.ts' } } };\n";
    const out = keptConfig('next.config.ts', config);
    assert.match(out, /next\.config\.ts:1: alias for dialkit.*linked\.ts.*remove.*mallestudio/);
  });

  test('a config that cannot be parsed stays untouched with the location and how to fix the aliases', () => {
    const config = "export default { resolve: { alias: { dialkit: './src/standin.ts' } },\n  bad: ,\n};\n";
    const out = keptConfig('vite.config.mjs', config);
    assert.match(out, /vite\.config\.mjs:2: .*parse.*fix.*remove.*alias.*mallestudio/);
  });

  test('project imports for a feature flag keep their paths while imports of the package move', () => {
    const config = "import { SHOW_DIALKIT } from './src/dialkit';\nexport default { devIndicators: SHOW_DIALKIT };\n";
    const component = "import { SHOW_DIALKIT } from '@/dialkit';\nimport { DialRoot } from 'dialkit';\nexport const Panel = () => SHOW_DIALKIT && <DialRoot />;\n";
    fs.writeFileSync(path.join(project, 'src/dialkit.ts'), 'export const SHOW_DIALKIT = true;\n');
    fs.writeFileSync(path.join(project, 'next.config.ts'), config);
    fs.writeFileSync(path.join(project, 'src/Panel.tsx'), component);
    const out = migrateProject();
    assert.match(out, /next\.config\.ts:1: .*\.\/src\/dialkit.*keep.*project/);
    assert.match(out, /src\/Panel\.tsx:1: .*@\/dialkit.*keep.*project/);
    assert.doesNotMatch(out, /check it by hand/);
    assert.equal(read('next.config.ts'), config);
    assert.equal(read('src/Panel.tsx'), component.replace("from 'dialkit'", "from 'mallestudio'"));
  });

  test('code reading dialkit: localStorage is reported with where the values are now and how to read them', () => {
    planned();
    const result = run(['dialkit-export.json']);
    assert.equal(result.code, 0, result.err);
    assert.ok(result.out.includes(
      `src/follow-lens.ts:2: reads "dialkit:lens", where DialKit kept lens's values in the browser; Dialstudio keeps them in dialstudio/works/default/lens.json, by new keys (外形.圆角 → radius, 透明 → clear): import it (import lens from '../dialstudio/works/default/lens.json') and read lens.values, or read useDialKit(…, { id: 'lens' }) on a page that declares it`,
    ), result.out);
  });

  test('a config built at run time is reported with the function that builds it and the flat config to build, and left as it was', () => {
    planned();
    const grid = read('src/Grid.tsx');
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    assert.ok(result.out.includes(
      `src/Grid.tsx:6: grid's config is built at run time by gridConfig (src/grid-spec.ts:3), so it is not changed: make it build a flat config with English keys (间距.横向 → gapX, 间距.纵向 → gapY), as in useDialKit('Grid', { gapX: [8, 0, 32, 1], gapY: [4, 0, 32, 1] }, { id: 'grid' }), with no persist; then read v.间距.横向 as v.gapX`,
    ), result.out);
    assert.equal(read('src/Grid.tsx'), grid.replace("from 'dialkit'", "from 'mallestudio'"), 'only the import changes');
  });

  test('--write: values read under another name or taken apart are followed, and every read uses the new keys', () => {
    planned();
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    const code = read('src/Pen.tsx');
    assert.ok(code.includes("const pen = useDialKit('Pen', { width: [2, 1, 8, 1], color: '#ff0000', dashed: false }, { id: 'pen' });"), code);
    assert.ok(code.includes("strokeWidth={pen.width} stroke={pen.color} strokeDasharray={pen.dashed ? '4 2' : undefined}"), code);
    assert.ok(!/\bdials\b/.test(code) && !code.includes('const {'), `the alias and the destructuring are gone: ${code}`);
    assert.ok(!/src\/Pen\.tsx:\d/.test(result.out), `nothing left to do for pen: ${result.out}`);
  });

  test('--write: values handed on whole keep the shape they had, through a function the report names', () => {
    planned();
    const glass = read('src/Glass.tsx');
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    const code = read('src/Lens.tsx');
    assert.ok(code.includes("const v = lensShape(useDialKit('Lens', { radius: [12, 0, 40, 1], clear: true }, { id: 'lens' }));"), code);
    assert.ok(code.includes('function lensShape<V extends Record<\'radius\' | \'clear\', unknown>>(v: V) {'), code);
    assert.ok(code.includes('const shape = { 外形: { 圆角: v.radius }, 透明: v.clear };'), code);
    assert.ok(code.indexOf('lensShapes = new WeakMap') > code.indexOf("from './Glass'"), `the function goes after the imports: ${code}`);
    assert.equal(read('src/Glass.tsx'), glass, 'the code that takes them is unchanged');
    assert.ok(result.out.includes(
      "src/Lens.tsx:6: lens's values are handed on whole (line 7: dials={v}), so lensShape(…) gives them the shape they had: the code that takes them reads them as before. To read the new keys there (外形.圆角 → radius, 透明 → clear), change it and drop lensShape",
    ), result.out);
  });

  test('--write: a page loading a DialKit build kept in the project loads Dialstudio\'s in its place, its panel migrated', () => {
    planned();
    const dry = run(['dialkit-export.json']);
    assert.ok(dry.out.includes('changes bench/index.html') && dry.out.includes('changes bench/vendor/mallestudio/browser.global.js'), dry.out);
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    const html = read('bench/index.html');
    assert.ok(html.includes('<link rel="stylesheet" href="./vendor/mallestudio/styles.css" />'), html);
    assert.ok(html.includes('<script src="./vendor/mallestudio/browser.global.js"></script>'), html);
    assert.ok(html.includes("const kit = DialKit.createDialKit('Desk', { brightness: [1, 0, 2, 0.1], color: '#ffd8a8' }, { id: 'desk' });"), html);
    assert.ok(html.includes('lamp.style.opacity = String(kit.values.brightness / 2);') && html.includes('lamp.style.background = kit.values.color;'), html);
    assert.equal(read('bench/vendor/mallestudio/browser.global.js'), fs.readFileSync(path.join(root, 'dist/vanilla/browser.global.js'), 'utf8'));
    assert.equal(read('bench/vendor/mallestudio/styles.css'), fs.readFileSync(path.join(root, 'dist/vanilla/styles.css'), 'utf8'));
    assert.ok(result.out.includes('bench/vendor/dialkit: a copy of DialKit kept in the project, which no page loads now: delete it'), result.out);
  });

  test('a page whose panel is left to do by hand keeps its DialKit build, and the report says how to swap it', () => {
    fresh();
    const page = read('bench/index.html').replace("{ 光: { 亮度: [1, 0, 2, 0.1], 颜色: '#ffd8a8' } }", 'window.DESK_CONFIG');
    fs.writeFileSync(path.join(project, 'bench/index.html'), page);
    planned();
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    assert.equal(read('bench/index.html'), page, 'the page is left as it was');
    assert.equal(exists('bench/vendor/mallestudio'), false);
    assert.ok(result.out.includes(
      'bench/index.html:10: loads the DialKit build kept in bench/vendor/dialkit; it stays while desk (line 13) is left to do by hand. Then copy browser.global.js and styles.css from node_modules/mallestudio/dist/vanilla to bench/vendor/mallestudio, and load them here and at line 6 in its place',
    ), result.out);
  });

  test('edge cases: a taken name, a write to storage, a page under public/, a panel imported by a page, the installed build, code in a dialkit folder', () => {
    const write = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
      fs.writeFileSync(path.join(project, file), text);
    };
    const stub = read('bench/vendor/dialkit/browser.global.js');
    write('src/Lens.tsx', read('src/Lens.tsx').replace('/** The values', "const lensShape = 'round';\n\n/** The values"));
    write('src/save-pen.ts', "export const savePen = (values: unknown) => localStorage.setItem('dialkit:pen', JSON.stringify({ values }));\n");
    // Served from public/ by Vite under /vendor/…; declares no panel, so it is swapped.
    write('public/vendor/dialkit/browser.global.js', stub);
    write('splash.html', '<script src="/vendor/dialkit/browser.global.js"></script>\n<p>splash</p>\n');
    // A panel in a module the page's script imports, not on the exported page: the build stays.
    write('kiosk/vendor/dialkit/browser.global.js', stub);
    write('kiosk/index.html', '<script src="./vendor/dialkit/browser.global.js"></script>\n<script type="module" src="./app.js"></script>\n');
    write('kiosk/app.js', "import './panel.js';\n");
    write('kiosk/panel.js', "DialKit.createDialKit('亭', { 亮度: [1, 0, 2, 0.1] }, { id: 'kiosk' });\n");
    // DialKit's installed build, loaded straight from node_modules: reported, never written into.
    write('node_modules/dialkit/dist/browser.global.js', stub);
    write('installed.html', '<script src="./node_modules/dialkit/dist/browser.global.js"></script>\n');
    // The project's own module in a folder named dialkit is code, not a copy of DialKit.
    write('src/dialkit/panels.ts', "import { useDialKit } from 'dialkit';\nexport const usePanels = () => useDialKit('面板', { 大小: [1, 0, 2, 1] }, { id: 'panels' });\n");
    planned();
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    const lens = read('src/Lens.tsx');
    assert.ok(lens.includes('const v = lensShape2(useDialKit(') && lens.includes("const lensShape = 'round';"), lens);
    assert.ok(result.out.includes("src/save-pen.ts:1: writes \"dialkit:pen\", where DialKit kept pen's values in the browser; Dialstudio keeps them in dialstudio/works/default/pen.json, by new keys (笔触.粗细 → width, 笔触.颜色 → color, 虚线 → dashed), and does not read this: set values with npx mallestudio set pen.width <value> (for 笔触.粗细), or with setValue on a page that declares it"), result.out);
    assert.equal(read('splash.html'), '<script src="/vendor/mallestudio/browser.global.js"></script>\n<p>splash</p>\n');
    assert.ok(exists('public/vendor/mallestudio/browser.global.js') && !exists('vendor'), 'the build goes beside the copy, in public/');
    assert.ok(result.out.includes('public/vendor/dialkit: a copy of DialKit kept in the project, which no page loads now: delete it'), result.out);
    assert.ok(result.out.includes('kiosk/index.html:1: loads the DialKit build kept in kiosk/vendor/dialkit; it stays while kiosk (kiosk/panel.js:1) is left to do by hand.'), result.out);
    assert.equal(exists('kiosk/vendor/mallestudio'), false);
    assert.ok(result.out.includes("installed.html:1: loads ./node_modules/dialkit/dist/browser.global.js, DialKit's installed build: once mallestudio is installed, load node_modules/mallestudio/dist/vanilla/browser.global.js in its place"), result.out);
    assert.equal(exists('node_modules/mallestudio'), false, 'nothing is written into node_modules');
    assert.ok(result.out.includes('src/dialkit/panels.ts:2: panels was not on the exported page'), result.out);
    assert.ok(!result.out.includes('src/dialkit: a copy'), result.out);
  });
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
console.log(`${passed} migrate case tests passed`);
