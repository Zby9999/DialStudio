// The Subject both pages of the default-marker fixture declare: a slider (dot and detent), sliders whose default falls
// under their label (one off it, one on it) or their value, one whose default is the track's start, clear of the text,
// and one of every control without a track (reset button). Its file starts every control but `outline` and `scale` off
// its default.
const swatch = (color) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="${color}"/></svg>`)}`;

export const CONFIG = {
  size: [40, 0, 100, 1],
  tilt: [3, 0, 20, 1],
  scale: [1.15, 1, 2, 0.05],
  end: [95, 0, 100, 1],
  floor: [0, 0, 10, 1],
  accent: '#ff0000',
  shape: { type: 'select', options: ['square', 'circle', 'pill'], default: 'square' },
  visible: true,
  outline: false,
  title: 'Hello',
  enter: { type: 'spring', visualDuration: 0.4, bounce: 0.2 },
  cover: { type: 'image', options: [{ value: swatch('#888'), label: 'Grey' }, { value: swatch('#08f'), label: 'Blue' }] },
};
