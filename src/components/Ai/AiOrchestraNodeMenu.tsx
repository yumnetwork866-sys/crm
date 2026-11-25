import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Ellipsis } from 'lucide-react';

export interface NodeAction {
  label: string;
  onSelect?: () => void;
  danger?: boolean;
  unavailable?: string;
  shortcut?: 'Delete';
}

export function AiOrchestraNodeMenu({
  title,
  description,
  actions,
  scale,
}: {
  title: string;
  description: string;
  actions: NodeAction[];
  scale: number;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const button = trigger.current;
    const menu = popup.current;
    if (!open || !button || !menu) return;

    const align = () => {
      const anchor = button.getBoundingClientRect();
      const bottom = anchor.bottom + 4;
      const top =
        bottom + menu.offsetHeight <= window.innerHeight - 8
          ? bottom
          : anchor.top - menu.offsetHeight - 4;
      menu.style.left = `${Math.max(8, Math.min(anchor.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8))}px`;
      menu.style.top = `${Math.max(8, top)}px`;
    };

    align();
    window.addEventListener('resize', align);
    window.addEventListener('scroll', align, true);
    return () => {
      window.removeEventListener('resize', align);
      window.removeEventListener('scroll', align, true);
    };
  }, [open, scale]);

  function chooseAction(action: NodeAction) {
    if (action.unavailable || !action.onSelect) return;
    popup.current?.hidePopover();
    action.onSelect();
  }

  return (
    <div
      className="absolute -top-2 right-0.5 origin-top-right"
      style={{ scale: 1 / scale }}
      onKeyDown={(event) => {
        if (
          !open ||
          event.defaultPrevented ||
          event.key !== 'Delete' ||
          event.repeat ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey
        )
          return;
        const action = actions.find(
          ({ shortcut, unavailable }) => shortcut === 'Delete' && !unavailable,
        );
        if (!action) return;
        event.preventDefault();
        chooseAction(action);
      }}
      onPointerDown={(event) => {
        if (
          event.button !== 1 ||
          (event.target instanceof Element && event.target.closest('[popover]'))
        ) {
          event.stopPropagation();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        popoverTarget={id}
        aria-label={`Tùy chọn node ${title}`}
        title={`Tùy chọn node ${title}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="pointer-events-none grid size-7 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 opacity-0 shadow-sm [.group:hover_&]:pointer-events-auto [.group:hover_&]:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-indigo-600 aria-expanded:pointer-events-auto aria-expanded:opacity-100 [@media(hover:none)]:group-focus-within:pointer-events-auto [@media(hover:none)]:group-focus-within:opacity-100"
      >
        <Ellipsis data-colored="true" aria-hidden="true" className="size-4" />
      </button>
      <div
        ref={popup}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={`Tùy chọn node ${title}`}
        onToggle={(event) => setOpen(event.newState === 'open')}
        style={{ visibility: open ? 'visible' : 'hidden' }}
        className="fixed inset-auto m-0 max-h-[calc(100dvh_-_1rem)] w-[min(15rem,calc(100vw_-_1rem))] overflow-y-auto rounded-xl border border-slate-200 bg-white p-0 text-slate-800 shadow-lg"
      >
        {open && (
          <>
            <div className="p-1">
              {actions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  aria-disabled={!!action.unavailable}
                  aria-keyshortcuts={action.shortcut}
                  title={action.unavailable}
                  onClick={() => chooseAction(action)}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-indigo-600 ${action.unavailable ? 'cursor-not-allowed text-slate-400' : action.danger ? 'text-rose-700 hover:bg-rose-50' : 'text-slate-700 hover:bg-slate-100'}`}
                >
                  {action.label}
                  {action.shortcut && (
                    <kbd
                      aria-hidden="true"
                      className="rounded bg-slate-100 px-1 text-xs text-slate-600"
                    >
                      {action.shortcut}
                    </kbd>
                  )}
                </button>
              ))}
            </div>
            <div className="border-t border-slate-100 px-3 py-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Giới thiệu
              </div>
              <p className="mt-1 break-words text-xs leading-5 text-slate-600">{description}</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
