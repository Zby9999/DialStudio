// The theme supplies the same type, button, input row and chevron as the sidebar.
export const variantsStyles = `
.dialstudio-variants {
  flex: none;
  min-width: 0;
  container-type: inline-size;
  background: var(--dial-glass-bg);
  border-top: 1px solid var(--dial-border);
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}
.dialstudio-variants header {
  display: grid;
  grid-template-columns: minmax(62px,1fr) minmax(0,var(--seed-width,148px)) auto var(--dial-section-height);
  align-items: center;
  min-height: var(--dial-section-height);
  padding-left: 8px;
}
.dialstudio-variants header[data-wide] { --seed-width: 206px; }
.dialstudio-variants h2 { margin: 0; transform: translateY(.7px); cursor: default; }
.dialstudio-variants label { min-width: 0; padding-right: 4px; gap: 6px; cursor: text; }
.dialstudio-variants label:focus-within { box-shadow: 0 0 0 1px var(--dial-focus-ring); }
.dialstudio-variants input, .dialstudio-variant {
  font-family: var(--dial-font-value);
  font-weight: var(--dial-font-weight-value);
  font-variant-numeric: var(--dial-font-numeric);
}
.dialstudio-variants input {
  flex: 1;
  width: 0;
  min-width: 0;
  appearance: textfield;
  font-size: var(--dial-font-size-label);
  line-height: 20px;
  text-align: right;
  color: var(--dial-text-focus);
  background: transparent;
  padding: 2px 4px;
  border: none;
  outline: none;
}
.dialstudio-variants input::-webkit-inner-spin-button,
.dialstudio-variants input::-webkit-outer-spin-button { appearance: none; margin: 0; }
.dialstudio-variants .dialkit-button {
  margin: 0 calc(6px - (var(--dial-section-height) - var(--dial-row-height)) / 2) 0 6px;
  line-height: 16px;
}
.dialstudio-variants header button:focus-visible { outline: 1px solid var(--dial-focus-ring); outline-offset: 1px; }
.dialstudio-variants header button:is(:hover,:focus-visible,:active) {
  opacity: 1;
  background: var(--dial-surface-hover);
  color: var(--dial-text-primary);
}
.dialstudio-variants-fold {
  place-self: center;
  display: grid;
  place-items: center;
  width: var(--dial-row-height);
  height: var(--dial-row-height);
  padding: 0;
  border: 0;
  border-radius: var(--dial-radius);
  background: transparent;
  color: var(--dial-text-primary);
  opacity: .6;
  transition: opacity .15s, background-color .15s;
  cursor: pointer;
}
.dialstudio-variants-fold svg { width: 16px; height: 16px; }
.dialstudio-variants-fold[aria-expanded=true] svg { transform: rotate(180deg); }
.dialstudio-variants-strip {
  --cover-height: 64px;
  height: calc(var(--cover-height) + 30px);
  position: relative;
  margin-inline: 5px;
  overflow: clip;
  touch-action: none;
  overscroll-behavior: contain;
  cursor: grab;
}
.dialstudio-variants-strip:focus-visible { outline: 1px solid var(--dial-focus-ring); outline-offset: -2px; }
.dialstudio-variants-strip[data-dragging], .dialstudio-variants-strip[data-dragging] .dialstudio-variant { cursor: grabbing; }
.dialstudio-variant {
  position: absolute;
  top: 3px;
  left: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dial-text-secondary);
  font-size: var(--dial-font-size-caption);
  line-height: 14px;
  text-align: center;
  cursor: pointer;
}
.dialstudio-variant::before { content: ''; position: absolute; inset: -3px -3px -5px; }
.dialstudio-variant-caption { display: flex; justify-content: center; overflow: hidden; }
.dialstudio-variant-caption bdi { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dialstudio-variant-cover {
  position: relative;
  overflow: hidden;
  border-radius: var(--dial-radius);
  pointer-events: none;
}
.dialstudio-variant-cover > * { display: block; width: 100%; height: 100%; border: 0; }
.dialstudio-variant-cover::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: inset 0 0 0 1px var(--dial-border-hover);
}
.dialstudio-variant[aria-selected=true] { color: var(--dial-text-primary); }
.dialstudio-variant[aria-selected=true] .dialstudio-variant-cover { outline: 2px solid currentColor; outline-offset: 1px; }
.dialstudio-variant[aria-selected=false]:hover .dialstudio-variant-cover::after { box-shadow: inset 0 0 0 1px var(--dial-slate-500); }
@media (min-width: 1000px) { .dialstudio-variants-strip { --cover-height: 80px; } }
@media (max-width: 620px) { .dialstudio-variants-strip { --cover-height: 60px; } }
@media (max-width: 350px) { .dialstudio-variants-strip { --cover-height: 52px; } }
.dialstudio-variants-strip[data-portrait] { --cover-height: 80px; }
@media (max-height: 430px) {
  .dialstudio-variants-strip { --cover-height: 48px; }
  .dialstudio-variants-strip[data-portrait] { --cover-height: 64px; }
}
@container (max-width: 380px) {
  .dialstudio-variants header { grid-template-columns: minmax(54px,1fr) minmax(0,144px) auto var(--dial-section-height); }
  .dialstudio-variants .dialkit-button { padding-inline: 8px; }
}
@container (max-width: 350px) {
  .dialstudio-variants .dialkit-button { padding-inline: 6px; }
  .dialstudio-variants label { padding: 0 2px 0 5px; gap: 3px; }
  .dialstudio-variants input { padding-inline: 1px; }
}
/* Keep room for the full signed number, even beside a seven-character label. */
@container (max-width: 410px) {
  .dialstudio-variants header[data-wide] {
    grid-template-columns: 1fr auto var(--dial-section-height);
    row-gap: 4px;
    padding-block: 4px;
  }
  .dialstudio-variants header[data-wide] h2 { grid-column: 1 / 3; }
  .dialstudio-variants header[data-wide] .dialstudio-variants-fold { grid-row: 1; grid-column: 3; }
  .dialstudio-variants header[data-wide] .dialkit-button { grid-column: 2 / 4; margin-right: 4px; }
}
@media (prefers-reduced-motion: reduce) { .dialstudio-variants header button { transition: none; } }
`;
