import { useDialKit } from 'mallestudio';

// The announcement banner along the top of the page.
export function Banner() {
  const banner = useDialKit('Banner', {
    height: [48, 32, 96, 1],
    width: [100, 50, 100, 1],
    gap: [12, 0, 32, 1],
    opacity: [1, 0, 1, 0.05],
    fill: { type: 'color', default: 'var(--brand)' },
  }, { id: 'banner' });
  return (
    <div
      role="note"
      style={{
        height: banner.height,
        width: `${banner.width}%`,
        display: 'flex',
        gap: banner.gap,
        opacity: banner.opacity,
        background: banner.fill,
      }}
    >
      New: dark mode is here.
    </div>
  );
}
