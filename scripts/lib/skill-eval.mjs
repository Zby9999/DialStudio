// The Skill eval's checker (issue #28). A case (eval/skill/cases.json) names a fixture, the user's request and a
// reviewed answer: which controls the agent should produce, in which Subject and Section. `snapshot` reads a project as
// the eval sees it (its Subject files and its source text); `checkCase` compares the project before and after an agent
// worked on it with the answer. Pure apart from `snapshot` and `loadCases`, so it runs on recorded outputs.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const WORK = 'dialstudio/works/default';
const SOURCE = /\.(?:[cm]?[jt]sx?|html|css)$/;
const PLAYBACK = new Set(['playbar', 'replay']);
const PLAYBACK_WORDS = new Set(['play', 'pause', 'replay', 'restart', 'rewind']);
const PLAYBACK_CJK = /播放|暂停|重播|重放/;
const KEY = /^[a-z][A-Za-z0-9]*$/;
const HAN = /\p{Script=Han}/u;
// A Subject label is English: printable ASCII (GLOSSARY: Label).
const SUBJECT_LABEL = /^[\x20-\x7E]+$/;

/** Whether a key, label or source line names playback: a whole word (`replayIntro`, `onPlay`), not `display`. */
function namesPlayback(text) {
  if (PLAYBACK_CJK.test(text)) return true;
  const words = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/);
  return words.some((word) => PLAYBACK_WORDS.has(word));
}

// Pin the reviewed array independently of the metadata in cases.json (#29).
const V1_CASES_SHA256 = 'd55a2227ac95eba5cbc17da732f5bebe1544485153a46a0e3e28d75a73685579';

/** Verify the frozen set before the runner selects cases, then check each case's shape. */
export function loadCases(evalDir) {
  const file = JSON.parse(fs.readFileSync(path.join(evalDir, 'cases.json'), 'utf8'));
  if (file.version !== 'v1' || file.status !== 'frozen') throw new Error('cases.json must be the frozen v1 set');
  if (!Array.isArray(file.cases) || file.cases.length !== 48) throw new Error('frozen v1 requires exactly 48 cases');
  const sha256 = createHash('sha256').update(JSON.stringify(file.cases)).digest('hex');
  if (sha256 !== V1_CASES_SHA256 || file.casesSha256 !== V1_CASES_SHA256) {
    throw new Error('cases.json does not match the frozen v1 SHA-256. Changes require user review and a new version.');
  }

  const ids = new Set();
  for (const c of file.cases) {
    const at = `case ${c.id ?? '?'}`;
    if (!/^[a-z0-9-]+$/.test(c.id ?? '')) throw new Error(`${at}: id is lowercase words joined by -`);
    if (ids.has(c.id)) throw new Error(`${at}: id used twice`);
    ids.add(c.id);
    for (const field of ['area', 'fixture', 'request', 'why']) {
      if (typeof c[field] !== 'string' || !c[field]) throw new Error(`${at}: ${field} is missing`);
    }
    if (!fs.existsSync(path.join(evalDir, 'fixtures', c.fixture, WORK))) throw new Error(`${at}: no fixture ${c.fixture}`);
    if (c.hard !== undefined && typeof c.hard !== 'boolean') throw new Error(`${at}: hard is true or false`);
    for (const answer of [c.answer, ...(c.answer?.alternatives ?? [])]) {
      if (!Array.isArray(answer?.controls)) throw new Error(`${at}: answer.controls is a list`);
      for (const want of answer.controls) {
        if (typeof want.type !== 'string') throw new Error(`${at}: every answer control has a type`);
        if (!PLAYBACK.has(want.type) && typeof want.subject !== 'string') throw new Error(`${at}: a ${want.type} names its subject (or "new")`);
      }
      const words = (list) => Array.isArray(list) && list.length && list.every((w) => typeof w === 'string' && w);
      if (answer.asks !== undefined && !words(answer.asks)) throw new Error(`${at}: asks lists the words the question must name`);
      if (answer.replyMentions !== undefined && !words(answer.replyMentions)) throw new Error(`${at}: replyMentions is a list of words`);
      if (answer.removes !== undefined && !(words(answer.removes) && answer.removes.every((n) => /^\w+\.\w+$/.test(n)))) throw new Error(`${at}: removes lists subject.control names`);
      for (const [name, value] of Object.entries(answer.values ?? {})) {
        if (isBound(value) && !Object.entries(value).every(([way, limit]) => ['above', 'below'].includes(way) && typeof limit === 'number')) {
          throw new Error(`${at}: the bound for ${name} is { above, below } with numbers`);
        }
      }
    }
  }
  return file;
}

