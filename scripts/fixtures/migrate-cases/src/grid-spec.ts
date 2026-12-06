export const GRID_SPEC = { gap: ['间距', { x: ['横向', 8, 0, 32, 1], y: ['纵向', 4, 0, 32, 1] }] } as const;

export function gridConfig(spec: Record<string, readonly [string, Record<string, readonly [string, ...number[]]>]>) {
  return Object.fromEntries(Object.values(spec).map(([folder, items]) => [folder, Object.fromEntries(Object.values(items).map(([label, ...rest]) => [label, rest]))]));
}
