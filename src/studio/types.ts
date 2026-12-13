/** A page address may be shared by Works with independent current values. */
export type StudioWork = { id: string; title: string; url: string; aspect?: string };
export type StudioManifest = { works: StudioWork[] };