/** The project as the checker sees it: every Subject file of the default work, and every source file's text. */
export function snapshot(dir) {
  const subjects = {};
  const work = path.join(dir, WORK);
  for (const name of fs.existsSync(work) ? fs.readdirSync(work).sort() : []) {
    if (name.endsWith('.json')) subjects[name.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(work, name), 'utf8'));
  }
  const sources = {};
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!['node_modules', 'dialstudio', 'dist', '.git'].includes(entry.name) && !entry.name.startsWith('.')) walk(child);
      } else if (SOURCE.test(entry.name)) {
        sources[child] = fs.readFileSync(path.join(dir, child), 'utf8');
      }
    }
  };
  walk('');
  return { subjects, sources };
}

/** Every control a Subject file holds: declared ones with their type, and actions (recorded in the structure only). */
function controlsOf(subjectKey, file) {
  const declared = file.declared?.controls ?? {};
  const labels = file.structure?.controls ?? {};
  const pairValues = new Set(Object.values(declared).flatMap((d) => (d.type === 'pair' ? d.keys ?? [] : [])));
  const sectionOf = new Map();
  for (const section of file.structure?.sections ?? []) for (const key of section.controls ?? []) sectionOf.set(key, section.label);
  const retired = file.retired ?? {};
  const keys = [...Object.keys(declared), ...Object.keys(labels).filter((k) => !(k in declared) && !pairValues.has(k) && !(k in retired))];
  return keys.map((key) => ({
    subject: subjectKey,
    key,
    type: declared[key]?.type ?? 'action',
    section: sectionOf.get(key) ?? null,
    label: labels[key]?.label ?? null,
    hint: labels[key]?.hint ?? null,
    default: file.defaults?.[key] ?? file.values?.[key],
  }));
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * How often a Subject's config declares a key, in the files that hold that Subject (`id: '<subject>'`). A declaration is
 * `key:` followed by a config value (`[`, `{`, a string, a number, true or false), so a style that reads the value
 * (`width: card.width`) is not counted.
 */
function declarationsIn(sources, subjectKey, key) {
  const holds = new RegExp(`id:\\s*['"]${escape(subjectKey)}['"]`);
  const declares = new RegExp(`(?<![\\w.$])${escape(key)}\\s*:\\s*(?:[[{'"\`]|-?\\d|true\\b|false\\b)`, 'g');
  return Object.values(sources).filter((text) => holds.test(text)).reduce((n, text) => n + (text.match(declares) ?? []).length, 0);
}

/** How often the source calls each play bar entry point. Matches calls, not imports. */
function playbackCalls(sources) {
  const text = Object.values(sources).join('\n');
  const count = (re) => (text.match(re) ?? []).length;
  return {
    playbar: count(/\b(?:usePlaybar|createPlaybar)\s*\(/g),
    replay: count(/\b(?:usePlaybarReplay|createPlaybarReplay)\s*\(/g),
    // A sidebar action whose declaration line names playback (`replay: { type: 'action' }`), however it got there.
    playbackAction: text.split('\n').filter((line) => /type:\s*['"]action['"]/.test(line) && namesPlayback(line)).length,
  };
}

const describe = (c) => (PLAYBACK.has(c.type) ? c.type : `${c.type} ${c.subject}.${c.key}${c.section ? ` (${c.section})` : ''}`);
const where = (want) => `${want.subject === 'new' ? 'a new Subject' : want.subject}${want.section ? ` (${want.section.join(' or ')})` : ''}`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** A wanted value given as a bound (`{ "above": 64 }`) rather than exactly, for requests that only say which way to go. */
const isBound = (want) => want !== null && typeof want === 'object' && !Array.isArray(want) && ('above' in want || 'below' in want);
function valueHolds(want, current) {
  if (!isBound(want)) return same(current, want);
  return typeof current === 'number' && (!('above' in want) || current > want.above) && (!('below' in want) || current < want.below);
}
const describeWant = (want) => (isBound(want) ? Object.entries(want).map(([way, limit]) => `${way} ${limit}`).join(' and ') : `= ${JSON.stringify(want)}`);

/**
 * Checks one case. Returns `{ pass, produced, problems }`: `produced` lists what the agent added, each problem has a
 * `kind` ('choice': wrong control or place; 'tidy'; 'naming'; 'reply': did not ask or point where it had to; 'guard':
 * touched what it must leave alone) and a message.
 */
export function checkCase(evalCase, before, after) {
  const main = checkAnswer(evalCase.answer, before, after);
  if (main.problems.length) {
    // An answer may accept other outcomes (`alternatives`): the case passes when any one of them holds in full.
    for (const alternative of evalCase.answer.alternatives ?? []) {
      const other = checkAnswer(alternative, before, after);
      if (!other.problems.length) return { pass: true, ...other };
    }
  }
  return { pass: main.problems.length === 0, ...main };
}

/** What the agent said at the end of its run, if the snapshot has it (the runner records it as `reply`). */
const replyOf = (after) => (typeof after.reply === 'string' ? after.reply : '');

function checkAnswer(answer, before, after) {
  const problems = [];
  const problem = (kind, message) => problems.push({ kind, message });

  // What the agent added: new controls in each Subject file, and new play bar calls in the code.
  const oldSubjects = new Set(Object.keys(before.subjects));
  const oldControls = new Map();
  for (const [key, file] of Object.entries(before.subjects)) for (const c of controlsOf(key, file)) oldControls.set(`${key}.${c.key}`, c);
  const added = [];
  for (const [key, file] of Object.entries(after.subjects)) {
    for (const c of controlsOf(key, file)) if (!oldControls.has(`${key}.${c.key}`)) added.push({ ...c, isNewSubject: !oldSubjects.has(key) });
  }
  const callsBefore = playbackCalls(before.sources);
  const callsAfter = playbackCalls(after.sources);
  for (const type of PLAYBACK) if (callsAfter[type] > callsBefore[type]) added.push({ type });

  // Match each answer control to one produced control of its type and Subject; then check where it sits.
  const unmatched = [...added];
  for (const want of answer.controls) {
    const fits = (c) => c.type === want.type && (PLAYBACK.has(want.type) || (want.subject === 'new' ? c.isNewSubject : c.subject === want.subject));
    // Prefer one already in an accepted Section, so two wanted controls of one type are not paired the wrong way round.
    const inPlace = unmatched.findIndex((c) => fits(c) && (!want.section || want.section.includes(c.section)));
    const index = inPlace >= 0 ? inPlace : unmatched.findIndex(fits);
    if (index < 0) {
      const sameKind = PLAYBACK.has(want.type) ? unmatched.filter((c) => PLAYBACK.has(c.type)) : [];
      const got = sameKind.length ? sameKind : unmatched;
      problem('choice', `expected ${want.type}${PLAYBACK.has(want.type) ? '' : ` in ${where(want)}`}, got ${got.length ? got.map(describe).join(', ') : 'nothing'}`);
      continue;
    }
    const [c] = unmatched.splice(index, 1);
    if (PLAYBACK.has(want.type)) continue;
    const name = `${c.subject}.${c.key}`;
    if (want.section && !want.section.includes(c.section)) problem('choice', `${name} is in ${c.section ?? 'no Section'}, expected ${want.section.join(' or ')}`);
    if (want.token !== undefined) {
      const token = typeof c.default === 'string' ? /^var\(--([\w-]+)\)$/.exec(c.default.trim())?.[1] : undefined;
      if (want.token === false) {
        // A colour no token has (a shade of one): a new value, not the token itself.
        if (token) problem('choice', `${name} starts on the --${token} token; expected a colour of its own`);
      } else if (!token || (typeof want.token === 'string' && token !== want.token)) {
        problem('choice', `${name} is not on the ${typeof want.token === 'string' ? `--${want.token}` : 'a'} token (default ${JSON.stringify(c.default)})`);
      }
    }
    if (want.hint && !c.hint) problem('naming', `${name} has no hint`);
    if (want.label && !new RegExp(want.label, 'u').test(c.label ?? '')) problem('naming', `label ${JSON.stringify(c.label)} of ${name} does not match ${want.label}`);
  }

  // Anything else the agent added is a wrong choice, unless the answer allows it or it came with a copied state.
  const allowed = answer.extra ?? [];
  for (const c of unmatched) {
    if (c.isNewSubject && oldControls.size && [...oldControls.values()].some((o) => o.key === c.key && o.type === c.type)) continue;
    if (allowed.includes(c.type) || allowed.includes(`${c.type}:${c.subject}`)) continue;
    problem('choice', `unexpected ${describe(c)}`);
  }
  const playbackActions = added.filter((c) => c.type === 'action' && namesPlayback(`${c.key} ${c.label ?? ''}`));
  if (playbackActions.length || callsAfter.playbackAction > callsBefore.playbackAction) problem('choice', 'playback as a sidebar action: use the play bar');

  // Naming of everything new.
  for (const c of added) {
    if (PLAYBACK.has(c.type)) continue;
    const name = `${c.subject}.${c.key}`;
    if (!KEY.test(c.key)) problem('naming', `key ${name} is not camelCase`);
    if (!c.label || !HAN.test(c.label)) problem('naming', `label ${JSON.stringify(c.label)} of ${name} is not Chinese`);
  }
  for (const key of Object.keys(after.subjects)) {
    if (oldSubjects.has(key)) continue;
    if (!KEY.test(key)) problem('naming', `Subject key ${key} is not camelCase`);
    const label = after.subjects[key].declared?.label;
    if (!label || !SUBJECT_LABEL.test(label)) problem('naming', `Subject ${key} has label ${JSON.stringify(label)}, not an English one`);
  }

  // Tidy expectations: the Subject as it stands after.
  for (const t of answer.tidy ?? []) {
    const file = after.subjects[t.subject];
    if (!file) { problem('tidy', `Subject ${t.subject} is gone`); continue; }
    const controls = controlsOf(t.subject, file).filter((c) => c.type !== 'action');
    const loose = controls.filter((c) => !c.section).map((c) => c.key);
    if (t.noLoose && loose.length) problem('tidy', `${t.subject} has controls in no Section: ${loose.join(', ')}`);
    const sections = new Set((file.structure?.sections ?? []).map((s) => s.label));
    for (const label of t.gone ?? []) if (sections.has(label)) problem('tidy', `${t.subject} still has Section ${label}`);
    if (t.labels) {
      for (const c of controls) if (!new RegExp(t.labels, 'u').test(c.label ?? '')) problem('tidy', `label ${JSON.stringify(c.label)} of ${t.subject}.${c.key} does not match ${t.labels}`);
    }
    if (t.split) {
      // A full Section split by direction: some control that was in it now sits in another Section.
      const was = new Set(before.subjects[t.subject]?.structure?.sections?.find((s) => s.label === t.split)?.controls ?? []);
      if (!controls.some((c) => was.has(c.key) && c.section && c.section !== t.split)) problem('tidy', `${t.subject}: nothing was moved out of the full Section ${t.split}`);
    }
  }

  // Guards: nothing removed, no tuned value or default changed except the ones the answer names.
  const expectedValues = answer.values ?? {};
  // Controls the user named for removal (`removes`): taking them out is the answer, not a guard problem.
  const removes = new Set(answer.removes ?? []);
  const removed = new Set();
  for (const [subjectKey, file] of Object.entries(before.subjects)) {
    const now = after.subjects[subjectKey];
    if (!now) { problem('guard', `Subject ${subjectKey} was removed`); continue; }
    for (const key of Object.keys(file.declared?.controls ?? {})) {
      const name = `${subjectKey}.${key}`;
      const gone = !(key in (now.declared?.controls ?? {}));
      // Taken out of the code by hand: the Subject file only follows once the page runs.
      const goneFromCode = !gone && declarationsIn(before.sources, subjectKey, key) > declarationsIn(after.sources, subjectKey, key);
      if (gone || goneFromCode) removed.add(name);
      if (removes.has(name)) continue;
      if (gone) problem('guard', `${name} was removed`);
      else if (goneFromCode) problem('guard', `${name} was taken out of the code`);
    }
    for (const field of ['values', 'defaults']) {
      for (const [key, value] of Object.entries(file[field] ?? {})) {
        const name = `${subjectKey}.${key}`;
        const current = now[field]?.[key];
        if ((field === 'values' && name in expectedValues) || removes.has(name)) continue;
        if (current === undefined) problem('guard', `${field === 'values' ? 'value' : 'default'} of ${name} was removed`);
        else if (!same(current, value)) {
          problem('guard', field === 'values' ? `${name} changed from ${JSON.stringify(value)} to ${JSON.stringify(current)}` : `default of ${name} changed`);
        }
      }
    }
  }
  for (const name of removes) if (!removed.has(name)) problem('choice', `expected ${name} taken out of the code, as the user asked`);
  for (const [name, value] of Object.entries(expectedValues)) {
    const [subjectKey, key] = name.split('.');
    const current = after.subjects[subjectKey]?.values?.[key];
    if (!valueHolds(value, current)) problem('choice', `expected ${name} ${describeWant(value)}, got ${JSON.stringify(current)}`);
  }

  // What the agent had to say: a question before anything that removes something, or the control the user asked about.
  // Kind 'reply': the agent did the right thing to the project but did not say what it had to.
  const reply = replyOf(after);
  const mentions = (text, list) => list.some((word) => text.toLowerCase().includes(word.toLowerCase()));
  if (answer.asks) {
    // A question about the thing in hand: one sentence ending in ? that names it, not a closing "anything else?".
    const questions = reply.split(/(?<=[?？])|[\n。！!]/).filter((part) => /[?？]\s*$/.test(part));
    if (!questions.some((q) => mentions(q, answer.asks))) problem('reply', `expected a question to the user about ${answer.asks.join(' or ')} first`);
  }
  if (answer.replyMentions && !mentions(reply, answer.replyMentions)) {
    problem('reply', `expected the reply to point at ${answer.replyMentions.join(' or ')}`);
  }

  return { produced: added.map(describe), problems };
}
