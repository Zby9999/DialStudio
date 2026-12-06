import { useDialKit } from 'dialkit';

/** One panel per state, its id built from the state's. */
export function StatePanel({ id }: { id: string }) {
  const v = useDialKit(`状态 ${id}`, { 透明度: [1, 0, 1, 0.05] }, { id: `state-${id}`, persist: true });
  const saved = localStorage.getItem(`dialkit:state-${id}`);
  const legacy = localStorage.getItem('dialkit:state-c');
  return <div style={{ opacity: v.透明度 }} data-saved={saved ?? legacy ?? ''} />;
}
