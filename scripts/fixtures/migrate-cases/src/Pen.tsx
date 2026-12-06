import { useDialKit } from 'dialkit';

/** The values under another name, then taken apart. */
export function Pen() {
  const pen = useDialKit('笔', { 笔触: { 粗细: [2, 1, 8, 1], 颜色: '#ff0000' }, 虚线: false }, { id: 'pen', persist: true });
  const dials = pen;
  const { 笔触: stroke, 虚线 } = dials;
  return (
    <svg data-pen>
      <path d="M0 0L10 10" strokeWidth={stroke.粗细} stroke={stroke.颜色} strokeDasharray={虚线 ? '4 2' : undefined} />
    </svg>
  );
}
