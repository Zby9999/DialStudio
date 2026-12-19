import { createDialKit, createDialRoot } from 'mallestudio/vanilla';

const backdrop = createDialKit('Backdrop', { blur: [4, 0, 20] }, { id: 'backdrop' });
backdrop.subscribe((values) => console.log(values.blur));
createDialRoot();
