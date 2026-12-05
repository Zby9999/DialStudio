// The clock page in plain JavaScript: createPlaybar calls onTime with the time to draw.
import { createDialKit, createDialRoot, createPlaybar, createPlaybarReplay } from 'dialstudio/vanilla';
import 'dialstudio/styles.css';

const app = document.getElementById('app');
app.innerHTML = '<output id="time"></output><output id="runs">0</output><div id="ball"></div>';
createDialKit('Hero', { size: [40, 0, 100, 1], motion: { type: 'spring', visualDuration: 0.3, bounce: 0.2 } }, { id: 'hero' });
createDialKit('Card', { gap: [8, 0, 40, 1] }, { id: 'card' });
window.__replays = 0;
window.__drawn = [];
if (new URLSearchParams(location.search).has('replay')) {
  createPlaybarReplay(() => { window.__replays++; document.getElementById('runs').textContent = String(window.__replays); });
} else {
  window.__playbar = createPlaybar({
    duration: 2,
    onTime(time) {
      window.__drawn.push(time);
      document.getElementById('time').textContent = String(time);
      document.getElementById('ball').style.transform = `translateX(${time * 100}px)`;
    },
    onReplay: () => { window.__replays++; },
  });
}
createDialRoot({ defaultOpen: true, theme: 'light' });
