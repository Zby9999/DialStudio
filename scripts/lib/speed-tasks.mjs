// One outcome, two executable recipes. Upstream edits are small, literal replacements
// on the translated fixture. Never derive a patch from the other workflow's result.
import assert from 'node:assert/strict';
import { parse } from '@babel/parser';
import { receiverFor, sourceFile } from './speed-upstream.mjs';

function add(id, fixture, path, type, args, section, label, from, to) {
  const [subject, key] = path.split('.');
  const file = sourceFile(subject);
  const [value, min, max, step] = args;
  const receiver = receiverFor(subject);
  const binding = access => [from, to.replace('@', access)];
  return {
    id, fixture, subject, category: 'add',
    run({ dialstudio, read, edit }) {
      const list = dialstudio('list', subject);
      assert.ok(list.includes(`${subject} "`));
      assert.ok(!list.includes(`"${label}" =`), 'control already present');
      const added = dialstudio('add', path, type, ...args.map(String), '--label', label, '--section', section);
      const access = added.match(/in code: (.+)/)[1].replace(`${subject}.values.`, receiver + '.');
      assert.ok(read(file).includes(from));
      edit(file, [binding(access)]);
    },
    edits(config) {
      const literal = type === 'slider' ? args : type === 'color' && value.startsWith('var(') ? { type, default: value } : value;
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
      assert.deepEqual(after.subjects, expected.subjects);
      parse(after.sources[file], { sourceType: 'module', plugins: ['jsx', 'typescript'] });
      let literal = typeof value === 'string' ? `'${value}'` : String(value);
      if (type === 'slider') literal = `[${args.join(', ')}]`;
      if (type === 'color' && value.startsWith('var(')) literal = `{ type: 'color', default: ${literal} }`;
      assert.ok(after.sources[file].includes(`${key}: ${literal},`));
      assert.ok(after.sources[file].includes(binding(`${receiver}.${key}`)[1]));
    },
  };
}

function change(id, fixture, path, label, value, lookup = false) {
  const [subject, key] = path.split('.');
  return {
    id, fixture, subject, category: 'change',
    edits(config) {
      const group = [config, ...Object.values(config)].find(item => Object.hasOwn(item, label));
      const old = group[label];
      if (Array.isArray(old)) return [[`"${label}": [${old[0]},`, `"${label}": [${value},`]];
      if (typeof old === 'object') return [[old.default, value]];
      return [[`"${label}": ${JSON.stringify(old)}`, `"${label}": ${JSON.stringify(value)}`]];
    },
    run({ dialstudio }) {
      let target = path;
      if (lookup) {
        // Subject lines are flush left. Both Card and CTA have a 圆角.
        const blocks = dialstudio('list', label).split(/\n(?=\S)/);
        const match = blocks.find(block => block.startsWith(subject + ' "'));
        const row = match.split('\n').find(line => line.includes(`"${label}" =`));
        target = subject + '.' + row.trim().split(' ')[0];
      }
      dialstudio('set', target, String(value));
    },
    check(before, after) {
      const expected = structuredClone(before);
      expected.subjects[subject].values[key] = value;
      assert.deepEqual(after, expected);
    },
  };
}

