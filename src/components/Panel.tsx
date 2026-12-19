import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { DialStore, PanelConfig } from '../store/DialStore';
import { ControlRenderer } from './ControlRenderer';
import { Folder } from './Folder';
import { SourceActions } from './SourceActions';

interface PanelProps {
  panel: PanelConfig;
  defaultOpen?: boolean;
  inline?: boolean;
  onOpenChange?: (open: boolean) => void;
  variant?: 'root' | 'section';
  toolbarExtra?: ReactNode;
  /** No title, and Save changes and Copy prompt as square icon buttons (the workbench sidebar). */
  toolsOnly?: boolean;
}

export function Panel({ panel, defaultOpen = true, inline = false, onOpenChange, variant = 'root', toolbarExtra, toolsOnly = false }: PanelProps) {
  const subscribe = useCallback(
    (callback: () => void) => DialStore.subscribe(panel.id, callback),
    [panel.id]
  );
  const getSnapshot = useCallback(
    () => DialStore.getValues(panel.id),
    [panel.id]
  );
  const getOpenSnapshot = useCallback(
    () => DialStore.getPanelOpen(panel.id),
    [panel.id]
  );

  // Subscribe to panel value changes
  const values = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // The store owns open/collapsed state so it can be driven programmatically.
  const storeOpen = useSyncExternalStore(subscribe, getOpenSnapshot, getOpenSnapshot);
  const isOpen = storeOpen ?? defaultOpen;

  useEffect(() => {
    DialStore.initPanelOpen(panel.id, defaultOpen);
  }, [panel.id, defaultOpen]);

  const handleOpenChange = useCallback((open: boolean) => {
    DialStore.setPanelOpen(panel.id, open);
    onOpenChange?.(open);
  }, [onOpenChange, panel.id]);

  // HMR can publish a value snapshot before the parent has rendered the
  // matching declaration. Never render a removed slider with no value.
  const current = DialStore.getPanel(panel.id) ?? panel;
  const renderControls = () => (
    <>
      {panel.labelErrors?.length ? (
        <ul className="dialkit-label-errors" role="alert" data-dialstudio-label-errors="">
          {panel.labelErrors.map((error) => <li key={error}>{error}</li>)}
        </ul>
      ) : null}
      <ControlRenderer panelId={panel.id} controls={current.controls} values={values} />
    </>
  );

  // Save changes (while mallestudio/vite is connected) and Copy prompt.
  const toolbar = (
    <>
      <SourceActions panelId={panel.id} hookName="useDialKit" layout={toolsOnly ? 'dock' : 'toolbar'} />
      {toolbarExtra}
    </>
  );

  if (variant === 'section') {
    return (
      <Folder title={panel.name} open={isOpen} onOpenChange={handleOpenChange} toolbar={toolbar}>
        {renderControls()}
      </Folder>
    );
  }

  return (
    <div className="dialkit-panel-wrapper">
      <Folder title={panel.name} open={isOpen} isRoot={true} inline={inline} hideTitle={toolsOnly} onOpenChange={handleOpenChange} toolbar={toolbar}>
        {renderControls()}
      </Folder>
    </div>
  );
}
