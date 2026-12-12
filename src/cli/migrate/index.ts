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
import { fileURLToPath } from 'node:url';
import { lineOf } from '../../source/module';
import { estimateLabelWidth, isOverLimit, LABEL_LIMITS } from '../../label-limits';
import { CommandError, writeFiles, type Json } from '../subjects';
import { EXPORT_SCRIPT, leaves, readExports, type ExportedControl, type ExportedPanel } from './export';
import type { Hints } from './group';
import { checkPlan, isPlaced, makePlan, PLAN_FILE, type Notes, type Plan } from './plan';
import { appliedTo, applyEdits, buildFile, builderOf, quoter, rewriteModule, reads, scan, suggestedKeys, writtenKeys, configValue, untouchable, type Site, type SiteEdit, type TextEdit } from './source';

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
  // One call whose id is built at run time (`state-${id}`) declares every exported panel whose id fits it.
  const families = new Map<Site, ExportedPanel[]>();
  const familyOf = new Map<string, Site>();
  for (const panel of panels) {
    if (siteOf.has(panel.id)) continue;
    const site = found.sites.find(({ idPattern: p }) => p && panel.id.length > p.prefix.length + p.suffix.length && panel.id.startsWith(p.prefix) && panel.id.endsWith(p.suffix));
    if (!site) continue;
    families.set(site, [...(families.get(site) ?? []), panel]);
    familyOf.set(panel.id, site);
  }
  // A panel declared only in a linked file of another project is that project's to migrate: no plan, no Subject.
  const elsewhere = new Map<string, string>();
  for (const panel of [...panels]) {
    if (siteOf.has(panel.id) || familyOf.has(panel.id)) continue;
    // declared there: the id given as a panel's `id` option
    const declares = new RegExp(`\\bid\\s*:\\s*(['"\`])${panel.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`);
    const link = found.links.find(({ text }) => declares.test(text));
    if (!link) continue;
    panels.splice(panels.indexOf(panel), 1);
    elsewhere.set(panel.id, rel(link.file));
    manual.push(`${panel.id}: declared in ${rel(link.file)}, a link to ${link.target}, outside the project, so it is not migrated here: migrate it in the project it belongs to`);
  }
  if (!panels.length) throw new CommandError(`every panel in ${files.map(rel).join(', ')} is declared outside the project: migrate them in the project they belong to`);
  const suggested = new Map<string, Map<string, string>>();
  const hints = new Map<string, Hints>();
  for (const [id, site] of siteOf) {
    const panel = panels.find((p) => p.id === id)!;
    const paths = new Set(leaves(panel.controls).map(({ control }) => control.path));
    const found = reads(site, paths, folderPaths(panel)).reads;
    suggested.set(id, suggestedKeys(site, found));
    hints.set(id, { targets: appliedTo(site, found) });
  }
  // A key written beside the label (a spec the config is built from) names the control on purpose; one read off
  // where a value goes (`opacity: v.灯光.亮度`) only guesses, so the written one wins.
  const written = writtenKeys(root, panels.flatMap((panel) => leaves(panel.controls).map(({ control }) => control.path)));
  for (const panel of panels) {
    const keys = new Map(suggested.get(panel.id) ?? []);
    for (const { control } of leaves(panel.controls)) {
      const key = written.get(control.path);
      if (key) keys.set(control.path, key);
    }
    if (keys.size) suggested.set(panel.id, keys);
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
  const plan = makePlan(panels, previous, suggested, hints, notes);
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
    if (!exported.panels.some((p) => p.id === id)) manual.push(`${id}: this browser kept values for it, but its panel was not on the exported page; export from the page that shows it to migrate them`);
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
    const keysToGive = `give it flat English keys (${shortList(placedEntries.map(([from, e]) => `${from} → ${subjectKeys.length > 1 ? `${e.subject}.${e.key}` : e.key}`), 3)})`;
    for (const { control } of leaves(panel.controls)) {
      for (const option of control.options ?? []) {
        const label = typeof option === 'string' ? option : option.label;
        if (isOverLimit('option', estimateLabelWidth(label))) {
          manual.push(`${site ? `${rel(site.mod.file)}:${site.line}` : panel.id}: the option label ${JSON.stringify(label)} of ${subjectKeys.length > 1 ? panel.id : subjectKeys[0]} ${control.path} is wider than the ${LABEL_LIMITS.option} an option label may be; shorten it in the code`);
        }
      }
    }
    if (!site) {
      if (!familyOf.has(panel.id)) manual.push(`${panel.id}: no useDialKit or createDialKit call with this id in the source; declare ${subjectKeys.join(', ')} by hand with the keys in the plan`);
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
      manual.push(`${where}: ${runTimeFix(root, site, panel, subjectKeys[0], planned.subjects[subjectKeys[0]], ordered)}`);
      if (replay.length) manual.push(`${where}: the replay button ${replay.join(', ')} goes to the title bar: call usePlaybarReplay(() => …) (createPlaybarReplay without React) with what it did`);
      continue;
    }
    const why = untouchable(site, panel.id);
    if (why) {
      manual.push(`${where}: ${why}: ${keysToGive}, read the values by them, name the Subject ${JSON.stringify(planned.subjects[subjectKeys[0]])} with id ${JSON.stringify(subjectKeys[0])}, and drop persist`);
      continue;
    }
    // Values handed on whole (or not kept under a name) are given DialKit's shape back, which only works on a value.
    const used = reads(site, new Set([...ordered.map(([from]) => from), ...replay]), folderPaths(panel));
    const shape = !site.result || used.others.length > 0;
    if (shape && site.callee !== 'useDialKit') {
      const first = used.others[0];
      const at = first ? `line ${lineOf(site.mod.text, first.start)}: ${site.mod.text.slice(first.start, first.end)}` : `line ${site.line}`;
      manual.push(`${where}: ${panel.id}'s values are handed on whole (${at}), so its config is not changed: ${keysToGive}, make the code they go to read them by those keys, name the Subject ${JSON.stringify(planned.subjects[subjectKeys[0]])} with id ${JSON.stringify(subjectKeys[0])}, and drop persist`);
      continue;
    }
    editsByMod.get(site.mod)!.set(site, { key: subjectKeys[0], label: planned.subjects[subjectKeys[0]], controls: ordered, replay, shape });
  }
  // Pages loading a DialKit build kept in the project load Dialstudio's in its place, once every panel they declare
  // is migrated: Dialstudio's build has the same global, but takes only flat configs.
  const migrated = new Set([...editsByMod.values()].flatMap((edits) => [...edits.keys()]));
  const tagEdits = new Map<string, TextEdit[]>();
  const stillLoaded = new Set<string>();
  const build = (name: string) => path.join(distDir(), 'vanilla', name);
  for (const page of found.pages) {
    const installed = page.tags.filter((t) => !t.copy);
    for (const tag of installed) {
      manual.push(`${rel(page.file)}:${tag.line}: loads ${page.text.slice(tag.start, tag.end)}, DialKit's installed build: once dialstudio is installed, load node_modules/dialstudio/dist/vanilla/${buildFile(tag.kind)} in its place`);
    }
    const kept = page.tags.filter((t) => t.copy);
    if (!kept.length) continue;
    const copies = [...new Set(kept.map((t) => t.copy!))];
    const left = found.sites.filter((site) => (site.mod.file === page.file || page.scripts.includes(site.mod.file)) && !migrated.has(site));
    if (left.length || installed.length) {
      for (const copy of copies) stillLoaded.add(copy);
      const script = kept.find((t) => t.kind === 'script') ?? kept[0];
      const where = [
        ...left.map((site) => `${site.id ?? site.name ?? site.callee} (${site.mod.file === page.file ? `line ${site.line}` : `${rel(site.mod.file)}:${site.line}`})`),
        ...installed.map((t) => `the installed build (line ${t.line})`),
      ];
      const others = kept.filter((t) => t !== script).map((t) => `line ${t.line}`);
      const into = [...new Set(kept.map((t) => rel(path.dirname(t.target!))))].join(', ');
      manual.push(`${rel(page.file)}:${script.line}: loads the DialKit build kept in ${copies.map(rel).join(', ')}; it stays while ${where.join(', ')} ${where.length === 1 ? 'is' : 'are'} left to do by hand. Then copy ${[...new Set(kept.map((t) => buildFile(t.kind)))].sort().join(' and ')} from node_modules/dialstudio/dist/vanilla to ${into}, and load them here${others.length ? ` and at ${others.join(', ')}` : ''} in its place`);
      continue;
    }
    tagEdits.set(page.file, kept.map((t) => ({ start: t.start, end: t.end, text: t.next! })));
    for (const tag of kept) {
      const from = build(buildFile(tag.kind));
      if (writes.some((w) => w.file === tag.target)) continue;
      writes.push({ file: tag.target!, text: fs.readFileSync(from, 'utf8') });
      if (fs.existsSync(`${from}.map`)) writes.push({ file: `${tag.target}.map`, text: fs.readFileSync(`${from}.map`, 'utf8') });
    }
  }
  for (const [mod, edits] of editsByMod) {
    const extra = tagEdits.get(mod.file) ?? [];
    for (const { key, description, edit } of found.aliases.get(mod) ?? []) {
      const where = `${rel(mod.file)}:${lineOf(mod.text, key.start)}`;
      if (edit) {
        extra.push(edit);
        lines.push(`  ${where}: ${write ? 'removed' : 'will remove'} ${description}`);
      } else manual.push(`${where}: ${description}`);
    }
    const text = rewriteModule(mod, edits, (line, message) => manual.push(`${rel(mod.file)}:${line}: ${message}`), extra);
    tagEdits.delete(mod.file);
    if (text !== mod.text) writes.push({ file: mod.file, text });
  }
  for (const [file, edits] of tagEdits) {
    const page = found.pages.find((p) => p.file === file)!;
    writes.push({ file, text: applyEdits(page.text, edits) });
  }
  for (const copy of found.copies) {
    if (stillLoaded.has(copy)) continue;
    const loaded = found.pages.some((page) => page.tags.some((t) => t.copy === copy));
    manual.push(`${rel(copy)}: a copy of DialKit kept in the project, which ${loaded ? 'no page loads now: delete it' : 'no page here loads: delete it once nothing else does (load node_modules/dialstudio/dist/vanilla/browser.global.js in its place)'}`);
  }
  const changedFiles = writes.filter((w) => !w.file.startsWith(path.join(root, STUDIO_DIR))).map((w) => rel(w.file));
  const exportedSites = new Set([...siteOf.values(), ...families.keys()]);
  for (const [site, members] of families) {
    const { prefix, suffix } = site.idPattern!;
    const keyOf = (panel: ExportedPanel) => shortList(Object.keys(plan.panels[panel.id].subjects), 2);
    manual.push(`${rel(site.mod.file)}:${site.line}: one call declares ${shortList(members.map((p) => p.id), 3)} (its id is built at run time: \`${prefix}\${…}${suffix}\`), so it is not changed: make its id each panel's Subject key (${shortList(members.map((p) => `${p.id} → ${keyOf(p)}`), 3)}) and its config flat with the keys in the plan`);
  }
  for (const site of found.sites) {
    if (exportedSites.has(site)) continue;
    const name = site.id ?? site.name ?? site.callee;
    manual.push(`${rel(site.mod.file)}:${site.line}: ${name} was not on the exported page, so it is not migrated: export from a page that shows it, and run again`);
  }
  for (const { file, target } of found.links) manual.push(`${rel(file)}: a link to ${target}, outside the project, so it was not read or changed; it uses DialKit: migrate it in the project it belongs to`);
  for (const { file, line, text } of found.mentions) manual.push(`${rel(file)}${line ? `:${line}` : ''}: ${text}`);
  for (const { file, line, key, op, open } of found.storage) manual.push(`${rel(file)}:${line}: ${storageFix(root, file, key, op, open ?? false, panels, plan, elsewhere)}`);
  manual.push(...projectSteps(root, found.needsDialKit));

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

