/** Another page follows the lens: DialKit kept its values in this browser. */
const LENS_KEY = 'dialkit:lens';

export function followLens(apply: (values: unknown) => void) {
  const read = () => {
    const raw = localStorage.getItem(LENS_KEY);
    if (raw) apply(JSON.parse(raw).values);
  };
  read();
  window.addEventListener('storage', (event) => {
    if (event.key === LENS_KEY) read();
  });
}
