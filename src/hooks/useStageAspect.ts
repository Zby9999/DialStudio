// The stage's aspect from React (Ticket #18): `useStageAspect("3:4")` while the component is mounted; null declares none.
import { declareStageAspect } from '../workbench/aspect';
import { useIsomorphicLayoutEffect } from './useIsomorphicLayoutEffect';

/** Give the workbench's stage a fixed aspect, width:height (`"3:4"`). A page opened directly is not affected. */
export function useStageAspect(aspect: string | null | undefined): void {
  // Before the page paints, so the stage takes the aspect with the page's first frame.
  useIsomorphicLayoutEffect(() => declareStageAspect(aspect), [aspect]);
}
