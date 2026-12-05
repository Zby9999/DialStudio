// `dialstudio migrate` (issue #32): move a DialKit project to Dialstudio.
//
//   dialstudio migrate --export-script         the script to run in the DialKit page's console; it saves
//                                              dialkit-export.json (its panels, and the values this browser kept)
//   dialstudio migrate <export.json>...        plan the migration and say what needs deciding
//   dialstudio migrate <export.json>... --write
//                                              write the Subject files and change the code, then list what is left
//                                              to do by hand
//
// The plan (dialstudio/migrate-plan.json, src/cli/migrate/plan.ts) is where the decisions live; each run keeps the
// ones already made. Every run writes the plan; nothing else is written while the plan has a problem, and the run
// says what to fix. A run without --write also lists what --write would leave to do by hand.
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_WORK, STUDIO_DIR, type DeclaredControl } from '../../writer/protocol';
import { estimateLabelWidth, isOverLimit, LABEL_LIMITS } from '../../label-limits';
import { CommandError, writeFiles, type Json } from '../subjects';
import { EXPORT_SCRIPT, leaves, readExports, type ExportedControl, type ExportedPanel } from './export';
import { checkPlan, isPlaced, makePlan, PLAN_FILE, type Notes, type Plan } from './plan';
import { rewriteModule, reads, scan, suggestedKeys, configValue, untouchable, type Site, type SiteEdit } from './source';

export const MIGRATE_USAGE = `  dialstudio migrate --export-script               the script to run in a DialKit page's console: saves its panels and stored values
  dialstudio migrate <export.json>... [--write]     plan moving a DialKit project to Dialstudio (${PLAN_FILE}); --write does it`;

export type MigrateResult = { code: number; out: string; err: string };

