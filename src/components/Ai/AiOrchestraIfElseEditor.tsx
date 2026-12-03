import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type {
  IfElseCondition,
  IfElseConfig,
  IfElseOperator,
} from '../../../shared/aiOrchestraSettings';
import { ifElseOperators } from './orchestraPanelShared';

export function VariableDropInput({
  value,
  editable,
  placeholder = 'value 1',
  ariaLabel,
  className = '',
  onChange,
}: {
  value: string;
  editable: boolean;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  onChange: (next: string) => void;
}) {
  const [dragOver, setDragOver] = useState(false);
  const [editing, setEditing] = useState(false);

  function handleDrop(event: React.DragEvent<HTMLElement>) {
    if (!editable) return;
    event.preventDefault();
    setDragOver(false);
    const raw =
      event.dataTransfer.getData('application/x-orchestra-var') ||
      event.dataTransfer.getData('text/plain');
    const variable = raw.replace(/^\{\{\s*|\s*\}\}$/g, '').trim();
    if (variable) {
      setEditing(false);
      onChange(variable);
    }
  }

  return (
    <div
      onDragOver={(event) => {
        if (!editable) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={() => {
        if (dragOver) setDragOver(false);
      }}
      onDrop={handleDrop}
      className={`flex min-w-0 flex-1 items-center px-2 py-1 transition ${
        dragOver ? 'bg-indigo-50 ring-1 ring-inset ring-indigo-400' : ''
      } ${className}`}
    >
      {value.trim() && !editing ? (
        <span
          className={`inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${
            value.startsWith('user.')
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : value.startsWith('sys.')
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-sky-200 bg-sky-50 text-sky-700'
          }`}
        >
          <button
            type="button"
            disabled={!editable}
            onClick={() => setEditing(true)}
            className="truncate text-left disabled:cursor-default"
            title="Bấm để sửa hoặc kéo biến khác đè lên"
          >
            {value}
          </button>
          {editable && (
            <button
              type="button"
              aria-label="Xóa biến"
              onClick={() => onChange('')}
              className="shrink-0 rounded p-0.5 opacity-70 hover:bg-black/5 hover:opacity-100"
            >
              <X className="size-3" />
            </button>
          )}
        </span>
      ) : (
        <input
          type="text"
          autoFocus={editing}
          aria-label={ariaLabel}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent px-0.5 py-0.5 font-mono text-xs text-slate-800 outline-none placeholder:font-sans placeholder:text-slate-400"
          value={value}
          onBlur={() => {
            if (editing) setEditing(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === 'Escape') {
              setEditing(false);
            }
          }}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}

export function IfElseEditor({
  config,
  editable,
  onChange,
}: {
  config?: IfElseConfig;
  editable: boolean;
  onChange: (next: IfElseConfig) => void;
}) {
  const current: IfElseConfig = config ?? {
    logicalOperator: 'and',
    conditions: [{ variable: '', operator: 'equals', value: '' }],
  };
  const conditions = current.conditions.length
    ? current.conditions
    : [{ variable: '', operator: 'equals' as const, value: '' }];

  function updateCondition(index: number, patch: Partial<IfElseCondition>) {
    onChange({
      ...current,
      conditions: conditions.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    });
  }

  return (
    <div className="space-y-3">
      <div className="border-b border-slate-200/80 pb-1.5">
        <span className="text-xs font-semibold text-slate-700">Conditions</span>
      </div>

      <div className="space-y-2.5">
        {conditions.map((cond, index) => {
          const opMeta = ifElseOperators.find((op) => op.value === cond.operator);
          return (
            <div key={index} className="space-y-2.5">
              <div className="flex items-start gap-1.5">
                <div className="min-w-0 flex-1 overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-200 focus-within:border-indigo-500">
                  <div className="flex divide-x divide-slate-200">
                    <VariableDropInput
                      value={cond.variable}
                      editable={editable}
                      ariaLabel={`Biến điều kiện ${index + 1}`}
                      onChange={(variable) => updateCondition(index, { variable })}
                    />
                    <select
                      aria-label={`Toán tử điều kiện ${index + 1}`}
                      className="shrink-0 bg-slate-50/70 px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none"
                      value={cond.operator}
                      onChange={(event) =>
                        updateCondition(index, { operator: event.target.value as IfElseOperator })
                      }
                    >
                      {ifElseOperators.map((op) => (
                        <option key={op.value} value={op.value}>
                          {op.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {opMeta?.needsValue !== false && (
                    <input
                      type="text"
                      aria-label={`Giá trị so sánh ${index + 1}`}
                      placeholder="value 2"
                      className="w-full bg-transparent px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400"
                      value={cond.value ?? ''}
                      onChange={(event) => updateCondition(index, { value: event.target.value })}
                    />
                  )}
                </div>
                {editable && conditions.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Xóa điều kiện ${index + 1}`}
                    title="Xóa điều kiện"
                    onClick={() =>
                      onChange({
                        ...current,
                        conditions: conditions.filter((_, i) => i !== index),
                      })
                    }
                    className="mt-1 grid size-6 shrink-0 place-items-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              {index === 0 && conditions.length > 1 && (
                <div>
                  <select
                    aria-label="Toán tử kết hợp"
                    className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 shadow-2xs outline-none focus:border-indigo-500"
                    value={current.logicalOperator}
                    onChange={(event) =>
                      onChange({
                        ...current,
                        logicalOperator: event.target.value === 'or' ? 'or' : 'and',
                      })
                    }
                  >
                    <option value="and">AND</option>
                    <option value="or">OR</option>
                  </select>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {editable && (
        <button
          type="button"
          onClick={() =>
            onChange({
              ...current,
              conditions: [
                ...conditions,
                { variable: '', operator: 'equals', value: '' },
              ],
            })
          }
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
        >
          <Plus className="size-3.5" /> Thêm điều kiện
        </button>
      )}
    </div>
  );
}
