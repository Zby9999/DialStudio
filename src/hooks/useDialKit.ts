import { useCallback, useEffect, useMemo, useRef } from 'react';
import { DialStore, SubjectDeclarationError, checkSubjectDeclaration, flattenDialValueUpdates, resolveDialValues } from '../store/DialStore';
import { isDevDefault } from '../env';
import type {
  SubjectConfig,
  DialKitValueUpdates,
  DialValue,
  ResolvedValues,
  ShortcutConfig,
} from '../store/DialStore';
import { useDialStorePanel } from './useDialStorePanel';

export interface UseDialOptions {
  /** The Subject's key: a stable English name, unique in the project, naming its file in dialstudio/. */
  id: string;
  defaultCollapsed?: boolean;
  onAction?: (action: string) => void;
  shortcuts?: Record<string, ShortcutConfig>;
}

export interface DialKitController<T extends SubjectConfig> {
  values: ResolvedValues<T>;
  setValue: (path: string, value: DialValue) => void;
  setValues: (values: DialKitValueUpdates<T>) => void;
  resetValues: () => void;
  setOpen: (open: boolean) => void;
  getOpen: () => boolean | undefined;
  getValues: () => ResolvedValues<T>;
}

/**
 * Declare a Subject and read its values: `useDialKit('Hero', { size: [40, 0, 100] }, { id: 'hero' }).size`.
 * `name` is the Subject's label, `id` its key; the controls are flat, and their Sections, labels and hints are
 * data in `dialstudio/works/default/<id>.json` (docs/adr/0003). In development a missing label or key, or a
 * nested group of controls, throws here.
 */
export function useDialKit<T extends SubjectConfig>(
  name: string,
  config: T,
  options: UseDialOptions
): ResolvedValues<T> {
  return useDialKitController(name, config, options).values;
}

export function useDialKitController<T extends SubjectConfig>(
  name: string,
  config: T,
  options: UseDialOptions
): DialKitController<T> {
  checkSubjectDeclaration('useDialKit', name, config, options?.id);
  // A second, different declaration under a key already taken fails here, during render, so the error points at
  // this call. Once this instance has registered, a change to its own declaration is a hot update, not a clash.
  const registeredRef = useRef(false);
  if (isDevDefault && !registeredRef.current && options?.id !== undefined) {
    const conflict = DialStore.declarationConflict(options.id, name, config);
    if (conflict) throw new SubjectDeclarationError(conflict);
  }
  useEffect(() => { registeredRef.current = true; }, []);
  const { panelId, flatValues, serializedConfig } = useDialStorePanel(name, config, {
    id: options?.id,
    defaultCollapsed: options?.defaultCollapsed,
    shortcuts: options?.shortcuts,
  });

  const configRef = useRef(config);
  configRef.current = config;
  const onActionRef = useRef(options?.onAction);
  onActionRef.current = options?.onAction;

  // Subscribe to action events
  useEffect(() => {
    return DialStore.subscribeActions(panelId, (action) => {
      onActionRef.current?.(action);
    });
  }, [panelId]);

  const values = useMemo(
    () => resolveDialValues(configRef.current, flatValues),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flatValues, serializedConfig]
  );

  const setValue = useCallback(
    (path: string, value: DialValue) => {
      DialStore.updateValue(panelId, path, value);
    },
    [panelId]
  );

  const setValues = useCallback(
    (nextValues: DialKitValueUpdates<T>) => {
      DialStore.updateValues(panelId, flattenDialValueUpdates(configRef.current, nextValues));
    },
    [panelId]
  );

  const resetValues = useCallback(() => {
    DialStore.resetValues(panelId);
  }, [panelId]);

  const getValues = useCallback(
    () => resolveDialValues(configRef.current, DialStore.getValues(panelId)),
    [panelId]
  );

  const setOpen = useCallback((open: boolean) => DialStore.setPanelOpen(panelId, open), [panelId]);
  const getOpen = useCallback(() => DialStore.getPanelOpen(panelId), [panelId]);

  return useMemo(
    () => ({
      values,
      setValue,
      setValues,
      resetValues,
      getValues,
      setOpen,
      getOpen,
    }),
    [getValues, getOpen, setOpen, resetValues, setValue, setValues, values]
  );
}