/**
 * What to do about a config built at run time: where it is built, and the flat config it should build, written out
 * for its first controls from the export.
 */
function runTimeFix(root: string, site: Site, panel: ExportedPanel, key: string, label: string, ordered: [string, string][]): string {
  const str = quoter(site.mod);
  const builder = builderOf(site);
  const at = `${path.relative(root, builder.file)}:${builder.line}`;
  const by = builder.name ? `by ${builder.name} (${at})` : `(${at})`;
  const metas = new Map(leaves(panel.controls).map(({ control }) => [control.path, control]));
  const defaults = { ...panel.values, ...(panel.defaults ?? {}) };
  const entries = ordered.slice(0, 3).map(([from, to]) => `${to}: ${configEntry(metas.get(from), defaults[from], str)}`);
  const config = `{ ${entries.join(', ')}${ordered.length > 3 ? ', …' : ''} }`;
  const keys = shortList(ordered.map(([from, to]) => `${from} → ${to}`), 3);
  const found = reads(site, new Set(ordered.map(([from]) => from)), folderPaths(panel)).reads;
  const first = found.find((r) => !r.alias);
  const keyOf = new Map(ordered);
  const base = site.result?.id.name;
  const values = site.callee.startsWith('create') ? `${base}.values` : base;
  const readHint = first && base ? `; then read ${site.mod.text.slice(first.node.start, first.node.end)} as ${values}.${keyOf.get(first.path)}` : '';
  return `${panel.id}'s config is built at run time ${by}, so it is not changed: make it build a flat config with English keys (${keys}), as in ${site.callee}(${str(label)}, ${config}, { id: ${str(key)} }), with no persist${readHint}`;
}

