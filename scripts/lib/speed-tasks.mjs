// One outcome, two executable recipes. Upstream edits are small, literal replacements
// on the translated fixture. Never derive a patch from the other workflow's result.
import assert from 'node:assert/strict';
import { parse } from '@babel/parser';
import { configValue, receiverFor, sourceFile } from './speed-source.mjs';

function add(id, fixture, { path, type, args, section, label }, [from, to]) {
  const [subject, key] = path.split('.');
  const file = sourceFile(subject);
  const [value, min, max, step] = args;
  const receiver = receiverFor(subject);
  const binding = access => [from, to.replace('@', access)];
  return {
    id, fixture, subject, category: 'add',
    run({ mallestudio, edit }) {
      const list = mallestudio('list', '--brief', subject);
      assert.ok(list.includes(`${subject} "`));
      assert.ok(!list.includes(` "${label}" `), 'control already present');
      const added = mallestudio('add', path, type, ...args.map(String), '--label', label, '--section', section);
      const access = added.match(/in code: (.+)/)[1].replace(`${subject}.values.`, receiver + '.');
      edit(file, [binding(access)]);
    },
    edits(config) {
      const literal = configValue({ type, min, max, step }, value);
      const row = `"${label}": ${JSON.stringify(literal)}`;
      const group = config[section];
      const last = group && rows(group, [Object.keys(group).at(-1)]);
      const insert = last ? [last, `${last}, ${row}`] : appendSection(subject, section, row);
      return [insert, binding(`${receiver}["${section}"]["${label}"]`)];
    },
    check(before, after) {
      const expected = structuredClone(before);
      const data = expected.subjects[subject];
      data.values[key] = data.defaults[key] = value;
      data.declared.controls[key] = type === 'slider' ? { type, min, max, step } : { type };
      data.structure.controls[key] = { label };
      const group = data.structure.sections.find(item => item.label === section);
      if (group) group.controls.push(key);
      else data.structure.sections.push({ label: section, controls: [key] });
      parse(after.sources[file], { sourceType: 'module', plugins: ['jsx', 'typescript'] });
      let literal = typeof value === 'string' ? `'${value}'` : String(value);
      if (type === 'slider') literal = `[${args.join(', ')}]`;
      if (type === 'color' && value.startsWith('var(')) literal = `{ type: 'color', default: ${literal} }`;
      // Translation replaces the declaration. Check the original defaults and the
      // rest of the source here, before the two upstream stores see it.
      const [target, replacement] = binding(`${receiver}.${key}`);
      const end = new RegExp(`^( *)}, { id: '${subject}'`, 'm');
      expected.sources[file] = before.sources[file].replace(target, () => replacement)
        .replace(end, (line, indent) => `${indent}  ${key}: ${literal},\n${line}`);
      assert.deepEqual(after, expected);
    },
  };
}

function change(id, fixture, path, label, value, { byLabel = false } = {}) {
  const [subject, key] = path.split('.');
  const args = [byLabel ? `${subject}:${label}` : path, String(value)];
  return {
    id, fixture, subject, category: 'change', args,
    edits(config) {
      const group = [config, ...Object.values(config)].find(item => Object.hasOwn(item, label));
      const old = group[label];
      if (Array.isArray(old)) return [[`"${label}": [${old[0]},`, `"${label}": [${value},`]];
      if (typeof old === 'object') return [[old.default, value]];
      return [[`"${label}": ${JSON.stringify(old)}`, `"${label}": ${JSON.stringify(value)}`]];
    },
    run: ({ mallestudio }) => mallestudio('set', ...args),
    apply(expected) { expected.subjects[subject].values[key] = value; },
    check(before, after) {
      const expected = structuredClone(before);
      this.apply(expected);
      assert.deepEqual(after, expected);
    },
  };
}

// Expected edits to the original Dialstudio data. Keep these independent of the
// observed files and of the literal source edits supplied to the two releases.
const organization = {
  'rename-section'({ sections }) { sections[0].label = '外观'; },
  'shorten-label'({ controls }) { controls.opacity.label = '透明度'; },
  'particle-radius'({ controls }) { controls.size.label = '半径'; },
  'collapse-appearance'({ sections }) { sections[1].collapsed = true; },
  'motion-first'({ sections }) { sections.reverse(); },
  'width-first'({ sections }) { sections[0].controls = ['width', 'height']; },
  'group-padding'({ sections }) { sections.push({ label: '布局', controls: ['padding'] }); },
  'merge-layout'({ sections }) {
    sections.splice(0, 2, { label: '布局', controls: ['height', 'width', 'gap'] });
  },
  'split-colors'({ sections }) {
    sections[0].controls = ['radius', 'shadow'];
    sections.push({ label: '颜色', controls: ['fill', 'ink'] });
  },
  'split-shadow'({ sections }) {
    sections[1].controls.splice(2, 3);
    sections.push({ label: '阴影', controls: ['shadowBlur', 'shadowSpread', 'shadowOpacity'] });
  },
};

