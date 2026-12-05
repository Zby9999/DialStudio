import { STAGE_ATTRIBUTE } from './protocol';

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
