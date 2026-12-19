import { useDialKit } from 'mallestudio';

// One of the pair's values comes from a parameter, so it can't be saved, and the lock and the other value go with it.
export function Paired({ inset }: { inset: number }) {
  const paired = useDialKit('Paired', {
    spacing: { type: 'pair', of: { spaceLeft: inset, spaceRight: 16 }, range: [0, 64, 1], lock: 'unlocked' },
  }, { id: 'paired' });
  return <div style={{ paddingLeft: paired.spaceLeft, paddingRight: paired.spaceRight }} />;
}
