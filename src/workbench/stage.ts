import type { PlaybarStoreType } from '../playbar/store';
import { startHttpSourceWriter } from '../writer/client';
import { PLAYBAR_STORE_KEY, STAGE_ATTRIBUTE } from './protocol';

/** This document is the page in a workbench's stage. */
export function isInStage(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return !!window.frameElement?.hasAttribute(STAGE_ATTRIBUTE);
  } catch {
    // A cross-origin parent: not a workbench (it is same-origin by design).
    return false;
  }
}

// In a stage the toolbar lives in the host document. The stage still owns
// the configured writer and the Work selection for its page.
export function connectStageWriter(): void {
  if (isInStage()) startHttpSourceWriter();
}

export function pagePlaybar(win: Window): PlaybarStoreType | null {
  return (win as unknown as Record<symbol, PlaybarStoreType | undefined>)[Symbol.for(PLAYBAR_STORE_KEY)] ?? null;
}
