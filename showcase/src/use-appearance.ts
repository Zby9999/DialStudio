// The "Appearance" Subject in the showcase's pages (src/appearance.ts has the variables). The main page declares it;
// the other pages take its kept values without showing it, so the play bar's page, say, shows the tuned look too.
import { useEffect } from 'react';
import { useDialKit, type SubjectConfig } from 'mallestudio';
import themeCss from 'mallestudio/styles.css?raw';
import { appearanceConfig, appearanceCss, keptValues, readTheme, type AppearanceValues } from './appearance';
import { hostDocument } from './theme';

/** The Subject's key, and the name of its file in showcase/dialstudio/works/default/. */
export const APPEARANCE_SUBJECT = 'appearance';
const STYLE_ID = 'dialstudio-showcase-appearance';
const DEFAULTS = readTheme(themeCss);
const CONFIG = appearanceConfig(DEFAULTS) as SubjectConfig;

function setStyleSheet(doc: Document, css: string): void {
  let style = doc.getElementById(STYLE_ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = STYLE_ID;
    doc.head.append(style);
  }
  if (style.textContent !== css) style.textContent = css;
}

/** Lay the values over theme.css in this page and, in the workbench, in the host page (same origin, docs/adr/0004). */
function showAppearance(values: AppearanceValues): void {
  const css = appearanceCss(values);
  setStyleSheet(document, css);
  const host = hostDocument();
  if (host) setStyleSheet(host, css);
}

/** Declare the Subject and keep the look in step with it. */
export function useAppearanceSubject(): void {
  const values = useDialKit('Appearance', CONFIG, { id: APPEARANCE_SUBJECT }) as unknown as AppearanceValues;
  const css = appearanceCss(values);
  useEffect(() => showAppearance(values), [css]); // eslint-disable-line react-hooks/exhaustive-deps
}

// The store's Subject file bridge (src/store/DialStore.ts, SubjectFileBridge), at its global key in
// src/writer/protocol.ts. Only what this page uses; the showcase reaches it by that key, as the store does.
const SUBJECT_FILES_KEY = 'dialstudio.subjectFiles';
type Bridge = {
  read(subject: string): { values?: Record<string, unknown> } | null;
  subscribe(listener: (subject: string, file: { values?: Record<string, unknown> } | null) => void): () => void;
};

/**
 * A page without the Subject: show its kept values, and follow them when they change. Reads the Subject's file
 * through the dev server's bridge (the same one the store uses), so nothing is declared and the sidebar is unchanged.
 */
export function useKeptAppearance(): void {
  useEffect(() => {
    const bridge = (globalThis as Record<symbol, unknown>)[Symbol.for(SUBJECT_FILES_KEY)] as Bridge | undefined;
    if (!bridge) return;
    const follow = (file: { values?: Record<string, unknown> } | null) => showAppearance(keptValues(file, DEFAULTS));
    follow(bridge.read(APPEARANCE_SUBJECT));
    return bridge.subscribe((subject, file) => {
      if (subject === APPEARANCE_SUBJECT) follow(file);
    });
  }, []);
}
