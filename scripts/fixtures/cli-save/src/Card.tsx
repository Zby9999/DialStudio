import { useDialKit } from 'mallestudio';

export function Card() {
  const card = useDialKit('Card', {
    size: [40, 0, 100],
    visible: true,
    title: 'Hello',
    accent: '#ff0000',
    ink: { type: 'color', default: '#222222' },
    shape: { type: 'select', options: ['square', 'circle', 'pill'], default: 'square' },
    cover: { type: 'image', options: ['/a.png', '/b.png'] },
    enter: { type: 'spring', visualDuration: 0.4, bounce: 0.2 },
    exit: { type: 'spring', stiffness: 200, damping: 25, mass: 1 },
    // Two values and a lock.
    padding: { type: 'pair', of: { padLeft: 16, padRight: 24 }, range: [0, 64, 1], lock: 'unlocked' },
    position: { type: 'pair', of: { x: [0, -100, 100, 1], y: [0, -50, 50, 1] } },
  }, { id: 'card' });
  return <div style={{ width: card.size, background: card.accent }}>{card.title}</div>;
}

export function Hero() {
  const hero = useDialKit('Hero', {
    size: [24, 0, 48],
  }, { id: 'hero' });
  return <h1 style={{ fontSize: hero.size }}>Hello</h1>;
}
