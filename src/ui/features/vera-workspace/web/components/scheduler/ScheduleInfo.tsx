import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useWorkspacePortal } from '../../api';
import { createPortal } from 'react-dom';

/** Read-only help, portalled so drawer scrolling cannot clip the tooltip. */
export function ScheduleInfo({ label, children }: { label: string; children: string }) {
  const portal = useWorkspacePortal();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const show=()=>{if(timer.current)clearTimeout(timer.current);setOpen(true);};
  const leave=()=>{if(document.activeElement!==trigger.current)timer.current=setTimeout(()=>setOpen(false),120);};
  useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current);},[]);
  const [position, setPosition] = useState({ left: 16, top: 16 });
  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const place = () => {
      const rect = trigger.current!.getBoundingClientRect();
      const width = Math.min(320, window.innerWidth - 32), height = tip.current?.offsetHeight ?? 120;
      setPosition({ left: Math.max(16, Math.min(rect.left, window.innerWidth - width - 16)), top: Math.max(16, rect.bottom + height + 8 > window.innerHeight - 16 ? rect.top - height - 8 : rect.bottom + 8) });
    };
    const dismiss = (event: PointerEvent) => { if (!trigger.current?.contains(event.composedPath()[0] as Node) && !tip.current?.contains(event.composedPath()[0] as Node)) setOpen(false); };
    const scroll = () => place();
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setOpen(false);}};
    place();
    window.addEventListener('resize', place);
    document.addEventListener('scroll', scroll, true);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown',escape,true);
    return () => { window.removeEventListener('resize', place); document.removeEventListener('scroll', scroll, true); document.removeEventListener('pointerdown', dismiss);document.removeEventListener('keydown',escape,true); };
  }, [open]);
  return <><button ref={trigger} type="button" className="scheduleInfo" aria-label={label} aria-describedby={open ? id : undefined}
    onMouseEnter={show} onMouseLeave={leave}
    onFocus={show} onBlur={() => setOpen(false)} onClick={show}
    onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); } }}><span aria-hidden="true">i</span></button>
    {open && typeof document !== 'undefined' ? createPortal(<div ref={tip} id={id} role="tooltip" className="scheduleTooltip" style={position} onMouseEnter={show} onMouseLeave={leave}>{children}</div>, portal) : null}</>;
}