export function migrate(argv: string[], cwd: string): MigrateResult {
  const files: string[] = [];
  let write = false;
  let root = cwd;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--export-script') return { code: 0, out: `${EXPORT_SCRIPT}\n`, err: '' };
    if (arg === '--write') write = true;
    else if (arg === '--root') root = path.resolve(cwd, argv[++i] ?? '.');
    else if (arg.startsWith('--root=')) root = path.resolve(cwd, arg.slice(7));
    else if (arg.startsWith('-')) throw new CommandError(`unknown option ${arg}\nusage:\n${MIGRATE_USAGE}`, 2);
    else files.push(path.resolve(cwd, arg));
  }
  if (!files.length) throw new CommandError(`migrate needs the file the export script saved; get the script with: dialstudio migrate --export-script\nusage:\n${MIGRATE_USAGE}`, 2);

  const exported = readExports(files);
  const panels = exported.panels.filter((panel) => panel.kind !== 'timeline');
  const notes: Notes = [];
  const manual: string[] = [];
  const rel = (file: string) => path.relative(root, file) || file;
  if (!panels.length) throw new CommandError(`no DialKit panel in ${files.map(rel).join(', ')}: run the export script on the page that shows the panels`);
  for (const panel of exported.panels) if (panel.kind === 'timeline') manual.push(`${panel.id}: a DialKit timeline panel is not migrated; declare its tracks with useDialTimeline by hand`);

  const found = scan(root);
  const siteOf = new Map<string, Site>();
  for (const panel of panels) {
    const site = found.sites.find((s) => s.id === panel.id) ?? found.sites.find((s) => s.id === null && s.name === panel.name);
    if (site) siteOf.set(panel.id, site);
  }
  const suggested = new Map<string, Map<string, string>>();
  for (const [id, site] of siteOf) {
    const panel = panels.find((p) => p.id === id)!;
    const paths = new Set(leaves(panel.controls).map(({ control }) => control.path));
    suggested.set(id, suggestedKeys(site, reads(site, paths, folderPaths(panel)).reads));
  }

  const planPath = path.join(root, PLAN_FILE);
  let previous: unknown = null;
  if (fs.existsSync(planPath)) {
    try {
      previous = JSON.parse(fs.readFileSync(planPath, 'utf8'));
    } catch (error) {
      throw new CommandError(`${PLAN_FILE} is not JSON (${error instanceof Error ? error.message : error}); fix it, or delete it to plan again`);
    }
  }
  const plan = makePlan(panels, previous, suggested, notes);
  fs.mkdirSync(path.dirname(planPath), { recursive: true });
  const planText = JSON.stringify(plan, null, 2) + '\n';
  if (!fs.existsSync(planPath) || fs.readFileSync(planPath, 'utf8') !== planText) fs.writeFileSync(planPath, planText);

  const problems = checkPlan(plan, panels);
  for (const key of Object.values(plan.panels).flatMap((p) => Object.keys(p.subjects))) {
    if (fs.existsSync(subjectFile(root, key))) problems.push(`${key}: ${rel(subjectFile(root, key))} already exists; this Subject was migrated before (pick another key in the plan, or delete the file)`);
  }

  // Values: what this browser kept, else what the page showed; by DialKit path.
  const valuesOf = (panel: ExportedPanel): Record<string, Json> => ({ ...panel.values, ...(exported.storage[`dialkit:${panel.id}`]?.values ?? {}) });
  for (const key of Object.keys(exported.storage)) {
    const id = key.slice('dialkit:'.length);
    if (!panels.some((p) => p.id === id)) manual.push(`${id}: this browser kept values for it, but its panel was not on the exported page; export from the page that shows it to migrate them`);
  }
  if (!Object.keys(exported.storage).length) notes.push('no values were kept in the browser the export came from: every Subject starts at its defaults');

  const lines: string[] = [];
  lines.push(`plan: ${rel(planPath)} (${panels.length} panel${panels.length === 1 ? '' : 's'} from ${files.map(rel).join(', ')})`);
  for (const note of notes) lines.push(`  check: ${note}`);
  if (problems.length) {
    return {
      code: 1,
      out: lines.join('\n') + '\n',
      err: `needs a decision in ${rel(planPath)}, then run again:\n${problems.map((p) => `  ${p}`).join('\n')}\n`,
    };
  }

  // Subject files.
  const writes: { file: string; text: string }[] = [];
  const subjectsDone: string[] = [];
  for (const panel of panels) {
    const planned = plan.panels[panel.id];
    const metas = new Map(leaves(panel.controls).map(({ control }) => [control.path, control]));
    const values = valuesOf(panel);
    for (const [key, label] of Object.entries(planned.subjects)) {
      const file: { values: Record<string, Json>; defaults: Record<string, Json>; structure: Record<string, Json>; declared: { label: string; controls: Record<string, DeclaredControl> } } = {
        values: {}, defaults: {}, structure: {}, declared: { label, controls: {} },
      };
      const sections: { label: string; controls: string[] }[] = [];
      const words: Record<string, { label: string; hint?: string }> = {};
      for (const [from, entry] of Object.entries(planned.controls)) {
        if (!isPlaced(entry) || entry.subject !== key) continue;
        const meta = metas.get(from);
        if (!meta) continue;
        const declared = declare(meta);
        if (declared) {
          file.declared.controls[entry.key] = declared;
          const fallback = panel.defaults?.[from] ?? values[from] ?? null;
          file.values[entry.key] = values[from] ?? fallback;
          file.defaults[entry.key] = fallback;
        }
        words[entry.key] = { label: entry.label, ...(entry.hint ? { hint: entry.hint } : {}) };
        if (entry.section !== null) {
          const section = sections.find((s) => s.label === entry.section) ?? sections[sections.push({ label: entry.section, controls: [] }) - 1];
          section.controls.push(entry.key);
        }
      }
      file.structure = { ...(sections.length ? { sections } : {}), controls: words } as Record<string, Json>;
      writes.push({ file: subjectFile(root, key), text: JSON.stringify(file, null, 2) + '\n' });
      subjectsDone.push(`${key} "${label}": ${count(Object.keys(words).length, 'control')} in ${count(sections.length, 'Section')}`);
    }
  }

  // Code.
  const editsByMod = new Map<Site['mod'], Map<Site, SiteEdit>>();
  for (const mod of found.mods) editsByMod.set(mod, new Map());
  for (const panel of panels) {
    const planned = plan.panels[panel.id];
    const site = siteOf.get(panel.id);
    const subjectKeys = Object.keys(planned.subjects);
    const placedEntries = Object.entries(planned.controls).flatMap(([from, e]) => (isPlaced(e) ? [[from, e] as const] : []));
    const keyMap = placedEntries.map(([from, e]) => `${from} → ${subjectKeys.length > 1 ? `${e.subject}.${e.key}` : e.key}`);
    const keysToGive = `give it flat English keys (${keyMap.slice(0, 3).join(', ')}${keyMap.length > 3 ? `, … ${keyMap.length} in all, in ${PLAN_FILE}` : ''})`;
    for (const { control } of leaves(panel.controls)) {
      for (const option of control.options ?? []) {
        const label = typeof option === 'string' ? option : option.label;
        if (isOverLimit('option', estimateLabelWidth(label))) {
          manual.push(`${site ? `${rel(site.mod.file)}:${site.line}` : panel.id}: the option label ${JSON.stringify(label)} of ${subjectKeys.length > 1 ? panel.id : subjectKeys[0]} ${control.path} is wider than the ${LABEL_LIMITS.option} an option label may be; shorten it in the code`);
        }
      }
    }
    if (!site) {
      manual.push(`${panel.id}: no useDialKit or createDialKit call with this id in the source; declare ${subjectKeys.join(', ')} by hand with the keys in the plan`);
      continue;
    }
    const where = `${rel(site.mod.file)}:${site.line}`;
    const replay = Object.entries(planned.controls).filter(([, e]) => 'replay' in e).map(([from]) => from);
    for (const [from, e] of Object.entries(planned.controls)) if ('drop' in e) manual.push(`${where} ${panel.id} ${from}: ${e.drop}`);
    if (subjectKeys.length > 1) {
      manual.push(`${where}: ${panel.id} is split into ${subjectKeys.join(', ')}: declare one Subject per call, each with its flat keys (${PLAN_FILE} lists them)`);
      continue;
    }
    const ordered = placedEntries.map(([from, e]) => [from, e.key] as [string, string]);
    if (!site.config || ordered.some(([from]) => !configValue(site.config!, from))) {
      manual.push(`${where}: ${panel.id}'s config is built at run time, so it is not changed: ${keysToGive}, name the Subject ${JSON.stringify(planned.subjects[subjectKeys[0]])} with id ${JSON.stringify(subjectKeys[0])}, and drop persist`);
      if (replay.length) manual.push(`${where}: the replay button ${replay.join(', ')} goes to the title bar: call usePlaybarReplay(() => …) (createPlaybarReplay without React) with what it did`);
      continue;
    }
    const why = untouchable(site, panel.id);
    if (why) {
      manual.push(`${where}: ${why}: ${keysToGive}, read the values by them, name the Subject ${JSON.stringify(planned.subjects[subjectKeys[0]])} with id ${JSON.stringify(subjectKeys[0])}, and drop persist`);
      continue;
    }
    editsByMod.get(site.mod)!.set(site, { key: subjectKeys[0], label: planned.subjects[subjectKeys[0]], controls: ordered, replay });
  }
  for (const [mod, edits] of editsByMod) {
    const text = rewriteModule(mod, edits, (line, message) => manual.push(`${rel(mod.file)}:${line}: ${message}`));
    if (text !== mod.text) writes.push({ file: mod.file, text });
  }
  const changedFiles = writes.filter((w) => !w.file.startsWith(path.join(root, STUDIO_DIR))).map((w) => rel(w.file));
  const exportedSites = new Set(siteOf.values());
  for (const site of found.sites) {
    if (exportedSites.has(site)) continue;
    const name = site.id ?? site.name ?? site.callee;
    manual.push(`${rel(site.mod.file)}:${site.line}: ${name} was not on the exported page, so it is not migrated: export from a page that shows it, and run again`);
  }
  for (const { file, line, text } of found.mentions) manual.push(`${rel(file)}${line ? `:${line}` : ''}: ${text}`);
  manual.push(...projectSteps(root));

  if (!write) {
    lines.push('ready: nothing needs deciding. Run again with --write to write these Subjects and change the code:');
    for (const done of subjectsDone) lines.push(`  ${done}`);
    for (const file of changedFiles) lines.push(`  changes ${file}`);
    if (manual.length) {
      lines.push('then left to do by hand:');
      for (const line of manual) lines.push(`  ${line}`);
    }
    return { code: 0, out: lines.join('\n') + '\n', err: '' };
  }
  writeFiles(writes);
  lines.push('wrote:');
  for (const done of subjectsDone) lines.push(`  ${done}`);
  for (const file of changedFiles) lines.push(`  changed ${file}`);
  if (manual.length) {
    lines.push('left to do by hand:');
    for (const line of manual) lines.push(`  ${line}`);
  }
  return { code: 0, out: lines.join('\n') + '\n', err: '' };
}