/** One control of a flat config, as the code would write it: a slider as [default, min, max, step], and so on. */
function configEntry(meta: ExportedControl | undefined, value: Json | undefined, str: (text: string) => string): string {
  const literal = (v: Json | undefined) => (typeof v === 'string' ? str(v) : JSON.stringify(v ?? null));
  switch (meta?.type) {
    case 'slider': return `[${[value ?? meta.min, meta.min, meta.max, meta.step].map((n) => JSON.stringify(n)).join(', ')}]`;
    case 'toggle': case 'color': case 'text': return literal(value);
    case 'select': return `{ type: ${str('select')}, options: […], default: ${literal(value)} }`;
    default: return `{ type: ${str(meta?.type ?? 'unknown')}, … }`;
  }
}

/**
 * What to do about code that reads, writes or removes `key` in localStorage, where DialKit kept a panel's values
 * (`dialkit:<id>`): Dialstudio keeps them in the Subject file, under the plan's keys, and never looks there.
 */
function storageFix(root: string, file: string, key: string, op: 'reads' | 'writes' | 'removes', open: boolean, panels: ExportedPanel[], plan: Plan, elsewhere: Map<string, string>): string {
  const id = /^dialkit:([^:]*)/.exec(key)![1];
  const panel = id ? panels.find((p) => p.id === id) : undefined;
  const kept = `${op} ${JSON.stringify(key)}, where DialKit kept ${id ? `${id}'s` : "a panel's"} values in the browser`;
  if (op === 'removes') return `${kept}; Dialstudio does not keep them there, so delete this (the workbench's reset returns a Subject to its defaults)`;
  const family = open && id ? panels.filter((p) => p.id.startsWith(id) && p.id !== id) : [];
  if (family.length) {
    const subjects = family.flatMap((p) => Object.keys(plan.panels[p.id].subjects));
    const keys = shortList([...new Set(family.flatMap((p) => Object.entries(plan.panels[p.id].controls).flatMap(([from, e]) => (isPlaced(e) ? [`${from} → ${e.key}`] : []))))], 4);
    return `${op} ${JSON.stringify(`${key}…`)}, where DialKit kept the values of ${shortList(family.map((p) => p.id), 3)} in the browser; Dialstudio keeps them in ${shortList(subjects.map((s) => slashes(path.relative(root, subjectFile(root, s)))), 3)}, by new keys (${keys}): ${op === 'writes' ? 'set them with npx dialstudio set <subject>.<key> <value>, or with setValue on the page' : "read the file of each panel's Subject in its place"}`;
  }
  if (!panel && elsewhere.has(id)) return `${kept}; ${id} is declared in ${elsewhere.get(id)}, outside the project, and is not migrated here: leave this until that project is migrated, then read the Subject file it writes`;
  if (!panel) {
    return id
      ? `${kept}; no panel ${id} was exported, so it has no Subject file yet: export the page that shows it, run again, and use the Subject file in its place`
      : `${kept}; Dialstudio keeps them in ${STUDIO_DIR}/works/${DEFAULT_WORK}/<id>.json: use that file in its place`;
  }
  const planned = plan.panels[panel.id];
  const placed = Object.entries(planned.controls).flatMap(([from, e]) => (isPlaced(e) ? [[from, e] as const] : []));
  const keys = shortList(placed.map(([from, e]) => `${from} → ${e.key}`), 4);
  const files = Object.keys(planned.subjects).map((subject) => {
    let spec = slashes(path.relative(path.dirname(file), subjectFile(root, subject)));
    if (!spec.startsWith('.')) spec = `./${spec}`;
    return { subject, spec, shown: slashes(path.relative(root, subjectFile(root, subject))) };
  });
  const where = `Dialstudio keeps them in ${files.map((f) => f.shown).join(', ')}, by new keys (${keys})`;
  if (op === 'writes') {
    const [from, first] = placed[0] ?? [];
    const example = first ? `npx dialstudio set ${first.subject}.${first.key} <value>` : 'npx dialstudio set';
    return `${kept}; ${where}, and does not read this: set values with ${example}${from ? ` (for ${from})` : ''}, or with setValue on a page that declares it`;
  }
  return `${kept}; ${where}: import it (${files.map((f) => `import ${f.subject} from '${f.spec}'`).join('; ')}) and read ${files.map((f) => `${f.subject}.values`).join(', ')}, or read useDialKit(…, { id: ${files.map((f) => `'${f.subject}'`).join(' / ')} }) on a page that declares it`;
}

