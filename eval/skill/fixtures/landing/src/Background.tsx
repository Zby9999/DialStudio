import { useDialKit } from 'mallestudio';

// A soft glow behind the page, with a grain texture on top.
export function Background() {
  const background = useDialKit('Background', {
    glowSize: [480, 200, 900, 10],
    glow: { type: 'color', default: 'var(--accent)' },
    grainOpacity: [0.08, 0, 0.3, 0.01],
  }, { id: 'background' });
  return (
    <div aria-hidden style={{ position: 'fixed', inset: 0, zIndex: -1 }}>
      <div
        className="glow"
        style={{
          position: 'absolute',
          left: '50%',
          top: '30%',
          width: background.glowSize,
          height: background.glowSize,
          borderRadius: '50%',
          background: `radial-gradient(${background.glow}, transparent 70%)`,
        }}
      />
      <div className="grain" style={{ position: 'absolute', inset: 0, opacity: background.grainOpacity }} />
    </div>
  );
}
