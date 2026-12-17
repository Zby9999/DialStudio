import { parseColor } from '../color';
import { sliderRange } from '../numeric';
import { sameRules, type SeedRuleEdit } from '../seed';
import { generateSeed } from '../seed-rules';
import type { DeclaredControl } from '../writer/protocol';
import { fmtLiteral, objectQuote, Plan, removalRange, skip } from './emit';
import { isObj } from './guards';
import { hasUnknown, evalStatic, findKey, keyName, unwrap, type Mod, type N, type Ref } from './module';
import { composite, isShared, outsideUses, sharedWhy, type Ctx, type Outcome } from './panel';

// Only edit data literals. A statically evaluable expression may still be a
// reference to another author's data or contain code that must keep running.
function literal(node: N): boolean {
  const n = unwrap(node)!;
  switch (n.type) {
    case 'ObjectExpression': {
      const keys = new Set<string>();
      return n.properties.every((p: N) => {
        const key = keyName(p);
        if (!key || p.computed || p.type !== 'ObjectProperty' || keys.has(key)) return false;
        keys.add(key);
        return literal(p.value);
      });
    }
    case 'ArrayExpression': return n.elements.every((el: N) => el && literal(el));
    case 'UnaryExpression': return ['-', '+'].includes(n.operator) && n.argument.type === 'NumericLiteral';
    case 'StringLiteral': case 'NumericLiteral': case 'BooleanLiteral': return true;
    default: return false;
  }
}

// Preserve the author's layout down to the changed field. When a subtree
// disappears, retain its comments beside the replacement.
function replace(plan: Plan, mod: Mod, range: { start: number; end: number }, text: string) {
  const comments = (mod.ast.comments as N[]).filter(c => c.start >= range.start && c.end <= range.end);
  const ownLine = mod.text.slice(range.start, range.end).endsWith('\n');
  const indent = ownLine ? mod.text.slice(range.start).match(/^[ \t]*/)![0] : '';
  const prefix = comments.map(c => mod.text.slice(c.start, c.end) + (c.type === 'CommentLine' ? mod.eol : ' ')).join('');
  plan.replace(mod, range, ownLine && prefix ? indent + prefix.trimEnd() + mod.eol + text : prefix + text);
}

// A comment or line break can separate a property from its comma. Only
// consume a real separator, never punctuation inside a comment.
function remove(plan: Plan, mod: Mod, obj: N, prop: N, previousRemoved = false) {
  const range = removalRange(mod.text, obj, prop);
  const trivia = /\s+|\/\*[\s\S]*?\*\/|\/\/[^\n]*/y;
  let cursor = prop.end;
  trivia.lastIndex = cursor;
  while (trivia.test(mod.text)) cursor = trivia.lastIndex;
  if ((previousRemoved || mod.text[cursor] === ',') && mod.text[range.start] === ',') range.start = prop.start;
  if (mod.text[cursor] === ',') {
    cursor++;
    while (mod.text[cursor] === ' ' || mod.text[cursor] === '\t') cursor++;
    range.end = Math.max(range.end, cursor);
  }
  replace(plan, mod, range, '');
}

function update(ctx: Ctx, plan: Plan, mod: Mod, node: N, value: unknown, quote: string) {
  const n = unwrap(node)!;
  if (sameRules(evalStatic(ctx.loader, mod, n), value)) return;
  if (n.type === 'ObjectExpression' && isObj(value)) {
    const props: N[] = n.properties;
    const retained = props.filter(p => Object.hasOwn(value, keyName(p)!));
    if (retained.length) {
      let removed = false;
      for (const p of props) {
        const key = keyName(p)!;
        if (Object.hasOwn(value, key)) update(ctx, plan, mod, p.value, value[key], quote);
        else remove(plan, mod, n, p, removed);
        removed = !Object.hasOwn(value, key);
      }
      for (const [key, entry] of Object.entries(value)) {
        if (!retained.some(p => keyName(p) === key)) plan.insert(mod, n, key, fmtLiteral(entry, quote, 'exact'), retained.at(-1));
      }
      return;
    }
  }
  if (n.type === 'ArrayExpression' && Array.isArray(value) && n.elements.length === value.length) {
    value.forEach((v, i) => update(ctx, plan, mod, n.elements[i], v, quote));
  } else {
    replace(plan, mod, n, fmtLiteral(value, quote, 'exact'));
  }
}

