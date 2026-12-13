// Every rectangle includes a gutter on its right and bottom, including at the outside of the board.
// Its height is a * width + b. For one cover, height = (width - gap) / aspect + caption + gap.
// Joining two rectangles along a shared edge preserves that linear relation, all the way to the root.
type Block = {
  a: number;
  b: number;
  width: number;
  height: number;
  area: number;
  count: number;
  cost: number;
  cut?: { first: Block; second: Block; horizontal: boolean };
};

type Frame = { x: number; y: number; width: number };
type Board = { width: number; height: number; frames: Frame[] };
type Format = { aspect: number; caption: number };

// Keep a range of shapes for each group of like formats. The ideal size of a leaf has the same
// image area as every other leaf. The cost measures how much two blocks must change to meet.
function candidates(formats: Format[], width: number, height: number, gap: number): Block[] {
  const count = formats.length;
  const cap = 21 + gap;
  const margin = formats.reduce((sum, { aspect }) =>
    sum + cap * Math.sqrt(aspect) + gap / Math.sqrt(aspect), 0) / count;
  const unit = Math.max(1, Math.sqrt(Math.max(1, width * height / count - cap * gap + margin ** 2 / 4)) - margin / 2);
  const signatures = formats.map(({ aspect, caption }) => `${aspect}:${caption}`);
  const cache = new Map<string, Block[]>();

  function solve(start: number, end: number): Block[] {
    const n = end - start;
    const key = signatures.slice(start, end).join(',');
    const cached = cache.get(key);
    if (cached) return cached;
    if (n === 1) {
      const { aspect, caption } = formats[start];
      const w = unit * Math.sqrt(aspect) + gap;
      const h = unit / Math.sqrt(aspect) + caption + gap;
      return [{ width: w, height: h, area: w * h, count: 1, cost: 0, a: 1 / aspect, b: caption + gap - gap / aspect }];
    }

    const shapes = new Map<number, Block>();
    function join(first: Block, second: Block, horizontal: boolean) {
      const x = horizontal ? first.width : first.height;
      const y = horizontal ? second.width : second.height;
      const scale = Math.min(x, y) / Math.max(x, y);
      const cost = first.cost + second.cost + (1 - scale) ** 2 / scale * first.count * second.count / n;
      const area = first.area + second.area;
      const sum = first.a + second.a;
      const a = horizontal ? sum : first.a * second.a / sum;
      const b = horizontal ? first.b + second.b : (first.b * second.a + second.b * first.a) / sum;
      const h = (b + Math.sqrt(b * b + 4 * a * area)) / 2;
      const w = area / h;
      const bin = Math.round(5 * Math.log2(w / h));
      const best = shapes.get(bin);
      if (!best || cost < best.cost - 1e-9) {
        shapes.set(bin, { a, b, width: w, height: h, area, count: n, cost, cut: { first, second, horizontal } });
      }
    }

    // Bound the cubic search for large Studios. Halve big groups, then allow a few cuts
    // either side of the midpoint so an awkward count needn't force unequal cover sizes.
    let edge = 1;
    if (n > 24) edge = Math.floor(n / 2);
    else if (count > 24 && n > 8) edge = Math.floor(n / 2) - 2;
    for (let mid = start + edge; mid <= end - edge; mid++) {
      const left = solve(start, mid);
      const right = solve(mid, end);
      for (const l of left) for (const r of right) {
        join(l, r, false);
        join(l, r, true);
      }
    }
    const choices = [...shapes.values()].sort((a, b) => a.cost - b.cost).slice(0, n === count ? 100 : 15);
    cache.set(key, choices);
    return choices;
  }
  return solve(0, count);
}

