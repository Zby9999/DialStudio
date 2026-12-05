// The same with the vanilla adapter: card.radius has a label over its limit in card.json, and backdrop's Subject
// label is not English (Ticket #64).
import { createDialKit, createDialRoot } from 'dialstudio/vanilla';
import 'dialstudio/vanilla/styles.css';

createDialKit('Card', { radius: [12, 0, 48, 1] }, { id: 'card' });
createDialKit('背景', { blur: [4, 0, 20, 1] }, { id: 'backdrop' });
createDialRoot({ defaultOpen: true, theme: 'light' });
