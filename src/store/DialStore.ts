import { isSeed, missingVariantDefault, SEED_RANGE, type SeedConfig, type SeedRules } from '../seed';
export type { SeedConfig, SeedRule, SeedRules, SeedRuleValue, SeedDerive, SeedRulesFor, SeedPatch } from '../seed';
import { generateSeed, retunedValues, type SeedState } from '../seed-rules';
import { inferStep, roundValue } from '../numeric';
import { parseColor } from '../color';
import { readColorTokens, tokenNames, watchColorTokens, type ColorToken } from '../color-tokens';
import { referencedToken } from '../color-reference';
import { callListeners, errorOnce, pageSingleton, warnOnce } from './shared';
import { labelErrors } from './label-check';
import { arrange, isArchived } from './structure';
import { isDevDefault } from '../env';
import { isPlaybackName, PLAYBACK_BUTTON_REFUSAL } from '../playbar/names';
import { ValueHistory, type HistoryChange, type HistoryApply, type PresetSelection } from './history';
import { fileSeed, rememberEdits, variantKey, type SeedTarget, type VariantEdits, type Values } from './variant-edits';
import { PlaybarStore } from '../playbar/store';

/** How long unheld Transition changes must pause before the page replays (#58): longer than a key's repeat interval. */
const TRANSITION_SETTLE_MS = 150;
import { FILE_KEY, SUBJECT_FILES_KEY, type DeclaredControl, type DeclaredSubject } from '../writer/protocol';
import { parseRetired, retireAndRestore, valueOwners, type Kept, type Retired, type ValueOwner } from './retired';
export type { SubjectStructure, SectionData, ControlWords } from './structure';
import { REMOVED_PAD_AXIS, enforcePairLocks, isPairConfigValue, pairKeys, type LockedPair, type PairConfig, type PairMeta } from '../pair';
export type { PairConfig, PairLock, PairMeta } from '../pair';

// Lightweight state store with subscriptions for dialkit

import type { SpringConfig, EasingConfig, TransitionConfig } from '../transition-config';
export type { SpringConfig, EasingConfig, TransitionConfig } from '../transition-config';

export type ActionConfig = {
  type: 'action';
  label?: string;
};

export type SelectConfig = {
  type: 'select';
  options: (string | { value: string; label: string })[];
  default?: string;
};

export type ColorConfig = {
  type: 'color';
  /** A color, or a token reference such as `var(--brand)`. */
  default?: string;
  /**
   * The page's color tokens this control offers, by name (`['--brand', '--ink']`). Without it, every color variable
   * on the page's root element (src/color-tokens.ts).
   */
  tokens?: string[];
};

export type ImageOption = string | { value: string; label: string };

export type ImageConfig = {
  type: 'image';
  /** Image URLs, optionally paired with display labels. */
  options?: ImageOption[];
  /** Defaults to the first option, or an empty string for upload-only controls. */
  default?: string;
};

export type TextConfig = {
  type: 'text';
  default?: string;
  placeholder?: string;
};

export type DialValue = number | boolean | string | SpringConfig | EasingConfig | ActionConfig | SelectConfig | ColorConfig | ImageConfig | TextConfig | SeedConfig | PairConfig;

export type DialConfig = {
  [key: string]: DialValue | [number, number, number, number?] | DialConfig;
};

/**
 * A Subject's controls as code declares them (docs/adr/0003): flat, one entry per control, keyed by control key.
 * Sections, labels and hints are data in the Subject's file, not here.
 */
export type SubjectConfig = {
  [key: string]: DialValue | [number, number, number, number?];
};

/** A pair's two values, each under its own key (src/pair.ts). */
type PairValues<T> = {
  [K in keyof T as T[K] extends PairConfig ? keyof T[K]['of'] & string : never]: number;
};

export type ResolvedValues<T extends DialConfig> = PairValues<T> & {
  [K in keyof T]: T[K] extends [number, number, number, number?] | SeedConfig
    ? number
    : T[K] extends PairConfig
      ? boolean
      : T[K] extends SpringConfig
      ? TransitionConfig
      : T[K] extends EasingConfig
        ? TransitionConfig
        : T[K] extends SelectConfig
          ? string
          : T[K] extends ColorConfig | ImageConfig
            ? string
            : T[K] extends TextConfig
              ? string
              : T[K] extends DialConfig
                ? ResolvedValues<T[K]>
                : T[K];
};

export type DialKitValueUpdates<T extends DialConfig> = Partial<PairValues<T>> & {
  [K in keyof T as K extends '_collapsed' ? never : K]?: T[K] extends [number, number, number, number?] | SeedConfig
    ? number
    : T[K] extends PairConfig
      ? boolean
      : T[K] extends SpringConfig | EasingConfig
      ? TransitionConfig
      : T[K] extends ActionConfig
        ? never
        : T[K] extends SelectConfig | ColorConfig | ImageConfig | TextConfig
          ? string
          : T[K] extends DialConfig
            ? DialKitValueUpdates<T[K]>
            : T[K];
};

export type ShortcutMode = 'fine' | 'normal' | 'coarse';
export type ShortcutInteraction = 'scroll' | 'drag' | 'move' | 'scroll-only';

export type ShortcutConfig = {
  key?: string;
  modifier?: 'alt' | 'shift' | 'meta';
  mode?: ShortcutMode;
  interaction?: ShortcutInteraction;
};

export type ControlMeta = {
  type: 'slider' | 'seed' | 'toggle' | 'transition' | 'folder' | 'action' | 'select' | 'color' | 'image' | 'text' | 'pair';
  path: string;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  children?: ControlMeta[];
  defaultOpen?: boolean;
  options?: (string | { value: string; label: string })[];
  placeholder?: string;
  seed?: SeedConfig;
  /** color: the token names its config lists, when it lists them. */
  tokens?: string[];
  /**
   * A paired control's value keys and lock (src/pair.ts). Its two values are its `children`, as sliders each with
   * its range, whose paths are their keys; the pair's own path holds the lock's state when a lock is declared.
   */
  pair?: PairMeta;
  shortcut?: ShortcutConfig;
  /** The control's hint from the Subject's structure, shown on hover. */
  hint?: string;
};

/** A Section is drawn as a group (`type: 'folder'`, inherited) whose path starts with this; no control key can (see checkSubjectDeclaration). */
export const SECTION_PATH_PREFIX = '§';

export type PanelConfig = {
  id: string;
  name: string;
  controls: ControlMeta[];
  values: Record<string, DialValue>;
  shortcuts: Record<string, ShortcutConfig>;
  kind?: 'timeline';
  /** In development: each label of the Subject over its limit (Ticket #11), to show above its controls. */
  labelErrors?: string[];
  /** Archived (Ticket #13, `structure.archived` in its file, set by `dialstudio archive`): its values apply, the workbench's sidebar leaves it out. The page never writes it (#77). */
  archived?: true;
};

type Listener = () => void;
type ActionListener = (action: string) => void;

export type Preset = {
  id: string;
  name: string;
  values: Record<string, DialValue>;
};

export type DialStorePanelOptions = {
  defaultCollapsed?: boolean;
  retainOnUnmount?: boolean;
  kind?: 'timeline';
  /**
   * For adapters whose hot updates remount a panel under a new generated id (Solid,
   * Svelte, Vue): a fresh unretained registration may take the state of a like-named
   * panel released in the same task, when that one opted in too and declares the same
   * controls (see `releasePanel`).
   */
  adoptByName?: boolean;
};

/**
 * What a Subject's file in the project's `dialstudio/` folder holds: its current values, and the
 * declared defaults they were last reconciled against, so an untouched value can follow a new default.
 */
export type SubjectFile = {
  /** Absent follows source. An empty map disables declarative generation. */
  seedRules?: SeedRules;
  seedState?: SeedState;
  values: Record<string, DialValue>;
  defaults?: Record<string, DialValue>;
  /**
   * Sections, labels and hints (src/store/structure.ts, docs/adr/0003). Until the `dialstudio` commands for it
   * exist (#9, #10), people edit it by hand; the page only reads it, and writes back what it read.
   */
  structure?: unknown;
  /**
   * What the code declares, mirrored for the command line; the page rewrites it. The page reads it back only to
   * know what a value that leaves the code was declared as, for `retired`.
   */
  declared?: DeclaredSubject;
  /** Tuned values of controls that left the code, until a control of that key and type comes back (issue #74). */
  retired?: Retired;
};

type SubjectFileChange = {
  subject: string;
  file: SubjectFile | null;
  writtenAt?: number | null;
  commandId?: string;
  /** The bridge kept this tab's in-flight choice over the incoming file. */
  retainedSelection?: boolean;
};

/**
 * The page's way to the Subject files of the current work, installed on the page by the dev server's
 * client (`dialstudio/vite`) before any panel registers. The files are the only place current values
 * are kept: without a bridge (a production build, a page no dev server serves) values live in memory.
 */
export interface SubjectFileBridge {
  readOnly?: boolean;
  /** Files already in this Work, including Subjects not yet mounted on this visit. */
  subjects?(): Iterable<string>;
  /** The Subject's file as it is on disk, or null when it has none. */
  read(subject: string): SubjectFile | null;
  /** Keep a Subject's file. The bridge coalesces writes and skips ones that change nothing. */
  write(subject: string, file: SubjectFile, gesture?: number): void;
  /** A Subject's file changed on disk, not through `write` (an agent or a person edited it). Null: it was deleted. */
  subscribe(listener: (subject: string, file: SubjectFile | null, writtenAt?: number | null, commandId?: string) => void): () => void;
  /** A Seed selection supplies the whole Work together, including unchanged sibling files. */
  subscribeBatch?(listener: (changes: SubjectFileChange[]) => void): () => void;
}

function subjectFileBridge(): SubjectFileBridge | null {
  const bridge = (globalThis as Record<symbol, unknown>)[Symbol.for(SUBJECT_FILES_KEY)];
  return bridge && typeof (bridge as SubjectFileBridge).read === 'function' ? bridge as SubjectFileBridge : null;
}


/** An unregistered panel's state, kept for the rest of the task in case it comes straight back. */
type ReleasedPanel = {
  name: string | undefined;
  kind: 'timeline' | undefined;
  /** Control type by path, to tell a hot-updated declaration from a different one; set when the panel may be adopted by name. */
  controlTypes?: Map<string, ControlMeta['type']>;
  state: Map<Map<string, unknown>, unknown>;
};

// Stable empty object for unregistered panels (React 19 useSyncExternalStore requirement)
const EMPTY_VALUES: Record<string, DialValue> = Object.freeze({});

export function resolveDialValues<T extends DialConfig>(
  config: T,
  flatValues: Record<string, DialValue>
): ResolvedValues<T> {
  return resolveConfigValues(config, flatValues, '') as ResolvedValues<T>;
}

export function flattenDialValueUpdates<T extends DialConfig>(
  config: T,
  updates: DialKitValueUpdates<T>
): Record<string, DialValue> {
  const values: Record<string, DialValue> = {};
  if (typeof updates === 'object' && updates !== null) {
    flattenConfigUpdates(config, updates as Record<string, unknown>, '', values);
  }
  return values;
}

function resolveConfigValues(
  config: DialConfig,
  flatValues: Record<string, DialValue>,
  prefix: string
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, configValue] of Object.entries(config)) {
    if (key === '_collapsed') continue;
    const path = prefix ? `${prefix}.${key}` : key;

    if (isPairConfigValue(configValue)) {
      // Each value under its own key, beside the lock's state under the pair's.
      for (const member of pairValueRanges(configValue)) result[member.key] = flatValues[member.key] ?? member.initial;
    }
    if (isLeafConfigValue(configValue)) {
      result[key] = flatValues[path] ?? configDefaultValue(configValue);
    } else if (typeof configValue === 'object' && configValue !== null && !Array.isArray(configValue)) {
      result[key] = resolveConfigValues(configValue as DialConfig, flatValues, path);
    }
  }

  return result;
}

function flattenConfigUpdates(
  config: DialConfig,
  updates: Record<string, unknown>,
  prefix: string,
  values: Record<string, DialValue>
): void {
  for (const [key, configValue] of Object.entries(config)) {
    if (isPairConfigValue(configValue)) {
      for (const member of pairKeys(configValue)) {
        if (updates[member] !== undefined) values[member] = updates[member] as DialValue;
      }
    }
    if (key === '_collapsed' || !(key in updates)) continue;

    const nextValue = updates[key];
    if (nextValue === undefined) continue;

    const path = prefix ? `${prefix}.${key}` : key;

    if (isActionConfigValue(configValue)) {
      continue;
    }

    if (isLeafConfigValue(configValue)) {
      values[path] = nextValue as DialValue;
      continue;
    }

    if (
      typeof configValue === 'object' &&
      configValue !== null &&
      !Array.isArray(configValue) &&
      typeof nextValue === 'object' &&
      nextValue !== null &&
      !Array.isArray(nextValue)
    ) {
      flattenConfigUpdates(configValue as DialConfig, nextValue as Record<string, unknown>, path, values);
    }
  }
}

export function isLeafConfigValue(value: unknown): boolean {
  return (
    isSliderTuple(value) ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'string' ||
    isSpringConfigValue(value) ||
    isEasingConfigValue(value) ||
    isActionConfigValue(value) ||
    isSelectConfigValue(value) ||
    isColorConfigValue(value) ||
    isImageConfigValue(value) ||
    isSeedConfigValue(value) ||
    isTextConfigValue(value) ||
    isPairConfigValue(value)
  );
}

/**
 * A pair's two values in order, each with its range and its default kept in it: a value given as a number uses the
 * pair's shared `range`, one given as `[default, min, max, step?]` its own (src/pair.ts).
 */
function pairValueRanges(config: PairConfig, report?: (key: string, problem: string) => void): ({ key: string } & SliderRange)[] {
  const [min, max, step] = config.range ?? [];
  return pairKeys(config).map((key) => {
    const raw = config.of?.[key];
    const tuple = Array.isArray(raw) ? raw : [typeof raw === 'number' ? raw : 0, min as number, max as number, step];
    return { key, ...sliderRange(tuple, report && ((problem) => report(key, problem))) };
  });
}