/** `1 control`, `5 controls`. */
function count(n: number, thing: string): string {
  return `${n} ${thing}${n === 1 ? '' : 's'}`;
}

function subjectFile(root: string, key: string): string {
  return path.join(root, STUDIO_DIR, 'works', DEFAULT_WORK, `${key}.json`);
}

function folderPaths(panel: ExportedPanel): Set<string> {
  const out = new Set<string>();
  const visit = (controls: ExportedControl[]) => {
    for (const control of controls) if (control.type === 'folder') {
      out.add(control.path);
      visit(control.children ?? []);
    }
  };
  visit(panel.controls);
  return out;
}

/** The declaration a control is checked against, as the page would write it. Buttons have none. */
function declare(meta: ExportedControl): DeclaredControl | null {
  switch (meta.type) {
    case 'slider': return { type: 'slider', min: meta.min, max: meta.max, step: meta.step };
    case 'select': case 'image': return { type: meta.type, options: meta.options ?? [] };
    case 'toggle': case 'color': case 'text': case 'transition': return { type: meta.type };
    default: return null;
  }
}

/** The steps outside the code: the dependency, and the dev server's plugin. */
function projectSteps(root: string): string[] {
  const steps: string[] = [];
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    for (const field of ['dependencies', 'devDependencies']) {
      if (pkg[field]?.dialkit) steps.push(`package.json: replace the dialkit dependency (${field}) with dialstudio, and install`);
    }
  } catch {
    // no package.json: a site without a bundler
  }
  const has = (pattern: RegExp) => fs.readdirSync(root).some((name) => pattern.test(name));
  if (has(/^next\.config\.(js|mjs|cjs|ts|mts)$/)) steps.push('next.config: wrap the config in withDialKit from dialstudio/next, so the workbench and the Subject files are served');
  else if (has(/^vite\.config\.(js|mjs|cjs|ts|mts)$/)) steps.push('vite.config: add dialstudio() from dialstudio/vite to the plugins');
  else if (!fs.existsSync(path.join(root, 'package.json'))) steps.push('serve the site with: dialstudio serve');
  return steps;
}
