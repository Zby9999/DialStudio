import type { ShortcutConfig } from '../store/DialStore';
import { formatToggleShortcut } from '../shortcut-utils';
import { ICON_CHECK } from '../icons';

interface ToggleProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  shortcut?: ShortcutConfig;
  shortcutActive?: boolean;
}

/** A boolean control: the whole row is the checkbox's label, so clicking anywhere on it toggles. */
export function Toggle({ label, checked, onChange, shortcut, shortcutActive }: ToggleProps) {
  return (
    <label className="dialkit-labeled-control dialkit-checkbox-row">
      <span className="dialkit-labeled-control-label">
        {label}
        {shortcut && (
          <span className={`dialkit-shortcut-pill${shortcutActive ? ' dialkit-shortcut-pill-active' : ''}`} aria-hidden="true">
            {formatToggleShortcut(shortcut)}
          </span>
        )}
      </span>
      <span className="dialkit-checkbox">
        <input
          type="checkbox"
          className="dialkit-checkbox-input"
          checked={checked}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
        <svg className="dialkit-checkbox-box" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={ICON_CHECK} />
        </svg>
      </span>
    </label>
  );
}
