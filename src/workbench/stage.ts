import { isDevDefault } from '../env';
import type { PlaybarStoreType } from '../playbar/store';
import { startHttpSourceWriter } from '../writer/client';
import { PLAYBAR_STORE_KEY, STAGE_ATTRIBUTE } from './protocol';

/** Includes read-only previews. Only a Stage can connect a writer. */
export function isInWorkbench(): boolean {
  return isDevDefault && (isInStage() || frameHas('data-dialstudio-preview'));
}

/** This document is the page in a workbench's stage. */
export function isInStage(): boolean {
  return frameHas(STAGE_ATTRIBUTE);
}

function frameHas(attribute: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return !!window.frameElement?.hasAttribute(attribute);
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
