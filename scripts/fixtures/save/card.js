// The React page's Subject, declared in its own module so main.js can take a hot update of it the way React Fast
// Refresh does (same component, the hook run again with the new config). `shadow` comes from a name other code may
// read, so a save leaves it and says so.
import { useDialKit } from 'mallestudio';

export const SHADOW = '#000000';

export function useCard() {
  return useDialKit('Card', {
    size: [40, 0, 100, 1],
    accent: '#ff0000',
    visible: true,
    enter: { type: 'spring', visualDuration: 0.4, bounce: 0.2 },
    padding: { type: 'pair', of: { padLeft: 16, padRight: 16 }, range: [0, 64, 1], lock: 'unlocked' },
    shadow: { type: 'color', default: SHADOW },
  }, { id: 'card' });
}
