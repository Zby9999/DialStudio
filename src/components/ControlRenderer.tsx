import { useContext, useSyncExternalStore } from 'react';
import { DialStore, ControlMeta, DialValue, TransitionConfig } from '../store/DialStore';
import { ShortcutContext } from './ShortcutListener';
import { Folder } from './Folder';
import { Slider } from './Slider';
import { Toggle } from './Toggle';
import { TransitionControl } from './TransitionControl';
import { TextControl } from './TextControl';
import { SelectControl } from './SelectControl';
import { ColorControl } from './ColorControl';
import { ImageControl } from './ImageControl';
import { DialPad } from './DialPad';
import { PairControl } from './PairControl';
import type { DialPadValue } from '../dial-pad';
import { controlAttributes } from '../control-presence';
import { RESETTABLE_ROW_CLASS, RESET_BUTTON_CLASS, resetButtonLabel, resetTarget } from '../default-marker';
import { ICON_RESET } from '../icons';

interface ControlRendererProps {
  panelId: string;
  controls: ControlMeta[];
  values: Record<string, DialValue>;
  /** Optional timeline-owned duration rendered inside the transition editor. */
  transitionDuration?: {
    value: number;
    onChange: (value: number) => void;
    min?: number;
    max?: number;
    step?: number;
  };
}

// Renders a ControlMeta tree with the standard DialKit controls.
// Shared by the panel and the timeline clip popover.
export function ControlRenderer({ panelId, controls, values, transitionDuration }: ControlRendererProps) {
  const shortcutCtx = useContext(ShortcutContext);
  // Read on every render: a change of defaults (a save) commits the panel, which re-renders this.
  const defaults = DialStore.getDefaults(panelId);

  // Every control but a folder sits in a `display: contents` row carrying its panel and path, for the
  // highlight and the hold in control-presence.ts, and its hint, which the browser shows on hover. A control
  // without a track that is off its default also gets a reset button in that row (default-marker.ts).
  const renderControl = (control: ControlMeta) => {
    const inner = renderInner(control);
    if (control.type === 'folder' || !inner) return inner;
    const target = resetTarget(control, values[control.path], defaults);
    return (
      <div
        key={control.path}
        className={target === undefined ? 'dialkit-control' : `dialkit-control ${RESETTABLE_ROW_CLASS}`}
        title={control.hint}
        {...controlAttributes(panelId, control.path)}
      >
        {inner}
        {target !== undefined && (
          <button
            type="button"
            className={RESET_BUTTON_CLASS}
            aria-label={resetButtonLabel(control.label)}
            title={resetButtonLabel(control.label)}
            onClick={() => DialStore.updateValue(panelId, control.path, target)}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={ICON_RESET} /></svg>
          </button>
        )}
      </div>
    );
  };

  const renderInner = (control: ControlMeta) => {
    const value = values[control.path];

    switch (control.type) {
      case 'slider':
        return (
          <Slider
            key={control.path}
            label={control.label}
            value={value as number}
            onChange={(v) => DialStore.updateValue(panelId, control.path, v)}
            min={control.min}
            max={control.max}
            step={control.step}
            shortcut={control.shortcut}
            shortcutActive={shortcutCtx.activePanelId === panelId && shortcutCtx.activePath === control.path}
            defaultValue={typeof defaults?.[control.path] === 'number' ? defaults[control.path] as number : undefined}
          />
        );

      case 'toggle':
        return (
          <Toggle
            key={control.path}
            label={control.label}
            checked={value as boolean}
            onChange={(v) => DialStore.updateValue(panelId, control.path, v)}
            shortcut={control.shortcut}
            shortcutActive={shortcutCtx.activePanelId === panelId && shortcutCtx.activePath === control.path}
          />
        );

      case 'transition':
        return (
          <TransitionControl
            key={control.path}
            panelId={panelId}
            path={control.path}
            label={control.label}
            value={value as TransitionConfig}
            onChange={(v) => DialStore.updateValue(panelId, control.path, v)}
            durationControl={transitionDuration}
          />
        );

      case 'folder':
        return (
          <Folder key={control.path} title={control.label} defaultOpen={control.defaultOpen ?? true}>
            {control.children?.map(renderControl)}
          </Folder>
        );

      case 'text':
        return (
          <TextControl
            key={control.path}
            label={control.label}
            value={value as string}
            onChange={(v) => DialStore.updateValue(panelId, control.path, v)}
            placeholder={control.placeholder}
          />
        );

      case 'select':
        return (
          <SelectControl
            key={control.path}
            label={control.label}
            value={value as string}
            options={control.options ?? []}
            onChange={(v) => DialStore.updateValue(panelId, control.path, v)}
          />
        );

      case 'color':
        return (
          <PageColorControl
            key={control.path}
            label={control.label}
            value={value as string}
            names={control.tokens}
            onChange={(v) => DialStore.updateValue(panelId, control.path, v)}
          />
        );

      case 'image':
        return (
          <ImageControl
            key={control.path}
            options={control.options}
            label={control.label}
            value={value as string}
            onChange={(v) => DialStore.updateValue(panelId, control.path, v)}
          />
        );

      case 'pad':
        return (
          <DialPad
            key={control.path}
            label={control.label}
            value={value as DialPadValue}
            x={control.pad?.x}
            y={control.pad?.y}
            labels={control.pad?.labels}
            onChange={(v) => DialStore.updateValue(panelId, control.path, v)}
          />
        );

      case 'pair':
        return <PairControl key={control.path} panelId={panelId} control={control} values={values} defaults={defaults} />;

      case 'action':
        return (
          <button
            key={control.path}
            className="dialkit-button"
            onClick={() => DialStore.triggerAction(panelId, control.path)}
          >
            {control.label}
          </button>
        );

      default:
        return null;
    }
  };

  return <>{controls.map(renderControl)}</>;
}

const subscribeColorTokens = (listener: () => void) => DialStore.subscribeColorTokens(listener);

/** A color control offering the page's color tokens, kept current as they change (Ticket #23). */
function PageColorControl({ names, ...props }: { label: string; value: string; names?: string[]; onChange: (value: string) => void }) {
  const read = () => DialStore.getColorTokens(names);
  const tokens = useSyncExternalStore(subscribeColorTokens, read, read);
  return <ColorControl {...props} tokens={tokens} />;
}