/** Defaults shared by the store and the values returned before a panel mounts. */
function configDefaultValue(value: DialConfig[string]): DialValue {
  if (typeof value === 'number' || Array.isArray(value)) return sliderRange(value).initial;
  if (isSelectConfigValue(value)) return value.default ?? getFirstOptionValue(value.options);
  if (isColorConfigValue(value)) return value.default ?? '#000000';
  if (isImageConfigValue(value)) return value.default ?? getFirstOptionValue(value.options ?? []);
  if (isSeedConfigValue(value)) return isSeed(value.default) ? value.default | 0 : 0;
  if (isTextConfigValue(value)) return value.default ?? '';
  // The lock's state; a pair without a lock is never locked.
  if (isPairConfigValue(value)) return value.lock === 'locked';
  return value as DialValue;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Stored values are plain data: numbers, strings, and small objects and arrays. */
export function cloneDialValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cloneDialValue) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, nested]) => [key, cloneDialValue(nested)])
  ) as T;
}

export function sameDialValue(previous: unknown, next: unknown): boolean {
  if (Object.is(previous, next)) return true;
  if (typeof previous !== 'object' || typeof next !== 'object' || previous === null || next === null) return false;
  const previousKeys = Object.keys(previous);
  if (previousKeys.length !== Object.keys(next).length) return false;
  return previousKeys.every((key) => key in next &&
    sameDialValue((previous as Record<string, unknown>)[key], (next as Record<string, unknown>)[key]));
}

function hasType(value: unknown, type: string): boolean {
  return typeof value === 'object' && value !== null && 'type' in value && (value as { type: string }).type === type;
}

export function isSpringConfigValue(value: unknown): value is SpringConfig {
  return hasType(value, 'spring');
}

export function isEasingConfigValue(value: unknown): value is EasingConfig {
  return hasType(value, 'easing');
}

/** Motion's fallbacks, so editors and scrubbing show what a partial spring really plays. */
export const SPRING_DEFAULTS = {
  stiffness: 100,
  damping: 10,
  mass: 1,
  visualDuration: 0.3,
  bounce: 0.3,
} as const;

export type TransitionMode = 'easing' | 'simple' | 'advanced';

export function isPhysicsSpring(transition: TransitionConfig): boolean {
  return (
    transition.type === 'spring' &&
    (transition.stiffness !== undefined || transition.damping !== undefined || transition.mass !== undefined)
  );
}

/** The editor mode describes the value, so it is always read from the value. */
export function transitionModeOf(transition: TransitionConfig): TransitionMode {
  if (transition.type === 'easing') return 'easing';
  return isPhysicsSpring(transition) ? 'advanced' : 'simple';
}

/** The default of one number inside a transition (`bounce`, `duration`, `stiffness`…), for its slider's default
 *  marker: only while the transition is in the same mode as its default, since another mode has no such number. */
export function transitionFieldDefault(defaultValue: unknown, mode: TransitionMode, key: string): number | undefined {
  if (!isValidTransition(defaultValue) || transitionModeOf(defaultValue) !== mode) return undefined;
  const value = (defaultValue as unknown as Record<string, unknown>)[key] ?? (SPRING_DEFAULTS as Record<string, number>)[key];
  return typeof value === 'number' ? value : undefined;
}

function isValidTransition(value: unknown): value is TransitionConfig {
  const finiteOrMissing = (part: unknown) => part === undefined || (typeof part === 'number' && Number.isFinite(part));
  if (isEasingConfigValue(value)) {
    return typeof value.duration === 'number' && Number.isFinite(value.duration) &&
      Array.isArray(value.ease) && value.ease.length === 4 && value.ease.every(Number.isFinite);
  }
  return isSpringConfigValue(value) &&
    [value.stiffness, value.damping, value.mass, value.visualDuration, value.bounce].every(finiteOrMissing);
}

export function isHexColor(value: string): boolean {
  return /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.test(value);
}

/** camelCase → Title Case, the label rule used everywhere a key becomes UI text. */
export function formatLabel(key: string): string {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, str => str.toUpperCase())
    .trim();
}

export { inferStep };
export { estimateLabelWidth, LABEL_LIMITS, LABEL_FONTS, type LabelKind } from '../label-limits';
export { MAX_CONTROLS_PER_SECTION, MAX_SECTIONS_PER_SUBJECT } from '../capacity';

function isSliderTuple(value: unknown): value is [number, number, number, number?] {
  return Array.isArray(value) && value.length <= 4 && typeof value[0] === 'number';
}

function inferRange(value: number): { min: number; max: number; step: number } {
  if (value >= 0 && value <= 1) return { min: 0, max: 1, step: 0.01 };
  if (value >= 0 && value <= 10) return { min: 0, max: value * 3 || 10, step: 0.1 };
  if (value >= 0 && value <= 100) return { min: 0, max: value * 3 || 100, step: 1 };
  if (value >= 0) return { min: 0, max: value * 3 || 1000, step: 10 };
  return { min: value * 3, max: -value * 3, step: 1 };
}

type SliderRange = { initial: number; min: number; max: number; step: number };

/**
 * The one reading of a numeric config, used for defaults and control metadata
 * alike. Ranges may be computed by the host (a width that is 0 on first render),
 * so a bad one is repaired and reported instead of taking the host down.
 */
function sliderRange(
  value: number | readonly (number | undefined)[],
  report?: (problem: string) => void
): SliderRange {
  const isFinite = (part: unknown): part is number => typeof part === 'number' && Number.isFinite(part);
  const raw = typeof value === 'number' ? [value] : value;
  const seed = isFinite(raw[0]) ? raw[0] : 0;
  const inferred = inferRange(seed);
  if (typeof value === 'number') return { initial: seed, ...inferred };

  let min = isFinite(raw[1]) ? raw[1] : inferred.min;
  let max = isFinite(raw[2]) ? raw[2] : inferred.max;
  if (!isFinite(raw[1]) || !isFinite(raw[2])) report?.('needs a finite min and max, so its range was inferred');
  if (min > max) {
    [min, max] = [max, min];
    report?.('has min above max, so they were swapped');
  } else if (min === max) {
    max = min + 1;
    report?.(`has an empty range, so ${min}-${max} is used`);
  }
  const explicitStep = raw[3];
  const validStep = isFinite(explicitStep) && explicitStep > 0;
  if (explicitStep !== undefined && !validStep) report?.('needs a positive step, so one was inferred');
  const initial = Math.max(min, Math.min(max, seed));
  if (initial !== seed) report?.(`has default ${seed} outside ${min}-${max}, so ${initial} is used`);
  return { initial, min, max, step: validStep ? explicitStep : inferStep(min, max) };
}

/** Controls whose `type` field makes them a control rather than a folder. */
const CONTROL_FIELDS: Record<string, readonly string[]> = {
  action: ['label'],
  select: ['options', 'default'],
  color: ['default', 'tokens'],
  image: ['options', 'default'],
  seed: ['default', 'rules', 'derive'],
  text: ['default', 'placeholder'],
  pair: ['of', 'range', 'lock'],
};

/**
 * The valid form of a value for its control, or undefined when it doesn't fit.
 * Writes and reconciliation share this, so a value that was accepted can never
 * change later just because the panel re-registered.
 */
function coerceControlValue(value: unknown, control: ControlMeta): DialValue | undefined {
  switch (control.type) {
    case 'seed':
      return isSeed(value) ? value | 0 : undefined;
    case 'slider':
      if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
      return roundValue(value, control.step ?? 0, control.min, control.max);
    case 'toggle':
    case 'pair':
      return typeof value === 'boolean' ? value : undefined;
    case 'select': {
      if (typeof value !== 'string') return undefined;
      const options = control.options ?? [];
      return options.some((option) => (typeof option === 'string' ? option : option.value) === value) ? value : undefined;
    }
    case 'color': {
      if (typeof value !== 'string') return undefined;
      // A reference to a token the control no longer offers (its declared `tokens` dropped it) does not fit. Which
      // tokens the page has is left out: they can load late or change with a media query, and the code decides.
      const token = referencedToken(value);
      return token && control.tokens && !control.tokens.includes(token) ? undefined : value;
    }
    case 'image':
    case 'text':
      return typeof value === 'string' ? value : undefined;
    case 'transition':
      return isValidTransition(value) ? value : undefined;
    default:
      return undefined;
  }
}

function isActionConfigValue(value: unknown): value is ActionConfig {
  return hasType(value, 'action');
}

function isSelectConfigValue(value: unknown): value is SelectConfig {
  return hasType(value, 'select') && 'options' in (value as object) && Array.isArray((value as SelectConfig).options);
}

function isColorConfigValue(value: unknown): value is ColorConfig {
  return hasType(value, 'color');
}

function isImageConfigValue(value: unknown): value is ImageConfig {
  return hasType(value, 'image');
}

function isSeedConfigValue(value: unknown): value is SeedConfig {
  return hasType(value, 'seed');
}

function isTextConfigValue(value: unknown): value is TextConfig {
  return hasType(value, 'text');
}

/** Thrown in development when a Subject's declaration breaks a rule of docs/adr/0003. */
export class SubjectDeclarationError extends Error {
  constructor(message: string) {
    super(`[dialstudio] ${message}`);
    this.name = 'SubjectDeclarationError';
  }
}

/**
 * The rules a Subject's declaration in code follows (docs/adr/0003), checked in development by `useDialKit` and
 * `createDialKit` where they are called, so the error's stack points at the call:
 * - it has a label (the first argument) and a key (the `id` option) that can name its file;
 * - its controls are flat: no nested group (Sections are data, in the Subject's file), and no "." in a key,
 *   since the access path is the Subject key and the control key (`hero.size`).
 * In production nothing is checked.
 */
export function checkSubjectDeclaration(call: string, label: unknown, config: DialConfig, key: string | undefined): void {
  if (!isDevDefault) return;
  const where = `${call}(${typeof label === 'string' ? JSON.stringify(label) : '…'}${key === undefined ? ', …)' : `, …, { id: ${JSON.stringify(key)} })`}`;
  if (typeof label !== 'string' || !label.trim()) {
    throw new SubjectDeclarationError(`${where}: the Subject has no label. Pass its label (shown in the sidebar, Chinese by default) as the first argument.`);
  }
  if (key === undefined || key === '') {
    throw new SubjectDeclarationError(`${where}: the Subject has no key. Pass { id: "<key>" }, a stable English name unique in the project; it names the file dialstudio/works/default/<key>.json.`);
  }
  if (!FILE_KEY.test(key)) {
    throw new SubjectDeclarationError(`${where}: the Subject key ${JSON.stringify(key)} can't name a file. Use up to 64 letters, digits, "-" and "_", starting with a letter.`);
  }
  let seedKey: string | undefined;
  for (const [control, value] of Object.entries(config)) {
    if (isSeedConfigValue(value)) {
      if (seedKey !== undefined) throw new SubjectDeclarationError(`${key} can declare only one Seed. Both "${seedKey}" and "${control}" declare one.`);
      if (value.default !== undefined && !isSeed(value.default)) throw new SubjectDeclarationError(`${key}.${control}: the Seed default must be ${SEED_RANGE}.`);
      seedKey = control;
    }
    if (control.includes('.') || control.startsWith(SECTION_PATH_PREFIX)) {
      throw new SubjectDeclarationError(`${key}.${control}: a control key can't contain "." or start with "${SECTION_PATH_PREFIX}". A value's path is the Subject key and the control key, nothing more.`);
    }
    // Playback is the play bar's, not a sidebar button's (Ticket #24): by key, or by the label written in code.
    if (isActionConfigValue(value) && (isPlaybackName(control) || (typeof value.label === 'string' && isPlaybackName(value.label)))) {
      throw new SubjectDeclarationError(`${key}.${control}: ${PLAYBACK_BUTTON_REFUSAL}.`);
    }
    if (hasType(value, 'pad')) throw new SubjectDeclarationError(removedPadMessage(key, control, value as unknown as Record<string, unknown>));
    if (control === '_collapsed' || (isRecord(value) && !isLeafConfigValue(value))) {
      throw new SubjectDeclarationError(`${key}.${control} is a group of controls in code. Sections are data, not code (docs/adr/0003): declare its controls directly in ${call}, then put them in a Section with dialstudio move ${key}.<control> --section <Section> (it writes "structure" in dialstudio/works/default/${key}.json).`);
    }
    if (isPairConfigValue(value)) checkPairDeclaration(key, control, value, config);
  }
}

/**
 * The XY pad (`type: 'pad'`) was removed (#56): a position is a pair of two values read by their own keys. The
 * error writes out the pair that declares the same two axes, so a person or an agent can paste it.
 */
function removedPadMessage(subject: string, control: string, pad: Record<string, unknown>): string {
  const axis = (raw: unknown) => {
    const tuple = Array.isArray(raw) && raw.length >= 3 ? raw : REMOVED_PAD_AXIS;
    return `[${tuple.map((part) => JSON.stringify(part)).join(', ')}]`;
  };
  const [x, y] = [`${control}X`, `${control}Y`];
  return `${subject}.${control}: the XY pad (type: 'pad') was removed. Use a pair: ${control}: { type: 'pair', of: { ${x}: ${axis(pad.x)}, ${y}: ${axis(pad.y)} } }, read as ${subject}.${x} and ${subject}.${y}. Name the two values with dialstudio label ${subject}.${x} 水平 and dialstudio label ${subject}.${y} 垂直.`;
}

