// Production stands in for src/store/label-check.ts (tsup.config.ts): labels are checked in development only.
import type { ControlMeta } from '../store/DialStore';

export function labelErrors(_id: string, _name: string, _controls: ControlMeta[]): string[] {
  return [];
}
