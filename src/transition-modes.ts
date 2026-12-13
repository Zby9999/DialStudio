import { DialStore, transitionModeOf, type EasingConfig, type SpringConfig, type TransitionConfig } from './store/DialStore';
import { variantKey } from './store/variant-edits';

type Modes = { easing: EasingConfig; simple: SpringConfig; advanced: SpringConfig };

export function transitionChoice() {
  return DialStore.getVariantKey?.() ?? variantKey(DialStore.getSeeds?.() ?? []);
}

/** The mounted editor belongs to one Work. Read the complete choice on each
 * switch, even when a sibling Seed changed without rerendering this Subject. */
export function createTransitionModes() {
  const choices = new Map<string, Modes>();
  return (panelId: string, path: string, value: TransitionConfig, defaults?: TransitionConfig) => {
    const key = JSON.stringify([panelId, path, transitionChoice()]);
    const modes: Modes = choices.get(key) ?? {
      easing: { type: 'easing', duration: 0.3, ease: [1, -0.4, 0.5, 1] },
      simple: { type: 'spring', visualDuration: 0.3, bounce: 0.2 },
      advanced: { type: 'spring', stiffness: 200, damping: 25, mass: 1 },
    };
    function remember(config: TransitionConfig) {
      if (config.type === 'easing') modes.easing = config;
      else if (transitionModeOf(config) === 'advanced') modes.advanced = config;
      else modes.simple = config;
    }
    if (!choices.has(key) && defaults) remember(defaults);
    remember(value);
    choices.delete(key);
    choices.set(key, modes);
    if (choices.size > 64) choices.delete(choices.keys().next().value!);
    return modes;
  };
}