// Prefer continuous seams. Two edges less than a gutter apart look accidentally misaligned.
function seams(frames: Frame[], axis: 'x' | 'y', gap: number): number {
  const edges = frames.map(frame => frame[axis]).sort((a, b) => a - b);
  let lines = 0, jogs = 0, staggered = false;
  for (let i = 1; i < edges.length; i++) {
    const distance = edges[i] - edges[i - 1];
    if (distance < 0.05) continue;
    lines++;
    if (distance < gap) jogs += staggered ? 24 : 1;
    staggered = distance < gap;
  }
  return jogs + lines * 0.12;
}

export function layoutCovers(formats: Format[], width: number, height: number, gap: number): Board {
  const count = formats.length;
  if (!count) return { width: 0, height: 0, frames: [] };
  const order = formats.map((format, index) => ({ ...format, index })).sort((a, b) => a.aspect - b.aspect);
  let best: Board | undefined;
  let bestScore = -Infinity;
  for (const root of candidates(order, width + gap, height + gap, gap)) {
    const w = Math.min(width + gap, (height + gap - root.b) / root.a);
    const h = root.a * w + root.b;
    // Flipping a cut changes alignment without changing sizes. Try either direction at depths 1–3.
    for (let flip = 0; flip <= 6; flip++) {
      const frames: Frame[] = [];
      let index = 0, min = Infinity, max = 0, sum = 0, squares = 0, fit = 1;
      function place(block: Block, x: number, y: number, w: number, h: number, depth: number) {
        if (!block.cut) {
          const item = order[index++];
          const unit = (w - gap) / Math.sqrt(item.aspect);
          min = Math.min(min, unit);
          max = Math.max(max, unit);
          sum += unit;
          squares += unit * unit;
          fit = Math.min(fit, (w - gap) / 34, (h - gap - item.caption) / 26);
          frames[item.index] = { x, y, width: w - gap };
          return;
        }
        const { first, second, horizontal } = block.cut;
        const reverse = flip !== 0 && depth === Math.ceil(flip / 2) && horizontal === (flip % 2 === 0);
        if (horizontal) {
          const top = w * first.a + first.b;
          place(first, x, reverse ? y + h - top : y, w, top, depth + 1);
          place(second, x, reverse ? y : y + top, w, h - top, depth + 1);
        } else {
          const left = (h - first.b) / first.a;
          place(first, reverse ? x + w - left : x, y, left, h, depth + 1);
          place(second, reverse ? x : x + left, y, w - left, h, depth + 1);
        }
      }
      place(root, 0, 0, w, h, 0);
      const mean = sum / count;
      const deviation = Math.sqrt(Math.max(0, squares / count - mean ** 2));
      const size = mean * (fit - flip * 0.001) - deviation * 1.25 - (max - min) * 0.39;
      if (min <= 0 || size <= bestScore) break;
      const rhythm = seams(frames, 'x', gap) + seams(frames, 'y', gap);
      // With many distinct ratios the number of near misses grows quadratically. Alignment
      // breaks close ties but must never reward shrinking an entire board to a sliver.
      const penalty = Math.min(0.18, rhythm * 0.009 * Math.min(1, (24 / count) ** 2));
      const score = size - mean * penalty;
      if (score > bestScore + 1e-6) {
        bestScore = score;
        best = { width: w - gap, height: h - gap, frames };
      }
    }
  }
  // Very small viewports may not fit even the captions. Fit a larger logical board as a whole.
  if (!best) return layoutCovers(formats, Math.max(240, width * 1.4), Math.max(240, height * 1.4), gap);

  // Assign identical formats in reading order even when a seam was flipped. DOM order never changes.
  const groups = new Map<string, number[]>();
  for (const { aspect, caption, index } of order) {
    const key = `${aspect}:${caption}`;
    const group = groups.get(key) ?? [];
    group.push(index);
    groups.set(key, group);
  }
  const { frames } = best;
  for (const ids of groups.values()) {
    const cells = ids.map(i => frames[i]).sort((a, b) => Math.round(a.y * 100) - Math.round(b.y * 100) || a.x - b.x);
    ids.forEach((id, i) => { frames[id] = cells[i]; });
  }
  return best;
}
