import { useDialKit } from 'mallestudio';

// A glass settings panel whose look has been tuned in detail: its 外观 Section is full.
export function Panel() {
  const panel = useDialKit('Panel', {
    width: [420, 280, 640, 1],
    padding: [24, 8, 48, 1],
    radius: [16, 0, 40, 1],
    borderWidth: [1, 0, 6, 1],
    shadowBlur: [32, 0, 80, 1],
    shadowSpread: [0, -10, 20, 1],
    shadowOpacity: [0.2, 0, 1, 0.05],
    opacity: [0.9, 0.3, 1, 0.05],
    backdropBlur: [16, 0, 40, 1],
    outlineWidth: [0, 0, 4, 1],
    outlineOffset: [2, 0, 8, 1],
    glossOpacity: [0.3, 0, 1, 0.05],
    grainOpacity: [0.05, 0, 0.3, 0.01],
    innerGlow: [0.1, 0, 1, 0.05],
    fill: '#ffffff',
  }, { id: 'panel' });
  return (
    <section
      className="panel"
      style={{
        margin: '40px auto',
        width: panel.width,
        padding: panel.padding,
        borderRadius: panel.radius,
        border: `${panel.borderWidth}px solid rgba(255, 255, 255, 0.4)`,
        boxShadow: `0 8px ${panel.shadowBlur}px ${panel.shadowSpread}px rgba(0, 0, 0, ${panel.shadowOpacity})`,
        opacity: panel.opacity,
        backdropFilter: `blur(${panel.backdropBlur}px)`,
        outline: `${panel.outlineWidth}px solid white`,
        outlineOffset: panel.outlineOffset,
        background: panel.fill,
        ['--gloss' as string]: panel.glossOpacity,
        ['--grain' as string]: panel.grainOpacity,
        ['--inner-glow' as string]: panel.innerGlow,
      }}
    >
      <h2>Settings</h2>
      <p>Everything in one place.</p>
    </section>
  );
}
