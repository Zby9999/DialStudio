import { useDialKit } from 'dialkit';
import { Glass } from './Glass';

/** The values go to another component whole. */
export function Lens() {
  const v = useDialKit('镜头', { 外形: { 圆角: [12, 0, 40, 1] }, 透明: true }, { id: 'lens', persist: true });
  return <Glass dials={v} />;
}
