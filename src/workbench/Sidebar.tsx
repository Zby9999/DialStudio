// The sidebar's contents in the workbench: the initials bar on the left, one button per Subject, and the
// chosen Subject's Sections beside it (Ticket #12). A lone Subject gets no bar.
//
// Archived Subjects (Ticket #13) are left out of the bar and the sidebar; their values still apply on the page. The
// title bar has an archive button for the shown Subject, and the bar ends with an archived entry that lists the
// archived Subjects to restore. The bar stays while anything is archived, even with one Subject left, so the entry
// is always reachable.
import { useState, useSyncExternalStore } from 'react';
import { DialRoot } from '../components/DialRoot';
import { PlaybarSourceContext } from '../components/ReplayButton';
import { ICON_ARCHIVE } from '../icons';
import type { PlaybarSource } from '../playbar/replay';
import { DialStore, type PanelConfig } from '../store/DialStore';
import { keepChosenSubject, readChosenSubject, shownSubject, subjectInitials, type SidebarSubject } from './subjects';

/** The host page follows the system theme; the bar sits in a `.dialkit-root` of the same theme for the `--dial-*` variables. */
const THEME = 'system';
const subscribe = (listener: () => void) => DialStore.subscribeGlobal(listener);
const getPanels = () => DialStore.getPanels('panel');

/** The Subjects the bar lists, and those archived, each in the page's order. */
function sidebarSubjects(panels: readonly PanelConfig[]): { listed: SidebarSubject[]; archived: SidebarSubject[] } {
  const listed: SidebarSubject[] = [];
  const archived: SidebarSubject[] = [];
  for (const panel of panels) (panel.archived ? archived : listed).push({ id: panel.id, label: panel.name });
  return { listed, archived };
}

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function ArchiveIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICON_ARCHIVE.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/** `playbar`: the stage's play bar store, for the title bar's replay button (#58). */
export function WorkbenchSidebar({ playbar }: { playbar: PlaybarSource }) {
  const panels = useSyncExternalStore(subscribe, getPanels, getPanels);
  // The person's last choice, kept even while its Subject is off the page, so it comes back with it.
  const [chosen, setChosen] = useState(() => readChosenSubject(storage()));
  const [archivedOpen, setArchivedOpen] = useState(false);
  const { listed: subjects, archived } = sidebarSubjects(panels);
  const shown = shownSubject(subjects, chosen);
  const initials = subjectInitials(subjects);
  const archivedInitials = subjectInitials(archived);
  const showArchived = archivedOpen && archived.length > 0;

  const choose = (id: string) => {
    setChosen(id);
    // A Subject collapsed earlier opens with the click that picks it, so its controls are one click away.
    DialStore.setPanelOpen(id, true);
    keepChosenSubject(storage(), id);
  };
  const restore = (id: string) => {
    DialStore.setArchived(id, false);
    if (archived.length <= 1) setArchivedOpen(false);
    choose(id);
  };

  const archiveButton = shown === undefined ? null : (
    <button
      type="button"
      className="dialkit-toolbar-add"
      data-dialstudio-archive=""
      aria-label="归档"
      title="归档：从侧栏收起，值照常生效"
      onClick={() => {
        DialStore.setArchived(shown, true);
        // The sidebar moves to the first Subject left, and that becomes the choice, so restoring this one later
        // (from the command line, say) does not pull the sidebar back to it.
        const next = subjects.find((subject) => subject.id !== shown);
        if (next) choose(next.id);
      }}
    >
      <ArchiveIcon />
    </button>
  );

  return (
    <div className="dialstudio-sidebar-body">
      {(subjects.length > 1 || archived.length > 0) && (
        <nav className="dialkit-root dialstudio-subjects" data-theme={THEME} data-dialstudio-subjects="" aria-label="Subject">
          {subjects.map((subject) => (
            <button
              key={subject.id}
              type="button"
              className="dialstudio-subject"
              data-subject={subject.id}
              title={subject.label}
              aria-label={subject.label}
              aria-pressed={subject.id === shown}
              onClick={() => choose(subject.id)}
            >
              {initials.get(subject.id)}
            </button>
          ))}
          {archived.length > 0 && (
            <button
              type="button"
              className="dialstudio-subject dialstudio-archived-entry"
              data-dialstudio-archived=""
              title={`已归档（${archived.length}）`}
              aria-label={`已归档（${archived.length}）`}
              aria-expanded={showArchived}
              onClick={() => setArchivedOpen(!showArchived)}
            >
              {/* A glyph, not an SVG: a stroked path in this column made the host page's pixels differ from load to
                  load (scripts/test-appearance-browser.mjs compares screenshots exactly). */}
              ⋯
            </button>
          )}
          {showArchived && archived.map((subject) => (
            <button
              key={subject.id}
              type="button"
              className="dialstudio-subject dialstudio-archived-subject"
              data-archived-subject={subject.id}
              title={`恢复「${subject.label}」`}
              aria-label={`恢复「${subject.label}」`}
              onClick={() => restore(subject.id)}
            >
              {archivedInitials.get(subject.id)}
            </button>
          ))}
        </nav>
      )}
      <div className="dialstudio-sidebar-panel">
        {shown === undefined && archived.length > 0 ? (
          <p className="dialstudio-sidebar-note" data-dialstudio-all-archived="">所有 Subject 都已归档</p>
        ) : (
          <PlaybarSourceContext.Provider value={playbar}>
            <DialRoot mode="inline" theme={THEME} productionEnabled subject={shown} titleBarExtra={archiveButton} />
          </PlaybarSourceContext.Provider>
        )}
      </div>
    </div>
  );
}
