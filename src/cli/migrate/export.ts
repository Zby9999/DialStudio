// What `mallestudio migrate` reads about a DialKit project from its running page (issue #32): every panel the page
// registered, with its controls as DialKit parsed them, its defaults and its current values, and every DialKit entry
// the browser keeps in localStorage. The page itself is the only place that knows a config built at run time, and the
// browser the only place that holds the values tuned in it; the command reads neither (agents cannot reach a browser
// profile), so the person runs EXPORT_SCRIPT in the page's console and hands the file it saves to the command.
import fs from 'node:fs';
import { CommandError, isRecord, type Json } from '../subjects';

/** A control as DialKit 2.x describes it (its ControlMeta), folders with their children. */
export type ExportedControl = {
  type: 'slider' | 'toggle' | 'transition' | 'folder' | 'action' | 'select' | 'color' | 'image' | 'text' | 'pad';
  path: string;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  options?: (string | { value: string; label: string })[];
  placeholder?: string;
  children?: ExportedControl[];
};

export type ExportedPanel = {
  id: string;
  name: string;
  kind: string;
  controls: ExportedControl[];
  values: Record<string, Json>;
  defaults: Record<string, Json> | null;
};

export type DialKitExport = {
  panels: ExportedPanel[];
  /** localStorage entries under `dialkit:<id>`, parsed: `{ version: 1, values: { <path>: value } }`. */
  storage: Record<string, { values?: Record<string, Json> }>;
  /** The pages they came from. */
  urls: string[];
};

/**
 * Run in the console of the page that shows the DialKit panels (development, panels mounted). It saves
 * `dialkit-export.json` and copies nothing anywhere else. It only reads: the panels from DialKit's store, and the
 * `dialkit:*` entries of this origin's localStorage.
 */
export const EXPORT_SCRIPT = `(() => {
  const store = globalThis[Symbol.for('dialkit.v2.DialStore')];
  const storage = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('dialkit:') || key.endsWith(':thumbnails')) continue;
      try { storage[key] = JSON.parse(localStorage.getItem(key)); } catch {}
    }
  } catch {}
  const panels = store && typeof store.getPanels === 'function' ? store.getPanels() : [];
  const strip = (controls) => controls.map(({ type, path, label, min, max, step, options, placeholder, children }) =>
    ({ type, path, label, min, max, step, options, placeholder, children: children ? strip(children) : undefined }));
  const data = {
    format: 'dialkit-export', version: 1, url: location.href, exportedAt: new Date().toISOString(),
    panels: panels.map((panel) => ({ id: panel.id, name: panel.name, kind: panel.kind ?? 'panel', controls: strip(panel.controls),
      values: panel.values, defaults: store.defaultValues && store.defaultValues.get ? store.defaultValues.get(panel.id) ?? null : null })),
    storage,
  };
  if (typeof document !== 'undefined' && document.createElement) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    link.download = 'dialkit-export.json';
    link.click();
    console.log('[mallestudio] saved dialkit-export.json: ' + data.panels.length + ' panels, ' + Object.keys(storage).length + ' stored in this browser' +
      (data.panels.length ? '' : '. No DialKit panel is on this page: open the page that shows them (in development, with the panel switched on) and run this again.'));
  }
  return data;
})()`;

/** Read and merge export files: a later file's panel replaces an earlier one with the same id. */
export function readExports(files: string[]): DialKitExport {
  const panels = new Map<string, ExportedPanel>();
  const storage: DialKitExport['storage'] = {};
  const urls: string[] = [];
  for (const file of files) {
    let data: unknown;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new CommandError(`${file}: not a DialKit export (${error instanceof Error ? error.message : error}); make one with: mallestudio migrate --export-script`);
    }
    if (!isRecord(data) || data.format !== 'dialkit-export' || !Array.isArray(data.panels)) {
      throw new CommandError(`${file}: not a DialKit export; make one with: mallestudio migrate --export-script`);
    }
    if (typeof data.url === 'string') urls.push(data.url);
    for (const panel of data.panels as unknown[]) {
      if (!isRecord(panel) || typeof panel.id !== 'string' || !Array.isArray(panel.controls)) continue;
      panels.set(panel.id, {
        id: panel.id,
        name: typeof panel.name === 'string' ? panel.name : panel.id,
        kind: typeof panel.kind === 'string' ? panel.kind : 'panel',
        controls: panel.controls as unknown as ExportedControl[],
        values: isRecord(panel.values) ? panel.values : {},
        defaults: isRecord(panel.defaults) ? panel.defaults : null,
      });
    }
    if (isRecord(data.storage)) for (const [key, entry] of Object.entries(data.storage)) if (isRecord(entry)) storage[key] = entry as DialKitExport['storage'][string];
  }
  return { panels: [...panels.values()], storage, urls };
}

/**
 * A panel's controls without folders, in order, each with the folder it was in (null at the top; nested folders
 * joined with a space). DialKit shows a key in words (`ASCII 字符` as "A S C I I 字符", `cellSize` as "Cell Size"):
 * a folder is named as its key is written, and `written` is a control's own key as written.
 */
export function leaves(controls: ExportedControl[], folder: string | null = null): { control: ExportedControl; folder: string | null; written: string }[] {
  return controls.flatMap((control) => {
    const written = control.path.split('.').pop()!;
    return control.type === 'folder'
      ? leaves(control.children ?? [], folder === null ? written : `${folder} ${written}`)
      : [{ control, folder, written }];
  });
}
