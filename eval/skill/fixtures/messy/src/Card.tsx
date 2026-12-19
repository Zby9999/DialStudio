import { useDialKit } from 'mallestudio';

// A profile card. Its sidebar grew one control at a time and was never tidied.
export function Card() {
  const card = useDialKit('Card', {
    title: 'Ada Lovelace',
    padding: [24, 0, 64, 1],
    showAvatar: true,
    radius: [12, 0, 40, 1],
    shadow: [16, 0, 48, 1],
    fill: '#ffffff',
    ink: { type: 'color', default: 'var(--ink)' },
    hoverLift: [4, 0, 16, 1],
  }, { id: 'card' });
  return (
    <article
      className="card"
      style={{
        margin: 40,
        padding: card.padding,
        borderRadius: card.radius,
        boxShadow: `0 4px ${card.shadow}px rgba(0, 0, 0, 0.1)`,
        background: card.fill,
        color: card.ink,
        ['--lift' as string]: `${card.hoverLift}px`,
      }}
    >
      {card.showAvatar && <img src="/avatar.png" alt="" width={48} height={48} />}
      <h2>{card.title}</h2>
      <p>Analyst of engines.</p>
    </article>
  );
}
