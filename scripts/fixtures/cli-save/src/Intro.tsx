import { useDialTimeline } from 'mallestudio';

// A timeline with an id has a file too, but it is not a Subject `mallestudio save` writes: its dock saves it.
export function Intro() {
  const intro = useDialTimeline('Intro', {
    duration: 2,
    title: { at: 0.4, from: { opacity: 0 }, to: { opacity: 1 } },
  }, { id: 'intro' });
  return <h1 style={{ opacity: intro.title.current.opacity }}>Hello</h1>;
}