function organize(id, fixture, command, edits) {
  const args = command.split(' ');
  const subject = args[1].split('.')[0];
  return {
    id, fixture, subject, category: 'organize', edits,
    run: ({ dialstudio }) => dialstudio(...args),
    check(before, after) {
      // The independently edited DialKit declaration checks the new structure.
      const expected = structuredClone(before);
      const structure = after.subjects[subject].structure;
      assert.notDeepEqual(structure, expected.subjects[subject].structure);
      expected.subjects[subject].structure = structure;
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

export const tasks = [
  add('title-spacing', 'landing', 'hero.tracking', 'slider', [0, -4, 8, 1], '文字', '字距',
    'fontSize: ', 'letterSpacing: @, fontSize: '),
  add('title-text', 'landing', 'hero.headline', 'text', ['Make it yours'], '文字', '标题',
    'Make it yours\n      </h1>', '{@}\n      </h1>'),
  add('card-padding', 'landing', 'card.padding', 'slider', [12, 0, 48, 1], '布局', '内边距',
    "margin: '0 auto'", "padding: @, margin: '0 auto'"),
  add('card-opacity', 'landing', 'card.opacity', 'slider', [1, 0, 1, 0.01], '外观', '不透明度',
    "margin: '0 auto'", "opacity: @, margin: '0 auto'"),
  add('cta-ink', 'landing', 'cta.ink', 'color', ['var(--ink)'], '颜色', '文字色',
    'border: 0', 'color: @, border: 0'),
  add('cta-disable', 'landing', 'cta.disabled', 'toggle', [false], '交互', '禁用',
    '<button style=', '<button disabled={@} style='),
  add('glow-opacity', 'landing', 'background.glowOpacity', 'slider', [1, 0, 1, 0.05], '外观', '光斑浓度',
    "top: '30%'", "opacity: @, top: '30%'"),
  add('panel-margin', 'dense', 'panel.marginY', 'slider', [40, 0, 96, 1], '布局', '垂直边距',
    "margin: '40px auto'", 'margin: `${@}px auto`'),
  add('particle-color', 'scene', 'particles.color', 'color', ['#7dd3fc'], '颜色', '粒子色',
    "ctx.fillStyle = '#7dd3fc'", 'ctx.fillStyle = @'),
  add('camera-rotation', 'scene', 'camera.rotation', 'slider', [0, -3, 3, 0.1], '布局', '旋转',
    'ctx.scale(', 'ctx.rotate(@);\n  ctx.scale('),

  change('card-width', 'landing', 'card.width', '宽度', 400),
  change('cta-radius', 'landing', 'cta.radius', '圆角', 14, true),
  change('card-tint', 'landing', 'card.tint', '底色', '#e8eaf0'),
  change('cta-token', 'landing', 'cta.fill', '填充色', 'var(--accent)'),
  change('hero-subtitle', 'landing', 'hero.subtitle', '副标题', 'Ready to go.'),
  change('hide-avatar', 'messy', 'card.showAvatar', '显示头像', false),
  change('banner-height', 'messy', 'banner.height', '高度', 64),
  change('shadow-spread', 'dense', 'panel.shadowSpread', '阴影扩散', -4),
  change('particle-count', 'scene', 'particles.count', '数量', 480),
  change('camera-zoom', 'scene', 'camera.zoom', '缩放', 1.5),

  organize('rename-section', 'messy', 'section card 杂项 --rename 外观', () => [['"杂项"', '"外观"']]),
  organize('shorten-label', 'messy', 'label banner.opacity 透明度', () => [['"透明度(0隐)"', '"透明度"']]),
  organize('particle-radius', 'scene', 'label particles.size 半径', () => [['"大小"', '"半径"']]),
  organize('collapse-appearance', 'dense', 'section panel 外观 --collapsed', () => [
    ['"外观": {', '"外观": {"_collapsed": true, '],
  ]),
  organize('motion-first', 'landing', 'section hero 动效 --before 文字', config => {
    const title = `"文字": {${rows(config['文字'])}}`;
    const motion = `"动效": {${rows(config['动效'])}}`;
    return [[`${title},\n    ${motion}`, `${motion},\n    ${title}`]];
  }),
  organize('width-first', 'messy', 'move banner.width --before banner.height', config => [
    [rows(config['尺寸']), rows(config['尺寸'], ['宽度', '高度'])],
  ]),
  organize('group-padding', 'messy', 'move card.padding --section 布局', config => {
    const padding = rows(config, ['内边距']);
    return [[padding + ',\n    ', ''], appendSection('card', '布局', padding), ['card["内边距"]', 'card["布局"]["内边距"]']];
  }),
  organize('merge-layout', 'messy', 'move banner.height banner.width --section 布局 --before banner.gap', config => {
    const sizes = rows(config['尺寸']);
    return [[`"尺寸": {${sizes}},\n    "布局": {`, `"布局": {${sizes}, `], ['["尺寸"]', '["布局"]']];
  }),
  organize('split-colors', 'messy', 'move card.fill card.ink --section 颜色', config => {
    const colors = rows(config['杂项'], ['底色', '文字色']);
    return [
      [', ' + colors, ''], appendSection('card', '颜色', colors),
      ['["杂项"]["底色"]', '["颜色"]["底色"]'], ['["杂项"]["文字色"]', '["颜色"]["文字色"]'],
    ];
  }),
  organize('split-shadow', 'dense', 'move panel.shadowBlur panel.shadowSpread panel.shadowOpacity --section 阴影', config => {
    const labels = ['阴影模糊', '阴影扩散', '阴影浓度'];
    const shadows = rows(config['外观'], labels);
    return [
      [shadows + ', ', ''], appendSection('panel', '阴影', shadows),
      ...labels.map(label => [`["外观"]["${label}"]`, `["阴影"]["${label}"]`]),
    ];
  }),
];
