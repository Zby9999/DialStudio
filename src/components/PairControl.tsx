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
 * A paired control (src/pair.ts): its label, then its two values as short sliders side by side, each with its own
 * name, the slider's default dot and detent. Between them the lock button, when a lock is declared. Each value sits
 * in an element carrying its own path, so holding it and the flash when an agent sets it are per value.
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
      <span className="dialkit-labeled-control-label dialkit-pair-label">{control.label}</span>
      {part(first)}
      {/* Without a lock its place stays empty, so the values line up with those of a pair that has one. */}
      {!control.pair?.lock && <span className="dialkit-pair-lock-space" aria-hidden="true" />}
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
      {part(second)}
    </div>
  );
}