/** A pair names exactly two values, each a key of its own that nothing else in the Subject uses, over a numeric range. */
function checkPairDeclaration(subject: string, control: string, value: PairConfig, config: DialConfig): void {
  const where = `${subject}.${control}`;
  const example = `{ type: 'pair', of: { padLeft: 16, padRight: 16 }, range: [0, 64], lock: 'unlocked' }`;
  const position = `{ type: 'pair', of: { x: [0, -100, 100], y: [0, -50, 50] } }`;
  const finite = (part: unknown) => typeof part === 'number' && Number.isFinite(part);
  const isRange = (range: unknown, from: number) => Array.isArray(range) && range.length >= from + 2 && range.length <= from + 3
    && range.every(finite) && range[from + 1] > range[from] && (range[from + 2] === undefined || range[from + 2] > 0);
  const members = isRecord(value.of) ? Object.entries(value.of) : [];
  if (members.length !== 2 || members.some(([, initial]) => !finite(initial) && !isRange(initial, 1))) {
    throw new SubjectDeclarationError(`${where}: a pair names exactly two values in "of", each a default (using "range") or its own [default, min, max, step?], e.g. ${example} or ${position}.`);
  }
  if (members.some(([, initial]) => finite(initial)) && !isRange(value.range, 0)) {
    throw new SubjectDeclarationError(`${where}: a value given as a number uses the pair's "range", [min, max, step?] with min below max, e.g. ${example}.`);
  }
  if (value.lock !== undefined && value.lock !== 'locked' && value.lock !== 'unlocked') {
    throw new SubjectDeclarationError(`${where}: "lock" is 'locked' or 'unlocked' (its starting state), or left out for no lock.`);
  }
  if (value.lock !== undefined) {
    const [first, second] = pairValueRanges(value);
    if (first.min !== second.min || first.max !== second.max || first.step !== second.step) {
      throw new SubjectDeclarationError(`${where}: a pair with a lock keeps its two values equal while locked, so they need one range; give both the same range (or use "range").`);
    }
    if (value.lock === 'locked' && first.initial !== second.initial) {
      throw new SubjectDeclarationError(`${where}: it starts locked, so its two defaults must be equal (${first.key} ${first.initial}, ${second.key} ${second.initial}).`);
    }
  }
  // Each value is read by its own key, so it is a key of the Subject like any control's.
  const others = new Set(Object.keys(config));
  for (const [other, otherValue] of Object.entries(config)) {
    if (other !== control && isPairConfigValue(otherValue) && isRecord(otherValue.of)) for (const member of Object.keys(otherValue.of)) others.add(member);
  }
  for (const [member] of members) {
    if (member.includes('.') || member.startsWith(SECTION_PATH_PREFIX)) {
      throw new SubjectDeclarationError(`${where}: the value key "${member}" can't contain "." or start with "${SECTION_PATH_PREFIX}".`);
    }
    if (others.has(member)) {
      throw new SubjectDeclarationError(`${where}: the value key "${member}" is already a key of ${subject}. Each value of a pair is read by its own key (${subject}.${member}), so it must be unique in the Subject.`);
    }
  }
}

/** Each value that differs between two sets of one panel's values, for the undo history. */
function changesBetween(panelId: string, before: Record<string, DialValue>, after: Record<string, DialValue>): HistoryChange[] {
  const changes: HistoryChange[] = [];
  for (const path of Object.keys(after)) {
    if (!sameDialValue(before[path], after[path])) changes.push({ panelId, path, before: cloneDialValue(before[path]), after: cloneDialValue(after[path]) });
  }
  return changes;
}

function fileChanges(id: string, previous: SubjectFile, file: SubjectFile): HistoryChange[] {
  const changes = changesBetween(id, previous.values, file.values);
  const key = file.seedState?.key;
  if (!key || (!previous.seedState?.pending && !file.seedState?.pending && previous.seedState?.seed === file.seedState?.seed)) return changes;
  if (!changes.length && sameDialValue(previous.seedState, file.seedState)) return changes;
  let seed = changes.find(change => change.path === key);
  if (!seed) {
    seed = { panelId: id, path: key, before: previous.values[key], after: file.values[key] };
    changes.push(seed);
  }
  seed.generation = {
    before: { values: { ...previous.values }, state: previous.seedState },
    after: { values: { ...file.values }, state: file.seedState },
  };
  return changes;
}

function getFirstOptionValue(options: (string | { value: string; label: string })[]): string {
  const first = options[0];
  if (first === undefined) return '';
  return typeof first === 'string' ? first : first.value;
}

class DialStoreClass {
  private panelOpenListeners = new Set<(panelId: string, open: boolean) => void>();
  private panelOpenStates = new Map<string, boolean>();
  private panels: Map<string, PanelConfig> = new Map();
  /** The page's color tokens by the names asked for (`*`: all of them), read once per change. */
  private colorTokens = new Map<string, ColorToken[]>();
  private tokenListeners = new Set<Listener>();
  private tokensWatched = false;
  /** Per Subject, the tuned values of controls that left the code, as its file keeps them under `retired` (issue #74). */
  private retired = new Map<string, Retired>();
  /** Per Subject, the control each value key belonged to when it last registered: what `retired` records for a key that leaves. */
  private owners = new Map<string, Map<string, ValueOwner>>();
  /**
   * Per Subject, the retired entries this page last took back from a file change and wrote back as values (#94). The
   * same retirement again means a page with other code is still open and retiring them: that page keeps the file.
   */
  private answeredRetirements = new Map<string, string>();
  private mirroredTokenNames = '';
  private controlsByPanel = new WeakMap<PanelConfig, Map<string, ControlMeta>>();
  /** Each Subject's controls as the code declares them, flat and in order, before its structure arranges them. */
  private declaredBySubject = new WeakMap<PanelConfig, ControlMeta[]>();
  /** Each Subject's `structure` as its file holds it, kept verbatim so writing the file back never changes it. */
  private structures: Map<string, unknown> = new Map();
  private panelsSnapshot: PanelConfig[] = [];
  private standardPanelsSnapshot: PanelConfig[] = [];
  private timelinePanelsSnapshot: PanelConfig[] = [];
  private listeners: Map<string, Set<Listener>> = new Map();
  private globalListeners: Set<Listener> = new Set();
  private snapshots: Map<string, Record<string, DialValue>> = new Map();
  private actionListeners: Map<string, Set<ActionListener>> = new Map();
  private presets: Map<string, Preset[]> = new Map();
  private activePreset: Map<string, string | null> = new Map();
  private baseValues: Map<string, Record<string, DialValue>> = new Map();
  private baseNames: Map<string, string> = new Map();
  private defaultValues: Map<string, Record<string, DialValue>> = new Map();
  private registrationCounts: Map<string, number> = new Map();
  private retainedPanels: Set<string> = new Set();
  /** A retained Subject still belongs to the selected variant while absent from the sidebar.
   * Keep its declaration for reconciling values and writing the file, never its controller. */
  private detachedSubjects = new Map<string, PanelConfig>();
  /** Until first registration, the file supplies both current values and defaults. */
  private unmountedFiles = new Map<string, SubjectFile>();
  /** Panels declared with an `id` option. Every adapter retains exactly those. The id is the Subject key its file is named by. */
  private explicitIds: Set<string> = new Set();
  /** getInitialValues' answers, per Subject, with what they were computed from. */
  private initialValues = new Map<string, { key: string; values: Record<string, DialValue> }>();
  private configSignatures: Map<string, string> = new Map();
  /** The bridge whose external changes this store follows. */
  private followedBridge: SubjectFileBridge | null = null;
  private stopFollowing: (() => void) | null = null;
  /** State of panels unregistered in the current task, in release order, held out of
   * sight until a re-registration takes it back or the microtask drops it. */
  private releasedPanels: Map<string, ReleasedPanel> = new Map();
  /** Unretained panels registered with `adoptByName`. */
  private adoptsByName: Set<string> = new Set();
  /** Where each panel sits in `getPanels`, so one that re-registers or is adopted keeps its place. */
  private panelOrder: Map<string, number> = new Map();
  private nextPanelOrder = 0;
  private panelMoveListeners = new Set<(from: string, to: string) => void>();
  private gesture = 0;
  /** Controls the user holds right now (pointer down on them), as `panelId\0path` with a count. */
  private heldControls = new Map<string, number>();
  private externalChangeListeners = new Set<(panelId: string, paths: string[]) => void>();
  private history = new ValueHistory(sameDialValue);
  private seedRules = new Map<string, SeedRules | undefined>();
  private awaitingSeedSource = new Map<string, { key: string; previous?: SeedRules; rules?: SeedRules }>();
  private seedStates = new Map<string, SeedState>();
  private variantListeners = new Set<Listener>();
  private variants: VariantEdits = new Map();
  /** A Transition value changed while a control was held: replay when the hold ends (#58). */
  private transitionWhileHeld = false;
  /** A replay waiting for unheld Transition changes to stop coming (key repeat). */
  private transitionReplay: ReturnType<typeof setTimeout> | null = null;

  registerPanel(id: string, name: string, config: DialConfig, shortcuts?: Record<string, ShortcutConfig>, options: DialStorePanelOptions = {}): void {
    const signature = configSignature(name, config);
    // One key, one Subject: rendering it again needs the same declaration; a different one is another Subject
    // under a key already taken.
    const conflict = options.kind === 'timeline' ? null : this.declarationConflict(id, name, config);
    if (conflict) {
      if (isDevDefault) throw new SubjectDeclarationError(conflict);
      warnOnce(conflict);
    }
    const parsed = this.parseConfig(config, shortcuts);
    const { defaultValues } = parsed;
    this.restoreReleasedPanel(id, name, options, parsed.controlsByPath);
    this.detachedSubjects.delete(id);
    this.unmountedFiles.delete(id);
    if (!this.panelOrder.has(id)) this.panelOrder.set(id, this.nextPanelOrder++);
    if (options.adoptByName) this.adoptsByName.add(id);
    else this.adoptsByName.delete(id);
    if (!this.panelOpenStates.has(id) && options.defaultCollapsed !== undefined) {
      this.panelOpenStates.set(id, !options.defaultCollapsed);
    }
    const existingPanel = this.panels.get(id);
    if (existingPanel && existingPanel.kind !== options.kind) {
      console.warn(
        `[dialstudio] Panel id "${id}" cannot be shared by a timeline and a standard panel; ` +
        `the most recent registration controls where it renders.`
      );
    }
    this.configSignatures.set(id, signature);
    this.configurePanelRetention(id, options);
    this.registrationCounts.set(id, (this.registrationCounts.get(id) ?? 0) + 1);

    // What is in memory (a hot update, a remount) is what the file holds; the file is read when there is nothing.
    // Each state is paired with the defaults it was last reconciled against.
    const memory = this.panels.get(id)?.values ?? this.snapshots.get(id);
    const file = memory ? null : this.readSubjectFile(id, name);
    if (!memory) this.structures.set(id, file?.structure);
    this.seedRules.set(id, activeRules(memory ? this.seedRules.get(id) : file?.seedRules, defaultValues));
    const { controls, controlsByPath } = this.arrangeControls(id, parsed.controls, options.kind);
    const previousValues = memory
      ? { state: memory, defaults: this.getEffectiveDefaults(id) }
      : { state: file?.values, defaults: keptDefaults(file) };
    // Tuned values of controls the code no longer declares are retired; those it declares again come back.
    const moved = moveRetired(
      { values: previousValues.state ?? {}, defaults: previousValues.defaults ?? {} },
      memory ? this.owners.get(id) ?? new Map() : valueOwners(file?.declared?.controls),
      (memory ? this.retired.get(id) : file?.retired) ?? {},
      defaultValues,
      controlsByPath,
    );
    this.retired.set(id, moved.retired);
    const state = seedFor(id, controlsByPath, defaultValues, moved.values, this.seedRules.get(id));
    const effective = withSeed(defaultValues, state);
    const values = this.reconciledValues(effective, moved.values, controlsByPath, moved.defaults);

    if (state) this.seedStates.set(id, state);
    else this.seedStates.delete(id);
    if (!memory && state) {
      this.history.complete(id, input => {
        if (!input.state?.pending) return input;
        const resolved = seedFor(id, controlsByPath, defaultValues, input.values, this.seedRules.get(id));
        const baseline = keptDefaults({ values: input.values, defaults: defaultValues, seedState: input.state });
        return { state: resolved, values: this.reconciledValues(withSeed(defaultValues, resolved), input.values, controlsByPath, baseline) };
      });
    }
    const memoryBase = this.baseValues.get(id);
    const baseValues = this.reconcileValues(effective, memoryBase ?? previousValues.state ?? {}, controlsByPath, previousValues.defaults);
    const existingPresets = { state: this.presets.get(id), defaults: previousValues.defaults };

    const panel = this.withLabelErrors({ id, name, controls, values, shortcuts: shortcuts ?? {}, kind: options.kind, ...this.archivedFlag(id) });
    this.panels.set(id, panel);
    this.controlsByPanel.set(panel, controlsByPath);
    this.declaredBySubject.set(panel, parsed.controls);
    this.rememberOwners(id, panel, parsed.controls);
    this.snapshots.set(id, { ...values });
    this.baseValues.set(id, baseValues);
    this.defaultValues.set(id, defaultValues);

    if (existingPresets.state) {
      this.presets.set(id, this.reconcilePresets(existingPresets.state, effective, controlsByPath, existingPresets.defaults));
    }

    this.warnShortcutConflicts(id, shortcuts);
    // Every Subject has a file once its page runs, so the command line can list it before anyone tunes it.
    this.writeSubjectFile(id);
    this.notify(id);
    this.notifyGlobal();
  }

  /** Updates a registered panel. An unregistered id stays unregistered: a late
   * update must not bring back a panel nothing is left to release. */
  updatePanel(id: string, name: string, config: DialConfig, shortcuts?: Record<string, ShortcutConfig>, options: DialStorePanelOptions = {}): void {
    const existing = this.panels.get(id);
    if (!existing) return;

    const parsed = this.parseConfig(config, shortcuts ?? existing.shortcuts);
    const { defaultValues } = parsed;
    // An inline callback can re-register the old rules on the render
    // triggered by Save itself. Stop bridging once the module changes.
    const saved = this.awaitingSeedSource.get(id);
    if (saved) {
      const seed = parsed.controlsByPath.get(saved.key);
      if (seed?.seed && sameDialValue(seed.seed.rules, saved.previous)) {
        seed.seed = { ...seed.seed, rules: saved.rules };
      } else this.awaitingSeedSource.delete(id);
    }
    const { controls, controlsByPath } = this.arrangeControls(id, parsed.controls, options.kind ?? existing.kind);
    this.configSignatures.set(id, configSignature(name, config));
    this.configurePanelRetention(id, options);
    // Tuned values of controls this update removes are retired, and controls it brings back take theirs from there.
    const previousDefaults = this.getEffectiveDefaults(id) ?? {};
    const moved = moveRetired(
      { values: existing.values, defaults: previousDefaults },
      this.owners.get(id) ?? new Map(),
      this.retired.get(id) ?? {},
      defaultValues,
      controlsByPath,
    );
    this.retired.set(id, moved.retired);
    this.seedRules.set(id, activeRules(this.seedRules.get(id), defaultValues));
    const state = seedFor(id, controlsByPath, defaultValues, moved.values, this.seedRules.get(id));
    const effective = withSeed(defaultValues, state);
    if (state) this.seedStates.set(id, state);
    else this.seedStates.delete(id);
    const nextValues = this.reconcileValues(effective, moved.values, controlsByPath, moved.defaults);
    keepLockedPairsEqual(controlsByPath, nextValues);

    const nextPanel = this.withLabelErrors({ id, name, controls, values: nextValues, shortcuts: shortcuts ?? existing.shortcuts, kind: options.kind ?? existing.kind, ...this.archivedFlag(id) });
    // Inline callbacks can change on every render. Keep the new function for
    // future choices without replacing an equivalent external store snapshot.
    const unchanged = state && sameDialValue(existing.values, nextValues) &&
      sameDialValue(previousDefaults, effective) && sameDialValue(this.defaultValues.get(id), defaultValues) &&
      JSON.stringify(existing.controls) === JSON.stringify(controls) && existing.name === name &&
      sameDialValue(existing.shortcuts, nextPanel.shortcuts);
    if (unchanged) {
      const previous = this.seedControl(existing)?.seed?.derive;
      this.controlsByPanel.set(existing, controlsByPath);
      this.declaredBySubject.set(existing, parsed.controls);
      // A replacement callback can change other Seeds without changing this
      // one. Do not wake the live renderer for its own inline callback.
      if (previous !== this.seedControl(existing)?.seed?.derive) callListeners(this.variantListeners);
      return;
    }
    this.panels.set(id, nextPanel);
    this.controlsByPanel.set(nextPanel, controlsByPath);
    this.declaredBySubject.set(nextPanel, parsed.controls);
    this.rememberOwners(id, nextPanel, parsed.controls);
    this.snapshots.set(id, { ...nextValues });

    this.baseValues.set(id, this.reconcileValues(effective, this.baseValues.get(id) ?? {}, controlsByPath, previousDefaults));
    this.defaultValues.set(id, defaultValues);
    this.presets.set(id, this.reconcilePresets(this.presets.get(id) ?? [], effective, controlsByPath, previousDefaults));

    this.warnShortcutConflicts(id, shortcuts);
    this.writeSubjectFile(id);
    this.notify(id);
    this.notifyGlobal();
  }

