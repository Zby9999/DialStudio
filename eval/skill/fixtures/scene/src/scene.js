import { createDialKit, createDialRoot } from 'mallestudio/vanilla';

// A burst of particles. `draw(t)` renders the frame at `t` seconds from the start, so any moment can be drawn.
const particles = createDialKit('Particles', {
  count: [200, 20, 800, 10],
  speed: [60, 10, 200, 1],
  size: [2, 1, 8, 0.5],
}, { id: 'particles' });
const camera = createDialKit('Camera', {
  zoom: [1, 0.5, 3, 0.1],
}, { id: 'camera' });
createDialRoot();

const canvas = document.getElementById('scene');
const ctx = canvas.getContext('2d');
const DURATION = 4;

function draw(t) {
  const p = particles.getValues();
  const c = camera.getValues();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(c.zoom, c.zoom);
  const count = p.count;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const r = p.speed * t;
    ctx.fillStyle = '#7dd3fc';
    ctx.beginPath();
    ctx.arc(Math.cos(angle) * r, Math.sin(angle) * r, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// Plays once on load, then holds the last frame.
const start = performance.now();
function loop(now) {
  const t = Math.min((now - start) / 1000, DURATION);
  draw(t);
  if (t < DURATION) requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
