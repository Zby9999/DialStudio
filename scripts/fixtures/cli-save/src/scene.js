import { createDialKit, createDialRoot } from 'mallestudio/vanilla';

const scene = createDialKit('Scene', {
  blur: [4, 0, 20],
  tint: '#336699',
  fade: { type: 'easing', duration: 0.3, ease: [0.25, 0.1, 0.25, 1] },
}, { id: 'scene' });
scene.subscribe((values) => console.log(values.blur));
createDialRoot();
