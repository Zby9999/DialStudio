// The default value, made visible and easy to go back to (Ticket #14). A control with a track (the
// slider; later the paired control, #22) draws a dot at its default and holds a drag there for a short
// stretch of pointer travel: the detent. Controls without a track get a reset button while they are off
// their default. Shared by the React and vanilla renderers; nothing here knows about either.
import { decimalsForStep } from './numeric';
import { DialStore, cloneDialValue, sameDialValue, type ControlMeta, type DialValue } from './store/DialStore';

/** A host can also be serving a site with an older vendored browser script. */
export function controlDefaults(panelId: string) {
  return DialStore.getEffectiveDefaults?.(panelId) ?? DialStore.getDefaults(panelId);
}

/** Locking copies the first value, so both tracks also use its target until unlocked. */
export function pairDefault(
  control: ControlMeta, member: string, values: Record<string, unknown>,
  defaults: Readonly<Record<string, unknown>> | undefined,
): number | undefined {
  const key = values[control.path] === true ? control.pair?.keys[0] : member;
  const value = key && defaults?.[key];
  return typeof value === 'number' ? value : undefined;
}

/**
 * How far the pointer travels, in CSS pixels along the track, while a drag holds the value at its default
 * (half on each side of the default). A slow drag moves 1–3px per pointer event, so this holds for several
 * events, which is what makes the stop felt; a normal drag still crosses it in a fraction of a second. The
 * track is stretched to make room for it, so the handle trails the pointer by at most half of it (6px) and
 * both ends of the track stay reachable. Pixels, not a share of the range, so the feel is the same on every
 * slider whatever its range.
 */
export const DEFAULT_DETENT_PX = 12;

/**
 * Where on a track of `width` pixels a pointer at `x` (pixels from the track's start) reads its value, with the
 * detent taken out. Within `span` pixels around `at` (the default's position) this is `at`; past it, the rest of
 * the track on that side is stretched to fill, so the reading never jumps and still reaches 0 and `width`.
 * When the default sits closer to an end than half the span, that side has no room to stretch and is only
 * shifted: its end is then reached by dragging a little past the track.
 */
export function detentPosition(x: number, at: number, width: number, span = DEFAULT_DETENT_PX): number {
  const half = span / 2;
  const left = at - half;
  const right = at + half;
  if (x >= left && x <= right) return at;
  if (x < left) return left > 0 ? x * (at / left) : at + (x - left);
  return right < width ? at + (x - right) * ((width - at) / (width - right)) : at + (x - right);
}

/**
 * A drag's value on a track with a default: the value at `x` pixels along a `width`-pixel track, and whether the
 * detent holds it at the default (then `value` is the default exactly, not rounded to the step). Without a
 * default in the range there is no detent.
 */
export function detentValue(
  x: number,
  width: number,
  min: number,
  max: number,
  defaultValue: number | undefined,
): { value: number; held: boolean } {
  const fraction = (position: number) => Math.max(0, Math.min(1, width > 0 ? position / width : 0));
  const at = defaultFraction(defaultValue, min, max);
  if (at === null) return { value: min + fraction(x) * (max - min), held: false };
  if (Math.abs(x - at * width) <= DEFAULT_DETENT_PX / 2) return { value: defaultValue!, held: true };
  return { value: min + fraction(detentPosition(x, at * width, width)) * (max - min), held: false };
}

/** Where a default sits along a track, 0 to 1, or null when there is none to mark. */
export function defaultFraction(defaultValue: number | undefined, min: number, max: number): number | null {
  if (typeof defaultValue !== 'number' || !Number.isFinite(defaultValue) || !(max > min)) return null;
  if (defaultValue < min || defaultValue > max) return null;
  return (defaultValue - min) / (max - min);
}

/**
 * The dot's `left` (it is centred on it): the centre of the slider handle at the default. The 4px handle's `left` is
 * `clamp(0px, calc(p% - 2px), calc(100% - 4px))` (Slider.tsx, vanilla/controls.ts), so its centre is this clamp.
 */
export function defaultDotLeft(fraction: number): string {
  return `clamp(2px, ${fraction * 100}%, calc(100% - 2px))`;
}

/** A stretch of text on a slider's track, as [start, end] in pixels from the track's left edge. */
export type TextSpan = readonly [start: number, end: number];

/**
 * Whether the default's dot, centred where `defaultDotLeft` puts it on a `width`-pixel track, touches any of `spans`
 * (the label's text, the value's). The text would cover it there, so it drops to the track's bottom edge
 * (theme.css, Issue #101). Only the text counts: a default at either end of the track, clear of it, keeps its place.
 */
export function dotUnderText(fraction: number, width: number, spans: readonly TextSpan[]): boolean {
  if (!(width > 0)) return false;
  const centre = Math.min(Math.max(2, fraction * width), width - 2);
  const half = 1; // the dot is 2px wide
  return spans.some(([start, end]) => end > start && centre + half > start && centre - half < end);
}

/** Reserve the widest fixed-point reading. Units are spoken via aria-valuetext, never drawn in the pill. */
export function sliderValueSample(min: number, max: number, step: number): string {
  const precision = decimalsForStep(step, min, max);
  const low = min.toFixed(precision);
  const high = max.toFixed(precision);
  // A minus sign takes less space than a digit. Prefer the positive endpoint on a tie.
  return (low.length > high.length ? low : high).replace(/\d/g, '0');
}

/** Layout coordinates ignore the track's stretch transform. Exclude the editable pill's padding. */
export function sliderLayout(track: HTMLElement, label: HTMLElement, value: HTMLElement) {
  const width = track.offsetWidth;
  const style = getComputedStyle(value);
  const start = value.offsetLeft + parseFloat(style.paddingLeft);
  const end = value.offsetLeft + value.offsetWidth - parseFloat(style.paddingRight);
  const spans: TextSpan[] = [[label.offsetLeft, label.offsetLeft + label.offsetWidth], [start, end]];
  // Keep the handle's existing 8px buffer beyond the label and the whole hover pill.
  const buffer = 8;
  return {
    width, spans,
    leftThreshold: width ? (10 + buffer + label.offsetWidth) / width * 100 : 30,
    rightThreshold: width ? (width - 12 - buffer - value.offsetWidth) / width * 100 : 78,
  };
}

/** Whether a slider sits exactly on its default: its handle then covers the dot and turns darker (theme.css). */
export function atDefault(value: number, defaultValue: number | undefined): boolean {
  return typeof defaultValue === 'number' && value === defaultValue;
}

/** Controls that show a reset button: those with a value and no track to mark the default on. */
const RESETTABLE = new Set<ControlMeta['type']>(['toggle', 'text', 'select', 'color', 'image', 'transition']);

/**
 * The value a control's reset button would set, or undefined when it shows none: the control has a track (or
 * no value), there is no default, or the value already equals it. A copy, so the store never shares it.
 */
export function resetTarget(
  control: ControlMeta,
  value: DialValue | undefined,
  defaults: Readonly<Record<string, DialValue>> | undefined,
): DialValue | undefined {
  if (!RESETTABLE.has(control.type) || !defaults || !(control.path in defaults)) return undefined;
  const target = defaults[control.path];
  return sameDialValue(value, target) ? undefined : cloneDialValue(target);
}

/** The row class that lays a control and its reset button side by side. */
export const RESETTABLE_ROW_CLASS = 'dialkit-control-resettable';

export const RESET_BUTTON_CLASS = 'dialkit-reset';

export function resetButtonLabel(label: string): string {
  return `Reset ${label} to default`;
}
