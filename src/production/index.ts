// `mallestudio` in a production build (Ticket #20): the package's `production` export condition, which Vite, webpack
// and Next.js pick for a production build. The hooks and stores are the same as in development and read the
// current values the build put in (./values.ts); everything that draws the workbench (the floating panel, the
// timeline dock, the controls, the interface fonts) is left out, so it renders nothing.
import type { DialRoot as DevDialRoot } from '../components/DialRoot';
import type { DialTimeline as DevDialTimeline } from '../components/Timeline/DialTimeline';
import type { useStageAspect as devUseStageAspect } from '../hooks/useStageAspect';
import { installBuiltValues } from './values';

installBuiltValues();

// Everything a page computes with, as in src/index.ts.
export { useDialKit, useDialKitController } from '../hooks/useDialKit';
export { usePlaybar, usePlaybarReplay } from '../hooks/usePlaybar';
export { useDialTimeline } from '../hooks/useDialTimeline';
export { formatClock } from '../timeline-core';
export { TimelineStore } from '../store/TimelineStore';
export { DialStore } from '../store/DialStore';
export { DEFAULT_DETENT_PX } from '../default-marker';

/** Renders nothing in production: the controls belong to the workbench. */
const nothing = (): null => null;

/** No stage in production: the page fills its window whatever aspect it declares. */
export const useStageAspect: typeof devUseStageAspect = () => {};

export const DialRoot = nothing as typeof DevDialRoot;
export const DialTimeline = nothing as typeof DevDialTimeline;
export const ControlRenderer = nothing;
export const Slider = nothing;
export const Toggle = nothing;
export const Folder = nothing;
export const ButtonGroup = nothing;
export const SpringControl = nothing;
export const SpringVisualization = nothing;
export const TransitionControl = nothing;
export const EasingVisualization = nothing;
export const TextControl = nothing;
export const SelectControl = nothing;
export const ColorControl = nothing;
export const ImageControl = nothing;
export const PresetManager = nothing;
export const ShortcutsMenu = nothing;

export const isInWorkbench = (): boolean => false;
