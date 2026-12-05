// The same with the vanilla adapter: card.radius has a label over its limit in card.json.
import { createDialKit, createDialRoot } from 'dialstudio/vanilla';
import 'dialstudio/vanilla/styles.css';

createDialKit('卡片', { radius: [12, 0, 48, 1] }, { id: 'card' });
createDialRoot({ defaultOpen: true, theme: 'light' });
