import { useDialKit } from 'dialstudio';

export function Left() {
  const twin = useDialKit('双', { gap: [4, 0, 10] }, { id: 'twin' });
  return <div style={{ gap: twin.gap }} />;
}

export function Right() {
  const twin = useDialKit('双', { gap: [4, 0, 10] }, { id: 'twin' });
  return <div style={{ gap: twin.gap }} />;
}
