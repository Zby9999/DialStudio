// Production stands in for src/playbar/page.ts (tsup.config.ts): the clock plays, no bar is drawn.
import { PlaybarStore, type PlaybarEntry } from '../playbar/store';

export function attachPlaybar(entry: PlaybarEntry): () => void {
  return PlaybarStore.register(entry);
}
