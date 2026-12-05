import Hero from './hero';

// A server component around the client one, as a real app has; the test edits LABEL for a hot update.
const LABEL = 'first';

export default function Page() {
  return (
    <main>
      <p id="label">{LABEL}</p>
      <Hero />
    </main>
  );
}
