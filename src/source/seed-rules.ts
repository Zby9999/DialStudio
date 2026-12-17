import { sameRules } from '../seed';
import { fmtLiteral, objectQuote, Plan, removalRange, skip } from './emit';
import { isObj } from './guards';
import { evalStatic, findKey, keyName, unwrap, type Mod, type N, type Ref } from './module';
import { composite, isShared, outsideUses, sharedWhy, type Ctx, type Outcome } from './panel';
import type { ApplyEdit } from './types';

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

function update(ctx: Ctx, plan: Plan, mod: Mod, node: N, value: unknown, quote: string) {
  const n = unwrap(node)!;
  if (sameRules(evalStatic(ctx.loader, mod, n), value)) return;
  if (n.type === 'ObjectExpression' && isObj(value) && n.properties.length === Object.keys(value).length &&
      n.properties.every((p: N) => Object.hasOwn(value, keyName(p)!))) {
    for (const p of n.properties) update(ctx, plan, mod, p.value, value[keyName(p)!], quote);
  } else if (n.type === 'ArrayExpression' && Array.isArray(value) && n.elements.length === value.length) {
    value.forEach((v, i) => update(ctx, plan, mod, n.elements[i], v, quote));
  } else {
    replace(plan, mod, n, fmtLiteral(value, quote, 'exact'));
  }
}

export function writeSeedRules(ctx: Ctx, plan: Plan, root: Ref, chain: Ref[], edit: ApplyEdit): Outcome {
  const [key] = edit.path.split('.');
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
  if (!sameRules(current, edit.expected)) return skip('the source Seed rules changed since the page loaded');
  const quote = objectQuote(node, ctx.quote);
  if (!isObj(edit.value)) return skip('expected a Seed rule map');
  if (!Object.keys(edit.value).length) {
    if (!prop) return skip('the Seed already has no rules');
    replace(plan, mod, removalRange(mod.text, node, prop), '');
  } else if (prop) {
    update(ctx, plan, mod, prop.value, edit.value, quote);
  } else {
    plan.insert(mod, node, 'rules', fmtLiteral(edit.value, quote, 'exact'));
    return { strategy: 'insert' };
  }
  return { strategy: 'literal' };
}
