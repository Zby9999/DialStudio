import { useDialKit } from 'mallestudio';

const CARD = {
  radius: [12, 0, 48],
};

export function Hero() {
  const hero = useDialKit('Hero', {
    size: [40, 0, 100],
    gap: [8, 0, 32],
    tint: '#ff0000',
    visible: true,
  }, { id: 'hero' });
  return <h1 style={{ fontSize: hero.size, gap: hero.gap, color: hero.tint }}>{String(hero.visible)}</h1>;
}

export function Card() {
  const card = useDialKit('Card', CARD, { id: 'card' });
  return <div style={{ borderRadius: card.radius }} />;
}
