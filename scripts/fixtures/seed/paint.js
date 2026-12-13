const ctx = document.querySelector('canvas').getContext('2d');
const output = document.querySelector('output');
function paint({ pattern, size }, paper) {
  const { palette, gap } = paper ?? {};
  const caption = [pattern, size, palette, gap].join('/');
  output.value = caption;
  // Count every invocation, even if it draws the same composition twice.
  const preview = window.frameElement?.hasAttribute('data-dialstudio-preview');
  console.info((preview ? 'Cover ' : 'Print ') + caption);
  ctx.fillStyle = paper ? 'rgb(' + (pattern & 255) + ',' + gap + ',' + (80 + palette) + ')' : '#eee';
  ctx.fillRect(0, 0, 480, 320);
  ctx.fillStyle = 'rgb(240,' + size + ',85)';
  for (let i = 0; i < 22; i++) {
    const angle = i * (pattern + 1) * .19;
    const radius = i * (gap ?? 30) / 5;
    ctx.beginPath();
    ctx.arc(240 + radius * Math.cos(angle), 160 + radius * Math.sin(angle), size / (3 + i / 2), 0, 2 * Math.PI);
    ctx.fill();
  }
}
