import type { DialStore } from '../store/DialStore';
import type { SeedTarget } from '../store/variant-edits';
import { parseStageAspect } from './aspect';
import { createVariants } from './variants';
import { variantRenderer } from './variant-renderer';

/** Track the chosen Subject's Seed. The strip stays available while tuning a
 * different Subject that has no Seed of its own. */
export function bindVariants(stage: HTMLIFrameElement, area: HTMLElement, tools: HTMLElement, store: typeof DialStore) {
  let chosen: string | undefined;
  let active: SeedTarget | undefined;
  let view: ReturnType<typeof createVariants> | undefined;
  let renderer: ReturnType<typeof variantRenderer> | undefined;
  let release: (() => void) | undefined;
  let stopValues: (() => void) | undefined;
  let frame = 0;
  let destroyed = false;

  function unmount() {
    view?.destroy();
    renderer?.destroy();
    view = undefined;
    renderer = undefined;
    active = undefined;
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function show() {
    const seeds = store.getSeeds().filter(({ id }) => !store.getPanel(id)?.archived);
    const target = seeds.find(({ id }) => id === chosen) ?? seeds.find(({ id }) => id === active?.id) ?? seeds[0];
    if (!target) return unmount();
    const { id, path, value } = target;
    if (!view || id !== active?.id || path !== active.path) {
      unmount();
      renderer = variantRenderer(stage, tools, seed => store.variantValues(id, seed));
      view = createVariants(area.ownerDocument, {
        render: renderer.render, preview: renderer.preview,
        select(seed) {
          store.updateValue(id, path, seed);
          // A missing default in a legacy file can block selection without a notification.
          if (store.getValue(id, path) !== seed) show();
        },
        gesture(held) {
          release?.();
          release = held ? store.holdControl(id, path) : undefined;
        },
      });
      area.append(view.element);
    }
    active = target;
    const fixed = parseStageAspect(area.dataset.aspect);
    const aspect = fixed ?? (stage.clientWidth / stage.clientHeight || 1);
    // In a fluid stage the strip itself determines the aspect. Changing its
    // height on either side of 1:1 would make a near-square stage oscillate.
    if (Number.isFinite(aspect)) view.update(value, aspect, target.label, target.hint, fixed !== null);
  }

  function changed() {
    if (destroyed) return;
    // An undo followed immediately by input must see the new Seed before the next paint.
    show();
    requestRefresh();
  }

  function requestRefresh() {
    if (!frame && active) frame = requestAnimationFrame(() => {
      frame = 0;
      renderer?.refresh();
    });
  }

  function subscribe() {
    stopValues?.();
    const ids = store.getPanels('panel').map(panel => panel.id);
    stopValues = store.subscribeSubjects(ids, changed);
    changed();
  }

  const observer = new ResizeObserver(() => {
    if (destroyed) return;
    show();
    renderer?.refresh();
  });
  observer.observe(stage);
  const unsubscribe = store.subscribeGlobal(subscribe);
  const stopGeneration = store.subscribeVariantGeneration?.(requestRefresh);
  subscribe();
  return {
    choose(id?: string) {
      chosen = id;
      show();
    },
    destroy() {
      destroyed = true;
      observer.disconnect();
      unsubscribe();
      stopGeneration?.();
      stopValues?.();
      unmount();
    },
  };
}
