// The paired control on the vanilla renderer: the same row as src/components/PairControl.tsx.
import { DialStore, type ControlMeta, type DialValue } from '../store/DialStore';
import { controlAttributes } from '../control-presence';
import { ICON_LOCK_CLOSED, ICON_LOCK_OPEN } from '../icons';
import { lockButtonLabel, pairValueLabel } from '../pair';
import { mountSlider } from './controls';
import { element, icon, type Mounted } from './dom';

export interface PairControlProps {
  panelId: string;
  control: ControlMeta;
  values: Record<string, DialValue>;
}

export function mountPairControl(host: HTMLElement, initial: PairControlProps): Mounted<PairControlProps> {
  let props = initial;
  const row = element('div', 'dialkit-pair');
  const label = element('span', 'dialkit-labeled-control-label dialkit-pair-label');
  row.append(label);
  const defaultOf = (path: string) => {
    const value = DialStore.getDefaults(props.panelId)?.[path];
    return typeof value === 'number' ? value : undefined;
  };
  const valueSliders = (props.control.children ?? []).slice(0, 2).map((member) => {
    const wrapper = element('div', 'dialkit-pair-value');
    for (const [name, value] of Object.entries(controlAttributes(props.panelId, member.path))) wrapper.setAttribute(name, value);
    if (member.hint) wrapper.title = member.hint;
    const sliderProps = () => ({
      label: member.label,
      ariaLabel: pairValueLabel(props.control.label, member.label),
      value: props.values[member.path] as number,
      min: member.min,
      max: member.max,
      step: member.step,
      defaultValue: defaultOf(member.path),
      onChange: (v: number) => DialStore.updateValue(props.panelId, member.path, v),
    });
    const slider = mountSlider(wrapper, sliderProps());
    return { wrapper, update: () => slider.update(sliderProps()), destroy: () => slider.destroy() };
  });
  let lock: HTMLButtonElement | undefined;
  let glyph: SVGElement | undefined;
  if (props.control.pair?.lock) {
    lock = element('button', 'dialkit-pair-lock');
    lock.type = 'button';
    lock.addEventListener('click', () => DialStore.updateValue(props.panelId, props.control.path, props.values[props.control.path] !== true));
  }
  if (valueSliders[0]) row.append(valueSliders[0].wrapper);
  // Without a lock its place stays empty, so the values line up with those of a pair that has one.
  row.append(lock ?? element('span', 'dialkit-pair-lock-space'));
  if (valueSliders[1]) row.append(valueSliders[1].wrapper);
  host.append(row);

  function render() {
    label.textContent = props.control.label;
    if (lock) {
      const locked = props.values[props.control.path] === true;
      lock.setAttribute('aria-label', lockButtonLabel(props.control.label));
      lock.title = lockButtonLabel(props.control.label);
      lock.setAttribute('aria-pressed', String(locked));
      glyph?.remove();
      glyph = icon(locked ? ICON_LOCK_CLOSED : ICON_LOCK_OPEN);
      lock.append(glyph);
    }
  }
  render();
  return {
    update(next) {
      props = next;
      render();
      for (const slider of valueSliders) slider.update();
    },
    destroy() {
      for (const slider of valueSliders) slider.destroy();
      row.remove();
    },
  };
}
