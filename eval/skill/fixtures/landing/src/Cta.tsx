import { useDialKit } from 'mallestudio';

// The call-to-action button under the card.
export function Cta() {
  const cta = useDialKit('CTA', {
    fill: { type: 'color', default: 'var(--brand)' },
    radius: [8, 0, 24, 1],
    label: 'Get started',
  }, { id: 'cta' });
  return <button style={{ border: 0, background: cta.fill, borderRadius: cta.radius }}>{cta.label}</button>;
}