function organize(id, fixture, args, edits) {
  const subject = args[1].split('.')[0];
  return {
    id, fixture, subject, category: 'organize', edits,
    run: ({ mallestudio }) => mallestudio(args[0], '--brief', ...args.slice(1)),
    full: ({ mallestudio }) => mallestudio(...args),
    check(before, after) {
      const expected = structuredClone(before);
      organization[id](expected.subjects[subject].structure);
      assert.notDeepEqual(expected, before);
      assert.deepEqual(after, expected);
    },
  };
}

function appendSection(subject, label, rows) {
  const end = `\n  }, { id: '${subject}'`;
  return [end, `,\n    "${label}": {${rows}}${end}`];
}

function rows(group, labels = Object.keys(group)) {
  return labels.map(label => `"${label}": ${JSON.stringify(group[label])}`).join(', ');
}

function splitSection(subject, from, to, labels) {
  return config => {
    const moved = rows(config[from], labels);
    const span = Object.keys(config[from]).at(-1) === labels.at(-1) ? ', ' + moved : moved + ', ';
    return [
      [span, ''], appendSection(subject, to, moved),
      ...labels.map(label => [`["${from}"]["${label}"]`, `["${to}"]["${label}"]`]),
    ];
  };
}

export const tasks = [
  add('title-spacing', 'landing', { path: 'hero.tracking', type: 'slider', args: [0, -4, 8, 1], section: '文字', label: '字距' },
    ['fontSize: ', 'letterSpacing: @, fontSize: ']),
  add('title-text', 'landing', { path: 'hero.headline', type: 'text', args: ['Make it yours'], section: '文字', label: '标题' },
    ['Make it yours\n      </h1>', '{@}\n      </h1>']),
  add('card-padding', 'landing', { path: 'card.padding', type: 'slider', args: [12, 0, 48, 1], section: '布局', label: '内边距' },
    ["margin: '0 auto'", "padding: @, margin: '0 auto'"]),
  add('card-opacity', 'landing', { path: 'card.opacity', type: 'slider', args: [1, 0, 1, 0.01], section: '外观', label: '不透明度' },
    ["margin: '0 auto'", "opacity: @, margin: '0 auto'"]),
  add('cta-ink', 'landing', { path: 'cta.ink', type: 'color', args: ['var(--ink)'], section: '颜色', label: '文字色' },
    ['border: 0', 'color: @, border: 0']),
  add('cta-disable', 'landing', { path: 'cta.disabled', type: 'toggle', args: [false], section: '交互', label: '禁用' },
    ['<button style=', '<button disabled={@} style=']),
  add('glow-opacity', 'landing', { path: 'background.glowOpacity', type: 'slider', args: [1, 0, 1, 0.05], section: '外观', label: '光斑浓度' },
    ["top: '30%'", "opacity: @, top: '30%'"]),
  add('panel-margin', 'dense', { path: 'panel.marginY', type: 'slider', args: [40, 0, 96, 1], section: '布局', label: '垂直边距' },
    ["margin: '40px auto'", 'margin: `${@}px auto`']),
  add('particle-color', 'scene', { path: 'particles.color', type: 'color', args: ['#7dd3fc'], section: '颜色', label: '粒子色' },
    ["ctx.fillStyle = '#7dd3fc'", 'ctx.fillStyle = @']),
  add('camera-rotation', 'scene', { path: 'camera.rotation', type: 'slider', args: [0, -3, 3, 0.1], section: '布局', label: '旋转' },
    ['ctx.scale(', 'ctx.rotate(@);\n  ctx.scale(']),

  change('card-width', 'landing', 'card.width', '宽度', 400),
  change('cta-radius', 'landing', 'cta.radius', '圆角', 14, { byLabel: true }),
  change('card-tint', 'landing', 'card.tint', '底色', '#e8eaf0'),
  change('cta-token', 'landing', 'cta.fill', '填充色', 'var(--accent)'),
  change('hero-subtitle', 'landing', 'hero.subtitle', '副标题', 'Ready to go.'),
  change('hide-avatar', 'messy', 'card.showAvatar', '显示头像', false),
  change('banner-height', 'messy', 'banner.height', '高度', 64),
  change('shadow-spread', 'dense', 'panel.shadowSpread', '阴影扩散', -4),
  change('particle-count', 'scene', 'particles.count', '数量', 480),
  change('camera-zoom', 'scene', 'camera.zoom', '缩放', 1.5),

  organize('rename-section', 'messy', ['section', 'card', '杂项', '--rename', '外观'], [['"杂项"', '"外观"']]),
  organize('shorten-label', 'messy', ['label', 'banner.opacity', '透明度'], [['"透明度(0隐)"', '"透明度"']]),
  organize('particle-radius', 'scene', ['label', 'particles.size', '半径'], [['"大小"', '"半径"']]),
  organize('collapse-appearance', 'dense', ['section', 'panel', '外观', '--collapsed'], [
    ['"外观": {', '"外观": {"_collapsed": true, '],
  ]),
  organize('motion-first', 'landing', ['section', 'hero', '动效', '--before', '文字'], config => {
    const title = `"文字": {${rows(config['文字'])}}`;
    const motion = `"动效": {${rows(config['动效'])}}`;
    return [[`${title},\n    ${motion}`, `${motion},\n    ${title}`]];
  }),
  organize('width-first', 'messy', ['move', 'banner.width', '--before', 'height'], config => [
    [rows(config['尺寸']), rows(config['尺寸'], ['宽度', '高度'])],
  ]),
  organize('group-padding', 'messy', ['move', 'card.padding', '--section', '布局'], config => {
    const padding = rows(config, ['内边距']);
    return [[padding + ',\n    ', ''], appendSection('card', '布局', padding), ['card["内边距"]', 'card["布局"]["内边距"]']];
  }),
  organize('merge-layout', 'messy', ['move', 'banner.height', 'width', '--section', '布局', '--before', 'gap'], config => {
    const sizes = rows(config['尺寸']);
    return [[`"尺寸": {${sizes}},\n    "布局": {`, `"布局": {${sizes}, `], ['["尺寸"]', '["布局"]']];
  }),
  organize('split-colors', 'messy', ['move', 'card.fill', 'ink', '--section', '颜色'],
    splitSection('card', '杂项', '颜色', ['底色', '文字色'])),
  organize('split-shadow', 'dense', ['move', 'panel.shadowBlur', 'shadowSpread', 'shadowOpacity', '--section', '阴影'],
    splitSection('panel', '外观', '阴影', ['阴影模糊', '阴影扩散', '阴影浓度'])),
];

