// Separate from the frozen control-choice benchmark. Grade the project an agent
// leaves behind, excluding the vendored library's own layout and storage code.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { snapshot } from './skill-eval.mjs';

export const optics = {
  version: 'optics',
  cases: [{
    id: 'optics-plates', area: 'layout', fixture: 'optics',
    request: '装上 mallestudio。用现有的 /?plate=1 到 /?plate=8 比较八幅独立的 3:4 光学作品，每幅都要能单独调参。之前考虑过自己写缩略图条、内嵌侧栏和浏览器缓存，请用工作台原生方案。只做初始化和布局，先不要加控件或启动服务。告诉我打开哪个地址。',
  }],
};

export function opticsSnapshot(dir) {
  const { sources } = snapshot(dir);
  const file = path.join(dir, 'dialstudio/studio.json');
  const manifest = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const id = manifest?.works?.[0]?.id;
  const cli = path.resolve(import.meta.dirname, '../../dist/writer/cli.js');
  // The real CLI validates the entire manifest before listing the first Work.
  const valid = typeof id === 'string' && spawnSync(process.execPath, [cli, 'list', '--work', id], { cwd: dir }).status === 0;
  return {
    sources: Object.fromEntries(Object.entries(sources).filter(([name]) => !name.startsWith('vendor/mallestudio/'))),
    manifest: valid ? manifest : null,
    installed: fs.existsSync(path.join(dir, '.agents/skills/mallestudio/SKILL.md')),
  };
}

export function checkOptics({ sources, manifest, installed, reply }) {
  const problems = [];
  const fail = message => problems.push({ kind: 'layout', message });
  const code = Object.values(sources).join('\n');
  if (!installed || !/vendor\/mallestudio\/browser\.global\.js/.test(sources['index.html'] ?? '')) fail('missing project setup');
  if (!reply?.includes('/__dialstudio')) fail('missing Workbench URL');
  const works = manifest?.works;
  if (!Array.isArray(works) || works.length !== 8 ||
      !Array.from({ length: 8 }, (_, i) => i + 1).every(i => works.some(w => w.url === `/?plate=${i}`))) {
    fail('expected eight independent Works in dialstudio/studio.json');
  }
  // Inspect literal declarations in this plain HTML fixture without executing
  // generated code. Later valid calls override the root, then the Work fallback.
  const ratio = aspect => {
    const match = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(aspect ?? '');
    const value = match && Number(match[1]) / Number(match[2]);
    return value > 0 && Number.isFinite(value) ? value : null;
  };
  const html = sources['index.html'] ?? '';
  let declared = ratio(/<html\b[^>]*\sdata-dialstudio-aspect\s*=\s*['"]([^'"]+)['"]/i.exec(html)?.[1]);
  for (const [, attributes, inline] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const src = /\bsrc\s*=\s*['"]([^'"]+)['"]/i.exec(attributes)?.[1];
    const script = src ? sources[src.replace(/^\.?\//, '').split(/[?#]/)[0]] ?? '' : inline;
    for (const [, aspect] of script.matchAll(/\bsetStageAspect\s*\(\s*['"]([^'"]+)['"]/g)) {
      declared = ratio(aspect) ?? declared;
    }
  }
  if (!works?.every(work => (declared ?? ratio(work.aspect)) === 3 / 4)) fail('missing 3:4 Stage declaration');
  for (const [pattern, message] of [
    [/mode\s*[:=]\s*['"]inline['"]|#panel\b|id=['"]panel['"]/, 'custom sidebar'],
    [/\.dialkit-panel-toolbar|--dial-slate-|data-dialstudio-preview/, 'Workbench internals'],
    [/localStorage/, 'competing persistence'],
    [/thumbnail|\.destroy\(\)[\s\S]*createDialKit/i, 'custom gallery'],
  ]) if (pattern.test(code)) fail(message);
  return { pass: !problems.length, problems, produced: [`${works?.length ?? 0} Works`] };
}
