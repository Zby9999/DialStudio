import { observeDropdownKeyboard } from '../dropdown-keyboard';
import { openDropdownOnKey } from '../control-keyboard';
import { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { eventWithin, getPopupContainer } from '../dom-root';
import { motion, AnimatePresence } from 'motion/react';
import { DialStore, Preset } from '../store/DialStore';
import { iconClass, iconMarkup } from '../dial-icon';

interface PresetManagerProps {
  panelId: string;
  presets: Preset[];
  activePresetId: string | null;
  onAdd?: () => void;
}

export function PresetManager({ panelId, presets, activePresetId, onAdd }: PresetManagerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Body, or the trigger's shadow root so the menu keeps that root's styles.
  const [container, setContainer] = useState<HTMLElement | ShadowRoot | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });

  const activePreset = presets.find((p) => p.id === activePresetId);

  const open = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      setPos({ top: rect.bottom + 4, left: rect.left, width: rect.width });
    }
    setContainer(getPopupContainer(triggerRef.current));
    setIsOpen(true);
  }, []);

  const close = useCallback(() => setIsOpen(false), []);

  const toggle = useCallback(() => {
    if (isOpen) close();
    else open();
  }, [isOpen, open, close]);

  // Close on any mousedown outside trigger + dropdown
  useEffect(() => {
    if (!isOpen) return;

    const handler = (e: MouseEvent) => {
      if (eventWithin(e, triggerRef.current, dropdownRef.current)) return;
      close();
    };

    const stopKeyboard = observeDropdownKeyboard(triggerRef.current!, () => dropdownRef.current, close, 'presets');
    document.addEventListener('mousedown', handler);
    return () => { stopKeyboard(); document.removeEventListener('mousedown', handler); };
  }, [isOpen, close]);

  const handleSelect = (presetId: string | null) => {
    if (presetId) {
      DialStore.loadPreset(panelId, presetId);
    } else {
      DialStore.clearActivePreset(panelId);
    }
    close();
  };

  const handleDelete = (e: React.MouseEvent, presetId: string) => {
    e.stopPropagation();
    DialStore.deletePreset(panelId, presetId);
  };

  return (
    <div className="dialkit-preset-manager">
      <button
        ref={triggerRef}
        className="dialkit-preset-trigger"
        onClick={toggle}
        data-open={String(isOpen)}
        data-has-preset={String(!!activePreset)}
        type="button" aria-haspopup="menu" aria-expanded={isOpen}
        aria-label="Versions" onKeyDown={(e) => openDropdownOnKey(e, open)}
      >
        <span className="dialkit-preset-label">
          {activePreset ? activePreset.name : DialStore.getBaseName(panelId)}
        </span>
        <motion.svg className={iconClass('dialkit-select-chevron')} viewBox="0 0 16 16" aria-hidden="true" animate={{ rotate: isOpen ? 180 : 0, opacity: 0.6 }} transition={{ type: 'spring', visualDuration: 0.2, bounce: 0.15 }} dangerouslySetInnerHTML={{ __html: iconMarkup('chevron') }} />
      </button>

      {createPortal(
        <AnimatePresence>
          {isOpen && (
            <motion.div
              ref={dropdownRef}
              className="dialkit-root dialkit-preset-dropdown"
              style={{ position: 'fixed', top: pos.top, left: pos.left, minWidth: pos.width }}
              initial={{ opacity: 0, y: 4, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.97, pointerEvents: 'none' as any }}
              transition={{ type: 'spring', visualDuration: 0.15, bounce: 0 }}
            >
              <div
                className="dialkit-preset-item"
                data-active={String(!activePresetId)}
                onClick={() => handleSelect(null)}
              >
                <svg className={iconClass('dialkit-preset-check')} viewBox="0 0 16 16" aria-hidden="true" dangerouslySetInnerHTML={{ __html: !activePresetId ? iconMarkup('check') : '' }} />
                <button type="button" className="dialkit-preset-name">{DialStore.getBaseName(panelId)}</button>
              </div>

              {presets.map((preset) => (
                <div
                  key={preset.id}
                  className="dialkit-preset-item"
                  data-active={String(preset.id === activePresetId)}
                  onClick={() => handleSelect(preset.id)}
                >
                  <svg className={iconClass('dialkit-preset-check')} viewBox="0 0 16 16" aria-hidden="true" dangerouslySetInnerHTML={{ __html: preset.id === activePresetId ? iconMarkup('check') : '' }} />
                  <button type="button" className="dialkit-preset-name">{preset.name}</button>
                  <button
                    className="dialkit-preset-delete"
                    onClick={(e) => handleDelete(e, preset.id)}
                    type="button" title={`Delete ${preset.name}`}
                  >
                    <svg className="dialkit-icon" viewBox="0 0 16 16" aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconMarkup('trash') }} />
                  </button>
                </div>
              ))}
              <div className="dialkit-preset-divider" role="separator" />
              <button type="button" className="dialkit-preset-create" onClick={() => { if (onAdd) onAdd(); else DialStore.saveNewPreset(panelId); close(); triggerRef.current?.focus(); }}>
                <svg className={iconClass('dialkit-preset-check')} viewBox="0 0 16 16" aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconMarkup('plus') }} />
                New version
              </button>
            </motion.div>
          )}
        </AnimatePresence>,
        container ?? document.body
      )}
    </div>
  );
}
