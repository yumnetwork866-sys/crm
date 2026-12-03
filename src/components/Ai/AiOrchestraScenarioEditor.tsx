import { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  GripVertical,
  ImagePlus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ReplyMessageItem,
  ScenarioFlow,
  ScenarioTriggerType,
} from '../../../shared/aiOrchestraSettings';
import { SYSTEM_PROMPT_MAX_LENGTH } from '../../../shared/aiSystemPrompt';
import { api } from '../../utils/apiClient';
import { IfElseEditor } from './AiOrchestraIfElseEditor';
import {
  actionDetails,
  errorMessage,
  fieldLabel,
  input,
  triggerLabels,
} from './orchestraPanelShared';

export function PromptVariableEditor({
  ariaLabel,
  value,
  rows = 5,
  maxLength,
  editable,
  onChange,
  onDropVariable,
}: {
  ariaLabel?: string;
  value: string;
  rows?: number;
  maxLength?: number;
  editable: boolean;
  onChange: (next: string) => void;
  onDropVariable: (textarea: HTMLTextAreaElement, currentValue: string, rawVariable: string) => void;
}) {
  const mirrorRef = useRef<HTMLDivElement>(null);
  const parts = value.split(/(\{\{[^}]+\}\})/g);

  return (
    <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-white focus-within:border-indigo-600 focus-within:ring-1 focus-within:ring-indigo-600">
      <div
        ref={mirrorRef}
        aria-hidden="true"
        style={{
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
          fontSize: '12px',
          lineHeight: '20px',
          letterSpacing: '0px',
          fontWeight: 400,
        }}
        className="pointer-events-none absolute inset-0 overflow-x-hidden overflow-y-scroll whitespace-pre-wrap break-words px-2.5 py-2 text-slate-800"
      >
        {parts.map((part, i) => {
          if (/^\{\{[^}]+\}\}$/.test(part)) {
            const inner = part.slice(2, -2).trim();
            const tone = inner.startsWith('user.')
              ? 'bg-emerald-100 text-emerald-800 ring-emerald-300/80'
              : inner === 'brand' || inner.startsWith('sys.')
                ? 'bg-indigo-100 text-indigo-800 ring-indigo-300/80'
                : 'bg-sky-100 text-sky-800 ring-sky-300/80';
            return (
              <mark key={i} className={`rounded-sm ring-1 ${tone}`}>
                <span className="opacity-0">{'{{'}</span>
                {inner}
                <span className="opacity-0">{'}}'}</span>
              </mark>
            );
          }
          return <span key={i}>{part}</span>;
        })}
        {value.endsWith('\n') ? '\n' : null}
      </div>
      <textarea
        aria-label={ariaLabel}
        rows={rows}
        maxLength={maxLength}
        disabled={!editable}
        spellCheck={false}
        value={value}
        onScroll={(event) => {
          if (mirrorRef.current) {
            mirrorRef.current.scrollTop = event.currentTarget.scrollTop;
          }
        }}
        onDragOver={(event) => {
          if (!editable || !event.dataTransfer.types.includes('application/x-orchestra-var')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={(event) => {
          const raw = event.dataTransfer.getData('application/x-orchestra-var');
          if (!editable || !raw) return;
          event.preventDefault();
          onDropVariable(event.currentTarget, value, raw);
        }}
        onChange={(event) => onChange(event.target.value)}
        style={{
          backgroundColor: 'transparent',
          color: 'transparent',
          WebkitTextFillColor: 'transparent',
          caretColor: '#0f172a',
        }}
        className="orchestra-prompt-textarea relative z-10 block w-full resize-y bg-transparent px-2.5 py-2 font-mono text-xs leading-5 text-transparent caret-slate-900 outline-none selection:bg-indigo-200/45 disabled:cursor-not-allowed"
      />
    </div>
  );
}

export function ScenarioEditor({
  scenario,
  defaultSystemPrompt,
  inline,
  editable,
  onChange,
}: {
  scenario: ScenarioFlow;
  defaultSystemPrompt: string;
  inline: boolean;
  editable: boolean;
  onChange: (patch: Partial<ScenarioFlow>) => void;
}) {
  const [trigger, setTrigger] = useState('');
  const [systemPromptOpen, setSystemPromptOpen] = useState(
    Boolean(scenario.systemPromptTemplate),
  );
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragReplyIndex, setDragReplyIndex] = useState<number | null>(null);
  const [dragOverReplyIndex, setDragOverReplyIndex] = useState<number | null>(null);
  const [canDragReplyIndex, setCanDragReplyIndex] = useState<number | null>(null);
  const [justMovedReplyIndex, setJustMovedReplyIndex] = useState<number | null>(null);
  const action = actionDetails[scenario.actionType];
  const normalized = trigger.trim().toLowerCase();
  const replyMessages: ReplyMessageItem[] = scenario.replyMessages?.length
    ? scenario.replyMessages
    : scenario.replyTemplate !== undefined
      ? [{ text: scenario.replyTemplate }]
      : [{ text: '' }];

  function updateReplyMessages(next: ReplyMessageItem[]) {
    const normalizedList = next.length ? next : [{ text: '' }];
    const joinedText = normalizedList
      .map((item) => item.text?.trim())
      .filter(Boolean)
      .join('\n\n');
    onChange({
      replyMessages: normalizedList,
      replyTemplate: joinedText || undefined,
    });
  }

  function moveReplyMessage(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
    const next = [...replyMessages];
    const [moved] = next.splice(fromIndex, 1);
    if (!moved) return;
    next.splice(toIndex, 0, moved);
    updateReplyMessages(next);
    setJustMovedReplyIndex(toIndex);
    window.setTimeout(() => {
      setJustMovedReplyIndex((current) => (current === toIndex ? null : current));
    }, 320);
  }

  function insertVariableAtCursor(
    textarea: HTMLTextAreaElement,
    currentValue: string,
    rawVariable: string,
    applyValue: (next: string) => void,
  ) {
    const token = `{{${rawVariable.replace(/^\{\{\s*|\s*\}\}$/g, '').trim()}}}`;
    if (token === '{{}}') return;
    const start = textarea.selectionStart ?? currentValue.length;
    const end = textarea.selectionEnd ?? currentValue.length;
    const next = `${currentValue.slice(0, start)}${token}${currentValue.slice(end)}`;
    applyValue(next);
    window.requestAnimationFrame(() => {
      textarea.focus();
      const caret = start + token.length;
      textarea.setSelectionRange(caret, caret);
    });
  }

  async function uploadReplyImage(index: number, file: File) {
    if (!editable) return;
    setUploadError(null);
    setUploadingIndex(index);
    try {
      const imageBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
        reader.readAsDataURL(file);
      });
      const upload = await api.post<{ url: string }>('/upload', {
        imageBase64,
        folder: 'ai',
        customFilename: `orchestra-reply-${Date.now()}`,
      });
      updateReplyMessages(
        replyMessages.map((item, i) => (i === index ? { ...item, imageUrl: upload.url } : item)),
      );
    } catch (error) {
      setUploadError(errorMessage(error, 'Tải ảnh lên thất bại.'));
    } finally {
      setUploadingIndex(null);
    }
  }
  function addTrigger() {
    if (!normalized || !editable || scenario.triggers.includes(normalized)) return;
    onChange({ triggers: [...scenario.triggers, normalized] });
    setTrigger('');
  }

  return (
    <div className="space-y-4">
      <fieldset disabled={!editable} className="space-y-4">
        {!inline && (
          <div className="space-y-3">
            <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
              <span>Độ ưu tiên</span>
              <input
                aria-label="Độ ưu tiên"
                className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500"
                type="number"
                step="1"
                value={scenario.priority}
                onChange={(event) => {
                  const value = event.target.valueAsNumber;
                  if (Number.isFinite(value)) onChange({ priority: value });
                }}
              />
            </label>
            {scenario.actionType !== 'if_else' && (
              <label className="block text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
                Điều kiện kích hoạt
                <select
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[13px] font-normal text-slate-800 normal-case outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-50"
                  value={scenario.triggerType}
                  onChange={(event) =>
                    onChange({
                      triggerType: event.target.value as ScenarioTriggerType,
                    })
                  }
                >
                  {Object.entries(triggerLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {!inline && scenario.actionType !== 'if_else' && scenario.triggerType !== 'fallback' && (
          <div className="space-y-2">
            {scenario.triggers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {[...new Set(scenario.triggers)].map((value) => (
                  <span
                    key={value}
                    className="inline-flex max-w-full items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50/80 px-2.5 py-0.5 text-xs font-medium text-indigo-700"
                  >
                    <span className="break-all">{value}</span>
                    {editable && (
                      <button
                        type="button"
                        aria-label={`Bỏ ${value}`}
                        className="shrink-0 rounded-full p-0.5 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-800"
                        onClick={() =>
                          onChange({ triggers: scenario.triggers.filter((item) => item !== value) })
                        }
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
            {editable && (
              <form
                className="flex gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  addTrigger();
                }}
              >
                <input
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500"
                  value={trigger}
                  onChange={(event) => setTrigger(event.target.value)}
                  aria-label={
                    scenario.triggerType === 'intent'
                      ? 'Nhãn ý định mới'
                      : scenario.triggerType === 'exact_message'
                        ? 'Tin nhắn khớp chính xác mới'
                        : 'Từ khóa mới'
                  }
                  placeholder={
                    scenario.triggerType === 'intent'
                      ? 'Nhập nhãn ý định rồi Enter…'
                      : scenario.triggerType === 'exact_message'
                        ? 'Nhập chính xác tin nhắn rồi Enter…'
                        : 'Nhập từ khóa rồi Enter…'
                  }
                />
                <button
                  type="submit"
                  aria-label="Thêm"
                  title="Thêm"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-45"
                  disabled={!normalized || scenario.triggers.includes(normalized)}
                >
                  <Plus className="size-4" />
                </button>
              </form>
            )}
          </div>
        )}
        {scenario.actionType === 'if_else' ? (
          <IfElseEditor
            config={scenario.ifElseConfig}
            editable={editable}
            onChange={(ifElseConfig) => onChange({ ifElseConfig })}
          />
        ) : scenario.actionType === 'reply_template' ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">
                Nội dung trả lời mẫu ({replyMessages.length})
              </span>
            </div>
            {uploadError && (
              <p role="alert" className="text-xs text-rose-600">
                {uploadError}
              </p>
            )}
            <div className="space-y-2.5">
              {replyMessages.map((item, index) => (
                <div
                  key={index}
                  draggable={editable && replyMessages.length > 1 && canDragReplyIndex === index}
                  onDragStart={(event) => {
                    setDragReplyIndex(index);
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', String(index));
                  }}
                  onDragOver={(event) => {
                    if (dragReplyIndex === null || dragReplyIndex === index) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    if (dragOverReplyIndex !== index) setDragOverReplyIndex(index);
                  }}
                  onDragLeave={() => {
                    if (dragOverReplyIndex === index) setDragOverReplyIndex(null);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (dragReplyIndex !== null) moveReplyMessage(dragReplyIndex, index);
                    setDragReplyIndex(null);
                    setDragOverReplyIndex(null);
                    setCanDragReplyIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragReplyIndex(null);
                    setDragOverReplyIndex(null);
                    setCanDragReplyIndex(null);
                  }}
                  className={`space-y-2 rounded-xl border p-2.5 motion-safe:transition-[transform,opacity,box-shadow,border-color,background-color] motion-safe:duration-200 ease-out ${
                    dragOverReplyIndex === index
                      ? '-translate-y-0.5 scale-[1.01] border-indigo-400 bg-indigo-50/70 shadow-md ring-2 ring-indigo-300/70'
                      : dragReplyIndex === index
                        ? 'scale-[0.98] border-slate-300 bg-slate-100/70 opacity-50 shadow-none'
                        : justMovedReplyIndex === index
                          ? 'border-emerald-400 bg-emerald-50/50 shadow-sm ring-2 ring-emerald-200'
                          : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      onMouseEnter={() => {
                        if (editable && replyMessages.length > 1) setCanDragReplyIndex(index);
                      }}
                      onMouseLeave={() => {
                        if (dragReplyIndex === null) setCanDragReplyIndex(null);
                      }}
                      title={
                        editable && replyMessages.length > 1
                          ? 'Kéo để đổi thứ tự tin nhắn'
                          : undefined
                      }
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold tracking-wide text-slate-500 uppercase ${
                        editable && replyMessages.length > 1
                          ? 'cursor-grab select-none active:cursor-grabbing'
                          : ''
                      }`}
                    >
                      {editable && replyMessages.length > 1 && (
                        <GripVertical className="size-3.5 text-slate-400" />
                      )}
                      Tin nhắn {index + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <label
                        title="Thêm ảnh"
                        className={`inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-200/70 hover:text-indigo-600 ${!editable || uploadingIndex === index ? 'pointer-events-none opacity-50' : ''}`}
                      >
                        <ImagePlus className="size-3.5" />
                        <span>{uploadingIndex === index ? 'Đang tải…' : 'Ảnh'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          disabled={!editable || uploadingIndex !== null}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (file) void uploadReplyImage(index, file);
                          }}
                        />
                      </label>
                      {editable && replyMessages.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Xóa tin nhắn ${index + 1}`}
                          title={`Xóa tin nhắn ${index + 1}`}
                          onClick={() =>
                            updateReplyMessages(replyMessages.filter((_, i) => i !== index))
                          }
                          className="grid size-5 place-items-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {item.imageUrl && (
                    <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-white">
                      <img
                        src={item.imageUrl}
                        alt={`Ảnh đính kèm tin nhắn ${index + 1}`}
                        className="max-h-40 w-full object-contain"
                      />
                      {editable && (
                        <button
                          type="button"
                          aria-label={`Xóa ảnh tin nhắn ${index + 1}`}
                          title="Xóa ảnh"
                          onClick={() =>
                            updateReplyMessages(
                              replyMessages.map((msg, i) =>
                                i === index ? { ...msg, imageUrl: undefined } : msg,
                              ),
                            )
                          }
                          className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-slate-900/70 text-white hover:bg-slate-900"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                  <textarea
                    aria-label={`Nội dung tin nhắn ${index + 1}`}
                    className={input}
                    rows={3}
                    placeholder="Nhập nội dung tin nhắn…"
                    value={item.text ?? ''}
                    onDragOver={(event) => {
                      if (!editable || !event.dataTransfer.types.includes('application/x-orchestra-var')) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'copy';
                    }}
                    onDrop={(event) => {
                      const raw = event.dataTransfer.getData('application/x-orchestra-var');
                      if (!editable || !raw) return;
                      event.preventDefault();
                      insertVariableAtCursor(event.currentTarget, item.text ?? '', raw, (text) =>
                        updateReplyMessages(
                          replyMessages.map((msg, i) => (i === index ? { ...msg, text } : msg)),
                        ),
                      );
                    }}
                    onChange={(event) =>
                      updateReplyMessages(
                        replyMessages.map((msg, i) =>
                          i === index ? { ...msg, text: event.target.value } : msg,
                        ),
                      )
                    }
                  />
                </div>
              ))}
            </div>
            {editable && (
              <button
                type="button"
                onClick={() => updateReplyMessages([...replyMessages, { text: '' }])}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-slate-100 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-200/80 focus-visible:outline-2 focus-visible:outline-indigo-600"
              >
                <Plus className="size-3.5" /> Thêm tin nhắn
              </button>
            )}
          </div>
        ) : (
          action.field && (
            <label className={fieldLabel}>
              {action.fieldLabel}
              {action.field === 'promptOverride' ? (
                <PromptVariableEditor
                  ariaLabel={action.fieldLabel}
                  rows={5}
                  editable={editable}
                  value={scenario.promptOverride ?? ''}
                  onChange={(promptOverride) => onChange({ promptOverride })}
                  onDropVariable={(el, cur, raw) =>
                    insertVariableAtCursor(el, cur, raw, (promptOverride) =>
                      onChange({ promptOverride }),
                    )
                  }
                />
              ) : (
                <textarea
                  className={input}
                  rows={5}
                  value={scenario[action.field] ?? ''}
                  onDragOver={(event) => {
                    if (!editable || !event.dataTransfer.types.includes('application/x-orchestra-var')) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'copy';
                  }}
                  onDrop={(event) => {
                    const raw = event.dataTransfer.getData('application/x-orchestra-var');
                    if (!editable || !raw || !action.field) return;
                    event.preventDefault();
                    const field = action.field;
                    insertVariableAtCursor(event.currentTarget, scenario[field] ?? '', raw, (next) =>
                      onChange({ [field]: next }),
                    );
                  }}
                  onChange={(event) => {
                    if (action.field) onChange({ [action.field]: event.target.value });
                  }}
                />
              )}
            </label>
          )
        )}
        {(scenario.actionType === 'prompt_override' || scenario.actionType === 'rag_knowledge') && (
          <div className="border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setSystemPromptOpen((open) => !open)}
              className="flex w-full items-center justify-between gap-2 text-left text-[11px] font-semibold tracking-wide text-slate-600 uppercase"
            >
              <span className="flex items-center gap-1.5">
                {systemPromptOpen ? (
                  <ChevronDown className="size-3.5 text-slate-500" />
                ) : (
                  <ChevronRight className="size-3.5 text-slate-500" />
                )}
                System Prompt
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium normal-case ${
                  scenario.systemPromptTemplate !== undefined
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {scenario.systemPromptTemplate !== undefined ? 'Tùy chỉnh riêng' : 'Mặc định'}
              </span>
            </button>
            {systemPromptOpen && (
              <div className="mt-2.5 space-y-2">
                <PromptVariableEditor
                  ariaLabel="System Prompt của node"
                  rows={6}
                  maxLength={SYSTEM_PROMPT_MAX_LENGTH}
                  editable={editable}
                  value={scenario.systemPromptTemplate ?? defaultSystemPrompt}
                  onChange={(systemPromptTemplate) => onChange({ systemPromptTemplate })}
                  onDropVariable={(el, cur, raw) =>
                    insertVariableAtCursor(el, cur, raw, (systemPromptTemplate) =>
                      onChange({ systemPromptTemplate }),
                    )
                  }
                />
                {editable && scenario.systemPromptTemplate !== undefined && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => onChange({ systemPromptTemplate: undefined })}
                      className="shrink-0 rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    >
                      Khôi phục mặc định
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </fieldset>
    </div>
  );
}
