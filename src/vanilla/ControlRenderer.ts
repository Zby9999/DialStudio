import { DialStore, type ControlMeta, type DialValue, type TransitionConfig } from '../store/DialStore';
import { mountColorControl } from '../color-control';
import { mountImageControl } from '../image-control';
import { mountDialPad } from '../dial-pad-control';
import type { DialPadValue } from '../dial-pad';
import { mountFolder, mountSlider, mountTextControl, mountToggle } from './controls';
import { mountSelectControl } from './menus';
import { mountPairControl } from './pair';
import { mountTransitionControl, type TransitionControlProps } from './transitions';
import { subscribeShortcut, type ActiveShortcut } from './shortcuts';
import { element, svg, type Mounted } from './dom';
import { controlAttributes } from '../control-presence';
import { RESETTABLE_ROW_CLASS, RESET_BUTTON_CLASS, resetButtonLabel, resetTarget } from '../default-marker';
import { ICON_RESET } from '../icons';
export interface ControlRendererProps {
  panelId: string;
  controls: ControlMeta[];
  values: Record<string, DialValue>;
  transitionDuration?: TransitionControlProps['durationControl'];
}
export function mountControlRenderer(host: HTMLElement, initial: ControlRendererProps): Mounted<ControlRendererProps> {
  let props = initial;
  let active: ActiveShortcut = null;
  let signature = '';
  let mounted: {
    update(): void;
    destroy(): void;
  }[] = [];
  // Keep controls as direct children: folder spacing depends on this DOM structure.
  function build(controls: ControlMeta[], target: HTMLElement) {
    for (const control of controls) {
      const value = () => props.values[control.path];
      const change = (v: DialValue) => DialStore.updateValue(props.panelId, control.path, v);
      const shortcut = () => ({ shortcut: control.shortcut, shortcutActive: active?.panelId === props.panelId && active?.path === control.path });
      // Every control but a folder sits in a `display: contents` row carrying its panel and path, for the
      // highlight and the hold in control-presence.ts, and its hint, which the browser shows on hover.
      const row = () => {
        const wrapper = element('div', 'dialkit-control');
        for (const [name, value] of Object.entries(controlAttributes(props.panelId, control.path))) wrapper.setAttribute(name, value);
        if (control.hint) wrapper.title = control.hint;
        target.append(wrapper);
        return wrapper;
      };
      // A control without a track that is off its default gets a reset button after it, in its row
      // (default-marker.ts). Kept in step with the value on every update.
      const resetButton = (wrapper: HTMLElement) => {
        const target = () => resetTarget(control, props.values[control.path], DialStore.getDefaults(props.panelId));
        let button: HTMLButtonElement | undefined;
        return () => {
          const off = target() !== undefined;
          wrapper.classList.toggle(RESETTABLE_ROW_CLASS, off);
          if (!off) {
            button?.remove();
            button = undefined;
            return;
          }
          if (button) return;
          button = element('button', RESET_BUTTON_CLASS);
          button.setAttribute('aria-label', resetButtonLabel(control.label));
          button.title = resetButtonLabel(control.label);
          const glyph = svg('svg', { viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' });
          glyph.append(svg('path', { d: ICON_RESET }));
          button.append(glyph);
          button.addEventListener('click', () => {
            const value = target();
            if (value !== undefined) DialStore.updateValue(props.panelId, control.path, value);
          });
          wrapper.append(button);
        };
      };
      function mount<P>(factory: (host: HTMLElement, props: P) => Mounted<P>, getProps: () => P) {
        const wrapper = row();
        const instance = factory(wrapper, getProps());
        const syncReset = resetButton(wrapper);
        syncReset();
        mounted.push({ update() { instance.update(getProps()); syncReset(); }, destroy() { instance.destroy(); wrapper.remove(); } });
      }
      const defaultNumber = () => {
        const value = DialStore.getDefaults(props.panelId)?.[control.path];
        return typeof value === 'number' ? value : undefined;
      };
      switch (control.type) {
        case 'folder': {
          const folder = mountFolder(target, { title: control.label, defaultOpen: control.defaultOpen });
          mounted.push({
            update() {
            }, destroy: folder.destroy
          });
          build(control.children ?? [], folder.body);
          break;
        }
        case 'slider':
          mount(mountSlider, () => ({ label: control.label, value: value() as number, min: control.min, max: control.max, step: control.step, defaultValue: defaultNumber(), onChange: change, ...shortcut() }));
          break;
        case 'toggle':
          mount(mountToggle, () => ({ label: control.label, checked: value() as boolean, onChange: change, ...shortcut() }));
          break;
        case 'text':
          mount(mountTextControl, () => ({ label: control.label, value: value() as string, placeholder: control.placeholder, onChange: change }));
          break;
        case 'select':
          mount(mountSelectControl, () => ({ label: control.label, value: value() as string, options: control.options ?? [], onChange: change }));
          break;
        case 'color': {
          // The page's color tokens (Ticket #23), kept current as they change.
          const props = () => ({ label: control.label, value: value() as string, tokens: DialStore.getColorTokens(control.tokens), onChange: change });
          mount(mountColorControl, props);
          const instance = mounted[mounted.length - 1];
          const stop = DialStore.subscribeColorTokens(() => instance.update());
          mounted[mounted.length - 1] = { update: instance.update, destroy() { stop(); instance.destroy(); } };
          break;
        }
        case 'image':
          mount(mountImageControl, () => ({ label: control.label, value: value() as string, options: control.options, onChange: change }));
          break;
        case 'pad':
          mount(mountDialPad, () => ({ ...control.pad, label: control.label, value: value() as DialPadValue, onChange: change }));
          break;
        case 'pair':
          mount(mountPairControl, () => ({ panelId: props.panelId, control, values: props.values }));
          break;
        case 'transition':
          mount(mountTransitionControl, () => ({ panelId: props.panelId, path: control.path, label: control.label, value: value() as TransitionConfig, durationControl: props.transitionDuration, onChange: change }));
          break;
        case 'action': {
          const wrapper = row();
          const b = element('button', 'dialkit-button', control.label);
          b.addEventListener('click', () => DialStore.triggerAction(props.panelId, control.path));
          wrapper.append(b);
          mounted.push({
            update() {
            }, destroy() {
              wrapper.remove();
            }
          });
          break;
        }
      }
    }
  }
  function render() {
    const next = JSON.stringify([props.panelId, props.controls]);
    if (signature !== next) {
      mounted.forEach(c => c.destroy());
      mounted = [];
      signature = next;
      build(props.controls, host);
    }
    else
      mounted.forEach(c => c.update());
  }
  const stopShortcut = subscribeShortcut(next => {
    active = next;
    mounted.forEach(c => c.update());
  });
  render();
  return {
    update(next) {
      props = next;
      render();
    }, destroy() {
      stopShortcut();
      mounted.forEach(c => c.destroy());
      mounted = [];
    }
  };
}