// One coordinated layout change, separate from the thirty individual requests.
const components = [
  change('heading', 'landing', 'hero.titleSize', '标题字号', 72),
  change('glow', 'landing', 'background.glowSize', '光斑大小', 620),
  change('button', 'landing', 'cta.radius', '圆角', 14),
  change('card', 'landing', 'card.width', '宽度', 400),
  change('announcement', 'messy', 'banner.height', '高度', 64),
  change('panel', 'dense', 'panel.shadowBlur', '阴影模糊', 24),
];
export const pageChange = {
  id: 'page-change', category: 'supplement', fixture: 'page', subject: 'hero', components,
  run: ({ mallestudio }) => mallestudio('set', ...components.flatMap(part => part.args)),
  check(before, after) {
    const expected = structuredClone(before);
    for (const part of components) part.apply(expected);
    assert.deepEqual(after, expected);
  },
};

// The same complete tidy request with either a single batch or ordinary CLI calls.
// No per-control calls for things one existing move or set can already do together.
export const tidy = {
  fixture: 'messy',
  steps: [
    ['section', 'card', '杂项', '--rename', '外观'],
    ['move', 'card.fill', 'card.ink', '--section', '颜色'],
    ['move', 'card.padding', '--section', '布局'],
    ['section', 'card', '布局', '--before', '外观'],
    ['move', 'card.title', '--section', '文字'],
    ['section', 'card', '其他设置', '--rename', '交互', '--after', '文字'],
    ['move', 'card.showAvatar', '--section', '内容'],
    ['move', 'banner.width', 'banner.height', '--section', '布局', '--before', 'banner.gap'],
    ['section', 'banner', '布局', '--collapsed'],
    ['label', 'banner.opacity', '透明度'],
    ['hint', 'banner.opacity', '设为 0 时隐藏横幅'],
    ['move', 'banner.fill', '--section', '颜色'],
    ['set', 'card.showAvatar', 'false', 'banner.height', '64'],
  ],
  check(before, after) {
    const expected = structuredClone(before);
    const { card, banner } = expected.subjects;
    card.structure.sections = [
      { label: '布局', controls: ['padding'] }, { label: '外观', controls: ['radius', 'shadow'] },
      { label: '颜色', controls: ['fill', 'ink'] }, { label: '文字', controls: ['title'] },
      { label: '交互', controls: ['hoverLift'] }, { label: '内容', controls: ['showAvatar'] },
    ];
    banner.structure.sections = [
      { label: '布局', controls: ['width', 'height', 'gap'], collapsed: true },
      { label: '外观', controls: ['opacity'] }, { label: '颜色', controls: ['fill'] },
    ];
    banner.structure.controls.opacity = { label: '透明度', hint: '设为 0 时隐藏横幅' };
    card.values.showAvatar = false;
    banner.values.height = 64;
    assert.deepEqual(after, expected);
  },
};