/** The first `n` items, then how many there are and where the rest are listed. */
function shortList(items: string[], n: number): string {
  return `${items.slice(0, n).join(', ')}${items.length > n ? `, … ${items.length} in all, in ${PLAN_FILE}` : ''}`;
}

/** A path written with forward slashes, as in an import. */
function slashes(file: string): string {
  return file.split(path.sep).join('/');
}

declare const __dirname: string | undefined;
/** This package's dist/, in either module format (this file is built into dist/writer/). */
const distDir = () => path.resolve(typeof __dirname === 'string' ? __dirname : path.dirname(fileURLToPath(import.meta.url)), '..');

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
function projectSteps(root: string, needsDialKit: boolean): string[] {
  const steps: string[] = [];
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    for (const field of ['dependencies', 'devDependencies']) {
      if (pkg[field]?.dialkit) steps.push(needsDialKit
        ? `package.json: install dialstudio and keep dialkit (${field}) until the remaining imports have moved`
        : `package.json: replace the dialkit dependency (${field}) with dialstudio, and install`);
    }
  } catch {
    // no package.json: a site without a bundler
  }
  const has = (pattern: RegExp) => fs.readdirSync(root).some((name) => pattern.test(name));
  if (has(/^next\.config\.(js|mjs|cjs|ts|mts)$/)) steps.push('next.config: wrap the config in withDialKit from dialstudio/next, so the workbench and the Subject files are served');
  else if (has(/^vite\.config\.(js|mjs|cjs|ts|mts)$/)) steps.push('vite.config: add dialkit() from dialstudio/vite to the plugins');
  else if (!fs.existsSync(path.join(root, 'package.json'))) steps.push('serve the site with: dialstudio serve');
  return steps;
}
