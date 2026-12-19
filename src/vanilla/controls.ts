import { activateOnKey, handleSegmentKey, handleSliderKey, labelSegmentedControl } from '../control-keyboard';
import { decimalsForStep, roundValue, snapToDecile, formatSliderShortcut, formatToggleShortcut } from '../shortcut-utils';
import { observeTextSize } from '../text-autosize';
import { createPanelSectionTransition, observePanelHeader } from '../panel-size';
import { COLLAPSED_PANEL_SIZE, PANEL_WIDTH } from '../panel-drag';
import { startPointerGesture, type StopGesture } from '../pointer-gesture';
import { atDefault, defaultDotLeft, defaultFraction, detentValue, dotUnderText, sliderLayout, sliderValueSample } from '../default-marker';
import type { ShortcutConfig } from '../store/DialStore';
import { element, icon, svg, type Mounted } from './dom';
import { animateSpring } from './animation';
import { iconElement, iconMarkup } from '../dial-icon';
export interface FolderProps {
  title: string;
  defaultOpen?: boolean;
  open?: boolean;
  isRoot?: boolean;
  isSection?: boolean;
  inline?: boolean;
  onOpenChange?: (open: boolean) => void;
}
export function mountFolder(host: HTMLElement, initial: FolderProps) {
  let props = initial;
  let open = props.open ?? props.defaultOpen ?? true;
  const folder = element('div', `dialkit-folder${props.isRoot ? ' dialkit-folder-root' : props.isSection ? ' dialkit-folder-section' : ''}`);
  const header = element('div', `dialkit-folder-header${props.isRoot ? ' dialkit-panel-header' : ''}`);
  const top = element('div', 'dialkit-folder-header-top');
  const titleRow = element('div', 'dialkit-folder-title-row');
  const title = element('span', `dialkit-folder-title${props.isRoot ? ' dialkit-folder-title-root' : ''}`);
  titleRow.append(title);
  top.append(titleRow);
  const glyph = iconElement(props.isRoot ? 'panel' : 'chevron', props.isRoot ? 'dialkit-panel-icon' : 'dialkit-folder-icon');
  if (!props.inline || !props.isRoot)
    top.append(glyph);
  const toolbar = element('div', props.isRoot ? 'dialkit-panel-toolbar' : 'dialkit-panel-section-toolbar');
  toolbar.addEventListener('click', event => event.stopPropagation());
  header.append(top);
  if (props.isSection) {
    const toolbarClip = element('div', 'dialkit-panel-section-toolbar-clip');
    toolbarClip.append(toolbar);
    header.append(toolbarClip);
  } else if (props.isRoot)
    header.append(toolbar);
  const content = element('div', 'dialkit-folder-content');
  const body = element('div', 'dialkit-folder-inner');
  content.append(body);
  folder.append(header, content);
  const node = props.isRoot ? element('div', `dialkit-panel-inner${props.inline ? ' dialkit-panel-inline' : ''}`) : folder;
  if (props.isRoot) {
    node.tabIndex = -1;
    node.append(folder);
  }
  host.append(node);
  let renderedOpen = open;
  let animation: Animation | undefined;
  let sectionTransition: ReturnType<typeof createPanelSectionTransition> | undefined;
  const render = () => {
    const changed = renderedOpen !== open;
    const before = (props.isRoot ? node : content).getBoundingClientRect();
    if (changed)
      animation?.cancel();
    const wasOpen = renderedOpen;
    renderedOpen = open;
    folder.dataset.open = String(open);
    title.textContent = props.title;
    top.setAttribute('aria-label', props.title);
    top.setAttribute('aria-expanded', String(open));
    if (!(props.inline && props.isRoot)) {
      top.setAttribute('role', 'button');
      top.tabIndex = 0;
    }
    if (!props.isSection) {
      content.style.display = open ? '' : 'none';
      content.inert = !open;
      toolbar.style.display = open ? '' : 'none';
    }
    if (props.isRoot) {
      glyph.innerHTML = iconMarkup(open ? 'close' : 'panel');
      titleRow.style.display = open ? '' : 'none';
      node.dataset.collapsed = String(!open);
      if (!props.inline)
        Object.assign(node.style, open
          ? { width: `${PANEL_WIDTH}px`, height: 'auto', maxHeight: 'calc(100dvh - 32px)', borderRadius: '14px', boxShadow: 'var(--dial-shadow)', overflowX: 'hidden', overflowY: 'auto', cursor: '' }
          : { width: `${COLLAPSED_PANEL_SIZE}px`, height: `${COLLAPSED_PANEL_SIZE}px`, maxHeight: `${COLLAPSED_PANEL_SIZE}px`, borderRadius: '50%', boxShadow: 'var(--dial-shadow-collapsed)', overflow: 'hidden', cursor: 'pointer' });
    }
    else {
      glyph.style.transform = open ? 'rotate(180deg)' : '';
    }
    if (changed && before.width > 0) {
      if (props.isRoot && !props.inline) {
        const after = node.getBoundingClientRect();
        node.style.maxHeight = 'calc(100dvh - 32px)';
        animation = animateSpring(node, p => ({ width: `${before.width + (after.width - before.width) * p}px`, height: `${before.height + (after.height - before.height) * p}px`, borderRadius: `${(wasOpen ? 14 : 21) + (open ? -7 : 7) * p}px` }));
      }
      // Folders open and close at once: display alone, set above.
    }
    sectionTransition?.setOpen(open);
  };
  const toggle = () => {
    if (props.inline && props.isRoot)
      return;
    open = !open;
    render();
    props.onOpenChange?.(open);
  };
  header.addEventListener('click', event => {
    event.stopPropagation();
    toggle();
  });
  top.addEventListener('keydown', event => activateOnKey(event, toggle));
  if (props.isRoot)
    node.addEventListener('click', () => {
      if (!open)
        toggle();
    });
  render();
  if (props.isSection) sectionTransition = createPanelSectionTransition(folder, open);
  const stopHeader = props.isRoot ? observePanelHeader(folder) : undefined;
  return {
    element: node, body, toolbar, update(next: FolderProps) {
      props = next;
      open = next.open ?? open;
      render();
    }, destroy() {
      animation?.cancel();
      stopHeader?.();
      sectionTransition?.destroy();
      node.remove();
    }
  };
}
export interface SegmentedControlProps<T extends string = string> {
  options: {
    value: T;
    label: string;
  }[];
  value: T;
  onChange: (value: T) => void;
}
export function mountSegmentedControl<T extends string>(host: HTMLElement, initial: SegmentedControlProps<T>): Mounted<SegmentedControlProps<T>> {
  let props = initial;
  const group = element('div', 'dialkit-segmented');
  group.setAttribute('role', 'radiogroup');
  group.addEventListener('keydown', handleSegmentKey);
  const pill = element('div', 'dialkit-segmented-pill');
  pill.style.transition = 'left 200ms ease, width 200ms ease';
  pill.setAttribute('aria-hidden', 'true');
  group.append(pill);
  host.append(group);
  labelSegmentedControl(group);
  let buttons: HTMLButtonElement[] = [];
  let signature = '';
  function render() {
    const nextSignature = JSON.stringify(props.options);
    if (signature !== nextSignature) {
      signature = nextSignature;
      buttons.forEach(b => b.remove());
      buttons = props.options.map(option => {
        const b = element('button', 'dialkit-segmented-button', option.label);
        b.setAttribute('role', 'radio');
        b.addEventListener('click', () => props.onChange(option.value));
        group.append(b);
        // A button changes size on its own too (the interface font loading): the pill follows.
        observer.observe(b);
        return b;
      });
    }
    buttons.forEach((b, i) => {
      const active = props.options[i].value === props.value;
      b.dataset.active = String(active);
      b.setAttribute('aria-checked', String(active));
      b.tabIndex = active ? 0 : -1;
      if (active) {
        pill.style.left = `${b.offsetLeft}px`;
        pill.style.width = `${b.offsetWidth}px`;
      }
    });
  }
  const observer = new ResizeObserver(render);
  observer.observe(group);
  render();
  return {
    update(next) {
      props = next;
      render();
    }, destroy() {
      observer.disconnect();
      group.remove();
    }
  };
}
export interface ToggleProps {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  shortcut?: ShortcutConfig;
  shortcutActive?: boolean;
}
export function mountToggle(host: HTMLElement, initial: ToggleProps): Mounted<ToggleProps> {
  let props = initial;
  // The whole row is the checkbox's label, so clicking anywhere on it toggles.
  const row = element('label', 'dialkit-labeled-control dialkit-checkbox-row');
  const label = element('span', 'dialkit-labeled-control-label');
  const box = element('span', 'dialkit-checkbox');
  const input = element('input', 'dialkit-checkbox-input');
  input.type = 'checkbox';
  input.addEventListener('change', () => props.onChange(input.checked));
  const check = iconElement('check', 'dialkit-checkbox-box');
  box.append(input, check);
  row.append(label, box);
  host.append(row);
  function render() {
    label.textContent = props.label;
    appendShortcut(label, props.shortcut, props.shortcutActive, true);
    // The pill is a visual hint; keep it out of the checkbox's accessible name.
    label.querySelector('.dialkit-shortcut-pill')?.setAttribute('aria-hidden', 'true');
    input.checked = props.checked;
  }
  render();
  return {
    update(next) {
      props = next;
      render();
    }, destroy() {
      row.remove();
    }
  };
}
function appendShortcut(label: HTMLElement, shortcut?: ShortcutConfig, active = false, toggle = false) {
  if (!shortcut)
    return;
  label.append(element('span', `dialkit-shortcut-pill${active ? ' dialkit-shortcut-pill-active' : ''}`, toggle ? formatToggleShortcut(shortcut) : formatSliderShortcut(shortcut)));
}
export interface SliderProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  shortcut?: ShortcutConfig;
  shortcutActive?: boolean;
  /** The effective default: marked with a dot on the track, and a drag holds there for a moment (the detent). */
  defaultValue?: number;
  /** The accessible name, when the label alone is not enough (one value of a pair: "内边距 左"). Defaults to the label. */
  ariaLabel?: string;
}
export function mountSlider(host: HTMLElement, initial: SliderProps): Mounted<SliderProps> {
  let props = initial;
  const wrapper = element('div', 'dialkit-slider-wrapper');
  const track = element('div', 'dialkit-slider');
  track.tabIndex = 0;
  track.setAttribute('role', 'slider');
  const hashes = element('div', 'dialkit-slider-hashmarks');
  const fill = element('div', 'dialkit-slider-fill');
  const handle = element('div', 'dialkit-slider-handle');
  const dot = element('div', 'dialkit-slider-default');
  dot.setAttribute('aria-hidden', 'true');
  const label = element('span', 'dialkit-slider-label');
  const labelText = element('span', 'dialkit-slider-label-text');
  const display = element('span', 'dialkit-slider-value');
  const input = element('input', 'dialkit-slider-input');
  input.type = 'text';
  input.inputMode = 'decimal';
  input.style.display = 'none';
  track.append(hashes, fill, dot, handle, label, display, input);
  wrapper.append(track);
  host.append(wrapper);
  let editing = false, hovered = false, editable = false;
  let interacting = false, dragging = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hashSignature = '';
  let stopGesture: StopGesture | null = null;
  let wrapperRect: DOMRect | null = null;
  let scale = 1;
  // What the fill shows, which leads the value during a drag and a click's spring.
  let fillPercent = 0;
  let fillSpring: Animation[] = [];
  let springTarget: number | null = null;
  let stretch = 0;
  let stretchSpring: Animation | undefined;
  const range = () => ({ min: props.min ?? 0, max: props.max ?? 1, step: props.step ?? 0.01 });
  const formatted = () => {
    const { min, max, step } = range();
    return props.value.toFixed(decimalsForStep(step, min, max));
  };
  const percentFromValue = (value: number) => {
    const { min, max } = range();
    return max > min ? Math.max(0, Math.min(100, (value - min) / (max - min) * 100)) : 0;
  };
  const handleLeft = (percent: number) => `clamp(0px, calc(${percent}% - 2px), calc(100% - 4px))`;
  const setFill = (percent: number) => {
    fillPercent = percent;
    fill.style.width = `${percent}%`;
    handle.style.left = handleLeft(percent);
  };
  const stopSpring = () => {
    fillSpring.forEach(animation => animation.cancel());
    fillSpring = [];
  };
  const springFillTo = (target: number) => {
    // Pick up from wherever a running spring has got to.
    const from = fillSpring.length ? fill.getBoundingClientRect().width / (track.getBoundingClientRect().width || 1) * 100 : fillPercent;
    stopSpring();
    setFill(target);
    springTarget = target;
    const spring = { stiffness: 300, damping: 25, mass: 0.8 };
    const position = (progress: number) => from + (target - from) * progress;
    const animations = [
      animateSpring(fill, p => ({ width: `${position(p)}%` }), spring),
      animateSpring(handle, p => ({ left: handleLeft(position(p)) }), spring),
    ].filter((animation): animation is Animation => animation !== undefined);
    fillSpring = animations;
    animations[0]?.addEventListener('finish', () => {
      fillSpring = [];
    });
  };
  const stretchStyle = (px: number) => ({ width: `calc(100% + ${Math.abs(px)}px)`, transform: `translateX(${Math.min(0, px)}px)` });
  const setStretch = (px: number) => {
    stretchSpring?.cancel();
    stretchSpring = undefined;
    stretch = px;
    Object.assign(track.style, px ? stretchStyle(px) : { width: '', transform: '' });
  };
  const rubberStretch = (clientX: number) => {
    if (!wrapperRect)
      return 0;
    const sign = clientX < wrapperRect.left ? -1 : clientX > wrapperRect.right ? 1 : 0;
    const past = sign < 0 ? wrapperRect.left - clientX : clientX - wrapperRect.right;
    return sign * 8 * Math.sqrt(Math.min(Math.max(0, past - 32) / 200, 1));
  };
  const positionToValue = (clientX: number) => {
    const { min, max } = range();
    if (!wrapperRect)
      return props.value;
    const percent = Math.max(0, Math.min(1, (clientX - wrapperRect.left) / scale / (wrapper.offsetWidth || 1)));
    return min + percent * (max - min);
  };
  // A drag's value, with the detent at the default. Only drags have it: clicks, keys and typed values don't.
  const dragValue = (clientX: number) => {
    const { min, max, step } = range();
    if (!wrapperRect)
      return { value: props.value, committed: props.value };
    const drag = detentValue((clientX - wrapperRect.left) / scale, wrapper.offsetWidth || 1, min, max, props.defaultValue);
    return { value: drag.value, committed: drag.held ? drag.value : roundValue(drag.value, step, min, max) };
  };
  function render() {
    const { min, max, step } = range();
    const pct = percentFromValue(props.value);
    // Sync from the value when not interacting. A click's spring keeps running only
    // while the value is the one it is heading to; any other value takes over at once.
    if (!interacting) {
      if (!fillSpring.length || springTarget !== pct) {
        stopSpring();
        setFill(pct);
      }
    }
    // The text first: the handle and the default dot below are placed against its width.
    labelText.textContent = props.label;
    label.replaceChildren(labelText);
    appendShortcut(label, props.shortcut, props.shortcutActive);
    display.textContent = formatted();
    display.dataset.sample = sliderValueSample(min, max, step);
    const active = hovered || interacting;
    const { width, spans, leftThreshold, rightThreshold } = sliderLayout(track, label, display);
    const dodge = pct < leftThreshold || pct > rightThreshold;
    handle.style.opacity = String(dodge ? 0.15 : dragging ? 1 : active ? 0.8 : 0.6);
    handle.style.transform = `translateY(-50%) scale(1, ${active && dodge ? 0.75 : 1})`;
    handle.style.transition = 'opacity 150ms, transform 200ms';
    track.classList.toggle('dialkit-slider-active', active);
    track.setAttribute('aria-label', props.ariaLabel ?? props.label);
    track.setAttribute('aria-valuemin', String(min));
    track.setAttribute('aria-valuemax', String(max));
    track.setAttribute('aria-valuenow', String(props.value));
    track.setAttribute('aria-valuetext', `${formatted()}${props.unit ? ` ${props.unit}` : ''}`);
    input.setAttribute('aria-label', `${props.ariaLabel ?? props.label} value`);
    const defaultAt = defaultFraction(props.defaultValue, min, max);
    dot.style.display = defaultAt === null ? 'none' : '';
    if (defaultAt !== null)
      dot.style.left = defaultDotLeft(defaultAt);
    // Where the label's or value's text would cover the dot, it drops to the track's bottom edge (theme.css).
    if (!editing) dot.toggleAttribute('data-under-text', defaultAt !== null && dotUnderText(defaultAt, width, spans));
    handle.toggleAttribute('data-at-default', atDefault(props.value, props.defaultValue));
    const signature = `${min}:${max}:${step}`;
    if (signature !== hashSignature) {
      hashSignature = signature;
      hashes.replaceChildren();
      const count = (max - min) / step;
      for (let i = 1; i < (count <= 10 ? count : 10); i++) {
        const hash = element('div', 'dialkit-slider-hashmark');
        hash.style.left = `${count <= 10 ? i / count * 100 : i * 10}%`;
        hashes.append(hash);
      }
    }
  }
  const commit = (value: number) => {
    props = { ...props, value };
    render();
    props.onChange(value);
  };
  function edit() {
    editing = true;
    input.value = formatted();
    input.style.display = '';
    display.style.display = 'none';
    track.tabIndex = -1;
    input.focus();
    input.select();
  }
  function finishEdit(cancel = false) {
    if (!editing)
      return;
    editing = false;
    const value = parseFloat(input.value);
    if (!cancel && !Number.isNaN(value)) {
      const { min, max, step } = range();
      commit(roundValue(Math.max(min, Math.min(max, value)), step, min, max));
    }
    input.style.display = 'none';
    display.style.display = '';
    track.tabIndex = 0;
    editable = false;
    display.classList.remove('dialkit-slider-value-editable');
  }
  track.addEventListener('keydown', event => {
    const { min, max, step } = range();
    handleSliderKey(event, props.value, min, max, step, next => {
      stopSpring();
      commit(next);
    }, edit);
  });
  track.addEventListener('pointerdown', event => {
    if (editing || stopGesture)
      return;
    const startValue = props.value;
    const startX = event.clientX, startY = event.clientY;
    let isClick = true;
    stopGesture = startPointerGesture(event, track, {
      move(next) {
        if (isClick && Math.hypot(next.clientX - startX, next.clientY - startY) > 3) {
          isClick = false;
          dragging = true;
        }
        if (isClick)
          return;
        setStretch(rubberStretch(next.clientX));
        const drag = dragValue(next.clientX);
        const { min, max, step } = range();
        if ((max - min) / step <= 10) {
          // A slider of a few whole steps (hashmarked): the fill clicks from step to step instead of following the pointer.
          const target = percentFromValue(drag.committed);
          if (target !== fillPercent) springFillTo(target);
        } else {
          stopSpring();
          setFill(percentFromValue(drag.value));
        }
        commit(drag.committed);
      },
      end(cancelled, last) {
        stopGesture = null;
        if (cancelled) {
          setStretch(0);
          if (!isClick)
            commit(startValue);
        }
        else {
          if (isClick && last) {
            const { min, max, step } = range();
            const raw = positionToValue(last.clientX);
            const snapped = (max - min) / step <= 10 ? Math.max(min, Math.min(max, min + Math.round((raw - min) / step) * step)) : snapToDecile(raw, min, max);
            const committed = roundValue(snapped, step, min, max);
            springFillTo(percentFromValue(committed));
            commit(committed);
          }
          if (stretch !== 0) {
            const from = stretch;
            setStretch(0);
            stretchSpring = animateSpring(track, p => stretchStyle(from * (1 - p)), { visualDuration: 0.35, bounce: 0.15 });
          }
        }
        interacting = false;
        dragging = false;
        render();
      },
    });
    if (!stopGesture)
      return;
    event.preventDefault();
    track.focus({ preventScroll: true });
    interacting = true;
    wrapperRect = wrapper.getBoundingClientRect();
    scale = wrapperRect.width / (wrapper.offsetWidth || 1) || 1;
    render();
  });
  track.addEventListener('mouseenter', () => {
    hovered = true;
    render();
  });
  track.addEventListener('mouseleave', () => {
    hovered = false;
    render();
  });
  display.addEventListener('mouseenter', () => {
    timer = setTimeout(() => {
      editable = true;
      display.classList.add('dialkit-slider-value-editable');
    }, 800);
  });
  display.addEventListener('mouseleave', () => {
    clearTimeout(timer);
    editable = false;
    display.classList.remove('dialkit-slider-value-editable');
  });
  display.addEventListener('pointerdown', event => {
    if (editable)
      event.stopPropagation();
  });
  display.addEventListener('click', event => {
    if (editable) {
      event.stopPropagation();
      edit();
    }
  });
  input.addEventListener('pointerdown', event => event.stopPropagation());
  input.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      finishEdit(event.key === 'Escape');
      track.focus({ preventScroll: true });
    }
  });
  input.addEventListener('blur', () => finishEdit());
  const observer = new ResizeObserver(render);
  for (const el of [track, label, display]) observer.observe(el);
  render();
  return {
    update(next) {
      props = next;
      render();
    }, destroy() {
      observer.disconnect();
      clearTimeout(timer);
      stopGesture?.(false);
      stopSpring();
      stretchSpring?.cancel();
      wrapper.remove();
    }
  };
}
export interface TextControlProps {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}
export function mountTextControl(host: HTMLElement, initial: TextControlProps): Mounted<TextControlProps> {
  let props = initial;
  const row = element('label', 'dialkit-text-control');
  const label = element('span', 'dialkit-text-label');
  const input = element('textarea', 'dialkit-text-input');
  input.rows = 1;
  row.append(label, input);
  host.append(row);
  const size = observeTextSize(input);
  function render() {
    label.textContent = props.label;
    if (input.value !== props.value)
      input.value = props.value;
    input.placeholder = props.placeholder ?? '';
    size.update();
  }
  input.addEventListener('input', () => {
    props = { ...props, value: input.value };
    size.update();
    props.onChange(input.value);
  });
  render();
  return {
    update(next) {
      props = next;
      render();
    }, destroy() {
      size.destroy();
      row.remove();
    }
  };
}
export interface ButtonGroupProps {
  buttons: {
    label: string;
    onClick: () => void;
  }[];
}
export function mountButtonGroup(host: HTMLElement, initial: ButtonGroupProps): Mounted<ButtonGroupProps> {
  const group = element('div', 'dialkit-button-group');
  host.append(group);
  function update(props: ButtonGroupProps) {
    group.replaceChildren(...props.buttons.map(item => {
      const b = element('button', 'dialkit-button', item.label);
      b.addEventListener('click', item.onClick);
      return b;
    }));
  }
  update(initial);
  return {
    update, destroy() {
      group.remove();
    }
  };
}
