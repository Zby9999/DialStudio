import { useState } from 'react';
import { useDialKit } from 'mallestudio';

// A feature card that flips over (a CSS animation) when clicked.
export function Card() {
  const card = useDialKit('Card', {
    width: [360, 240, 560, 1],
    radius: [16, 0, 40, 1],
    shadowBlur: [24, 0, 64, 1],
    tint: '#ffffff',
    flipDuration: [0.6, 0.2, 2, 0.1],
  }, { id: 'card' });
  const [flipped, setFlipped] = useState(false);
  return (
    <article
      onClick={() => setFlipped((f) => !f)}
      style={{
        width: card.width,
        borderRadius: card.radius,
        boxShadow: `0 8px ${card.shadowBlur}px rgba(0, 0, 0, 0.12)`,
        background: card.tint,
        animation: flipped ? `flip ${card.flipDuration}s ease-in-out forwards` : undefined,
        margin: '0 auto',
      }}
    >
      <h2>Fast by default</h2>
      <p>Everything you need, nothing you don't.</p>
    </article>
  );
}
