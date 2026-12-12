import { clamp, colorFormat, colorToRgb, fitGamut, formatColor, maxChroma, parseColor, roundedOklch, type Color } from './color';
import { getDialKitPortalRoot, getDropdownPosition, observeDropdownPosition } from './dropdown-position';
import { handleSegmentKey, handleSliderKey, sliderKeyValue } from './control-keyboard';
import { getActiveElement, onPickerOutside } from './dom-root';
import type { ColorToken } from './color-tokens';
import { referencedToken, tokenNameOf, tokenReference } from './color-reference';

export type ColorControlProps = {
  label: string;
  /** A color, or a reference to one of `tokens` (`var(--brand)`). */
  value: string;
  onChange: (value: string) => void;
  /** The page's color tokens to offer beside the picker (Ticket #23). None: the picker only. */
  tokens?: readonly ColorToken[];
};

function findToken(tokens: readonly ColorToken[] | undefined, name: string): ColorToken | undefined {
  return tokens?.find((token) => token.name === name);
}

/** The color a value shows: its own, or for a reference the token's; '' for a reference to no token. */
function shownColor(value: string, tokens: readonly ColorToken[] | undefined): string {
  const name = referencedToken(value);
  if (!name) return value;
  return findToken(tokens, name)?.value ?? '';
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  if (el instanceof HTMLButtonElement) el.type = 'button';
  return el;
}

