// The stage's aspect from React (Ticket #18): `useStageAspect("3:4")` while the component is mounted; null declares none.
import { useEffect, useLayoutEffect } from 'react';
import { declareStageAspect, type StageAspect } from '../workbench/aspect';

// Before the page paints, so the stage takes the aspect with the page's first frame; no layout effect on a server.
const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Give the workbench's stage a fixed aspect, width:height (`"3:4"`) or width / height (`0.75`). A page opened directly is not affected. */
export function useStageAspect(aspect: StageAspect | null | undefined): void {
  useClientLayoutEffect(() => declareStageAspect(aspect), [aspect]);
}
