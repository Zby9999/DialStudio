type Spec = Record<string, readonly [string, Record<string, readonly [string, ...unknown[]]>]>;

/** The panel's config, keyed by the labels: built from the spec at run time. */
export function sceneConfig(spec: Spec) {
  return Object.fromEntries(Object.values(spec).map(([folder, items]) => [folder, Object.fromEntries(Object.values(items).map(([label, ...rest]) => [label, rest.length === 1 ? rest[0] : rest]))]));
}
