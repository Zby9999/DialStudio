// The poster page in plain JavaScript: setStageAspect declares the stage's aspect, 16:9. `window.__aspect` is the
// declaration, to take back with destroy(); `window.__setStageAspect` declares again.
import { createDialKit, createDialRoot, setStageAspect } from 'mallestudio/vanilla';
import 'mallestudio/styles.css';

const poster = createDialKit('Poster', { size: [40, 0, 100, 1] }, { id: 'poster' });
poster.subscribe((values) => { document.getElementById('size').textContent = String(values.size); });
window.__aspect = setStageAspect('16:9');
window.__setStageAspect = setStageAspect;
createDialRoot({ defaultOpen: true });
