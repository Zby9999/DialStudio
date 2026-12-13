const ink = DialKit.createDialKit('Ink', {
  pattern: { type: 'seed', default: 7 },
  size: [62, 0, 100, 1],
}, { id: 'ink' });
const mountPaper = () => DialKit.createDialKit('Paper', {
  palette: { type: 'seed' },
  gap: [32, 0, 100, 1],
}, { id: 'paper' });
let paper = location.search.includes('ink-only') ? null : mountPaper();
const versionProps = () => ({
  panelId: ink.id,
  presets: DialKit.DialStore.getPresets(ink.id),
  activePresetId: DialKit.DialStore.getActivePresetId(ink.id),
});
const versions = DialKit.mountPresetManager(document.querySelector('#versions'), versionProps());
function draw() {
  versions.update(versionProps());
  paint(ink.values, paper?.values);
}
function followPrint() {
  draw();
  return DialKit.DialStore.subscribeSubjects(paper ? [ink.id, paper.id] : [ink.id], draw);
}
let stop = followPrint();
const step = direction => ink.setValue('pattern', ink.values.pattern + direction);
document.querySelector('#previous').onclick = () => step(-1);
document.querySelector('#next').onclick = () => step(1);
document.querySelector('#reset').onclick = () => ink.resetValues();
document.querySelector('#palette').onclick = () => paper?.setValue('palette', paper.values.palette + 1);
document.querySelector('#toggle').onclick = () => {
  stop();
  if (paper) {
    paper.destroy();
    paper = null;
  } else paper = mountPaper();
  stop = followPrint();
};
window.addEventListener('keydown', event => {
  if (event.key.toLowerCase() === 'r' && !event.metaKey && !event.ctrlKey) step(event.shiftKey ? -1 : 1);
});