  unregisterPanel(id: string): void {
    const nextCount = (this.registrationCounts.get(id) ?? 1) - 1;
    if (nextCount > 0) {
      this.registrationCounts.set(id, nextCount);
      return;
    }

    const panel = this.panels.get(id);
    this.registrationCounts.delete(id);
    this.panels.delete(id);
    this.configSignatures.delete(id);
    // Keep listener sets: subscribed components can outlive the registration
    // (HMR unregister/re-register of the same id) and must keep receiving
    // notifications. Cleanup happens via unsubscribe closures.
    if (this.listeners.get(id)?.size === 0) this.listeners.delete(id);
    if (this.actionListeners.get(id)?.size === 0) this.actionListeners.delete(id);

    if (!this.retainedPanels.has(id)) this.releasePanel(id, panel);
    else if (panel && panel.kind !== 'timeline') this.detachedSubjects.set(id, panel);
    this.adoptsByName.delete(id);

    this.notifyGlobal();
  }

  /** The state an unretained panel frees on unmount, in one list so release and restore can't drift apart. */
  private releasablePanelState(): Map<string, unknown>[] {
    return [
      this.panelOpenStates, this.snapshots, this.baseValues, this.baseNames,
      this.defaultValues, this.seedRules, this.awaitingSeedSource, this.seedStates, this.presets, this.activePreset,
      this.panelOrder, this.structures,
    ];
  }

  /**
   * Takes an unretained panel's state out of the store at once, as a real unmount
   * needs, but only frees it after the current task's synchronous work, so a hot
   * update keeps an id-less panel's tuning. React tears effects down and runs them
   * again with the same id (Fast Refresh, StrictMode), which takes the state back by
   * id. Solid, Svelte and Vue unmount every old instance and then mount new ones with
   * new generated ids, so their adapters pass `adoptByName`: such a registration with
   * no state of its own adopts the first panel released with the same option, name and
   * kind whose controls look like the same declaration (one's paths contain the
   * other's, shared paths keep their control type, and at least one is shared), so an
   * edit that adds or removes a control keeps the rest. Several like-named panels pair
   * up in release order. A different component of the same name (a route swap, an
   * `{#if}`/`{:else}`) declares other controls and starts fresh; React, plain JS and
   * Lit never adopt by name, since their ids survive a hot update or the page reloads.
   * Unmount and remount happen in one synchronous run, and a microtask is the
   * shortest window that spans it: a remount in a later task starts fresh, while one
   * in the same run that adopts (a Svelte `{#key}`, a list item replaced by one with
   * the same controls) carries the state over. A React `key` change gets a new id and
   * starts fresh.
   */
  private releasePanel(id: string, panel: PanelConfig | undefined): void {
    const controls = panel && this.adoptsByName.has(id) ? this.controlsByPanel.get(panel) : undefined;
    const held: ReleasedPanel = {
      name: panel?.name,
      kind: panel?.kind,
      controlTypes: controls && new Map([...controls].filter(([, control]) => control.type !== 'folder').map(([path, control]) => [path, control.type])),
      state: new Map(),
    };
    for (const state of this.releasablePanelState()) {
      if (!state.has(id)) continue;
      held.state.set(state, state.get(id));
      state.delete(id);
    }
    this.releasedPanels.delete(id);
    this.releasedPanels.set(id, held);
    queueMicrotask(() => {
      if (this.releasedPanels.get(id) === held) this.releasedPanels.delete(id);
    });
  }

  private restoreReleasedPanel(id: string, name: string, options: DialStorePanelOptions, controls: Map<string, ControlMeta>): void {
    let releasedId = this.releasedPanels.has(id) ? id : undefined;
    // Only a fresh unretained panel adopts another's state; a retained one keeps its own by id.
    if (!releasedId && options.adoptByName && !options.retainOnUnmount && !this.registrationCounts.has(id) && !this.snapshots.has(id)) {
      for (const [otherId, released] of this.releasedPanels) {
        if (released.name !== name || released.kind !== options.kind || !sameDeclaration(released.controlTypes, controls)) continue;
        releasedId = otherId;
        break;
      }
    }
    const held = releasedId && this.releasedPanels.get(releasedId);
    if (!releasedId || !held) return;
    this.releasedPanels.delete(releasedId);
    for (const [state, value] of held.state) state.set(id, value);
    if (releasedId !== id) callListeners(this.panelMoveListeners, releasedId, id);
  }

  /** A panel's state was adopted under a new id (see `releasePanel`), so what is keyed by its id elsewhere can follow. */
  subscribePanelMoves(listener: (from: string, to: string) => void): () => void {
    this.panelMoveListeners.add(listener);
    return () => { this.panelMoveListeners.delete(listener); };
  }

  /**
   * Why declaring `name` and `config` under the Subject key `id` would clash with the Subject already registered
   * under it, or null when it would not: one key, one Subject, declared the same way wherever it is rendered.
   */
  declarationConflict(id: string, name: string, config: DialConfig): string | null {
    const registered = this.panels.get(id);
    if (!registered || registered.kind === 'timeline' || this.configSignatures.get(id) === configSignature(name, config)) return null;
    return `Subject key "${id}" is declared twice with different controls or labels ("${registered.name}" and "${name}"). Keys are unique in a project; a Subject rendered in several places is declared the same way in each.`;
  }

  /** Undefined delegates the initial state to DialRoot.defaultOpen. */
  getPanelOpen(panelId: string): boolean | undefined {
    return this.panelOpenStates.get(panelId);
  }

  isPanelOpen(panelId: string): boolean {
    return this.panelOpenStates.get(panelId) ?? true;
  }

  togglePanelOpen(panelId: string): void {
    this.setPanelOpen(panelId, !this.isPanelOpen(panelId));
  }

  /** Applies a host component's own default; no-op once the panel has state. */
  initPanelOpen(panelId: string, open: boolean): void {
    if (!this.panels.has(panelId) || this.panelOpenStates.has(panelId)) return;
    this.panelOpenStates.set(panelId, open);
    this.notify(panelId);
  }

  /** Observe open requests so a containing toolkit can reveal its requested panel. */
  subscribePanelOpen(listener: (panelId: string, open: boolean) => void): () => void {
    this.panelOpenListeners.add(listener);
    return () => { this.panelOpenListeners.delete(listener); };
  }

  /** `{ archived: true }` when the Subject's structure marks it archived, else nothing. */
  private archivedFlag(id: string): { archived?: true } {
    return isArchived(this.structures.get(id)) ? { archived: true } : {};
  }

  setPanelOpen(panelId: string, open: boolean): void {
    if (!this.panels.has(panelId)) return;
    if (this.panelOpenStates.get(panelId) !== open) {
      this.panelOpenStates.set(panelId, open);
      this.notify(panelId);
    }
    // Repeated open requests still reveal a collapsed containing toolkit.
    callListeners(this.panelOpenListeners, panelId, open);
  }

  /** A new stage document can keep using the same Work's drafts on return from Multiview. */
  connectVariants(edits: VariantEdits): void {
    this.variants = edits;
  }

  /** The active choice may become inactive while this Work has no stage. */
  leaveWork(): VariantEdits {
    this.rememberVariant();
    return this.variants;
  }

  private subject(id: string): PanelConfig | undefined {
    return this.panels.get(id) ?? this.detachedSubjects.get(id);
  }

  private variantSubjects(): PanelConfig[] {
    const mounted = this.getPanels('panel');
    return this.detachedSubjects.size ? [...mounted, ...this.detachedSubjects.values()] : mounted;
  }

  private hasDetachedVariants(): boolean {
    return (this.detachedSubjects.size > 0 || this.unmountedFiles.size > 0) && this.variantSeeds().length > 0;
  }

  private variantSeeds(): SeedTarget[] {
    const result = this.seedsFor(this.variantSubjects());
    for (const [id, file] of this.unmountedFiles) {
      const seed = fileSeed(id, file);
      if (seed) result.push(seed);
    }
    return result;
  }

  /** Includes temporarily unmounted Subjects, just like the tab's edits. */
  getVariantKey(): string {
    return variantKey(this.variantSeeds());
  }

  /** Only mounted Subjects can offer a Seed in the workbench. */
  getSeeds(): SeedTarget[] {
    return this.seedsFor(this.getPanels('panel'));
  }

  private seedControl(panel: PanelConfig): ControlMeta | undefined {
    const seed = this.declaredBySubject.get(panel)?.find(control => control.type === 'seed');
    return seed && this.controlsByPanel.get(panel)?.get(seed.path);
  }

  private seedsFor(subjects: PanelConfig[]): SeedTarget[] {
    const result: SeedTarget[] = [];
    for (const panel of subjects) {
      const seed = this.seedControl(panel);
      if (!seed) continue;
      const { path, label, hint } = seed;
      result.push({ id: panel.id, path, value: panel.values[path] as number, label, ...(hint ? { hint } : {}) });
    }
    return result;
  }

  private canSelectVariant(): boolean {
    for (const [id, file] of this.unmountedFiles) {
      const error = missingVariantDefault(id, file.values, file.defaults, fileSeed(id, file)?.path);
      if (error) {
        warnOnce(error);
        return false;
      }
    }
    return true;
  }

  /** Read-only inputs for an independent rendering of a Seed. Never apply a preview to a live panel. */
  variantValues(panelId: string, seed: number): Map<string, Values> {
    const seeds = this.variantSeeds();
    const target = seeds.find(({ id }) => id === panelId);
    const current = !target || target.value === seed || !isSeed(seed);
    if (target && !current) target.value = seed;
    const edits = this.variants.get(variantKey(seeds));
    const result = new Map<string, Values>();
    for (const panel of this.variantSubjects()) {
      const { id } = panel;
      const controls = this.controlsByPanel.get(panel)!;
      const declared = this.defaultValues.get(id)!;
      const defaults = !current && target?.id === id
        ? withSeed(declared, seedFor(id, controls, declared, { [target.path]: seed }, this.seedRules.get(id)))
        : this.getEffectiveDefaults(id)!;
      const values = current ? cloneDialValue(panel.values) : this.reconciledValues(
        defaults, edits?.get(id) ?? {}, controls,
      );
      result.set(id, values);
    }
    for (const [id, file] of this.unmountedFiles) {
      // Only keys that still belong to the file can take back a remembered edit.
      const remembered = edits?.get(id);
      const values = current ? file.values : Object.fromEntries(Object.keys(file.values).flatMap(path => {
        const value = remembered?.[path] ?? file.seedState?.generated[path] ?? file.defaults?.[path];
        return value === undefined ? [] : [[path, value]];
      }));
      result.set(id, cloneDialValue(values));
    }
    for (const { id, path, value } of seeds) result.get(id)![path] = value;
    return result;
  }

  /** Only a read-only replica accepts a render request. Publish the whole snapshot
   * before notifying any renderer, so sibling Subjects always see the same Seed. */
  renderVariant(values: ReadonlyMap<string, Values>): void {
    if (!subjectFileBridge()?.readOnly) throw new Error('Variants must be rendered on a read-only page.');
    const changed: string[] = [];
    for (const [id, input] of values) {
      const panel = this.subject(id);
      if (!panel || sameDialValue(panel.values, input)) continue;
      panel.values = cloneDialValue(input);
      // An inline derive callback can re-register on the next React render.
      // Compare tuning against this candidate, never the last picture.
      this.snapshotChoice(panel);
      changed.push(id);
    }
    this.notifyTogether(changed);
  }

  private rememberVariant(): void {
    const subjects = [
      ...this.variantSubjects().map(({ id, values }) => ({ id, values, defaults: this.getEffectiveDefaults(id) })),
      ...Array.from(this.unmountedFiles, ([id, file]) => ({ id, values: file.values, defaults: keptDefaults(file) })),
    ];
    rememberEdits(this.variants, this.variantSeeds(), subjects, sameDialValue);
  }

  updateValue(panelId: string, path: string, value: DialValue): void {
    this.updateValues(panelId, { [path]: value });
  }

  updateValues(panelId: string, updates: Record<string, DialValue>): void {
    const panel = this.panels.get(panelId);
    if (!panel) return;

    const controls = this.controlsByPanel.get(panel);
    const before = { ...panel.values };
    const seed = Object.entries(updates).find(([path, value]) =>
      controls?.get(path)?.type === 'seed' && isSeed(value) && value !== before[path]);
    if (seed && !this.canSelectVariant()) return;
    const variant = seed && this.variantValues(panelId, seed[1] as number);
    if (variant) {
      this.rememberVariant();
      panel.values = variant.get(panelId)!;
    }
    let changed = Boolean(variant);
    const touched = new Set<string>();

    for (const [path, value] of Object.entries(updates)) {
      const control = controls?.get(path);
      if (!control || control.type === 'action' || !Object.prototype.hasOwnProperty.call(panel.values, path)) {
        continue;
      }

      const next = coerceControlValue(value, control);
      if (next === undefined) {
        warnOnce(`Ignored a value that doesn't fit ${control.type} control "${path}".`);
        continue;
      }
      if (sameDialValue(panel.values[path], next)) continue;

      panel.values[path] = next;
      touched.add(path);
      changed = true;
    }

    // A locked pair keeps its two values equal: the one just set carries the other.
    if (changed && controls) enforcePairLocks(lockedPairs(controls), panel.values, touched);
    if (!changed) return;
    // Typing in one text field is one step until something else happens (history.ts).
    const [only] = touched;
    const typing = touched.size === 1 && controls?.get(only)?.type === 'text' ? `${panelId}\0${only}` : undefined;
    this.commitSelection(panel, before, variant, typing);
    if ([...touched].some((path) => controls?.get(path)?.type === 'transition')) this.transitionSettled();
  }

