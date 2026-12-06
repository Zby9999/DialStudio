// The panel's icons, from IconMCP (src/icon-set.ts, fetched by scripts/fetch-icons.mjs). Every adapter draws them here,
// as an <svg class="dialkit-icon"> on the 16-unit grid. The look is CSS (theme.css): the stroke width
// (--dial-icon-stroke), the corner radius (--dial-icon-radius picks one of the drawings) and the duotone tint's
// strength (--dial-icon-tint), so the Appearance Subject tunes them like the rest of the look.
import { ICON_RADII, ICON_SET, type IconRole } from './icon-set';

export type { IconRole };

const SVG_NS = 'http://www.w3.org/2000/svg';
const markupCache = new Map<IconRole, string>();

/** The icon's shapes: for an icon whose radius changes its drawing, one group per radius, CSS showing one. */
export function iconMarkup(role: IconRole): string {
  const cached = markupCache.get(role);
  if (cached !== undefined) return cached;
  const { outline, tint } = ICON_SET[role];
  const pick = (list: readonly string[], i: number) => list[list.length === 1 ? 0 : i];
  const drawing = (i: number) => {
    const fill = pick(tint, i);
    return (fill ? `<g class="dialkit-icon-tint">${fill}</g>` : '') + pick(outline, i);
  };
  const markup = outline.length === 1 && tint.length === 1
    ? drawing(0)
    : ICON_RADII.map((radius, i) => `<g data-radius="${radius}">${drawing(i)}</g>`).join('');
  markupCache.set(role, markup);
  return markup;
}

/** The class an icon's <svg> carries: `dialkit-icon` and the caller's own. */
export const iconClass = (className?: string) => (className ? `dialkit-icon ${className}` : 'dialkit-icon');

/** The icon as an <svg> element, for the vanilla adapter and plain-DOM parts. */
export function iconElement(role: IconRole, className?: string, doc: Document = document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', iconClass(className));
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.dataset.icon = role;
  svg.innerHTML = iconMarkup(role);
  return svg;
}
