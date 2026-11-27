import { useId, useLayoutEffect, useRef, useState } from 'react';
import { CirclePlus, Plus, Search } from 'lucide-react';
import { orchestraNodeSections } from './orchestraNodeCatalog';
import type { AddableOrchestraNode, OrchestraNodeOption } from './orchestraNodeCatalog';

function normalizeNodeSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('đ', 'd').trim();
}

export function AiOrchestraAddNode({
  onPick,
  onLocateClassifier,
  variant = 'labeled',
  label = 'Thêm node',
  className,
  autoOpen = false,
  classifierPresent = true,
  onClose,
}: {
  onPick: (option: AddableOrchestraNode) => void;
  onLocateClassifier: () => void;
  variant?: 'toolbar' | 'edge' | 'labeled';
  label?: string;
  className: string;
  autoOpen?: boolean;
  classifierPresent?: boolean;
  onClose?: () => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const terms = normalizeNodeSearch(query).split(/\s+/);
  const matches = (open ? orchestraNodeSections : [])
    .map((section) => ({
      ...section,
      options: section.options.filter((option) => {
        const text = normalizeNodeSearch(
          `${section.label} ${option.label} ${option.description ?? ''} ${option.keywords ?? ''}`,
        );
        return terms.every((term) => text.includes(term));
      }),
    }))
    .filter((section) => section.options.length > 0);
  const firstAction = matches
    .flatMap((section) => section.options)
    .find((option) => option.type || option.existing);

  useLayoutEffect(() => {
    if (autoOpen) popup.current?.showPopover();
  }, [autoOpen]);

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = trigger.current;
    const menu = popup.current;
    if (!anchor || !menu) return;

    const align = () => {
      const rect = anchor.getBoundingClientRect();
      const { innerWidth, innerHeight } = window;
      const gap = 8;
      const width = menu.offsetWidth;
      const height = menu.offsetHeight;
      const side = variant !== 'labeled' && rect.right + gap + width <= innerWidth - gap;
      const left = side ? rect.right + gap : rect.left;
      const top = side
        ? rect.top
        : rect.bottom + height + gap * 2 <= innerHeight
          ? rect.bottom + gap
          : rect.top - height - gap;
      menu.style.left = `${Math.max(gap, Math.min(left, innerWidth - width - gap))}px`;
      menu.style.top = `${Math.max(gap, Math.min(top, innerHeight - height - gap))}px`;
    };

    align();
    const observer = new ResizeObserver(align);
    observer.observe(menu);
    search.current?.focus({ preventScroll: true });
    window.addEventListener('resize', align);
    window.addEventListener('scroll', align, { capture: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', align);
      window.removeEventListener('scroll', align, true);
    };
  }, [open, variant]);

  function choose(option: OrchestraNodeOption) {
    if (!option.type && !option.existing) return;
    popup.current?.hidePopover();
    if (option.type) onPick({ ...option, type: option.type });
    else onLocateClassifier();
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        title={variant !== 'labeled' ? 'Thêm node' : undefined}
        className={className}
      >
        {variant === 'edge' ? (
          <Plus aria-hidden="true" data-colored="true" className="size-3.5" />
        ) : (
          <CirclePlus
            aria-hidden="true"
            className={
              variant === 'toolbar'
                ? 'size-4 [&>circle]:fill-current [&>path]:stroke-white'
                : 'size-4'
            }
          />
        )}
        {variant === 'labeled' && label}
      </button>
      <div
        ref={popup}
        id={id}
        popover="auto"
        role="dialog"
        aria-labelledby={`${id}-title`}
        style={{ visibility: open ? 'visible' : 'hidden' }}
        onToggle={(event) => {
          const shown = event.newState === 'open';
          setOpen(shown);
          if (!shown) {
            setQuery('');
            onClose?.();
          }
        }}
        className="pointer-events-auto fixed inset-auto top-2 left-2 m-0 max-h-[calc(100dvh_-_1rem)] w-[min(25rem,calc(100vw_-_1rem))] overflow-y-auto rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl"
      >
        <h3
          id={`${id}-title`}
          className="bg-slate-100 px-3 py-2 text-[13px] font-medium text-slate-700"
        >
          Nodes
        </h3>
        <div className="border-b border-slate-100 px-2.5 py-2">
          <form
            className="flex h-8.5 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 focus-within:border-slate-300 focus-within:ring-1 focus-within:ring-slate-200"
            onSubmit={(event) => {
              event.preventDefault();
              if (firstAction) choose(firstAction);
            }}
          >
            <Search aria-hidden="true" className="size-4 shrink-0 text-slate-400" />
            <input
              ref={search}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tìm node, LLM, kiến thức…"
              aria-label="Tìm loại node"
              className="min-w-0 flex-1 text-[13px] outline-none placeholder:text-slate-400"
            />
          </form>
        </div>
        {open &&
          (matches.length ? (
            <div className="max-h-[min(29rem,calc(100dvh_-_6rem))] overflow-y-auto px-1.5 py-1">
              {matches.map((section) => (
                <div key={section.label} className="mb-1 last:mb-0">
                  {section.label && (
                    <p className="px-2 pt-1 pb-0.5 text-xs font-medium text-slate-500">
                      {section.label}
                    </p>
                  )}
                  <ul>
                    {section.options.map((option) => {
                      const Icon = option.icon;
                      const unavailable = !option.type && !option.existing;
                      return (
                        <li key={option.label}>
                          <button
                            type="button"
                            disabled={unavailable}
                            onClick={() => choose(option)}
                            title={
                              unavailable
                                ? 'CRM chưa hỗ trợ loại node này.'
                                : option.existing && !classifierPresent
                                  ? 'Thêm node phân loại câu hỏi'
                                  : option.description
                            }
                            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left enabled:hover:bg-slate-100 focus-visible:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed"
                          >
                            <span
                              className={`grid size-5 shrink-0 place-items-center rounded-md ${option.style}`}
                            >
                              <Icon
                                aria-hidden="true"
                                data-colored="true"
                                className="size-3.5 stroke-white!"
                              />
                            </span>
                            <span className="min-w-0 flex-1 truncate text-sm text-slate-700">
                              {option.label}
                            </span>
                            {unavailable && (
                              <span className="shrink-0 text-[11px] text-slate-500">
                                Chưa hỗ trợ
                              </span>
                            )}
                            {option.existing && (
                              <span className="shrink-0 text-[11px] text-indigo-700">
                                {classifierPresent ? 'Mở node' : 'Thêm node'}
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <p role="status" className="px-3 py-5 text-center text-xs text-slate-500">
              Không có kết quả phù hợp.
            </p>
          ))}
      </div>
    </>
  );
}