  private commitSelection(panel: PanelConfig, before: Values, variant?: Map<string, Values>, typing?: string, preset?: PresetSelection): void {
    const panelId = panel.id;
    const changes = changesBetween(panelId, before, panel.values);
    if (preset) {
      const seed = changes.find(change => change.path === this.seedControl(panel)?.path) ?? changes[0];
      if (seed) seed.preset = preset;
    }
    if (variant) {
      const edits = this.variants.get(this.getVariantKey());
      for (const [id, values] of variant) {
        if (id === panelId) continue;
        const file = this.unmountedFiles.get(id);
        if (file?.seedState?.pending) {
          // Only this tuple's drafts can override a not-yet-mounted callback.
          const explicitKeys = Object.keys(edits?.get(id) ?? {}).filter(key => key in values);
          const seedState = { ...file.seedState, pending: { explicitKeys } };
          const next = { ...file, values, seedState };
          changes.push(...fileChanges(id, file, next));
          this.unmountedFiles.set(id, next);
          continue;
        }
        const subject = this.subject(id) ?? file!;
        changes.push(...changesBetween(id, subject.values, values));
        subject.values = values;
      }
    }
    this.history.record(changes, { from: 'page', typing: variant ? undefined : typing });
    this.commitTogether(new Set(changes.map(({ panelId }) => panelId)));
  }

  /**
   * A Transition value changed on this page (#58): a page with replay only replays once to show it, when the change
   * is done. While a control is in hand (a drag) that waits for the release, so a drag replays once, not per move.
   */
  private transitionSettled(): void {
    if (this.heldControls.size > 0) {
      this.transitionWhileHeld = true;
      return;
    }
    // Not held: a menu choice, an entered curve, or keys on a slider. Keys held down repeat, so wait until the
    // changes stop coming before replaying, else every repeat would start the animation over.
    if (this.transitionReplay !== null) clearTimeout(this.transitionReplay);
    this.transitionReplay = setTimeout(() => {
      this.transitionReplay = null;
      PlaybarStore.replayAfterTransition();
    }, TRANSITION_SETTLE_MS);
  }

  resetValues(panelId: string): void {
    const panel = this.panels.get(panelId);
    const defaults = this.getEffectiveDefaults(panelId);
    if (!panel || !defaults) return;

    this.writeEditsToVersion(panelId);
    this.baseValues.set(panelId, cloneDialValue(defaults));
    this.replaceVersion(panel, defaults, null);
  }

  /** A reset or preset supplies this Subject in full. Only a change of Seed
   * selects sibling values and creates a history step. */
  private replaceVersion(panel: PanelConfig, values: Values, preset: string | null): void {
    const before = panel.values;
    const seed = this.seedControl(panel);
    const next = seed && values[seed.path];
    const selecting = seed && isSeed(next) && next !== before[seed.path];
    if (selecting && !this.canSelectVariant()) return;
    const previous = this.getActivePresetId(panel.id);
    this.activePreset.set(panel.id, preset);
    if (selecting) {
      this.rememberVariant();
      const variant = this.variantValues(panel.id, next);
      panel.values = cloneDialValue(values);
      this.commitSelection(panel, before, variant, undefined, { before: previous, after: preset });
    } else {
      panel.values = cloneDialValue(values);
      if (this.seedStates.has(panel.id)) {
        this.commitSelection(panel, before, undefined, undefined, { before: previous, after: preset });
      } else this.commit(panel.id);
    }
  }

  /** @deprecated The mode follows the value. Write the transition to change it. */
  updateSpringMode(_panelId: string, _path: string, _mode: 'simple' | 'advanced'): void {}

  getSpringMode(panelId: string, path: string): 'simple' | 'advanced' {
    const mode = this.getTransitionMode(panelId, path);
    if (mode === 'easing') return 'simple';
    return mode;
  }

  /** @deprecated The mode follows the value. Write the transition to change it. */
  updateTransitionMode(_panelId: string, _path: string, _mode: TransitionMode): void {}

  getTransitionMode(panelId: string, path: string): TransitionMode {
    const value = this.panels.get(panelId)?.values[path];
    return isValidTransition(value) ? transitionModeOf(value) : 'simple';
  }

  getValue(panelId: string, path: string): DialValue | undefined {
    const panel = this.panels.get(panelId);
    return panel?.values[path];
  }

  getValues(panelId: string): Record<string, DialValue> {
    // Return the snapshot for useSyncExternalStore compatibility
    // Use stable EMPTY_VALUES to avoid infinite loop in React 19
    return this.snapshots.get(panelId) ?? EMPTY_VALUES;
  }

  /**
   * A Subject's values before it registers: its snapshot once registered, else what registering would give it now
   * (its file's values reconciled with the declaration), without registering. The first render, on the server
   * included, then shows the current values instead of the defaults (Ticket #20). The same object until the
   * declaration or the file changes, for `useSyncExternalStore`.
   */
  getInitialValues(id: string, config: DialConfig): Record<string, DialValue> {
    const snapshot = this.snapshots.get(id);
    if (snapshot) return snapshot;
    const bridge = FILE_KEY.test(id) ? subjectFileBridge() : null;
    let file: SubjectFile | null = null;
    try {
      file = parseSubjectFile(bridge?.read(id));
    } catch {}
    const key = configSignature('', config) + '\n' + (file ? JSON.stringify([file.values, file.defaults, file.retired, file.seedState, file.seedRules]) : '');
    const cached = this.initialValues.get(id);
    if (cached?.key === key) return cached.values;
    const { defaultValues, controlsByPath } = this.parseConfig(config);
    // As registering would: a retired value of a control declared again comes back.
    const moved = moveRetired(
      { values: file?.values ?? {}, defaults: keptDefaults(file) },
      valueOwners(file?.declared?.controls),
      file?.retired ?? {},
      defaultValues,
      controlsByPath,
    );
    const state = seedFor(id, controlsByPath, defaultValues, moved.values, activeRules(file?.seedRules, defaultValues));
    const effective = withSeed(defaultValues, state);
    const values = this.reconciledValues(effective, moved.values, controlsByPath, moved.defaults);
    this.initialValues.set(id, { key, values });
    return values;
  }

  getPanels(kind?: 'panel' | 'timeline'): PanelConfig[] {
    // Stable reference between global notifications: getSnapshot-style
    // consumers (React useSyncExternalStore, Solid `from`) compare by
    // identity, and a fresh array on every call makes them loop or re-render.
    if (kind === 'panel') return this.standardPanelsSnapshot;
    if (kind === 'timeline') return this.timelinePanelsSnapshot;
    return this.panelsSnapshot;
  }

  getPanel(id: string): PanelConfig | undefined {
    return this.panels.get(id);
  }

  subscribe(panelId: string, listener: Listener): () => void {
    if (!this.listeners.has(panelId)) {
      this.listeners.set(panelId, new Set());
    }
    this.listeners.get(panelId)!.add(listener);

    return () => {
      const listeners = this.listeners.get(panelId);
      listeners?.delete(listener);
      if (listeners?.size === 0 && !this.panels.has(panelId)) {
        this.listeners.delete(panelId);
      }
    };
  }

  /** A renderer reading several Subjects runs once for a shared selection. */
  subscribeSubjects(ids: readonly string[], listener: Listener): () => void {
    // Each subscription has an independent lifetime, even for the same renderer.
    const render = () => listener();
    const stops = ids.map(id => this.subscribe(id, render));
    return () => stops.forEach(stop => stop());
  }

  subscribeVariantGeneration(listener: Listener): () => void {
    this.variantListeners.add(listener);
    return () => this.variantListeners.delete(listener);
  }

  subscribeGlobal(listener: Listener): () => void {
    this.globalListeners.add(listener);
    return () => this.globalListeners.delete(listener);
  }

  subscribeActions(panelId: string, listener: ActionListener): () => void {
    if (!this.actionListeners.has(panelId)) {
      this.actionListeners.set(panelId, new Set());
    }
    this.actionListeners.get(panelId)!.add(listener);

    return () => {
      const listeners = this.actionListeners.get(panelId);
      listeners?.delete(listener);
      if (listeners?.size === 0 && !this.panels.has(panelId)) {
        this.actionListeners.delete(panelId);
      }
    };
  }

  triggerAction(panelId: string, path: string): void {
    callListeners(this.actionListeners.get(panelId), path);
  }

