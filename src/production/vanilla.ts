// `mallestudio/vanilla` in a production build (Ticket #20): the package's `production` export condition. The
// Subjects, play bar and timeline values work as in development and read the current values the build put in
// (./values.ts); everything that draws the workbench mounts nothing.
import type { setStageAspect as devSetStageAspect } from '../vanilla/setStageAspect';
import { installBuiltValues } from './values';

installBuiltValues();

export { createDialKit, createDialKitController } from '../vanilla/createDialKit';
export { createPlaybar, createPlaybarReplay } from '../vanilla/createPlaybar';
export { createDialTimeline } from '../vanilla/createDialTimeline';
export { DialStore } from '../store/DialStore';
export { formatClock } from '../timeline-core';
export { TimelineStore } from '../store/TimelineStore';
export { DEFAULT_DETENT_PX } from '../default-marker';

/** An element that is never attached, with the methods every mounted handle has. */
function inert(..._args: unknown[]) {
  const element = typeof document === 'undefined' ? (null as unknown as HTMLElement) : document.createElement('div');
  return { element, update() {}, setVisible() {}, destroy() {} };
}

/** No stage in production: the page fills its window whatever aspect it declares. */
export const setStageAspect: typeof devSetStageAspect = () => ({ destroy() {} });

export const createDialRoot = inert;
export const DialRoot = inert;
export const createDialTimelineRoot = inert;
export const DialTimeline = inert;
export const mountControlRenderer = inert;
export const ControlRenderer = inert;
export const mountSlider = inert;
export const Slider = inert;
export const mountToggle = inert;
export const Toggle = inert;
export const mountTextControl = inert;
export const TextControl = inert;
export const mountFolder = inert;
export const Folder = inert;
export const mountButtonGroup = inert;
export const ButtonGroup = inert;
export const mountSegmentedControl = inert;
export const SegmentedControl = inert;
export const mountSelectControl = inert;
export const SelectControl = inert;
export const mountPresetManager = inert;
export const PresetManager = inert;
export const mountShortcutsMenu = inert;
export const ShortcutsMenu = inert;
export const mountSpringControl = inert;
export const SpringControl = inert;
export const mountTransitionControl = inert;
export const TransitionControl = inert;
export const mountSpringVisualization = inert;
export const SpringVisualization = inert;
export const mountColorControl = inert;
export const ColorControl = inert;
export const mountImageControl = inert;
export const ImageControl = inert;
export const mountEasingVisualization = inert;
export const EasingVisualization = inert;
export const mountShortcutListener = inert;

export const isInWorkbench = (): boolean => false;
