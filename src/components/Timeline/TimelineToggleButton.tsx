import { useCallback, useSyncExternalStore } from 'react';
import { motion } from 'motion/react';
import { TimelineUiStore } from '../../store/TimelineUiStore';
import { iconClass, iconMarkup } from '../../dial-icon';

export function TimelineToggleButton() {
  const subscribe = useCallback(
    (listener: () => void) => TimelineUiStore.subscribe(listener),
    []
  );
  const getVisible = useCallback(() => TimelineUiStore.getVisible(), []);
  const visible = useSyncExternalStore(subscribe, getVisible, getVisible);
  const label = visible ? 'Hide timeline' : 'Show timeline';

  return (
    <motion.button
      className="dialkit-toolbar-add dialkit-timeline-toolbar-toggle"
      data-active={visible || undefined}
      aria-pressed={visible}
      aria-label={label}
      title={label}
      onClick={() => TimelineUiStore.toggle()}
      whileTap={{ scale: 0.9 }}
      transition={{ type: 'spring', visualDuration: 0.15, bounce: 0.3 }}
    >
      <svg className="dialkit-icon" viewBox="0 0 16 16" aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconMarkup('timeline') }} />
    </motion.button>
  );
}
