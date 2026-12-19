import { useDialKit } from 'mallestudio';

// The title rises in once when the page loads (a CSS keyframe animation, not driven by time).
export function Hero() {
  const hero = useDialKit('Hero', {
    titleSize: [56, 24, 96, 1],
    subtitle: 'A quiet place for loud ideas.',
    riseDistance: [24, 0, 80, 1],
    riseDuration: [0.8, 0.2, 2, 0.1],
  }, { id: 'hero' });
  return (
    <header style={{ textAlign: 'center' }}>
      <h1
        style={{
          fontSize: hero.titleSize,
          animation: `rise ${hero.riseDuration}s ease-out both`,
          ['--rise' as string]: `${hero.riseDistance}px`,
        }}
      >
        Make it yours
      </h1>
      <p>{hero.subtitle}</p>
    </header>
  );
}