// Revalidate against today's source. The file might still describe a
// wider slider range, an old option list or a different kind of control.
function target(key: string, value: unknown): DeclaredControl {
  if (typeof value === 'number' || (Array.isArray(value) && value.length <= 4 && typeof value[0] === 'number' && !hasUnknown(value))) {
    const { min, max, step } = sliderRange(value);
    return { type: 'slider', min, max, step };
  }
  if (typeof value === 'boolean') return { type: 'toggle' };
  if (typeof value === 'string') return { type: parseColor(value) && value !== 'transparent' ? 'color' : 'text' };
  if (isObj(value)) {
    const { type, options, tokens } = value;
    if (type === 'text') return { type };
    if (type === 'spring' || type === 'easing') return { type: 'transition' };
    if (type === 'color' && !hasUnknown(tokens)) return { type, allowedTokens: Array.isArray(tokens) ? tokens : undefined };
    if ((type === 'select' || type === 'image') && Array.isArray(options) && !hasUnknown(options)) return { type, options };
  }
  return skip('cannot verify Seed target in source: ' + key);
}

function checkTargets(ctx: Ctx, root: Ref, { key, value }: SeedRuleEdit) {
  const missing = new Set(Object.keys(value));
  if (!missing.size) return;
  const config = evalStatic(ctx.loader, root.mod, root.node);
  if (!isObj(config)) return skip('cannot verify Seed targets in a dynamic declaration');
  const controls: Record<string, DeclaredControl> = { [key]: { type: 'seed', ruleVersion: 1 } };
  for (const [name, control] of Object.entries(config)) {
    if (isObj(control) && control.type === 'pair' && isObj(control.of)) {
      const members = Object.keys(control.of).filter(member => missing.has(member));
      if (members.length > 1 && control.lock !== undefined && control.lock !== 'unlocked') {
        return skip('a locked Pair can have a Seed rule for only one member');
      }
      for (const member of members) {
        const raw = control.of[member];
        controls[member] = target(member, Array.isArray(control.range) && typeof raw === 'number' ? [raw, ...control.range] : raw);
        missing.delete(member);
      }
    } else if (missing.delete(name)) controls[name] = target(name, control);
  }
  if (missing.size) return skip('cannot verify Seed targets in source: ' + [...missing].join(', '));
  try {
    generateSeed(controls, ctx.defaults, { override: value });
  } catch (error) {
    return skip('invalid Seed rules for the current source: ' + String(error));
  }
}

export function writeSeedRules(ctx: Ctx, plan: Plan, root: Ref, chain: Ref[], edit: SeedRuleEdit): Outcome {
  const { key } = edit;
  const hit = findKey(ctx.loader, root.mod, root.node, key);
  if (hit.where !== 'prop' || !hit.certain || hit.prop.type !== 'ObjectProperty' || hit.prop.computed) {
    return skip('cannot safely change a Seed supplied by a spread or dynamic declaration');
  }
  // The ordinary value writer allows shared config roots with a warning.
  // A rule edit changes the entire exploration range for every reader.
  const strict: Ctx = { ...ctx, vetted: new Set() };
  const seed = composite(strict, { mod: root.mod, node: hit.prop.value }, chain);
  if (isShared(seed)) return skip('the Seed is ' + sharedWhy(seed));
  const { mod, node } = seed;
  if (node.type !== 'ObjectExpression') return skip('the Seed is dynamic, expected an object literal');
  const other = outsideUses(strict, seed, seed.chain, true);
  if (other.length) return skip('shared Seed declaration: ' + other[0]);
  const fields = new Map<string, N>();
  for (const p of node.properties as N[]) {
    const name = keyName(p);
    if (!name || p.computed || fields.has(name)) return skip('cannot safely change a Seed with spread, computed or duplicate fields');
    fields.set(name, p);
  }
  const type = fields.get('type');
  if (!type || type.type !== 'ObjectProperty' || evalStatic(ctx.loader, mod, type.value) !== 'seed') return skip('expected a Seed declaration');
  const prop = fields.get('rules');
  if (prop && (prop.type !== 'ObjectProperty' || !literal(prop.value))) return skip('the Seed rules are shared or dynamic, expected a literal map');
  const current = prop ? evalStatic(ctx.loader, mod, prop.value) : {};
  checkTargets(ctx, root, edit);
  if (sameRules(current, edit.value)) {
    ctx.loader.host.dependOn?.(mod.file);
    return { strategy: 'derived', note: 'source already declares these rules' };
  }
  if (!sameRules(current, edit.expected)) return skip('the source Seed rules changed since the page loaded');
  const quote = objectQuote(node, ctx.quote);
  if (!Object.keys(edit.value).length) {
    if (!prop) return skip('the Seed already has no rules');
    remove(plan, mod, node, prop);
  } else if (prop) {
    update(ctx, plan, mod, prop.value, edit.value, quote);
  } else {
    plan.insert(mod, node, 'rules', fmtLiteral(edit.value, quote, 'exact'));
    return { strategy: 'insert' };
  }
  return { strategy: 'literal' };
}
