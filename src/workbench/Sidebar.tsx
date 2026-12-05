// The sidebar's contents in the workbench: the initials bar on the left, one button per Subject, and the
// chosen Subject's Sections beside it (Ticket #12). A lone Subject gets no bar.
//
// Archived Subjects (Ticket #13) are left out of the bar and the sidebar; their values still apply on the page.
// Archiving and restoring are `dialstudio archive|restore` only (#77, docs/adr/0003): the sidebar has no entry for
// either. With every Subject archived the sidebar is empty, as for a page with no Subjects.
import { useState, useSyncExternalStore } from 'react';
import { DialRoot } from '../components/DialRoot';
import { PlaybarSourceContext } from '../components/ReplayButton';
import type { PlaybarSource } from '../playbar/replay';
import { DialStore, type PanelConfig } from '../store/DialStore';
import { keepChosenSubject, readChosenSubject, shownSubject, subjectInitials, type SidebarSubject } from './subjects';

/** The host page follows the system theme; the bar sits in a `.dialkit-root` of the same theme for the `--dial-*` variables. */
const THEME = 'system';
const subscribe = (listener: () => void) => DialStore.subscribeGlobal(listener);
const getPanels = () => DialStore.getPanels('panel');

/** The Subjects the bar lists, in the page's order: every one not archived. */
function sidebarSubjects(panels: readonly PanelConfig[]): SidebarSubject[] {
  return panels.filter((panel) => !panel.archived).map((panel) => ({ id: panel.id, label: panel.name }));
}

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** `playbar`: the stage's play bar store, for the title bar's replay button (#58). */
export function WorkbenchSidebar({ playbar }: { playbar: PlaybarSource }) {
  const panels = useSyncExternalStore(subscribe, getPanels, getPanels);
  // The person's last choice, kept even while its Subject is off the page, so it comes back with it.
  const [chosen, setChosen] = useState(() => readChosenSubject(storage()));
  const subjects = sidebarSubjects(panels);
  const shown = shownSubject(subjects, chosen);
  const initials = subjectInitials(subjects);
  // Every Subject on the page archived: show none of them (DialRoot with no `subject` would show them all).
  const allArchived = subjects.length === 0 && panels.length > 0;

  const choose = (id: string) => {
    setChosen(id);
    // A Subject collapsed earlier opens with the click that picks it, so its controls are one click away.
    DialStore.setPanelOpen(id, true);
    keepChosenSubject(storage(), id);
  };

  return (
    <div className="dialstudio-sidebar-body">
      {subjects.length > 1 && (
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
        </nav>
      )}
      <div className="dialstudio-sidebar-panel">
        {!allArchived && (
          <PlaybarSourceContext.Provider value={playbar}>
            <DialRoot mode="inline" theme={THEME} productionEnabled subject={shown} />
          </PlaybarSourceContext.Provider>
        )}
      </div>
    </div>
  );
}
