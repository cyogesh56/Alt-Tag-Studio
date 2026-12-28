// A side panel that can be resized, collapsed and reset, remembered between sessions.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { readJson, writeJson } from '../lib/storage';
import { cn } from '../lib/utils';

interface PanelConfig {
  id: string;
  initial: number;
  min: number;
  max: number;
  /** Below this window width the panel collapses by itself. */
  collapseBelow: number;
}

export function useSidePanel({ id, initial, min, max, collapseBelow }: PanelConfig) {
  const [width, setWidthState] = useState(() => Math.min(max, Math.max(min, readJson(`panel:${id}:width`, initial))));
  const [userCollapsed, setUserCollapsed] = useState(() => readJson(`panel:${id}:collapsed`, false));
  const [narrow, setNarrow] = useState(() => window.innerWidth < collapseBelow);
  // Lets someone open the panel anyway while the window is narrow.
  const [openedWhileNarrow, setOpenedWhileNarrow] = useState(false);

  useEffect(() => {
    const mq = matchMedia(`(max-width: ${collapseBelow - 1}px)`);
    const onChange = () => { setNarrow(mq.matches); setOpenedWhileNarrow(false); };
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [collapseBelow]);

  const collapsed = narrow ? !openedWhileNarrow : userCollapsed;
  const setCollapsed = useCallback((next: boolean) => {
    if (narrow) setOpenedWhileNarrow(!next);
    else {
      setUserCollapsed(next);
      writeJson(`panel:${id}:collapsed`, next);
    }
  }, [narrow, id]);
  const setWidth = useCallback((w: number) => {
    const next = Math.round(Math.min(max, Math.max(min, w)));
    setWidthState(next);
    writeJson(`panel:${id}:width`, next);
  }, [id, min, max]);

  return { id, width, setWidth, collapsed, setCollapsed, toggle: () => setCollapsed(!collapsed), min, max, initial };
}
export type SidePanelState = ReturnType<typeof useSidePanel>;

interface SidePanelProps {
  panel: SidePanelState;
  side: 'left' | 'right';
  label: string;
  /** Width kept when collapsed (0 hides the panel). */
  railWidth?: number;
  /** Space the rest of the window always keeps. */
  reserve: number;
  className?: string;
  children: React.ReactNode;
}

export const SidePanel: React.FC<SidePanelProps> = ({ panel, side, label, railWidth = 0, reserve, className, children }) => {
  const [dragging, setDragging] = useState(false);
  const start = useRef({ x: 0, width: 0 });
  const { width, collapsed, min, max, initial } = panel;
  const dir = side === 'left' ? 1 : -1;
  const hidden = collapsed && railWidth === 0;
  const openWidth = `min(${width}px, max(200px, 100vw - ${reserve}px))`;

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, width: collapsed ? railWidth : width };
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    const next = start.current.width + (e.clientX - start.current.x) * dir;
    // Dragging well past the minimum folds the panel; dragging back opens it.
    if (next < min * 0.6) { if (!collapsed) panel.setCollapsed(true); }
    else {
      if (collapsed) panel.setCollapsed(false);
      panel.setWidth(next);
    }
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 64 : 16;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (collapsed) panel.setCollapsed(false);
      else panel.setWidth(width + (e.key === 'ArrowRight' ? step : -step) * dir);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      panel.toggle();
    } else if (e.key === 'Home') { e.preventDefault(); panel.setWidth(min); }
    else if (e.key === 'End') { e.preventDefault(); panel.setWidth(max); }
  };

  const Frame = side === 'left' ? 'aside' : 'section';
  return (
    <Frame
      aria-label={label[0].toUpperCase() + label.slice(1)}
      className={cn('relative flex h-full shrink-0', side === 'right' && 'flex-row-reverse', !dragging && 'transition-[width] duration-[240ms] ease-out')}
      style={{ width: collapsed ? railWidth : openWidth }}
    >
      <div inert={hidden} className={cn('h-full w-full min-w-0 overflow-hidden', className)}>
        {/* Content keeps its open width while the panel slides, so nothing reflows mid-animation. */}
        <div className="h-full" style={{ width: collapsed && railWidth ? railWidth : openWidth }}>{children}</div>
      </div>
      {!hidden && (
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={`Resize ${label}`}
          aria-valuenow={collapsed ? railWidth : width}
          aria-valuemin={railWidth || min}
          aria-valuemax={max}
          title="Drag to resize. Double-click to reset."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
          onDoubleClick={() => { panel.setCollapsed(false); panel.setWidth(initial); }}
          onKeyDown={onKeyDown}
          className={cn('group absolute inset-y-0 z-20 w-2 cursor-col-resize outline-none', side === 'left' ? '-right-1' : '-left-1')}
        >
          <div className={cn('mx-auto h-full w-px bg-line transition-[width,background-color] duration-150 group-hover:w-0.5 group-hover:bg-control group-focus-visible:w-1 group-focus-visible:bg-accent-ink', dragging && 'w-0.5 bg-accent-ink')} />
        </div>
      )}
    </Frame>
  );
};
