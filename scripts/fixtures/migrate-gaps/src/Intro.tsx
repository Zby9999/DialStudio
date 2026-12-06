import { useDialKit } from 'dialkit';

export function Intro({ restart }: { restart: () => void }) {
  const v = useDialKit('开场', { 速度: [1, 0, 2, 0.1], 重新入场: { type: 'action' } }, { id: 'intro', onAction: () => restart() });
  return <div style={{ animationDuration: `${v.速度}s` }} />;
}
