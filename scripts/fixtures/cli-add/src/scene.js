import { createDialKit, createDialRoot } from 'dialstudio/vanilla';

const backdrop = createDialKit('背景', { blur: [4, 0, 20] }, { id: 'backdrop' });
backdrop.subscribe((values) => console.log(values.blur));
createDialRoot();
