export const SCENE_SPEC = { light: ["光", { power: ["亮度", 1, 0, 2, 0.01] }] } as const;
export function dialConfig(spec: Record<string, readonly [string, Record<string, readonly unknown[]>]>) {
  return Object.fromEntries(Object.values(spec).map(([folder, items]) => [folder, Object.fromEntries(Object.values(items).map(([label, ...rest]) => [label, rest]))]));
}
