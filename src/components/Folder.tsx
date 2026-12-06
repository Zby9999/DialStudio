import { activateOnKey } from '../control-keyboard';
import { COLLAPSED_PANEL_SIZE, PANEL_WIDTH } from '../panel-drag';
import { createPanelSectionTransition, measurePanelHeight, observePanelHeader } from '../panel-size';
import { useState, useRef, useEffect, useLayoutEffect, ReactNode } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { iconClass, iconMarkup } from '../dial-icon';

interface FolderProps {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  isRoot?: boolean;
  inline?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  toolbar?: ReactNode;
  panelHeightOffset?: number;
  /** An inline root with no title row: its header is the toolbar alone. */
  hideTitle?: boolean;
}

export function Folder({ title, children, open, defaultOpen = true, isRoot = false, inline = false, onOpenChange, toolbar, panelHeightOffset = 0, hideTitle = false }: FolderProps) {
  const [localOpen, setIsOpen] = useState(defaultOpen);
  // A new default takes over at once; until it changes again, opening and closing is the person's. (A Section whose
  // `collapsed` changes in its Subject file, even one arriving just after the page loaded the file as it was.)
  const [prevDefaultOpen, setPrevDefaultOpen] = useState(defaultOpen);
  if (prevDefaultOpen !== defaultOpen) {
    setPrevDefaultOpen(defaultOpen);
    setIsOpen(defaultOpen);
  }
  const isOpen = open ?? localOpen;
  const isCollapsed = !isOpen;
  const contentRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  const sectionTransition = useRef<ReturnType<typeof createPanelSectionTransition> | null>(null);
  const isSection = !isRoot && !!toolbar;
  const [contentHeight, setContentHeight] = useState<number | undefined>(undefined);
  const [windowHeight, setWindowHeight] = useState(typeof window !== 'undefined' ? window.innerHeight : 800);

  useLayoutEffect(() => {
    if (!isSection || !sectionRef.current) return;
    const transition = createPanelSectionTransition(sectionRef.current, isOpen);
    sectionTransition.current = transition;
    return () => { transition.destroy(); sectionTransition.current = null; };
  }, [isSection]);

  useLayoutEffect(() => { sectionTransition.current?.setOpen(isOpen); }, [isOpen]);

  useEffect(() => {
    if (!isRoot) return;
    const onResize = () => setWindowHeight(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isRoot]);

  // Track content height for explicit panel sizing (no height: 'auto')
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const stopHeader = observePanelHeader(el);
    const ro = new ResizeObserver(() => {
      if (isOpen) {
        const h = measurePanelHeight(el);
        setContentHeight(prev => prev === h ? prev : h);
      }
    });
    ro.observe(el);
    return () => { ro.disconnect(); stopHeader(); };
  }, [isOpen]);

  const handleToggle = () => {
    if (inline && isRoot) return;
    const next = !isOpen;
    setIsOpen(next);
    onOpenChange?.(next);
  };

  const folderContent = (
    <div
      ref={isRoot ? contentRef : isSection ? sectionRef : undefined}
      // With no title row, the panel still carries its Subject's name for assistive tech (and tests).
      role={isRoot && inline && hideTitle ? 'region' : undefined}
      aria-label={isRoot && inline && hideTitle ? title : undefined}
      className={`dialkit-folder ${isRoot ? 'dialkit-folder-root' : toolbar ? 'dialkit-folder-section' : ''}`}
      data-open={String(isOpen)}
    >
      <div className={`dialkit-folder-header ${isRoot ? 'dialkit-panel-header' : ''}`} onClick={handleToggle}>
        {!(isRoot && inline && hideTitle) && <div className="dialkit-folder-header-top" role={inline && isRoot ? undefined : "button"} tabIndex={inline && isRoot ? undefined : 0} aria-label={title} aria-expanded={isOpen} onKeyDown={(e) => activateOnKey(e, handleToggle)}>
          {isRoot ? (
            isOpen && (
              <div className="dialkit-folder-title-row">
                <span className="dialkit-folder-title dialkit-folder-title-root">
                  {title}
                </span>
              </div>
            )
          ) : (
            <div className="dialkit-folder-title-row">
              <span className="dialkit-folder-title">
                {title}
              </span>
            </div>
          )}
          {isRoot && !inline && (
            <svg className={iconClass('dialkit-panel-icon')} viewBox="0 0 16 16" aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconMarkup(isOpen ? 'close' : 'panel') }} />
          )}
          {!isRoot && (
            <motion.svg className={iconClass('dialkit-folder-icon')} viewBox="0 0 16 16" aria-hidden="true" initial={false} animate={{ rotate: isOpen ? 180 : 0 }} transition={{ type: 'spring', visualDuration: 0.35, bounce: 0.15 }} dangerouslySetInnerHTML={{ __html: iconMarkup('chevron') }} />
          )}
        </div>}

        {isSection ? (
          <div className="dialkit-panel-section-toolbar-clip">
            <div className="dialkit-panel-section-toolbar" onClick={(e) => e.stopPropagation()}>{toolbar}</div>
          </div>
        ) : toolbar && isOpen ? (
          <div className="dialkit-panel-toolbar" onClick={(e) => e.stopPropagation()}>{toolbar}</div>
        ) : null}
      </div>

      {isSection ? (
        <div className="dialkit-folder-content">
          <div className="dialkit-folder-inner">{children}</div>
        </div>
      ) : <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            className="dialkit-folder-content"
            initial={isRoot ? undefined : { height: 0 }}
            animate={isRoot ? undefined : { height: 'auto' }}
            exit={isRoot ? undefined : { height: 0 }}
            transition={isRoot ? undefined : { type: 'spring', visualDuration: 0.35, bounce: 0.1 }}
          >
            <div className="dialkit-folder-inner">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>}
    </div>
  );

  if (isRoot) {
    if (inline) {
      return (
        <div className="dialkit-panel-inner dialkit-panel-inline">
          {folderContent}
        </div>
      );
    }

    const panelStyle = isOpen
      ? { width: PANEL_WIDTH, height: contentHeight !== undefined ? Math.min(contentHeight + panelHeightOffset, windowHeight - 32) : 'auto' as const, borderRadius: 14, boxShadow: 'var(--dial-shadow)', cursor: undefined as string | undefined, overflowY: 'auto' as const }
      : { width: COLLAPSED_PANEL_SIZE, height: COLLAPSED_PANEL_SIZE, borderRadius: '50%', boxSizing: 'border-box' as const, boxShadow: 'var(--dial-shadow-collapsed)', overflow: 'hidden' as const, cursor: 'pointer' as const };

    return (
      <motion.div
        className="dialkit-panel-inner"
        tabIndex={-1}
        style={panelStyle}
        onClick={!isOpen ? handleToggle : undefined}
        data-collapsed={isCollapsed}
        whileTap={!isOpen ? { scale: 0.9 } : undefined}
        transition={{ type: 'spring', visualDuration: 0.15, bounce: 0.3 }}
      >
        {folderContent}
      </motion.div>
    );
  }

  return folderContent;
}
