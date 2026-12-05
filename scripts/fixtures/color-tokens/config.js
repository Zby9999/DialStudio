// The Subject both pages of the color-tokens fixture declare: one color that offers every color variable of the page
// root, and one that names its tokens in the config.
export const CONFIG = {
  tint: { type: 'color', default: '#ff0000' },
  accent: { type: 'color', default: '#00aa00', tokens: ['--ink'] },
};
