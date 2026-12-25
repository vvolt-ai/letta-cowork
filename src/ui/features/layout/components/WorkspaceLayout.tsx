import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

interface WorkspaceLayoutProps {
  sidebar: ReactNode;
  chat: ReactNode;
  activity?: ReactNode | null;
  activityWidthClassName?: string;
  resizableActivity?: boolean;
  activityExpanded?: boolean;
  sidebarWidth?: number;
  minSidebarWidth?: number;
  maxSidebarWidth?: number;
  onSidebarWidthChange?: (width: number) => void;
}

const DEFAULT_LAYOUT_SIDEBAR_WIDTH = 260;

export function WorkspaceLayout({
  sidebar,
  chat,
  activity,
  activityWidthClassName = "lg:w-[280px] xl:w-[300px]",
  resizableActivity = false,
  activityExpanded = false,
  sidebarWidth = DEFAULT_LAYOUT_SIDEBAR_WIDTH,
  minSidebarWidth = 220,
  maxSidebarWidth = 420,
  onSidebarWidthChange,
}: WorkspaceLayoutProps) {
  const dragStateRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const resizeHandleRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [activityWidth, setActivityWidth] = useState<number>();
  const activityDrag = useRef<{ x: number; width: number; id: number } | null>(null);
  const clampActivity = (width: number) => Math.min(Math.max(240, Math.floor(Math.min(window.innerWidth * 0.62, window.innerWidth - sidebarWidth - 280))), Math.max(240, width));
  const stopActivityResize = () => { activityDrag.current = null; document.body.removeAttribute('data-right-panel-dragging'); };
  useEffect(() => () => document.body.removeAttribute('data-right-panel-dragging'), [resizableActivity]);

  const handlePointerMove = useCallback((event: PointerEvent) => {
    if (!dragStateRef.current || !onSidebarWidthChange) return;
    const delta = event.clientX - dragStateRef.current.startX;
    const nextWidth = Math.min(
      maxSidebarWidth,
      Math.max(minSidebarWidth, dragStateRef.current.startWidth + delta),
    );
    onSidebarWidthChange(nextWidth);
  }, [maxSidebarWidth, minSidebarWidth, onSidebarWidthChange]);

  const stopResizing = useCallback(() => {
    dragStateRef.current = null;
    if (resizeHandleRef.current && activePointerIdRef.current !== null) {
      resizeHandleRef.current.releasePointerCapture(activePointerIdRef.current);
    }
    resizeHandleRef.current = null;
    activePointerIdRef.current = null;
    document.body.style.cursor = "";
    window.removeEventListener("pointermove", handlePointerMove);
    window.removeEventListener("pointerup", stopResizing);
  }, [handlePointerMove]);

  useEffect(() => {
    return () => {
      dragStateRef.current = null;
      if (resizeHandleRef.current && activePointerIdRef.current !== null) {
        resizeHandleRef.current.releasePointerCapture(activePointerIdRef.current);
      }
      resizeHandleRef.current = null;
      activePointerIdRef.current = null;
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopResizing);
    };
  }, [handlePointerMove, stopResizing]);

  const startResizing = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!onSidebarWidthChange) return;
    event.preventDefault();
    dragStateRef.current = { startX: event.clientX, startWidth: sidebarWidth };
    resizeHandleRef.current = event.currentTarget;
    activePointerIdRef.current = event.pointerId;
    resizeHandleRef.current.setPointerCapture(event.pointerId);
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResizing);
  }, [handlePointerMove, onSidebarWidthChange, sidebarWidth, stopResizing]);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[var(--color-bg-100)] text-ink-900">
      <aside
        className="flex shrink-0 bg-[var(--color-sidebar)] shadow-[inset_-1px_0_0_rgba(15,23,42,0.06)]"
        style={{ width: `${sidebarWidth}px` }}
      >
        {sidebar}
      </aside>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        aria-valuenow={Math.round(sidebarWidth)}
        aria-valuemin={minSidebarWidth}
        aria-valuemax={maxSidebarWidth}
        tabIndex={0}
        className="relative flex w-1 shrink-0 cursor-col-resize items-stretch"
        onPointerDown={startResizing}
        onKeyDown={(event) => {
          if (!onSidebarWidthChange) return;
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const delta = event.key === "ArrowLeft" ? -10 : 10;
            const nextWidth = Math.min(
              maxSidebarWidth,
              Math.max(minSidebarWidth, sidebarWidth + delta),
            );
            onSidebarWidthChange(nextWidth);
          }
        }}
      >
        <span className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-[var(--color-border)]" />
      </div>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {chat}
      </main>
      {activity ? (
        <>
        {resizableActivity && <div role="separator" aria-label="Resize right panel" aria-orientation="vertical" aria-valuenow={activityWidth}
          tabIndex={0} className="relative z-10 -mr-1 hidden w-1 shrink-0 touch-none cursor-col-resize hover:bg-[var(--color-accent)] focus-visible:bg-[var(--color-accent)] md:block"
          onPointerDown={event => {
            if (event.button !== 0 || activityExpanded) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            activityDrag.current = { x: event.clientX, width: event.currentTarget.nextElementSibling!.getBoundingClientRect().width, id: event.pointerId };
            document.body.setAttribute('data-right-panel-dragging', '');
          }}
          onPointerMove={event => {
            const drag = activityDrag.current;
            if (drag?.id === event.pointerId) setActivityWidth(clampActivity(drag.width + drag.x - event.clientX));
          }}
          onLostPointerCapture={stopActivityResize}
          onPointerCancel={stopActivityResize}
          onKeyDown={event => {
            if (activityExpanded || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
            event.preventDefault();
            const visibleWidth = event.currentTarget.nextElementSibling!.getBoundingClientRect().width;
            setActivityWidth(clampActivity(visibleWidth + (event.key === 'ArrowLeft' ? 24 : -24)));
          }} />}
        <aside className={`hidden min-h-0 shrink-0 border-l border-[var(--color-border)] bg-[var(--color-surface)] ${resizableActivity ? 'md:flex' : `lg:flex ${activityWidthClassName}`}`}
          style={resizableActivity ? { width: activityExpanded ? `calc(100vw - ${sidebarWidth + 285}px)` : activityWidth ?? `calc((100vw - ${sidebarWidth + 4}px) / 2)`, maxWidth: `max(240px, min(${activityExpanded ? '76vw' : '62vw'}, calc(100vw - ${sidebarWidth + 280}px)))` } : undefined}>
          {activity}
        </aside>
        </>
      ) : null}
    </div>
  );
}
