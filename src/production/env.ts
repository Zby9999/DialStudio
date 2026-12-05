// The production entries' build environment (tsup.config.ts swaps it in for src/env.ts): always production,
// so every development-only branch is dead code the build drops.
export const isDevDefault = false;
