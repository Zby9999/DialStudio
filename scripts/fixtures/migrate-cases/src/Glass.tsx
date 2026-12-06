type LensDials = { 外形: { 圆角: number }; 透明: boolean };

export function Glass({ dials }: { dials: LensDials }) {
  return <div data-glass style={{ borderRadius: dials.外形.圆角, opacity: dials.透明 ? 0.5 : 1 }} />;
}
