import type { ShortcutConfig } from '../store/DialStore';
import { formatToggleShortcut } from '../shortcut-utils';
import { iconClass, iconMarkup } from '../dial-icon';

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
        <svg className={iconClass('dialkit-checkbox-box')} viewBox="0 0 16 16" aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconMarkup('check') }} />
      </span>
    </label>
  );
}
