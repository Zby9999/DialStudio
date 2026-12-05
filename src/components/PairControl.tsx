import type { ControlMeta } from '../store/DialStore';
import { DialStore } from '../store/DialStore';
import { Slider } from './Slider';
import { controlAttributes } from '../control-presence';
import { ICON_LOCK_CLOSED, ICON_LOCK_OPEN } from '../icons';
import { lockButtonLabel, pairValueLabel } from '../pair';

interface PairControlProps {
  panelId: string;
  control: ControlMeta;
  values: Record<string, unknown>;
  defaults: Readonly<Record<string, unknown>> | undefined;
}

/**
 * A paired control (src/pair.ts): its two values as short sliders side by side, each with its own name, the slider's
 * default dot and detent, and after them, in a place of its own, the lock button when a lock is declared (#63). The
 * pair's label is not drawn; it stays in the values' and the lock's accessible names. Each value sits in an element
 * carrying its own path, so holding it and the flash when an agent sets it are per value.
 */
export function PairControl({ panelId, control, values, defaults }: PairControlProps) {
  const [first, second] = control.children ?? [];
  const locked = values[control.path] === true;
  const part = (member: ControlMeta | undefined) => member && (
    <div className="dialkit-pair-value" {...controlAttributes(panelId, member.path)} title={member.hint}>
      <Slider
        label={member.label}
        ariaLabel={pairValueLabel(control.label, member.label)}
        value={values[member.path] as number}
        onChange={(v) => DialStore.updateValue(panelId, member.path, v)}
        min={member.min}
        max={member.max}
        step={member.step}
        defaultValue={typeof defaults?.[member.path] === 'number' ? defaults[member.path] as number : undefined}
      />
    </div>
  );
  return (
    <div className="dialkit-pair">
      {part(first)}
      {part(second)}
      {control.pair?.lock && (
        <button
          type="button"
          className="dialkit-pair-lock"
          aria-label={lockButtonLabel(control.label)}
          title={lockButtonLabel(control.label)}
          aria-pressed={locked}
          onClick={() => DialStore.updateValue(panelId, control.path, !locked)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {(locked ? ICON_LOCK_CLOSED : ICON_LOCK_OPEN).map((d) => <path key={d} d={d} />)}
          </svg>
        </button>
      )}
    </div>
  );
}
