// Layout of the synthetic files used by the upstream tools and their verifier.
// The declaration matcher only covers generated fixtures.
export function sourceFile(subject) {
  if (subject === 'particles' || subject === 'camera') return 'src/scene.js';
  return `src/${subject[0].toUpperCase()}${subject.slice(1)}.tsx`;
}

export function declaration(subject) {
  return new RegExp(`(const ${subject} = \\w+DialKit\\('[^']+', )(\\{[\\s\\S]*?\\})(, \\{ id: '${subject}' \\}\\))`);
}

export function readConfig(source, subject) {
  return JSON.parse(source.match(declaration(subject))[2]);
}

export function receiverFor(subject) {
  return { particles: 'p', camera: 'c' }[subject] ?? subject;
}

export function configValue(control, value) {
  if (control.type === 'slider') return [value, control.min, control.max, control.step];
  if (control.type === 'color' && value.startsWith('var(')) return { type: 'color', default: value };
  return value;
}