  saveNewPreset(panelId: string): string {
    const names = [this.getBaseName(panelId), ...this.getPresets(panelId).map(preset => preset.name)];
    const highest = names.reduce((max, name) => {
      // Older saves used "Version N"; both count toward the next number.
      const match = /^(?:V|Version )(\d+)$/.exec(name);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 1);
    return this.savePreset(panelId, `V${highest + 1}`);
  }

  /** Edits made on the selected version go with the new one; the selected version keeps what it held. */
  savePreset(panelId: string, name: string): string {
    const panel = this.panels.get(panelId);
    if (!panel) throw new Error(`Panel ${panelId} not found`);

    const id = `preset-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const preset: Preset = {
      id,
      name: this.uniqueVersionName(panelId, name),
      values: cloneDialValue(panel.values),
    };

    const existing = this.presets.get(panelId) ?? [];
    this.presets.set(panelId, [...existing, preset]);
    this.activePreset.set(panelId, id);
    this.commit(panelId);

    return id;
  }

  loadPreset(panelId: string, presetId: string): void {
    const panel = this.panels.get(panelId);
    if (!panel) return;

    const presets = this.presets.get(panelId) ?? [];
    const preset = presets.find(p => p.id === presetId);
    if (!preset) return;

    this.writeEditsToVersion(panelId);
    this.replaceVersion(panel, preset.values, presetId);
  }

  deletePreset(panelId: string, presetId: string): void {
    const presets = this.presets.get(panelId);
    if (!presets) return;
    this.presets.set(panelId, presets.filter(p => p.id !== presetId));

    // The visible values always belong to the active version, so losing the
    // active version returns to the base.
    if (this.activePreset.get(panelId) === presetId) {
      this.activePreset.set(panelId, null);
      const panel = this.panels.get(panelId);
      const base = this.baseValues.get(panelId);
      if (panel && base) return this.replaceVersion(panel, base, null);
    }

    this.commit(panelId);
  }

  /** Rename a saved version. A null presetId renames the base version. */
  renamePreset(panelId: string, presetId: string | null, name: string): void {
    const trimmed = name.trim();
    if (!trimmed || !this.snapshots.has(panelId)) return;
    if (presetId === null) {
      this.baseNames.set(panelId, this.uniqueVersionName(panelId, trimmed, null));
    } else {
      const presets = this.presets.get(panelId) ?? [];
      if (!presets.some(p => p.id === presetId)) return;
      const unique = this.uniqueVersionName(panelId, trimmed, presetId);
      this.presets.set(panelId, presets.map(p => p.id === presetId ? { ...p, name: unique } : p));
    }
    this.commit(panelId);
  }

  /** Display name of the base version (the values before any saved preset). */
  getBaseName(panelId: string): string {
    return this.baseNames.get(panelId) ?? 'V1';
  }

  getPresets(panelId: string): Preset[] {
    return this.presets.get(panelId) ?? [];
  }

  getActivePresetId(panelId: string): string | null {
    return this.activePreset.get(panelId) ?? null;
  }

  clearActivePreset(panelId: string): void {
    const panel = this.panels.get(panelId);
    const base = this.baseValues.get(panelId);
    this.writeEditsToVersion(panelId);
    if (panel && base) this.replaceVersion(panel, base, null);
    else {
      this.activePreset.set(panelId, null);
      this.commit(panelId);
    }
  }

  /** Whether the visible values differ from what the selected version holds. */
  hasEdits(panelId: string): boolean {
    const panel = this.panels.get(panelId);
    const held = this.selectedVersionValues(panelId);
    return !!panel && !!held && !sameDialValue(panel.values, held);
  }

  /** The values the panel's config declares, as last registered (or as marked by `markApplied`). Read-only. */
  getDefaults(panelId: string): Readonly<Record<string, DialValue>> | undefined {
    return this.defaultValues.get(panelId);
  }

  /** Defaults for the current choice, before tab edits or explicit overrides. */
  getEffectiveDefaults(panelId: string): Readonly<Values> | undefined {
    const defaults = this.defaultValues.get(panelId);
    return defaults && withSeed(defaults, this.seedStates.get(panelId));
  }

  getSeedRules(panelId: string): SeedRules | undefined {
    return this.seedRules.get(panelId);
  }

  private applySeedRules(panel: PanelConfig, saved: SeedRules): void {
    const control = this.seedControl(panel);
    const declared = this.declaredBySubject.get(panel)?.find(c => c.type === 'seed');
    if (!control?.seed || !declared) return;
    const rules = Object.keys(saved).length ? saved : undefined;
    const previous = control.seed.rules;
    if (sameDialValue(previous, rules)) return;
    this.awaitingSeedSource.set(panel.id, { key: control.path, previous, rules });
    declared.seed = control.seed = { ...control.seed, rules };
    if (!rules && !control.seed.derive && sameDialValue(this.seedRules.get(panel.id), saved)) {
      this.seedStates.delete(panel.id);
    }
  }

  /** Whether the panel was declared with an `id` option, which then names its call site in source. */
  hasExplicitId(panelId: string): boolean {
    return this.explicitIds.has(panelId);
  }

  /**
   * Values were written into the panel's source. They become its defaults and the
   * selected version's values, so the panel reads as clean for them and the hot
   * update that follows finds every version already reconciled (its previous
   * default is the new one). Other versions keep what they hold, to switch back
   * to and apply again.
   */
  markApplied(panelId: string, written: Record<string, DialValue>, savedRules?: SeedRules): void {
    const panel = this.panels.get(panelId);
    const defaults = this.defaultValues.get(panelId);
    const controls = panel && this.controlsByPanel.get(panel);
    if (!panel || !defaults || !controls) return;
    if (savedRules) {
      this.applySeedRules(panel, savedRules);
      // A later variants command may already have reached this tab.
      if (sameDialValue(this.seedRules.get(panelId), savedRules)) this.seedRules.delete(panelId);
    }
    const applied: Record<string, DialValue> = {};
    for (const [path, value] of Object.entries(written)) {
      if (path in defaults && controls.has(path)) applied[path] = cloneDialValue(value);
    }
    this.defaultValues.set(panelId, { ...defaults, ...applied });
    // New objects, as everywhere else, so anything comparing versions by reference sees the change.
    const activeId = this.activePreset.get(panelId);
    const presets = this.presets.get(panelId);
    if (activeId && presets?.some((preset) => preset.id === activeId)) {
      this.presets.set(panelId, presets.map((preset) => preset.id === activeId
        ? { ...preset, values: { ...preset.values, ...cloneDialValue(applied) } }
        : preset));
    } else if (!activeId) {
      const base = this.baseValues.get(panelId);
      if (base) this.baseValues.set(panelId, { ...base, ...cloneDialValue(applied) });
    }
    this.commit(panelId);
  }

  /** Make the current edits part of the selected version. Leaving a version does this too. */
  keepEdits(panelId: string): void {
    if (this.writeEditsToVersion(panelId)) this.commit(panelId);
  }

  /** `modifier` is whatever is held; only a shortcut declaring exactly it matches. */
  resolveShortcutTarget(key: string, modifier?: string): {
    panelId: string;
    path: string;
    control: ControlMeta;
  } | null {
    for (const panel of this.panels.values()) {
      for (const [path, shortcut] of Object.entries(panel.shortcuts)) {
        if (!shortcut.key) continue; // skip keyless shortcuts
        if (shortcut.key.toLowerCase() !== key.toLowerCase()) continue;
        const scMod = shortcut.modifier ?? undefined;
        if (scMod !== modifier) continue;

        const control = this.controlsByPanel.get(panel)?.get(path);
        if (control) {
          return { panelId: panel.id, path, control };
        }
      }
    }
    return null;
  }

  resolveScrollOnlyTargets(): Array<{
    panelId: string;
    path: string;
    control: ControlMeta;
    shortcut: ShortcutConfig;
  }> {
    const results: Array<{ panelId: string; path: string; control: ControlMeta; shortcut: ShortcutConfig }> = [];
    for (const panel of this.panels.values()) {
      for (const [path, shortcut] of Object.entries(panel.shortcuts)) {
        if ((shortcut.interaction ?? 'scroll') !== 'scroll-only') continue;
        const control = this.controlsByPanel.get(panel)?.get(path);
        if (control) {
          results.push({ panelId: panel.id, path, control, shortcut });
        }
      }
    }
    return results;
  }

  /** What the selected version holds. Edits stay in `panel.values` until the version is left,
   * so saving them as a new version leaves this one as it was. */
  private selectedVersionValues(panelId: string): Record<string, DialValue> | undefined {
    const activeId = this.activePreset.get(panelId);
    return activeId
      ? this.presets.get(panelId)?.find(preset => preset.id === activeId)?.values
      : this.baseValues.get(panelId);
  }

  private writeEditsToVersion(panelId: string): boolean {
    const panel = this.panels.get(panelId);
    const held = this.selectedVersionValues(panelId);
    if (!panel || !held || sameDialValue(panel.values, held)) return false;
    Object.assign(held, cloneDialValue(panel.values));
    return true;
  }

  /** Publish a change: every mutation of panel, preset, or version state ends here,
   * because subscribers learn about all of them from a new snapshot object. */
  private commit(panelId: string): void {
    this.commitTogether([panelId]);
  }

  /** A subscriber reading a sibling Subject sees the entire choice, even on its first notification. */
  private commitTogether(ids: Iterable<string>): void {
    for (const id of ids) {
      const panel = this.subject(id);
      if (!panel) continue;
      this.snapshotChoice(panel);
    }
    for (const id of ids) this.writeSubjectFile(id);
    this.notifyTogether(ids);
  }

  private snapshotChoice(panel: PanelConfig): void {
    const { id, values } = panel;
    const old = this.seedStates.get(id);
    if (old && values[old.key] !== old.seed) {
      const state = seedFor(id, this.controlsByPanel.get(panel)!, this.defaultValues.get(id)!, values, this.seedRules.get(id));
      if (state) this.seedStates.set(id, state);
    }
    this.snapshots.set(id, { ...values });
  }

  private uniqueVersionName(panelId: string, name: string, renaming?: string | null): string {
    const taken = new Set(this.getPresets(panelId).filter(preset => preset.id !== renaming).map(preset => preset.name));
    if (renaming !== null) taken.add(this.getBaseName(panelId));
    if (!taken.has(name)) return name;
    let suffix = 2;
    while (taken.has(`${name} ${suffix}`)) suffix++;
    return `${name} ${suffix}`;
  }

  private warnShortcutConflicts(id: string, shortcuts?: Record<string, ShortcutConfig>): void {
    for (const [path, shortcut] of Object.entries(shortcuts ?? {})) {
      if (!shortcut.key) continue;
      for (const panel of this.panels.values()) {
        for (const [otherPath, other] of Object.entries(panel.shortcuts)) {
          if (panel.id === id && otherPath === path) continue;
          if (other.key?.toLowerCase() === shortcut.key.toLowerCase() && other.modifier === shortcut.modifier) {
            warnOnce(`Shortcut "${shortcut.key}" is used by both "${otherPath}" and "${path}"; the first registered wins.`);
          }
        }
      }
    }
  }

  private configurePanelRetention(id: string, options: DialStorePanelOptions): void {
    if (options.retainOnUnmount) {
      this.retainedPanels.add(id);
      this.explicitIds.add(id);
    } else {
      this.explicitIds.delete(id);
      if (options.retainOnUnmount === false) this.retainedPanels.delete(id);
    }
  }

  /** What each value key of the panel's declaration belongs to, for `retired` when one leaves the code. */
  private rememberOwners(id: string, panel: PanelConfig, declared: ControlMeta[]): void {
    this.owners.set(id, valueOwners(declaredSubject(panel, declared, (names) => this.getColorTokens(names)).controls));
  }

  /** `previousDefaults` are the defaults `previousValues` were reconciled against; without
   * them (a first registration, or data saved before they were stored) every value that
   * fits is kept. */
  /** A Subject's values as it registers: what was kept, reconciled with its declaration, locked pairs equal. */
  private reconciledValues(defaults: Record<string, DialValue>, kept: Record<string, DialValue>, controls: Map<string, ControlMeta>, keptDefaults?: Record<string, DialValue>): Record<string, DialValue> {
    const values = this.reconcileValues(defaults, kept, controls, keptDefaults);
    keepLockedPairsEqual(controls, values);
    return values;
  }

  private reconcileValues(
    defaultValues: Record<string, DialValue>,
    previousValues: Record<string, DialValue>,
    controlsByPath: Map<string, ControlMeta>,
    previousDefaults?: Record<string, DialValue>
  ): Record<string, DialValue> {
    const nextValues: Record<string, DialValue> = {};

    for (const [path, defaultValue] of Object.entries(defaultValues)) {
      nextValues[path] = cloneDialValue(this.normalizePreservedValue(
        previousValues[path],
        defaultValue,
        controlsByPath.get(path),
        previousDefaults?.[path]
      ));
    }

    return nextValues;
  }

  private reconcilePresets(
    presets: Preset[],
    defaultValues: Record<string, DialValue>,
    controlsByPath: Map<string, ControlMeta>,
    previousDefaults?: Record<string, DialValue>
  ): Preset[] {
    return presets.map((preset) => ({
      ...preset,
      values: this.reconcileValues(defaultValues, preset.values, controlsByPath, previousDefaults),
    }));
  }

  /** The bridge, when this panel is a Subject with a file: declared with an id that can name one. */
  private subjectBridge(id: string): SubjectFileBridge | null {
    if (!this.explicitIds.has(id)) return null;
    const bridge = subjectFileBridge();
    if (!bridge) return null;
    if (!FILE_KEY.test(id)) {
      warnOnce(`Subject key "${id}" (the panel's id) can't name a file in dialstudio/, so its values are kept in memory only. Use up to 64 letters, digits, "-" and "_", starting with a letter.`);
      return null;
    }
    this.followBridge(bridge);
    return bridge;
  }

  private readSubjectFile(id: string, name: string): SubjectFile | null {
    const bridge = this.subjectBridge(id);
    if (!bridge) {
      if (isDevDefault && !this.explicitIds.has(id) && subjectFileBridge()) {
        warnOnce(`"${name}" has no id, which is its Subject key, so its values are not kept in dialstudio/. Give it an id.`);
      }
      return null;
    }
    try {
      return parseSubjectFile(bridge.read(id));
    } catch {
      return null;
    }
  }

  /** Keep the panel's values in its Subject file, with its declaration mirrored for the command line. */
  private writeSubjectFile(id: string): void {
    const unmounted = this.unmountedFiles.get(id);
    if (unmounted) {
      this.followedBridge?.write(id, unmounted, this.heldControls.size ? this.gesture : undefined);
      return;
    }
    const bridge = this.subjectBridge(id);
    const values = this.snapshots.get(id);
    const panel = this.subject(id);
    if (!bridge || !values || !panel) return;
    try {
      const structure = this.structures.get(id);
      const retired = this.retired.get(id) ?? {};
      bridge.write(id, {
        values: cloneDialValue(values),
        defaults: cloneDialValue(this.defaultValues.get(id) ?? {}),
        seedState: cloneDialValue(this.seedStates.get(id)),
        seedRules: cloneDialValue(this.seedRules.get(id)),
        ...(structure === undefined ? {} : { structure: cloneDialValue(structure) }),
        declared: declaredSubject(panel, this.declaredBySubject.get(panel) ?? [], (names) => this.getColorTokens(names)),
        ...(Object.keys(retired).length ? { retired: cloneDialValue(retired) } : {}),
      }, this.heldControls.size ? this.gesture : undefined);
    } catch (error) {
      warnOnce(`Couldn't keep "${id}" in dialstudio/: ${error instanceof Error ? error.message : error}`);
    }
  }

  private followBridge(bridge: SubjectFileBridge): void {
    if (this.followedBridge === bridge) return;
    this.stopFollowing?.();
    this.followedBridge = bridge;
    this.unmountedFiles.clear();
    for (const id of bridge.subjects?.() ?? []) {
      if (this.explicitIds.has(id)) continue;
      const file = bridge.read(id);
      if (file) this.unmountedFiles.set(id, file);
    }
    this.stopFollowing = bridge.subscribeBatch
      ? bridge.subscribeBatch(changes => this.adoptSubjectFiles(changes))
      : bridge.subscribe((subject, file, writtenAt, commandId) =>
          this.adoptSubjectFiles([{ subject, file, writtenAt, commandId }]));
  }

  /** Reconcile before changing any visible values. A Seed can be the last file in the batch. */
  private prepareSubjectFile({ subject: id, file: input, writtenAt, commandId }: SubjectFileChange, includeDetached: boolean) {
    if (!this.explicitIds.has(id)) return;
    const panel = includeDetached ? this.subject(id) : this.panels.get(id);
    const defaults = this.defaultValues.get(id);
    const controls = panel && this.controlsByPanel.get(panel);
    if (!panel || !defaults || !controls) {
      // Outside Variants an absent Subject should read the file against its next declaration.
      this.detachedSubjects.delete(id);
      this.snapshots.delete(id);
      this.baseValues.delete(id);
      this.structures.delete(id);
      this.retired.delete(id);
      this.answeredRetirements.delete(id);
      return;
    }
    const file = parseSubjectFile(input);
    // A value of a control this page does not declare (an agent's `set` on the file as it was before this page retired
    // it) is retired again; a retired value of a control it declares and the file has no value for comes back.
    const moved = moveRetired(
      { values: file?.values ?? {}, defaults: keptDefaults(file) },
      valueOwners(file?.declared?.controls),
      file?.retired ?? {},
      defaults,
      controls,
    );
    const retiredNow = Object.keys(file?.values ?? {}).some((path) => path in moved.retired && !(path in defaults));
    // A retired value of a control this page declares is taken back and written back as a value: the retirement may
    // come from a page that ran the old code and wrote after this page registered (#94). Once per retirement, so two
    // pages with different code open at once do not take turns forever.
    const retirement = retirementTakenBack(moved.restored, file?.retired);
    const writeBack = retirement !== null && this.answeredRetirements.get(id) !== retirement;
    if (retirement === null) this.answeredRetirements.delete(id);
    else this.answeredRetirements.set(id, retirement);
    this.retired.set(id, moved.retired);
    // Untouched values in the file follow this page's own defaults.
    if (file) file.seedRules = activeRules(file.seedRules, defaults);
    const previous = this.seedRules.get(id);
    const seed = this.seedControl(panel);
    const mirrored = seed && file?.declared?.controls[seed.path];
    // CLI Save can arrive before HMR. The former override has become the
    // declaration. Clearing it must not regenerate from the old module.
    if (previous && !file?.seedRules && mirrored?.type === 'seed' && sameDialValue(previous, mirrored.rules ?? {})) {
      this.applySeedRules(panel, previous);
    }
    const rulesChanged = !sameDialValue(previous, file?.seedRules);
    const state = seedFor(id, controls, defaults, moved.values, file?.seedRules);
    const values = this.reconcileValues(withSeed(defaults, state), moved.values, controls, moved.defaults);
    // ...but a value the file has as this page already shows it stays. A save (Ticket #15) writes the file with the
    // new defaults as the values are, and the hot update that brings them to this page may come after it: until then
    // the file's value is at its own default and this page's is not, and following would take it back for a moment.
    for (const path of Object.keys(values)) {
      if (!rulesChanged && file && !file.seedState?.pending && path in file.values && sameDialValue(file.values[path], panel.values[path])) values[path] = panel.values[path];
    }
    keepLockedPairsEqual(controls, values);
    const selection = seed && values[seed.path] !== panel.values[seed.path];
    return { id, file, panel, state, values, selection, rulesChanged, restored: moved.restored, retiredNow, writeBack, revision: commandId ?? writtenAt };
  }

  /** Tuning is relative to each choice's own defaults. Rebase existing
   * undo and redo steps without recording the rule edit as a value change. */
  private changeRules(panel: PanelConfig, override: SeedRules | undefined, state?: SeedState) {
    const { id, values } = panel;
    const controls = this.controlsByPanel.get(panel)!;
    const key = this.seedControl(panel)?.path;
    if (!key) return values;
    const defaults = this.defaultValues.get(id)!;
    const previous = this.seedRules.get(id);
    const targets = new Map<DialValue, { before: Values; after: Values }>();
    const generate = (input: Values, rules?: SeedRules) => withSeed(defaults, seedFor(id, controls, defaults, input, rules));
    targets.set(values[key], {
      before: this.getEffectiveDefaults(id)!,
      after: state && state.seed !== values[key] ? generate(values, override) : withSeed(defaults, state),
    });
    const project = (input: Values) => {
      const seed = input[key];
      let pair = targets.get(seed);
      if (!pair) {
        pair = {
          before: generate(input, previous),
          after: generate(input, override),
        };
        targets.set(seed, pair);
      }
      return { ...this.reconciledValues(pair.after, input, controls, pair.before), [key]: seed };
    };
    const base = this.baseValues.get(id);
    if (base) this.baseValues.set(id, project(base));
    const presets = this.presets.get(id);
    if (presets) this.presets.set(id, presets.map(p => ({ ...p, values: project(p.values) })));
    return this.history.rebase(id, { values }, input => ({ values: project(input.values) }), fileChanges).values;
  }

  /** A remote selection supplies the incoming variant in full. Preserve the outgoing edits
   * before applying any sibling, and never merge a held value across Seeds. */
  private adoptSubjectFiles(changes: SubjectFileChange[]): void {
    const includeDetached = this.hasDetachedVariants();
    const prepared = changes.map(change => this.prepareSubjectFile(change, includeDetached)).filter(change => change !== undefined);
    const unmounted = changes.filter(({ subject }) => !this.explicitIds.has(subject));
    const selection = prepared.some(change => change.selection) || unmounted.some(({ subject, file }) => {
      const previous = this.unmountedFiles.get(subject);
      return previous && file && fileSeed(subject, previous)?.value !== fileSeed(subject, file)?.value;
    });
    if (selection) {
      this.rememberVariant();
      // A drag continuing after this selection starts a separate step in the new variant.
      if (this.heldControls.size) this.beginGesture();
    }

    for (const { subject, file, writtenAt, commandId, retainedSelection } of unmounted) {
      let previous = this.unmountedFiles.get(subject);
      if (previous && file && (includeDetached || selection)) {
        const rulesChanged = !sameDialValue(previous.seedRules, file.seedRules);
        const { declared, defaults } = file;
        if (rulesChanged && declared && defaults) {
          const { controls } = declared;
          previous = this.history.rebase(subject, previous, input => {
            const seedState = generateSeed(controls, input.values, { override: file.seedRules });
            const values = retunedValues(controls, defaults, input.values, input.seedState, seedState, sameDialValue);
            return { values, seedState };
          }, fileChanges);
          if (retainedSelection) {
            // Only metadata came from disk. The retained values still
            // belong to the old rules, even for an unchanged sibling.
            const next = { ...file, values: previous.values, seedState: previous.seedState };
            this.unmountedFiles.set(subject, next);
            this.writeSubjectFile(subject);
            continue;
          }
        }
        const state = file.seedState;
        if (previous.seedState?.pending && state && !state.pending && state.seed === previous.seedState.seed && !selection) {
          // A peer mounted first. Its result also completes our local history.
          this.history.complete(subject, input => {
            if (!input.state?.pending || input.state.seed !== state.seed) return input;
            const values = { ...input.values, ...state.generated };
            for (const key of input.state.pending.explicitKeys) values[key] = input.values[key];
            return { state, values };
          });
        } else {
          this.history.record(fileChanges(subject, previous, file), { from: 'file', revision: commandId ?? writtenAt });
        }
      }
      if (file) this.unmountedFiles.set(subject, file);
      else this.unmountedFiles.delete(subject);
    }

    const notifications = new Map<string, string[]>();
    let rearranged = false;
    for (const { id, panel, values, file, state, revision, rulesChanged, restored, retiredNow, writeBack } of prepared) {
      const before = rulesChanged ? this.changeRules(panel, file?.seedRules, state) : panel.values;
      this.seedRules.set(id, file?.seedRules);
      if (state) this.seedStates.set(id, state);
      else this.seedStates.delete(id);
      let kept = false;
      const changed: string[] = [];
      for (const path of Object.keys(values)) {
        if (sameDialValue(panel.values[path], values[path])) continue;
        if (!selection && this.isHeld(id, path)) {
          values[path] = panel.values[path];
          kept = true;
        } else changed.push(path);
      }
      // A reconnect may carry both rules and a genuine edit. Compare
      // against the rebased values so only the latter enters history.
      if (changed.length || rulesChanged) {
        // A value coming back from retired is not a change of anyone's: no undo step.
        const recorded = { ...values };
        for (const path of restored) recorded[path] = panel.values[path];
        this.history.record(changesBetween(id, before, recorded), { from: 'file', revision });
        // Tuned values can stay put while reset targets and other Covers change.
        panel.values = values;
        this.snapshots.set(id, { ...values });
        notifications.set(id, changed);
      }
      // Structure follows the file independently of value history.
      if (!sameDialValue(this.structures.get(id) ?? null, file?.structure ?? null)) {
        this.structures.set(id, file?.structure === undefined ? undefined : cloneDialValue(file.structure));
        const declared = this.declaredBySubject.get(panel) ?? [];
        const { controls: arranged, controlsByPath } = this.arrangeControls(id, declared, panel.kind);
        const { archived: _archived, ...rest } = panel;
        const next = this.withLabelErrors({ ...rest, controls: arranged, ...this.archivedFlag(id) });
        if (this.panels.has(id)) {
          this.panels.set(id, next);
          notifications.set(id, changed);
          rearranged = true;
        } else this.detachedSubjects.set(id, next);
        this.controlsByPanel.set(next, controlsByPath);
        this.declaredBySubject.set(next, declared);
      }
      // The bridge retains an in-flight selection over an incoming rule
      // edit. Publish its recalculated state before the bridge retries it.
      const regenerated = rulesChanged && !sameDialValue(state, file?.seedState);
      if (kept || retiredNow || writeBack || regenerated || file?.seedState?.pending) this.writeSubjectFile(id);
    }
    if (rearranged) this.notifyGlobal();
    this.notifyTogether(notifications.keys());
    for (const [id, changed] of notifications) {
      if (changed.length) callListeners(this.externalChangeListeners, id, changed);
    }
  }

  /**
   * In development, a panel with `labelErrors` listing its labels over their limits (Ticket #11), each also written
   * to the console once. In production, and for timelines, nothing is checked.
   */
  private withLabelErrors(panel: PanelConfig): PanelConfig {
    const { labelErrors: _previous, ...rest } = panel;
    if (!isDevDefault || panel.kind === 'timeline') return rest;
    const errors = labelErrors(panel.id, panel.name, panel.controls);
    for (const error of errors) errorOnce(error);
    return errors.length ? { ...rest, labelErrors: errors } : rest;
  }

  /**
   * A Subject's controls as the sidebar shows them: those in no Section first, in declaration order, then each
   * Section of its structure as a group (path `§<label>`), with labels and hints from the structure. A control
   * without a label shows its key, and in development, with the dev server keeping files, gets a warning:
   * labels are data (docs/adr/0003). Timelines keep their declaration as it is.
   */
  private arrangeControls(id: string, declared: ControlMeta[], kind: 'timeline' | undefined): { controls: ControlMeta[]; controlsByPath: Map<string, ControlMeta> } {
    const index = (controls: ControlMeta[], into = new Map<string, ControlMeta>()) => {
      for (const control of controls) {
        into.set(control.path, control);
        if (control.children) index(control.children, into);
      }
      return into;
    };
    if (kind === 'timeline' || !this.explicitIds.has(id)) return { controls: declared, controlsByPath: index(declared) };
    const byKey = new Map(declared.map((control) => [control.path, control]));
    const members = declared.flatMap((control) => (control.type === 'pair' ? control.children ?? [] : []));
    const arrangement = arrange([...byKey.keys()], this.structures.get(id), members.map((member) => member.path));
    const where = `dialstudio/works/default/${id}.json`;
    for (const problem of arrangement.problems) warnOnce(`Subject "${id}": ${problem} (${where}).`);
    const named = (control: ControlMeta): ControlMeta => {
      const words = arrangement.words.get(control.path);
      return { ...control, label: words?.label ?? control.label, ...(words?.hint ? { hint: words.hint } : {}) };
    };
    // A pair's values are named in the structure like controls, by their own keys.
    const withWords = (key: string): ControlMeta => {
      const control = named(byKey.get(key)!);
      return control.type === 'pair' ? { ...control, children: control.children?.map(named) } : control;
    };
    const controls: ControlMeta[] = [
      ...arrangement.loose.map(withWords),
      ...arrangement.sections.map((section): ControlMeta => ({
        type: 'folder',
        path: `${SECTION_PATH_PREFIX}${section.label}`,
        label: section.label,
        defaultOpen: !section.collapsed,
        children: section.controls.map(withWords),
      })),
    ];
    // A button labelled for playback in the Subject's file: an error, not a throw, since a hand-edited file must not
    // take the page down (Ticket #24).
    if (isDevDefault) {
      for (const control of declared) {
        const label = arrangement.words.get(control.path)?.label;
        if (control.type === 'action' && label && isPlaybackName(label)) {
          errorOnce(`${id}.${control.path} is labelled ${JSON.stringify(label)} in ${where}: ${PLAYBACK_BUTTON_REFUSAL}.`);
        }
      }
    }
    if (isDevDefault && subjectFileBridge() && FILE_KEY.test(id)) {
      const unlabeled = [...declared, ...members].filter((control) => control.type !== 'folder' && control.type !== 'seed' && !arrangement.words.get(control.path)?.label).map((control) => control.path);
      if (unlabeled.length) {
        warnOnce(`Subject "${id}": ${unlabeled.join(', ')} ${unlabeled.length === 1 ? 'has' : 'have'} no label, so the key is shown. Labels are data (docs/adr/0003): add them with dialstudio label ${id}.<control> <label> ("structure.controls" in ${where}).`);
      }
    }
    return { controls, controlsByPath: index(controls) };
  }

  /**
   * The page's color tokens (src/color-tokens.ts): every color variable on its root, or those of `names`. The same
   * array until they change, for `useSyncExternalStore`. Empty without a document (server rendering).
   */
  getColorTokens(names?: readonly string[]): ColorToken[] {
    if (typeof document === 'undefined') return NO_TOKENS;
    this.watchTokens();
    const key = names ? names.join('\n') : '*';
    let tokens = this.colorTokens.get(key);
    if (!tokens) this.colorTokens.set(key, (tokens = readColorTokens(document, names)));
    return tokens;
  }

  /** Called when the page's color tokens change: a token's value, or which ones there are. */
  subscribeColorTokens(listener: Listener): () => void {
    this.tokenListeners.add(listener);
    this.watchTokens();
    return () => this.tokenListeners.delete(listener);
  }

  private watchTokens(): void {
    if (this.tokensWatched || typeof document === 'undefined') return;
    this.tokensWatched = true;
    watchColorTokens(document, () => {
      let changed = false;
      for (const [key, tokens] of this.colorTokens) {
        const next = readColorTokens(document, key === '*' ? undefined : key.split('\n'));
        if (JSON.stringify(next) === JSON.stringify(tokens)) continue;
        this.colorTokens.set(key, next);
        changed = true;
      }
      if (!changed) return;
      for (const listener of this.tokenListeners) listener();
      // Keep the command line's copy of the token names current: only when the names change, not their values.
      const names = JSON.stringify([...this.colorTokens.values()].map(tokenNames));
      if (names === this.mirroredTokenNames) return;
      this.mirroredTokenNames = names;
      for (const [id, panel] of this.panels) {
        if (hasColorControl(this.declaredBySubject.get(panel) ?? [])) this.writeSubjectFile(id);
      }
    });
  }

  private beginGesture(): void {
    this.gesture++;
    this.history.hold();
  }

  /**
   * The user has a control in hand (pointer down on it) until the returned function runs. While held, a change
   * to the Subject's file from elsewhere leaves that control alone: the user wins.
   */
  holdControl(panelId: string, path: string): () => void {
    const key = `${panelId}\0${path}`;
    if (this.heldControls.size === 0) this.beginGesture();
    this.heldControls.set(key, (this.heldControls.get(key) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.heldControls.get(key) ?? 1) - 1;
      if (left > 0) this.heldControls.set(key, left);
      else this.heldControls.delete(key);
      if (this.heldControls.size === 0) {
        this.history.release();
        if (this.transitionWhileHeld) {
          this.transitionWhileHeld = false;
          PlaybarStore.replayAfterTransition();
        }
      }
    };
  }

  /**
   * Undo the last step of value changes on this page (Ticket #16): the user's drags and clicks and an agent's
   * `dialstudio set` alike, across every Subject. The values put back are kept in the Subject files as any change
   * is. False when there was nothing to undo.
   */
  undo(): boolean {
    return this.stepHistory(() => this.history.undo());
  }

  /** Redo the last undone step. False when there was nothing to redo. */
  redo(): boolean {
    return this.stepHistory(() => this.history.redo());
  }

  /** Take steps until one puts something back; a step whose Subjects have all left the page is passed over. */
  private stepHistory(take: () => HistoryApply[] | null): boolean {
    // Mid-drag the history waits: the drag is still one step in the making.
    if (this.heldControls.size > 0) return false;
    for (;;) {
      const values = take();
      if (!values) return false;
      if (this.applyHistory(values)) return true;
    }
  }

  private applyHistory(values: HistoryApply[]): boolean {
    const touched = new Set<string>();
    const includeDetached = this.hasDetachedVariants();
    if (values.some(({ panelId, path }) => {
      const panel = this.subject(panelId);
      if (panel) return this.controlsByPanel.get(panel)?.get(path)?.type === 'seed';
      return this.unmountedFiles.get(panelId)?.declared?.controls?.[path]?.type === 'seed';
    })) this.rememberVariant();
    let transition = false;
    for (const { panelId, path, value, preset, generation } of values) {
      const panel = includeDetached ? this.subject(panelId) : this.panels.get(panelId);
      const file = this.unmountedFiles.get(panelId);
      if (file && Object.prototype.hasOwnProperty.call(file.values, path)) {
        file.values[path] = cloneDialValue(value);
        if (generation || file.seedState?.key === path) file.seedState = cloneDialValue(generation);
        touched.add(panelId);
        continue;
      }
      // A Subject no longer on the page, or a control no longer declared: nothing to put back there.
      if (!panel || !Object.prototype.hasOwnProperty.call(panel.values, path)) continue;
      if (preset !== undefined) {
        const available = this.presets.get(panelId)?.some(item => item.id === preset);
        this.activePreset.set(panelId, available ? preset : null);
      }
      panel.values[path] = cloneDialValue(value);
      touched.add(panelId);
      if (this.controlsByPanel.get(panel)?.get(path)?.type === 'transition') transition = true;
    }
    for (const panelId of touched) {
      // A pair locked by something the history did not see (a lock newly declared in code) stays equal.
      const panel = this.subject(panelId);
      if (!panel) continue;
      const controls = this.controlsByPanel.get(panel);
      if (controls) keepLockedPairsEqual(controls, panel.values);
    }
    this.commitTogether(touched);
    // Undo and redo of a Transition change replay too (#58): taking a change back is a change to see.
    if (transition) PlaybarStore.replayAfterTransition();
    return touched.size > 0;
  }

  private isHeld(panelId: string, path: string): boolean {
    return this.heldControls.has(`${panelId}\0${path}`);
  }

  /** Controls whose value just came from the Subject's file rather than this page (an agent's `dialstudio set`). */
  subscribeExternalChanges(listener: (panelId: string, paths: string[]) => void): () => void {
    this.externalChangeListeners.add(listener);
    return () => this.externalChangeListeners.delete(listener);
  }

  private notifyTogether(ids: Iterable<string>): void {
    const listeners = new Set<Listener>();
    for (const id of ids) {
      for (const listener of this.listeners.get(id) ?? []) listeners.add(listener);
    }
    callListeners(listeners);
  }

  private notify(panelId: string): void {
    callListeners(this.listeners.get(panelId));
  }

  private notifyGlobal(): void {
    const order = (panel: PanelConfig) => this.panelOrder.get(panel.id) ?? Infinity;
    this.panelsSnapshot = Array.from(this.panels.values()).sort((a, b) => order(a) - order(b));
    this.standardPanelsSnapshot = this.panelsSnapshot.filter((panel) => panel.kind !== 'timeline');
    this.timelinePanelsSnapshot = this.panelsSnapshot.filter((panel) => panel.kind === 'timeline');
    callListeners(this.globalListeners);
  }

  /** Compile controls, defaults, and the lookup index in one walk. */
  private parseConfig(config: DialConfig, shortcuts?: Record<string, ShortcutConfig>) {
    const defaultValues: Record<string, DialValue> = {};
    const controlsByPath = new Map<string, ControlMeta>();
    const visit = (config: DialConfig, prefix: string): ControlMeta[] => {
      const controls: ControlMeta[] = [];

      for (const [key, value] of Object.entries(config)) {
        if (key === '_collapsed') continue;
        if (key.includes('.')) {
          warnOnce(`Key "${key}" contains ".", which also separates nested paths, so it can collide with a nested key.`);
        }
        const path = prefix ? `${prefix}.${key}` : key;
        const label = formatLabel(key);
        const shortcut = shortcuts?.[path];
        let control: ControlMeta | undefined;

        if (isSliderTuple(value) || typeof value === 'number') {
          // Range tuple [default, min, max, step?], or a single number with an inferred range
          const { min, max, step } = sliderRange(value, (problem) => warnOnce(`Slider "${path}" ${problem}.`));
          control = { type: 'slider', path, label, min, max, step, shortcut };
        } else if (Array.isArray(value)) {
          warnOnce(`"${path}" is an array but not a [default, min, max, step?] tuple, so it was skipped.`);
          continue;
        } else if (typeof value === 'boolean') {
          control = { type: 'toggle', path, label, shortcut };
        } else if (isSpringConfigValue(value) || isEasingConfigValue(value)) {
          control = { type: 'transition', path, label };
        } else if (isActionConfigValue(value)) {
          control = { type: 'action', path, label: value.label || label };
        } else if (isSelectConfigValue(value)) {
          control = { type: 'select', path, label, options: value.options };
        } else if (isColorConfigValue(value)) {
          control = { type: 'color', path, label };
          if (Array.isArray(value.tokens)) control.tokens = value.tokens.filter((name): name is string => typeof name === 'string');
        } else if (isImageConfigValue(value)) {
          control = { type: 'image', path, label, options: value.options };
        } else if (isSeedConfigValue(value)) {
          control = { type: 'seed', path, label: 'Seed', seed: value };
        } else if (isTextConfigValue(value)) {
          control = { type: 'text', path, label, placeholder: value.placeholder };
        } else if (isPairConfigValue(value)) {
          const members = pairValueRanges(value, (key, problem) => warnOnce(`Pair "${path}", value "${key}", ${problem}.`)).map(({ key, initial, min, max, step }): ControlMeta => {
            defaultValues[key] = initial;
            return { type: 'slider', path: key, label: formatLabel(key), min, max, step };
          });
          control = { type: 'pair', path, label, pair: { keys: pairKeys(value), ...(value.lock ? { lock: value.lock } : {}) }, children: members };
          for (const member of members) controlsByPath.set(member.path, member);
        } else if (typeof value === 'string') {
          // Auto-detect: hex color vs text
          if (parseColor(value) && value !== 'transparent') {
            control = { type: 'color', path, label };
          } else {
            control = { type: 'text', path, label };
          }
        } else if (typeof value === 'object' && value !== null) {
          // Nested object becomes a folder
          const folderConfig = value as DialConfig;
          const defaultOpen = '_collapsed' in folderConfig ? !(folderConfig._collapsed as boolean) : true;
          control = {
            type: 'folder',
            path,
            label,
            defaultOpen,
            children: visit(folderConfig, path),
          };
        }
        if (!control) continue;
        const fields = CONTROL_FIELDS[control.type];
        if (fields && typeof value === 'object' && value !== null) {
          const ignored = Object.keys(value).filter((field) => field !== 'type' && !fields.includes(field));
          if (ignored.length) {
            warnOnce(`"${path}" has type "${control.type}", so it is a control and ${ignored.join(', ')} ignored. Rename its "type" key if it should be a folder.`);
          }
        }
        controls.push(control);
        controlsByPath.set(path, control);
        // Without a lock a pair's own key holds nothing.
        if (control.type === 'folder' || (control.type === 'pair' && !control.pair?.lock)) continue;
        defaultValues[path] = cloneDialValue(configDefaultValue(value));
      }

      return controls;
    };
    const controls = visit(config, '');
    return { controls, defaultValues, controlsByPath };
  }

  private normalizePreservedValue(
    existingValue: DialValue | undefined,
    defaultValue: DialValue,
    control: ControlMeta | undefined,
    previousDefault?: DialValue
  ): DialValue {
    // An authored default is honored as written, even when it is off the step grid.
    // A value still at the previous default was never tuned, so it follows the new one.
    if (
      existingValue === undefined || !control || sameDialValue(existingValue, defaultValue) ||
      (previousDefault !== undefined && sameDialValue(existingValue, previousDefault))
    ) {
      return defaultValue;
    }
    return coerceControlValue(existingValue, control) ?? defaultValue;
  }
}

/** The retired entries a file change gave back (`restored` of them), as one comparable key; null when none came back. */
function retirementTakenBack(restored: string[], retired: Retired | undefined): string | null {
  return restored.length ? JSON.stringify(restored.map((path) => [path, retired?.[path]])) : null;
}

function keptDefaults(file: SubjectFile | null): Values {
  const defaults = withSeed(file?.defaults ?? {}, file?.seedState);
  // An explicit provisional value can equal a rule result. It must still
  // survive the first execution of the page's callback.
  for (const path of file?.seedState?.pending?.explicitKeys ?? []) delete defaults[path];
  return defaults;
}

function withSeed(defaults: Values, state?: SeedState): Values {
  return state ? { ...defaults, ...state.generated, [state.key]: state.seed } : defaults;
}

// The CLI validates new rules against the complete mirrored declaration.
// If code later removes a target, let its tuning retire and keep the other
// rules, including an empty override when the last target leaves.
function activeRules(rules: SeedRules | undefined, defaults: Values) {
  if (!rules || Object.keys(rules).every(key => Object.prototype.hasOwnProperty.call(defaults, key))) return rules;
  return Object.fromEntries(Object.entries(rules).filter(([key]) => Object.prototype.hasOwnProperty.call(defaults, key)));
}

function seedFor(id: string, controls: Map<string, ControlMeta>, defaults: Values, values: Values, override: SeedRules | undefined) {
  const seed = [...controls.values()].find(c => c.seed)?.seed;
  if (!seed || (override === undefined && seed.rules === undefined && seed.derive === undefined)) return;
  const declared = Object.fromEntries([...controls.values()]
    .filter(c => c.type !== 'action' && c.type !== 'folder')
    .map(c => [c.path, declaredControl(c)]));
  try {
    const key = Object.keys(declared).find(path => declared[path].type === 'seed')!;
    return generateSeed(declared, { ...defaults, ...values }, {
      override, derive: seed.derive,
      warn: message => {
        const revision = signatureValue('derive', seed.derive);
        warnOnce(`${id}.${key}.derive (revision ${revision}): ${message}`);
      },
    });
  } catch (error) {
    if (isDevDefault) throw new SubjectDeclarationError(id + ': ' + String(error));
  }
}

/** retireAndRestore against a Subject's parsed declaration. */
function moveRetired(
  kept: Kept<DialValue>,
  owners: Map<string, ValueOwner>,
  retired: Retired,
  defaults: Record<string, DialValue>,
  controls: Map<string, ControlMeta>,
) {
  return retireAndRestore(kept, owners, retired, defaults, (path) => controls.get(path)?.type, sameDialValue);
}

/**
 * A locked pair read from somewhere (a Subject file edited by hand) with two different values: the second takes the
 * first, as when the lock is turned on, so what is shown locked is always equal.
 */
function keepLockedPairsEqual(controls: Map<string, ControlMeta>, values: Record<string, DialValue>): void {
  const pairs = lockedPairs(controls);
  enforcePairLocks(pairs, values, new Set(pairs.map((pair) => pair.lockKey)));
}

/** The pairs among a panel's controls that declare a lock, for enforcePairLocks. */
function lockedPairs(controls: Map<string, ControlMeta>): LockedPair[] {
  const pairs: LockedPair[] = [];
  for (const control of controls.values()) {
    if (control.type === 'pair' && control.pair?.lock) pairs.push({ lockKey: control.path, valueKeys: control.pair.keys });
  }
  return pairs;
}

/** Whether a released panel's controls and a newcomer's look like one declaration before and after an edit. */
function sameDeclaration(released: Map<string, ControlMeta['type']> | undefined, controls: Map<string, ControlMeta>): boolean {
  if (!released) return false;
  const paths = [...controls].filter(([, control]) => control.type !== 'folder').map(([path]) => path);
  const shared = paths.filter((path) => released.has(path));
  if (!shared.length || shared.some((path) => released.get(path) !== controls.get(path)?.type)) return false;
  return shared.length === paths.length || shared.length === released.size;
}

/** The panel's declaration as the command line reads it: every control that holds a value, by path, in declaration order. */
function declaredSubject(panel: PanelConfig, declared: ControlMeta[], tokens: (names?: string[]) => ColorToken[]): DeclaredSubject {
  const controls: Record<string, DeclaredControl> = {};
  const visit = (list: ControlMeta[]) => {
    for (const control of list) {
      if (control.type === 'folder') visit(control.children ?? []);
      else if (control.type !== 'action') {
        controls[control.path] = declaredControl(control);
        // The tokens it offers, as the page has them now: what `dialstudio set` checks a token against.
        if (control.type === 'color') controls[control.path].tokens = tokenNames(tokens(control.tokens));
      }
    }
  };
  visit(declared);
  return { label: panel.name, controls };
}

function declaredControl(control: ControlMeta): DeclaredControl {
  const declared: DeclaredControl = { type: control.type as DeclaredControl['type'] };
  if (control.seed && (control.seed.rules !== undefined || control.seed.derive !== undefined)) {
    declared.ruleVersion = 1;
    if (control.seed.rules !== undefined) declared.rules = control.seed.rules;
    if (control.seed.derive !== undefined) declared.hasDerive = true;
  }
  if (control.tokens) declared.allowedTokens = [...control.tokens];
  if (control.type === 'slider') Object.assign(declared, { min: control.min, max: control.max, step: control.step });
  if (control.type === 'pair' && control.pair) {
    declared.keys = [...control.pair.keys];
    declared.ranges = (control.children ?? []).map((member): [number, number, number] => [member.min ?? 0, member.max ?? 1, member.step ?? 0.01]);
    if (control.pair.lock) declared.lock = control.pair.lock;
  }
  if (control.options) declared.options = cloneDialValue(control.options);
  return declared;
}

const NO_TOKENS: ColorToken[] = [];

function hasColorControl(controls: ControlMeta[]): boolean {
  return controls.some((control) => control.type === 'color' || hasColorControl(control.children ?? []));
}

/** A Subject file's contents, or null when they are not one. */
function parseSubjectFile(file: unknown): SubjectFile | null {
  if (!isRecord(file) || !isRecord(file.values)) return null;
  return {
    values: file.values as Record<string, DialValue>,
    defaults: isRecord(file.defaults) ? file.defaults as Record<string, DialValue> : undefined,
    seedState: file.seedState as SeedState | undefined,
    seedRules: file.seedRules as SeedRules | undefined,
    structure: file.structure,
    declared: isRecord(file.declared) && isRecord(file.declared.controls) ? file.declared as DeclaredSubject : undefined,
    retired: parseRetired(file.retired),
  };
}

const callbackIds = new WeakMap<Function, number>();
let nextCallback = 0;
export function signatureValue(key: string, value: unknown) {
  if (key !== 'derive' || typeof value !== 'function') return value;
  if (!callbackIds.has(value)) callbackIds.set(value, ++nextCallback);
  return callbackIds.get(value);
}

function configSignature(name: string, config: DialConfig): string {
  try {
    return JSON.stringify([name, config], signatureValue);
  } catch {
    return '';
  }
}

// Singleton instance
export const DialStore = /* @__PURE__ */ pageSingleton('DialStore', () => new DialStoreClass());
