import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { ClassifierConfig, ScenarioFlow } from '../../../shared/aiOrchestraSettings';
import { VariableDropInput } from './AiOrchestraIfElseEditor';
import { input, triggerLabels } from './orchestraPanelShared';

export function QuestionClassifierEditor({
  config,
  availableModels,
  classes,
  editable,
  onChangeConfig,
  onUpdateClass,
  onDeleteClass,
  onAddClass,
}: {
  config?: ClassifierConfig;
  availableModels: string[];
  classes: ScenarioFlow[];
  editable: boolean;
  onChangeConfig: (patch: Partial<ClassifierConfig>) => void;
  onUpdateClass: (id: string, patch: Partial<ScenarioFlow>) => void;
  onDeleteClass: (item: ScenarioFlow) => void;
  onAddClass: () => void;
}) {
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [classNameDraft, setClassNameDraft] = useState('');
  const selectedModel = config?.model ?? '';

  function commitClassName(item: ScenarioFlow) {
    const trimmed = classNameDraft.trim();
    setEditingClassId(null);
    if (!editable || !trimmed || trimmed === item.name) return;
    onUpdateClass(item.id, { name: trimmed });
  }
  const modelOptions =
    selectedModel && !availableModels.includes(selectedModel)
      ? [selectedModel, ...availableModels]
      : availableModels;

  return (
    <div className="space-y-4">
      <fieldset disabled={!editable} className="space-y-4">
        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
            Input Variables <span className="text-rose-500">*</span>
          </label>
          <VariableDropInput
            value={config?.inputVariable ?? 'user.input'}
            editable={editable}
            placeholder="Kéo biến từ Input…"
            ariaLabel="Query Variable"
            className="min-h-9 rounded-lg border border-slate-200 bg-white py-1.5"
            onChange={(inputVariable) => onChangeConfig({ inputVariable })}
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
            Model <span className="text-rose-500">*</span>
          </label>
          <select
            aria-label="Model"
            className={input}
            value={selectedModel}
            onChange={(event) => onChangeConfig({ model: event.target.value })}
          >
            <option value="">Mặc định hệ thống</option>
            {modelOptions.map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2 border-t border-slate-100 pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
              Class
            </span>
          </div>
          <div className="space-y-2">
            {classes.map((item, index) => {
              const displayName = item.name || `Class ${index + 1}`;
              return (
                <div
                  key={item.id}
                  className="group rounded-xl border border-slate-200/90 bg-slate-50/70 transition focus-within:border-indigo-400 focus-within:bg-white"
                >
                  <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1">
                    {editable && editingClassId === item.id ? (
                      <input
                        autoFocus
                        aria-label={`Tên Class ${index + 1}`}
                        value={classNameDraft}
                        onChange={(event) => setClassNameDraft(event.target.value)}
                        onBlur={() => commitClassName(item)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            commitClassName(item);
                          } else if (event.key === 'Escape') {
                            event.preventDefault();
                            setEditingClassId(null);
                          }
                        }}
                        className="min-w-0 flex-1 rounded border border-indigo-400 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-100"
                      />
                    ) : (
                      <span
                        onDoubleClick={() => {
                          if (!editable) return;
                          setClassNameDraft(displayName);
                          setEditingClassId(item.id);
                        }}
                        title={editable ? `${displayName} (nhấn đúp để đổi tên)` : displayName}
                        className={`min-w-0 flex-1 truncate text-[11px] font-semibold tracking-wide text-slate-600 uppercase ${editable ? 'cursor-text' : ''}`}
                      >
                        {displayName}
                      </span>
                    )}
                    {editable && (
                      <button
                        type="button"
                        aria-label={`Xóa ${displayName}`}
                        title={`Xóa ${displayName}`}
                        onClick={() => onDeleteClass(item)}
                        className="grid size-5 shrink-0 place-items-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="px-3 pt-0.5 pb-2">
                    <textarea
                      aria-label={`Mô tả ${displayName}`}
                      rows={2}
                      className="w-full resize-none bg-transparent text-xs leading-5 text-slate-700 outline-none placeholder:text-slate-400"
                      value={item.description}
                      placeholder="Nhập chủ đề hoặc mô tả câu hỏi cho class này…"
                      onChange={(event) => onUpdateClass(item.id, { description: event.target.value })}
                    />
                    <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                      <span>{item.enabled ? triggerLabels[item.triggerType] : 'Đã tắt'}</span>
                      <span className="tabular-nums">{item.description.length}</span>
                    </div>
                  </div>
                </div>
              );
            })}
            {!classes.length && (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-500">
                Chưa có class phân loại nào.
              </p>
            )}
          </div>
          {editable && (
            <div className="pt-0.5">
              <button
                type="button"
                onClick={onAddClass}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-slate-100 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-200/80 focus-visible:outline-2 focus-visible:outline-indigo-600"
              >
                <Plus className="size-3.5" /> Add Class
              </button>
            </div>
          )}
        </div>
      </fieldset>
    </div>
  );
}
