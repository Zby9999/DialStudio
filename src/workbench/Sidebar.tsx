// The sidebar's contents in the workbench: the initials bar on the left, one button per Subject, and the
// chosen Subject's Sections beside it (Ticket #12). A lone Subject gets no bar.
//
// Archived Subjects (Ticket #13) are left out of the bar and the sidebar; their values still apply on the page.
// Archiving and restoring are `dialstudio archive|restore` only (#77, docs/adr/0003): the sidebar has no entry for
// either. With every Subject archived the sidebar is empty, as for a page with no Subjects.
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { DialRoot } from '../components/DialRoot';
import { PlaybarSourceContext } from '../components/ReplayButton';
import type { PlaybarSource } from '../playbar/replay';
import { DialStore, type PanelConfig } from '../store/DialStore';
import { keepChosenSubject, readChosenSubject, shownSubject, subjectInitials, type SidebarSubject } from './subjects';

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

/**
 * The host's collapse button, moved into the panel's title bar as its last square button, so it sits at the
 * right end of the (sticky) tool row. It goes back to the host's header when the panel goes, so the sidebar can
 * always be collapsed.
 */
function CollapseSlot({ button }: { button: HTMLButtonElement }) {
  const slot = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const home = button.parentNode;
    slot.current!.append(button);
    return () => {
      home?.appendChild(button);
    };
  }, [button]);
  return <span ref={slot} className="dialstudio-collapse-slot" />;
}

/** Where the opened column goes: on the initials' right edge and top, fixed, to reach out of the sidebar. */
function placeNames(nav: HTMLElement) {
  const box = nav.getBoundingClientRect();
  const view = nav.ownerDocument.defaultView;
  nav.style.setProperty('--dialstudio-names-right', `${(view?.innerWidth ?? box.right) - box.right}px`);
  nav.style.setProperty('--dialstudio-names-top', `${box.top}px`);
  nav.style.setProperty('--dialstudio-names-from', `${box.width}px`);
}

/**
 * `playbar`: the stage's play bar store, for the title bar's replay button (#58). `collapse`: the host's collapse
 * button, shown at the right end of the title bar.
 */
export function WorkbenchSidebar({ playbar, collapse, onSubject }: {
  playbar: PlaybarSource;
  collapse: HTMLButtonElement;
  onSubject?: (id?: string) => void;
}) {
  const panels = useSyncExternalStore(subscribe, getPanels, getPanels);
  // The person's last choice, kept even while its Subject is off the page, so it comes back with it.
  const [chosen, setChosen] = useState(() => readChosenSubject(storage()));
  const subjects = sidebarSubjects(panels);
  const shown = shownSubject(subjects, chosen);
  useLayoutEffect(() => onSubject?.(shown), [shown, onSubject]);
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
        <nav className="dialkit-root dialstudio-subjects" data-dialstudio-subjects="" aria-label="Subject" onPointerEnter={(e) => placeNames(e.currentTarget)}>
          {/* Holds the column's width while its buttons are opened out of it: their initials, unseen. */}
          <div className="dialstudio-subjects-sizer" aria-hidden="true">
            {subjects.map((subject) => <span key={subject.id} className="dialstudio-subject">{initials.get(subject.id)}</span>)}
          </div>
          {/* Hovering the column opens these same buttons to the left, over the stage, to their full names. */}
          <div className="dialstudio-subjects-list">
            {subjects.map((subject) => (
              <button
                key={subject.id}
                type="button"
                className="dialstudio-subject"
                data-subject={subject.id}
                aria-label={subject.label}
                aria-pressed={subject.id === shown}
                onClick={() => choose(subject.id)}
              >
                <span className="dialstudio-subject-initials">{initials.get(subject.id)}</span>
                <span className="dialstudio-subject-name" aria-hidden="true">{subject.label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}
      <div className="dialstudio-sidebar-panel">
        {!allArchived && (
          <PlaybarSourceContext.Provider value={playbar}>
            <DialRoot mode="inline" productionEnabled subject={shown} toolsOnly toolbarEnd={<CollapseSlot button={collapse} />} />
          </PlaybarSourceContext.Provider>
        )}
      </div>
    </div>
  );
}
