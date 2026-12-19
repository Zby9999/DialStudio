// Playback belongs in the play bar (GLOSSARY: Play bar), or for replay only the workbench's own title bar button (#58),
// never in a sidebar button a page declares (Ticket #24). Agents kept
// making "replay" a button; these names are refused when a button is declared in code, labelled in a
// Subject's file, or added with `mallestudio add`. Shared by the page and the command line, so both agree.

const WORDS = ['播放', '暂停', '继续', '重播', 'replay', 'play', 'pause'];

/**
 * A button name made only of playback words: 播放, 暂停, 继续, 重播, replay, play, pause, alone or run together
 * ("PlayPause", "播放/暂停", "继续播放"). Case, spaces and separators (`_ - / 、 & + |`) are ignored. A name that
 * only contains one ("playSpeed", "display") is not playback.
 */
export function isPlaybackName(name: string): boolean {
  const text = name.toLowerCase().replace(/[\s_\-/、&+|]+/g, '');
  if (!text) return false;
  // Can `text` from `at` on be split into playback words?
  const memo = new Map<number, boolean>();
  const splits = (at: number): boolean => {
    if (at === text.length) return true;
    let known = memo.get(at);
    if (known === undefined) {
      known = WORDS.some((word) => text.startsWith(word, at) && splits(at + word.length));
      memo.set(at, known);
    }
    return known;
  };
  return splits(0);
}

/** What to do instead, the end of every refusal. */
export const PLAYBACK_BUTTON_REFUSAL = 'a play, pause or replay button belongs in the play bar at the bottom of the stage, not in the sidebar: use usePlaybar / createPlaybar (or usePlaybarReplay / createPlaybarReplay for a page that can only start over, which puts replay in the title bar)';
