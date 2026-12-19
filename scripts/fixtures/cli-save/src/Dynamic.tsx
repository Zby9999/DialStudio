import { useDialKit } from 'mallestudio';

// Read by other code too, so a save never replaces these names.
export const GAP = 8;
export const FONT = 'Inter';

export function Dynamic({ start }: { start: number }) {
  const dynamic = useDialKit('Dynamic', {
    size: [40, 0, 100],
    gap: [GAP, 0, 40],
    font: { type: 'select', options: ['Inter', 'Serif'], default: FONT },
    width: [start, 0, 100],
    photo: { type: 'image', options: ['/a.png'] },
  }, { id: 'dynamic' });
  return <div style={{ width: dynamic.width, gap: dynamic.gap, fontFamily: dynamic.font }} />;
}

export function Built() {
  const built = useDialKit('Built', makeConfig(), { id: 'built' });
  return <div>{String(built.on)}</div>;
}

function makeConfig() {
  return { amount: [1, 0, 2], on: true };
}