/** One interaction/rendering implementation shared by the four framework adapters. */
export function mountColorControl(host: HTMLElement, initial: ColorControlProps, presentation: 'popover' | 'inline' = 'popover') {
  const inline = presentation === 'inline';
  let props = initial;
  let shown = shownColor(props.value, props.tokens);
  let color: Color = parseColor(shown) ?? { l: 0, c: 0, h: 0, a: 1 };
  let format = colorFormat(shown);
  let popup: HTMLDivElement | undefined;
  let stopPosition: (() => void) | undefined;
  let paintFrame = 0;
  let updatePicker: (external?: boolean) => void = () => {};
  const row = element('div', 'dialkit-color-control');
  const label = element('span', 'dialkit-color-label');
  const inputs = element('div', 'dialkit-color-inputs');
  const valueInput = element('input', 'dialkit-color-value');
  valueInput.type = 'text';
  valueInput.spellcheck = false;
  valueInput.autocomplete = 'off';
  const swatch = element('button', 'dialkit-color-swatch');
  swatch.setAttribute('aria-haspopup', 'dialog');
  swatch.setAttribute('aria-expanded', 'false');
  inputs.append(valueInput, swatch);
  row.append(label, inputs);
  host.append(row);
  if (inline) row.style.display = 'none';

  const render = (external = false) => {
    label.textContent = props.label;
    valueInput.setAttribute('aria-label', `${props.label} color value`);
    if (external || getActiveElement(valueInput) !== valueInput) valueInput.value = props.value;
    swatch.style.setProperty('--dial-color', shownColor(props.value, props.tokens));
    swatch.setAttribute('aria-label', `Pick ${props.label.toLowerCase()} color`);
    updatePicker(external);
  };
  const commit = (next: Color, nextFormat = format) => {
    if (nextFormat === 'oklch' && format !== 'oklch') next = roundedOklch(next, format);
    format = nextFormat;
    // Hex and P3 are bounded output spaces. Keep the handle on the emitted color.
    color = format === 'oklch' ? next : fitGamut(next, format === 'p3' ? 'p3' : 'srgb');
    const value = formatColor(color, format);
    shown = value;
    props = { ...props, value };
    render();
    props.onChange(value);
  };
  /** Choose a token: the value becomes its reference; the picker starts from its color. */
  const choose = (token: ColorToken) => {
    shown = token.value;
    color = parseColor(token.value) ?? color;
    format = colorFormat(token.value);
    const value = tokenReference(token.name);
    props = { ...props, value };
    render();
    props.onChange(value);
  };
  const acceptText = (input: HTMLInputElement) => {
    const name = tokenNameOf(input.value);
    if (name) {
      const token = findToken(props.tokens, name);
      if (!token) {
        input.setAttribute('aria-invalid', 'true');
        input.title = props.tokens?.length ? `No color token ${name} (tokens: ${props.tokens.map((t) => t.name).join(', ')})` : 'This page has no color tokens';
        return false;
      }
      input.removeAttribute('aria-invalid');
      choose(token);
      return true;
    }
    const parsed = parseColor(input.value);
    if (!parsed) {
      input.setAttribute('aria-invalid', 'true');
      input.title = 'Enter a hex, RGB, HSL, OKLCH, or Display P3 color';
      return false;
    }
    input.removeAttribute('aria-invalid');
    color = parsed;
    format = colorFormat(input.value);
    const value = input.value.trim();
    shown = value;
    props = { ...props, value };
    render();
    props.onChange(value);
    return true;
  };
  valueInput.addEventListener('change', () => acceptText(valueInput));
  valueInput.addEventListener('blur', () => {
    if (valueInput.getAttribute('aria-invalid')) {
      valueInput.value = props.value;
      valueInput.removeAttribute('aria-invalid');
    }
  });
  valueInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { if (acceptText(valueInput)) valueInput.blur(); }
    if (e.key === 'Escape') { e.preventDefault(); valueInput.value = props.value; valueInput.removeAttribute('aria-invalid'); valueInput.blur(); }
    e.stopPropagation();
  });

  const close = (restoreFocus = false) => {
    stopPosition?.();
    stopPosition = undefined;
    cancelAnimationFrame(paintFrame);
    popup?.remove();
    popup = undefined;
    updatePicker = () => {};
    delete row.dataset.open;
    swatch.setAttribute('aria-expanded', 'false');
    stopOutside?.();
    stopOutside = undefined;
    if (restoreFocus) swatch.focus({ preventScroll: true });
  };
  let stopOutside: (() => void) | undefined;

  const open = () => {
    if (popup) { if (!inline) close(); return; }
    const root = inline ? host : getDialKitPortalRoot(host) ?? host;
    popup = element('div', 'dialkit-color-popover');
    // The floating picker is outside its row. A drag here still holds the same control
    // for undo and for changes that arrive from the Subject file mid-drag.
    const owner = row.closest<HTMLElement>('[data-dial-panel][data-dial-path]');
    if (!inline && owner) {
      popup.dataset.dialPanel = owner.dataset.dialPanel;
      popup.dataset.dialPath = owner.dataset.dialPath;
    }
    popup.dataset.presentation = presentation;
    popup.style.position = inline ? 'static' : 'fixed';
    popup.setAttribute('role', inline ? 'group' : 'dialog');
    popup.setAttribute('aria-label', `${props.label} color picker`);
    const plane = element('div', 'dialkit-color-plane');
    plane.setAttribute('role', 'group');
    plane.setAttribute('aria-label', 'Color field; use arrow keys to adjust saturation and lightness');
    plane.tabIndex = 0;
    const canvas = element('canvas', 'dialkit-color-canvas');
    canvas.width = 252;
    canvas.height = 160;
    canvas.setAttribute('aria-hidden', 'true');
    const marker = element('span', 'dialkit-color-marker');
    marker.setAttribute('aria-hidden', 'true');
    plane.append(canvas, marker);
    const tracks = element('div', 'dialkit-color-tracks');
    function track(key: keyof Color, name: string, max: number, scale: number) {
      const line = element('div', 'dialkit-color-track-row');
      const nameEl = element('span', '', key.toUpperCase());
      const input = element('input', `dialkit-color-track dialkit-color-${name.toLowerCase()}`);
      input.type = 'range'; input.min = '0'; input.max = String(max);
      input.setAttribute('aria-label', name);
      const reading = element('label', 'dialkit-color-reading');
      const [symbol, spoken] = key === 'h' ? ['°', ' degrees'] : key === 'a' ? ['%', ' percent'] : ['', ''];
      const unit = element('span', '', symbol);
      unit.setAttribute('aria-hidden', 'true');
      const number = element('input', 'dialkit-color-number');
      number.type = 'number';
      number.inputMode = 'decimal';
      number.min = '0';
      if (key !== 'c') number.max = String(max);
      number.step = 'any';
      number.setAttribute('aria-label', `${name} value`);
      // One Tab stop per channel. Enter edits the number, just as on a sidebar slider.
      number.tabIndex = -1;
      const step = 1 / scale;
      const rounded = (value: number) => Math.round(value * scale) / scale;
      const change = (value: number) => {
        if (value !== color[key]) commit({ ...color, [key]: value });
      };
      input.addEventListener('keydown', e => {
        if (format !== 'oklch') return;
        // Step from the visible number, even when CSS supplied an off-step value.
        const current = rounded(color[key]);
        handleSliderKey(e, current, 0, Number(input.max), step, next => {
          if (next !== current || e.key === 'Home' || e.key === 'End') change(next);
        }, () => number.focus());
      });
      // Keep the full CSS value in the color, including when a rounded reading is inspected or cancelled.
      const showNumber = (editing: boolean) => {
        const value = color[key];
        const compact = key === 'a' ? Math.round(value * scale) : rounded(value);
        input.setAttribute('aria-valuetext', `${compact}${spoken}`);
        if (key === 'a') number.max = editing ? '1' : String(scale);
        number.value = String(editing ? value : compact);
      };
      number.addEventListener('focus', () => {
        showNumber(true);
        number.select();
      });
      number.addEventListener('keydown', e => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          if (!Number.isFinite(number.valueAsNumber)) return;
          const current = rounded(number.valueAsNumber);
          const next = sliderKeyValue(e.key, current, 0, key === 'c' ? Infinity : max, step, e.shiftKey);
          if (next !== undefined && next !== current) number.valueAsNumber = next;
          return;
        }
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') number.value = String(color[key]);
        input.focus();
      });
      number.addEventListener('blur', () => {
        if (format !== 'oklch') return;
        const value = number.valueAsNumber;
        if (number.validity.valid && Number.isFinite(value)) change(value);
        showNumber(false);
      });
      input.addEventListener('input', () => {
        const value = input.valueAsNumber;
        if (format === 'oklch') {
          change(rounded(value));
        } else if (key === 'h') {
          // In the two-dimensional field the handle stays at the same relative saturation.
          commit({ ...color, h: value, c: saturation * maxChroma(color.l, value, planeSpace()) });
        } else {
          change(value / 100);
        }
      });
      reading.append(number, unit);
      line.append(nameEl, input, reading); tracks.append(line);
      return { key, line, input, number, showNumber };
    }
    const lightness = track('l', 'Lightness', 1, 1000);
    const chroma = track('c', 'Chroma', 0.4, 1000);
    const hueTrack = track('h', 'Hue', 360, 1);
    const alphaTrack = track('a', 'Opacity', 1, 100);
    const channels = [lightness, chroma, hueTrack, alphaTrack];
    const hue = hueTrack.input;
    const opacity = alphaTrack.input;
    const updateChannels = (external: boolean) => {
      tracks.style.setProperty('--dial-color', shown);
      // 100% chroma in CSS is 0.4, but absolute chroma can be higher. Keep the
      // extended range stable while dragging back from a larger value.
      if (color.c > Number(chroma.input.max)) chroma.input.max = String(color.c);
      for (const { key, input, number, showNumber } of channels) {
        input.step = 'any';
        input.value = String(color[key]);
        const editing = getActiveElement(number) === number;
        if (external || !editing) showNumber(editing);
        if (key === 'a') continue; // Opacity uses the checkerboard in both modes.
        // The centre of the 14px thumb travels between these stops. Interpolating
        // through 180° gives a full turn even though 0° and 360° are the same hue.
        const at = (n: number) => formatColor({ ...color, [key]: n, a: 1 }, 'oklch');
        const space = key === 'h' ? 'oklch increasing hue' : 'oklab';
        const middle = key === 'h' ? `${at(180)}, ` : '';
        input.style.setProperty('--dial-color-track-bg',
          `linear-gradient(to right in ${space}, ${at(0)} 7px, ${middle}${at(Number(input.max))} calc(100% - 7px))`);
      }
      lastHueTrack = '';
    };

    // The page's tokens, small swatches under the picker as in Figma, each named by its tooltip (title); the chosen
    // one is pressed. Rebuilt when the names change.
    const tokenList = element('div', 'dialkit-color-tokens');
    tokenList.setAttribute('role', 'group');
    let tokenButtons: HTMLButtonElement[] = [];
    let tokenNames = '';
    const renderTokens = () => {
      const tokens = props.tokens ?? [];
      tokenList.setAttribute('aria-label', `${props.label} color tokens`);
      tokenList.hidden = tokens.length === 0;
      const names = tokens.map((token) => token.name).join('\n');
      if (names !== tokenNames) {
        tokenNames = names;
        tokenButtons = tokens.map((token) => {
          const button = element('button', 'dialkit-color-token');
          button.setAttribute('aria-label', token.name);
          button.title = token.name;
          button.append(element('span', 'dialkit-color-token-swatch'));
          button.addEventListener('click', () => {
            const current = findToken(props.tokens, token.name);
            if (current) choose(current);
          });
          return button;
        });
        tokenList.replaceChildren(...tokenButtons);
      }
      const chosen = referencedToken(props.value);
      tokens.forEach((token, i) => {
        const button = tokenButtons[i];
        (button.firstChild as HTMLElement).style.setProperty('--dial-color', token.value);
        button.setAttribute('aria-pressed', String(token.name === chosen));
      });
    };
    const formatRow = element('div', 'dialkit-color-format-row');
    const formats = element('div', 'dialkit-segmented dialkit-color-formats');
    formatRow.append(formats);
    formats.setAttribute('role', 'radiogroup');
    formats.addEventListener('keydown', handleSegmentKey);
    formats.setAttribute('aria-label', 'Color format');
    const formatPill = element('div', 'dialkit-segmented-pill');
    formatPill.setAttribute('aria-hidden', 'true');
    formats.append(formatPill);
    const formatButtons = (['hex', 'oklch', 'p3'] as const).map(f => {
      const button = element('button', 'dialkit-segmented-button dialkit-color-format', f === 'p3' ? 'Display P3' : f === 'hex' ? 'Hex' : 'OKLCH');
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.addEventListener('click', () => {
        if (f === format && tokenNameOf(props.value)) return;
        commit(color, f);
      });
      formats.append(button);
      return button;
    });
    const output = element('input', 'dialkit-color-css-input');
    output.type = 'text'; output.spellcheck = false;
    output.setAttribute('aria-label', 'CSS color');
    output.addEventListener('change', () => acceptText(output));
    output.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); acceptText(output); } });
    let lastHue = -1;
    let lastSpace = '';
    let lastHueTrack = '';
    let saturation = 0;
    const planeSpace = () => format === 'hex' ? 'srgb' : 'p3';
    const ctx = canvas.getContext('2d', { colorSpace: 'display-p3' });
    const canvasSpace = ctx?.getContextAttributes?.().colorSpace === 'display-p3' ? 'p3' : 'srgb';
    const paint = () => {
      if (!ctx) return;
      const space = planeSpace();
      if (lastHue === color.h && lastSpace === space) return;
      lastHue = color.h; lastSpace = space;
      const pixels = ctx.createImageData(canvas.width, canvas.height);
      for (let y = 0; y < canvas.height; y++) {
        const l = 1 - y / (canvas.height - 1);
        // Normalize each row to its available chroma: the whole field is usable,
        // from neutral on the left to the richest color on the right.
        const max = maxChroma(l, color.h, space);
        for (let x = 0; x < canvas.width; x++) {
          const sample = { l, c: x / (canvas.width - 1) * max, h: color.h, a: 1 };
          const rgb = colorToRgb(sample, canvasSpace);
          const index = (y * canvas.width + x) * 4;
          rgb.forEach((n, i) => { pixels.data[index + i] = Math.round(clamp(n) * 255); });
          pixels.data[index + 3] = 255;
        }
      }
      ctx.putImageData(pixels, 0, 0);
    };
    const updatePlane = (opaque: string) => {
      const max = maxChroma(color.l, color.h, planeSpace());
      // Keep the horizontal position at white and black, where chroma is zero.
      if (max > 0) saturation = clamp(color.c / max);
      marker.style.left = `${saturation * 100}%`;
      marker.style.top = `${(1 - color.l) * 100}%`;
      marker.style.background = opaque;
      hue.setAttribute('aria-valuetext', `${Math.round(color.h)} degrees`);
      const hueTrackKey = `${color.l.toFixed(5)}:${saturation.toFixed(5)}:${planeSpace()}`;
      if (hueTrackKey !== lastHueTrack) {
        lastHueTrack = hueTrackKey;
        const stops = Array.from({ length: 73 }, (_, i) => {
          const h = i * 5;
          return formatColor({ l: color.l, c: saturation * maxChroma(color.l, h, planeSpace()), h, a: 1 }, 'oklch');
        });
        hue.style.setProperty('--dial-color-track-bg', `linear-gradient(to right in oklab, ${stops.join(', ')})`);
      }
      marker.style.setProperty('--dial-color-thumb', opaque);
      paintFrame = requestAnimationFrame(paint);
    };
    updatePicker = (external = false) => {
      popup?.setAttribute('aria-label', `${props.label} color picker`);
      renderTokens();
      const oklch = format === 'oklch';
      const opaque = formatColor({ ...color, a: 1 }, 'oklch');
      plane.hidden = oklch;
      tracks.dataset.format = format;
      lightness.line.hidden = chroma.line.hidden = !oklch;
      opacity.max = oklch ? '1' : '100';
      cancelAnimationFrame(paintFrame);
      if (oklch) {
        updateChannels(external);
      } else {
        hue.step = '0.1';
        opacity.step = '1';
        hue.value = String(color.h);
        opacity.value = String(color.a * 100);
        opacity.setAttribute('aria-valuetext', `${Math.round(color.a * 100)} percent`);
        updatePlane(opaque);
      }
      // Fill the entire thumb independently of the shorter track beneath it.
      tracks.style.setProperty('--dial-color-thumb', opaque);
      opacity.style.setProperty('--dial-color-thumb', formatColor(color, 'oklch'));
      opacity.style.setProperty('--dial-color-opaque', opaque);
      formatButtons.forEach((button, i) => {
        const active = (['hex', 'oklch', 'p3'] as const)[i] === format;
        button.setAttribute('aria-checked', String(active));
        button.tabIndex = active ? 0 : -1;
        button.dataset.active = String(active);
        if (active) formatPill.style.transform = `translateX(${i * 100}%)`;
      });
      if (external || getActiveElement(output) !== output) { output.value = props.value; output.removeAttribute('aria-invalid'); }
    };
    const move = (e: PointerEvent) => {
      const rect = plane.getBoundingClientRect();
      const l = 1 - clamp((e.clientY - rect.top) / rect.height);
      saturation = clamp((e.clientX - rect.left) / rect.width);
      commit({ ...color, l, c: saturation * maxChroma(l, color.h, planeSpace()) });
    };
    plane.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      plane.focus({ preventScroll: true });
      plane.setPointerCapture(e.pointerId);
      move(e);
    });
    plane.addEventListener('keydown', e => {
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.1 : 0.01;
      const l = clamp(color.l + (e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0));
      saturation = clamp(saturation + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0));
      commit({ ...color, l, c: saturation * maxChroma(l, color.h, planeSpace()) });
    });
    plane.addEventListener('pointermove', e => { if (plane.hasPointerCapture(e.pointerId)) move(e); });
    plane.addEventListener('pointerup', e => { if (plane.hasPointerCapture(e.pointerId)) plane.releasePointerCapture(e.pointerId); });
    popup.addEventListener('keydown', e => {
      if (inline) return;
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
      if (e.key === 'Tab') {
        const first = formatButtons.find(button => button.tabIndex === 0);
        const last = tokenButtons[tokenButtons.length - 1] ?? output;
        const active = getActiveElement(output);
        if (active === (e.shiftKey ? first : last)) {
          swatch.focus({ preventScroll: true });
          close();
        }
      }
      e.stopPropagation();
    });
    popup.append(formatRow, plane, tracks, output, tokenList);
    root.append(popup);
    const updatePosition = () => {
      if (!popup) return;
      if (!host.isConnected || row.getClientRects().length === 0) { close(); return; }
      const p = getDropdownPosition(row, root, { dropdownHeight: popup.scrollHeight + 2, width: 280, maxHeight: 480, preferSide: true, fixed: true, gap: 8 });
      Object.assign(popup.style, { left: `${p.left}px`, top: `${p.top}px`, width: `${p.width}px`, maxHeight: `${p.maxHeight}px`, transformOrigin: p.above ? 'bottom' : 'top' });
    };
    updatePicker();
    if (inline) return;
    stopPosition = observeDropdownPosition(row, updatePosition, () => popup);
    row.dataset.open = 'true';
    swatch.setAttribute('aria-expanded', 'true');
    stopOutside = onPickerOutside([popup, row], () => close());
    formatButtons.find(button => button.getAttribute('aria-checked') === 'true')?.focus({ preventScroll: true });
  };
  swatch.addEventListener('click', open);
  render();
  if (inline) open();
  return {
    update(next: ColorControlProps) {
      // A new value, or a new color behind the same reference (the token changed on the page), moves the picker.
      const nextShown = shownColor(next.value, next.tokens);
      const parsed = parseColor(nextShown);
      const external = next.value !== props.value || nextShown !== shown;
      if (parsed && external) {
        format = colorFormat(nextShown);
        // Even at zero chroma, an OKLCH color carries an explicit hue.
        color = format !== 'oklch' && parsed.c < 1e-7 ? { ...parsed, h: color.h } : parsed;
      }
      shown = nextShown;
      props = next;
      render(external);
    },
    destroy() { close(); row.remove(); },
  };
}
