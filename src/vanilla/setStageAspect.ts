// The stage's aspect from plain JavaScript (Ticket #18): `setStageAspect("3:4")`, until `destroy()`.
import { declareStageAspect, type StageAspect } from '../workbench/aspect';

/** Give the workbench's stage a fixed aspect, width:height (`"3:4"`) or width / height (`0.75`), until `destroy()`. A page opened directly is not affected. */
export function setStageAspect(aspect: StageAspect): { destroy(): void } {
  return { destroy: declareStageAspect(aspect) };
}
