import { useDialKit } from 'dialkit';
import { gridConfig, GRID_SPEC } from './grid-spec';

/** A panel whose config a function builds from a spec. */
export function Grid() {
  const v = useDialKit('网格', gridConfig(GRID_SPEC), { id: 'grid', persist: true });
  return <div style={{ columnGap: v.间距.横向, rowGap: v.间距.纵向 }} />;
}
