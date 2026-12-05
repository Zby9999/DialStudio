import { useDialKit } from 'dialstudio';

const CARD = {
  radius: [12, 0, 48],
};

export function Hero() {
  const hero = useDialKit('主视觉', {
    size: [40, 0, 100],
  }, { id: 'hero' });
  return <h1 style={{ fontSize: hero.size }}>Hello</h1>;
}

export function Card() {
  const params = useDialKit('卡片', CARD, { id: 'card' });
  return <div style={{ borderRadius: params.radius }} />;
}

export function Dynamic() {
  const dynamic = useDialKit('动态', makeConfig(), { id: 'dynamic' });
  return <div>{String(dynamic)}</div>;
}

function makeConfig() {
  return { a: [1, 0, 2] };
}
