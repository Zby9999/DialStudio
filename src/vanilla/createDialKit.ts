import { connectStageWriter } from '../workbench/stage';
import { DialStore, checkSubjectDeclaration, flattenDialValueUpdates, resolveDialValues } from '../store/DialStore';
import type { SubjectConfig, DialKitValueUpdates, DialValue, ResolvedValues, ShortcutConfig } from '../store/DialStore';
export interface CreateDialOptions {
  /** The Subject's key: a stable English name, unique in the project, naming its file in dialstudio/. */
  id: string;
  defaultCollapsed?: boolean;
  onAction?: (action: string) => void;
  shortcuts?: Record<string, ShortcutConfig>;
}
/** Options `updateConfig` can change. A key set to undefined clears that option. */
export interface DialKitUpdateOptions {
  name?: string;
  onAction?: (action: string) => void;
  shortcuts?: Record<string, ShortcutConfig>;
}
export interface DialKitController<T extends SubjectConfig> {
  readonly id: string;
  readonly values: ResolvedValues<T>;
  getValues(): ResolvedValues<T>;
  setValue(path: string, value: DialValue): void;
  setValues(values: DialKitValueUpdates<T>): void;
  resetValues(): void;
  setOpen(open: boolean): void;
  getOpen(): boolean | undefined;
  /** Called immediately by default, then whenever the panel changes. */
  subscribe(listener: (values: ResolvedValues<T>) => void, immediate?: boolean): () => void;
  updateConfig(config: T, options?: DialKitUpdateOptions): void;
  /** Release this registration and all of its subscriptions. Safe to call twice. */
  destroy(): void;
}
let nextId = 0;
/**
 * A framework-free Subject with explicit subscriptions and lifecycle:
 * `createDialKit('Hero', { size: [40, 0, 100] }, { id: 'hero' })`. `name` is the Subject's label, `id` its key;
 * the controls are flat, and their Sections, labels and hints are data in `dialstudio/works/default/<id>.json`
 * (docs/adr/0003). In development a missing label or key, or a nested group of controls, throws here.
 */
export function createDialKit<T extends SubjectConfig>(name: string, config: T, options: CreateDialOptions): DialKitController<T> {
  checkSubjectDeclaration('createDialKit', name, config, options?.id);
  // Plain JavaScript may still omit the options; production then gives the Subject a generated key.
  options = options ?? ({} as CreateDialOptions);
  // Not derived from the name: renaming a panel must not discard its tuned values.
  const id = options.id ?? `vanilla-${++nextId}`;
  let currentName = name;
  let currentConfig = config;
  let settings = options;
  let destroyed = false;
  const subscriptions = new Set<() => void>();
  const registration = () => ({ retainOnUnmount: options.id !== undefined, defaultCollapsed: settings.defaultCollapsed });
  const getValues = () => resolveDialValues(currentConfig, DialStore.getValues(id));
  DialStore.registerPanel(id, currentName, currentConfig, settings.shortcuts, registration());
  connectStageWriter();
  const stopActions = DialStore.subscribeActions(id, action => settings.onAction?.(action));
  return {
    id,
    get values() {
      return getValues();
    },
    getValues,
    setValue(path, value) {
      if (!destroyed)
        DialStore.updateValue(id, path, value);
    },
    setValues(values) {
      if (!destroyed)
        DialStore.updateValues(id, flattenDialValueUpdates(currentConfig, values));
    },
    resetValues() {
      if (!destroyed)
        DialStore.resetValues(id);
    },
    setOpen(open) {
      if (!destroyed)
        DialStore.setPanelOpen(id, open);
    },
    getOpen() {
      return DialStore.getPanelOpen(id);
    },
    subscribe(listener, immediate = true) {
      if (destroyed)
        return () => {
        };
      const stop = DialStore.subscribe(id, () => listener(getValues()));
      const unsubscribe = () => {
        stop();
        subscriptions.delete(unsubscribe);
      };
      subscriptions.add(unsubscribe);
      if (immediate)
        listener(getValues());
      return unsubscribe;
    },
    updateConfig(next, nextOptions = {}) {
      if (destroyed)
        return;
      const { name: nextName, ...rest } = nextOptions;
      checkSubjectDeclaration('updateConfig', nextName ?? currentName, next, options.id);
      currentName = nextName ?? currentName;
      currentConfig = next;
      settings = { ...settings, ...rest };
      DialStore.updatePanel(id, currentName, currentConfig, settings.shortcuts, registration());
    },
    destroy() {
      if (destroyed)
        return;
      destroyed = true;
      subscriptions.forEach(stop => stop());
      stopActions();
      DialStore.unregisterPanel(id);
    },
  };
}
export const createDialKitController = createDialKit;
