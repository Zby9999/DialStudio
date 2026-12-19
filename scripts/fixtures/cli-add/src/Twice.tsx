import { useDialKit } from 'mallestudio';

export function Left() {
  const twin = useDialKit('Twin', { gap: [4, 0, 10] }, { id: 'twin' });
  return <div style={{ gap: twin.gap }} />;
}

export function Right() {
  const twin = useDialKit('Twin', { gap: [4, 0, 10] }, { id: 'twin' });
  return <div style={{ gap: twin.gap }} />;
}
