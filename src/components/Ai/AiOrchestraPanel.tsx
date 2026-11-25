import { useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Brain,
  Check,
  Copy,
  GitBranch,
  MessageSquare,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  UserRound,
  Workflow,
  X,
} from 'lucide-react';
import { matchScenario, resolveOrchestraSettings } from '../../../shared/aiOrchestraSettings';
import type {
  AutoLearningSettings,
  CanvasNodePosition,
  OrchestraSettings,
  ScenarioActionType,
  ScenarioFlow,
  ScenarioTriggerType,
} from '../../../shared/aiOrchestraSettings';
import { api, ApiError } from '../../utils/apiClient';
import { ActionToast } from '../Common/ActionToast';
import { AiOrchestraCanvas } from './AiOrchestraCanvas';
import type { OrchestraNode } from './AiOrchestraCanvas';

interface AutoLearnedItem {
  id: string;
  title: string;
  content: string;
  qualityScore: number;
  enabled: boolean;
}

const settingsKey = ['ai', 'orchestra'] as const;
const insightsKey = [...settingsKey, 'insights'] as const;
const entryId = 'node_start';
const routerId = 'node_classifier';

const triggerLabels: Record<ScenarioTriggerType, string> = {
  keyword: 'Từ khóa',
  first_message: 'Tin nhắn đầu tiên hoặc lời chào',
  complaint: 'Từ khóa khiếu nại',
  intent: 'Nhãn ý định',
  fallback: 'Dự phòng',
};

const actionDetails = {
  prompt_override: {
    label: 'Chỉ dẫn cho AI',
    field: 'promptOverride',
    fieldLabel: 'Chỉ dẫn bổ sung',
    icon: Sparkles,
    style: 'bg-violet-50 text-violet-700',
  },
  reply_template: {
    label: 'Trả lời theo mẫu',
    field: 'replyTemplate',
    fieldLabel: 'Nội dung mẫu',
    icon: MessageSquare,
    style: 'bg-sky-50 text-sky-700',
  },
  escalate_human: {
    label: 'Chuyển nhân viên',
    field: 'escalateMessage',
    fieldLabel: 'Tin nhắn chuyển giao',
    icon: UserRound,
    style: 'bg-amber-50 text-amber-700',
  },
  rag_knowledge: {
    label: 'Tra cứu kho kiến thức',
    field: null,
    fieldLabel: '',
    icon: BookOpen,
    style: 'bg-emerald-50 text-emerald-700',
  },
} as const;

const legacyPositions: Record<string, string | undefined> = {
  sales_closing: 'llm_sales',
  greeting: 'llm_greeting',
  complaint_escalation: 'llm_complaint',
  knowledge_fallback: 'llm_fallback',
  order_status: 'llm_orders',
  order_closing: 'llm_closing',
  warranty: 'llm_warranty',
  handover: 'llm_handover',
  faq: 'llm_faq',
};

const button =
  'inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-45';
const primary =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold !text-white text-white shadow-xs hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-45';
const modeButton =
  'inline-flex min-h-10 items-center gap-1.5 border-b-2 border-transparent px-1 text-xs font-semibold text-slate-500 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 aria-pressed:border-indigo-600 aria-pressed:text-indigo-600';
const input =
  'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-800 outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 disabled:bg-slate-50';
const fieldLabel = 'grid gap-1.5 text-xs font-medium text-slate-700';

function scenarioNodeId(id: string) {
  return `scenario:${id}`;
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback;
}

export function AiOrchestraPanel({
  canManage,
  draft,
  setDraft,
}: {
  canManage: boolean;
  draft: OrchestraSettings | null;
  setDraft: (draft: OrchestraSettings | null) => void;
}) {
  const queryClient = useQueryClient();
  const [activeId, selectNode] = useState(routerId);
  const [layoutVersion, resetViewport] = useState(0);
  const [panel, setPanel] = useState<'settings' | 'preview'>('settings');
  const [run, setRun] = useState<{ matched: ScenarioFlow | null } | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const learningDialog = useRef<HTMLDialogElement>(null);
  const learningTitle = useId();

  const settingsQuery = useQuery({
    queryKey: settingsKey,
    queryFn: async () => {
      const response = await api.get<{ orchestraSettings: OrchestraSettings }>('/ai/orchestra');
      return resolveOrchestraSettings(response.orchestraSettings);
    },
  });
  const insightsQuery = useQuery({
    queryKey: insightsKey,
    queryFn: async () =>
      (await api.get<{ items: AutoLearnedItem[] }>('/ai/orchestra/insights')).items,
  });
  const notifyError = (error: unknown, fallback: string) =>
    setToast({ message: errorMessage(error, fallback), type: 'error' });

  const save = useMutation({
    mutationFn: async (settings: OrchestraSettings) =>
      (await api.put<{ orchestraSettings: OrchestraSettings }>('/ai/orchestra', settings))
        .orchestraSettings,
    onSuccess: async (saved) => {
      await queryClient.cancelQueries({ queryKey: settingsKey, exact: true });
      queryClient.setQueryData(settingsKey, resolveOrchestraSettings(saved));
      setDraft(null);
      setToast({ message: 'Đã lưu cấu hình Orchestra.', type: 'success' });
    },
    onError: (error) => notifyError(error, 'Không lưu được cấu hình.'),
  });

  const learn = useMutation({
    mutationFn: () => api.post<{ added: number }>('/ai/orchestra/learn-now'),
    onSuccess: ({ added }) => {
      void queryClient.invalidateQueries({ queryKey: insightsKey });
      setToast({ message: `Đã thêm ${added} mục kiến thức từ hội thoại.`, type: 'success' });
    },
    onError: (error) => notifyError(error, 'Không thể học từ hội thoại.'),
  });

  const changeInsight = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled?: boolean }) =>
      enabled === undefined
        ? api.delete(`/ai/orchestra/insights/${encodeURIComponent(id)}`)
        : api.patch(`/ai/orchestra/insights/${encodeURIComponent(id)}`, { enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: insightsKey }),
    onError: (error) => notifyError(error, 'Không thể cập nhật mục kiến thức.'),
  });

  const current = draft ?? settingsQuery.data;
  if (!current) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-12 text-center text-sm text-slate-600">
        {settingsQuery.isPending ? (
          <p role="status">Đang tải cấu hình Orchestra…</p>
        ) : (
          <>
            <p role="alert">
              {errorMessage(settingsQuery.error, 'Không tải được cấu hình Orchestra.')}
            </p>
            <button
              className={`${button} mt-3`}
              type="button"
              onClick={() => void settingsQuery.refetch()}
            >
              Thử lại
            </button>
          </>
        )}
      </div>
    );
  }

  const editable = canManage && !save.isPending;
  const { scenarios, autoLearning, canvasPositions = {} } = current;
  const ordered = [...scenarios].sort(
    (a, b) =>
      Number(a.triggerType === 'fallback') - Number(b.triggerType === 'fallback') ||
      a.priority - b.priority,
  );
  const insights = insightsQuery.data ?? [];
  const scenario = scenarios.find((item) => scenarioNodeId(item.id) === activeId);
  const selectedId = scenario || activeId === entryId ? activeId : routerId;
  const middle = 30 + Math.max(ordered.length - 1, 0) * 53;
  const nodes: OrchestraNode[] = [
    {
      id: entryId,
      title: 'Tin nhắn đến',
      detail: 'Nội dung khách hàng gửi',
      icon: MessageSquare,
      iconClass: 'bg-sky-50 text-sky-700',
      position: canvasPositions[entryId] ?? { x: 0, y: middle },
    },
    {
      id: routerId,
      title: 'Điều phối kịch bản',
      detail: `${scenarios.filter((item) => item.enabled).length} kịch bản đang bật`,
      icon: GitBranch,
      iconClass: 'bg-blue-50 text-blue-700',
      position: canvasPositions[routerId] ?? { x: 277, y: middle },
    },
    ...ordered.map((item, index): OrchestraNode => {
      const id = scenarioNodeId(item.id);
      const legacyId = legacyPositions[item.id] ?? `llm_${item.id}`;
      const action = actionDetails[item.actionType];
      return {
        id,
        title: item.name || 'Kịch bản chưa đặt tên',
        detail: action.label,
        icon: action.icon,
        iconClass: action.style,
        position: canvasPositions[id] ??
          canvasPositions[legacyId] ?? { x: 554, y: 30 + index * 106 },
        disabled: !item.enabled,
        trigger: triggerLabels[item.triggerType],
      };
    }),
  ];

  function updateScenarios(next: ScenarioFlow[]) {
    setDraft({ ...current, autoLearning, scenarios: next, canvasPositions });
    setRun(null);
  }

  function addScenario(source?: ScenarioFlow) {
    const id = `custom_${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`;
    const priority = scenarios.reduce((max, item) => Math.max(max, item.priority), 0) + 1;
    const next: ScenarioFlow = source
      ? { ...source, id, priority, name: `${source.name} (bản sao)`, enabled: false }
      : {
          id,
          priority,
          name: 'Kịch bản mới',
          description: '',
          enabled: false,
          triggerType: 'keyword',
          triggers: [],
          actionType: 'prompt_override',
        };
    updateScenarios([...scenarios, next]);
    selectNode(scenarioNodeId(id));
    setPanel('settings');
  }

  function updateLearning(patch: Partial<AutoLearningSettings>) {
    setDraft({ ...current, scenarios, autoLearning: { ...autoLearning, ...patch } });
  }

  const runPath = run
    ? [entryId, routerId, ...(run.matched ? [scenarioNodeId(run.matched.id)] : [])]
    : [];
  const learningDirty = settingsQuery.data?.autoLearning !== autoLearning;

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
      {toast && (
        <ActionToast message={toast.message} variant={toast.type} onClose={() => setToast(null)} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-700">
            <Workflow className="size-5" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Orchestra</h2>
            <p role="status" className={`text-xs ${draft ? 'text-amber-700' : 'text-slate-500'}`}>
              {draft ? 'Có thay đổi chưa lưu' : canManage ? 'Đã đồng bộ' : 'Chỉ xem'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={button}
            onClick={() => learningDialog.current?.showModal()}
          >
            <Brain className="size-4 text-violet-700" />
            Tự học{insightsQuery.data ? ` (${insights.length})` : ''}
          </button>
          {canManage && (
            <>
              {draft && (
                <button
                  type="button"
                  className={button}
                  disabled={!editable}
                  onClick={() => {
                    setDraft(null);
                    setRun(null);
                    resetViewport((version) => version + 1);
                  }}
                >
                  <RotateCcw className="size-3.5" /> Bỏ thay đổi
                </button>
              )}
              <button
                type="button"
                className={primary}
                disabled={!draft || !editable}
                onClick={() => save.mutate(current)}
              >
                <Check className="size-4" /> {save.isPending ? 'Đang lưu…' : 'Lưu thay đổi'}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-col bg-[#f5f6fa] lg:h-[calc(100dvh-225px)] lg:min-h-[510px] lg:flex-row">
        <AiOrchestraCanvas
          key={layoutVersion}
          nodes={nodes}
          selectedId={selectedId}
          runPath={runPath}
          onSelect={(id) => {
            selectNode(id);
            setPanel('settings');
          }}
          onAdd={editable ? () => addScenario() : undefined}
          onMove={
            editable
              ? (id, position: CanvasNodePosition) => {
                  setDraft({ ...current, canvasPositions: { ...canvasPositions, [id]: position } });
                }
              : undefined
          }
        />

        <aside
          aria-label="Bảng điều phối"
          className="flex min-w-0 flex-col border-t border-slate-200 bg-white lg:my-2 lg:mr-2 lg:w-[330px] lg:shrink-0 lg:overflow-hidden lg:rounded-xl lg:border lg:shadow-sm xl:w-[360px]"
        >
          <div
            role="group"
            aria-label="Chế độ bảng điều phối"
            className="flex shrink-0 gap-4 border-b border-slate-200 px-4"
          >
            <button
              type="button"
              className={modeButton}
              aria-pressed={panel === 'settings'}
              onClick={() => setPanel('settings')}
            >
              <GitBranch className="size-4" /> Cấu hình
            </button>
            <button
              type="button"
              className={modeButton}
              aria-pressed={panel === 'preview'}
              onClick={() => setPanel('preview')}
            >
              <Play className="size-4" /> Chạy thử
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <OrchestraPreview
              hidden={panel !== 'preview'}
              scenarios={scenarios}
              run={run}
              onRun={setRun}
              onOpen={(id) => {
                selectNode(scenarioNodeId(id));
                setPanel('settings');
              }}
            />
            {panel === 'settings' &&
              (scenario ? (
                <ScenarioEditor
                  key={scenario.id}
                  scenario={scenario}
                  editable={editable}
                  onChange={(patch) =>
                    updateScenarios(
                      scenarios.map((item) =>
                        item.id === scenario.id ? { ...item, ...patch } : item,
                      ),
                    )
                  }
                  onDuplicate={() => addScenario(scenario)}
                  onDelete={() => {
                    if (!window.confirm(`Xóa kịch bản “${scenario.name}” khỏi bản nháp?`)) return;
                    updateScenarios(scenarios.filter((item) => item.id !== scenario.id));
                    selectNode(routerId);
                  }}
                />
              ) : (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      {selectedId === entryId ? 'Tin nhắn đến' : 'Điều phối kịch bản'}
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      {selectedId === entryId
                        ? 'Cung cấp nội dung tin nhắn, trạng thái tin nhắn đầu tiên và nhãn ý định nếu có.'
                        : 'Xét các kịch bản đang bật theo độ ưu tiên tăng dần. Chỉ xét nhánh dự phòng khi các điều kiện khác không khớp.'}
                    </p>
                  </div>
                  {selectedId === routerId && (
                    <div className="space-y-1.5">
                      {ordered.map((item, index) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectNode(scenarioNodeId(item.id))}
                          className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-left text-xs hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600"
                        >
                          <span className="min-w-5 tabular-nums text-slate-500">{index + 1}</span>
                          <span className="min-w-0 flex-1 break-words font-medium text-slate-800">
                            {item.name || 'Kịch bản chưa đặt tên'}
                          </span>
                          <span className="text-slate-500">
                            {item.enabled ? triggerLabels[item.triggerType] : 'Đã tắt'}
                          </span>
                        </button>
                      ))}
                      {!ordered.length && (
                        <p className="text-xs text-slate-600">Chưa có kịch bản.</p>
                      )}
                    </div>
                  )}
                  {editable && selectedId === routerId && (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={primary} onClick={() => addScenario()}>
                        Thêm kịch bản
                      </button>
                      {!!Object.keys(canvasPositions).length && (
                        <button
                          type="button"
                          className={button}
                          onClick={() => {
                            setDraft({ ...current, canvasPositions: {} });
                            resetViewport((version) => version + 1);
                          }}
                        >
                          Sắp xếp lại sơ đồ
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
          </div>
        </aside>
      </div>

      <dialog
        ref={learningDialog}
        aria-labelledby={learningTitle}
        className="m-auto max-h-[85dvh] w-[min(34rem,calc(100%_-_2rem))] overflow-y-auto rounded-2xl bg-white p-4 text-sm shadow-xl backdrop:bg-slate-900/40 sm:p-5"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <h3 id={learningTitle} className="font-semibold text-slate-900">
            Kiến thức tự học
          </h3>
          <button
            type="button"
            className={button}
            aria-label="Đóng cửa sổ tự học"
            onClick={() => learningDialog.current?.close()}
          >
            <X className="size-4" />
          </button>
        </div>
        <fieldset disabled={!editable} className="grid gap-2 py-4 text-xs text-slate-700">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={autoLearning.enabled}
              onChange={(event) => updateLearning({ enabled: event.target.checked })}
            />
            Bật học từ hội thoại
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={autoLearning.piiMaskingEnabled}
              onChange={(event) => updateLearning({ piiMaskingEnabled: event.target.checked })}
            />
            Che thông tin cá nhân trong kiến thức mới
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={autoLearning.autoApprove}
              onChange={(event) => updateLearning({ autoApprove: event.target.checked })}
            />
            Tự động bật kiến thức mới
          </label>
          <label className="flex items-center gap-2">
            Điểm chất lượng tối thiểu
            <select
              className="rounded-md border border-slate-200 p-1"
              value={autoLearning.minQualityScore}
              onChange={(event) => updateLearning({ minQualityScore: Number(event.target.value) })}
            >
              {Array.from({ length: 10 }, (_, index) => index + 1).map((score) => (
                <option key={score}>{score}</option>
              ))}
            </select>
          </label>
        </fieldset>
        {canManage && (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={primary}
              disabled={!editable || learn.isPending || !autoLearning.enabled || learningDirty}
              onClick={() => learn.mutate()}
            >
              {learn.isPending ? 'Đang quét hội thoại…' : 'Học từ chat'}
            </button>
            {learningDirty && editable && (
              <span className="text-xs text-slate-600">
                Lưu cấu hình tự học để áp dụng khi quét.
              </span>
            )}
          </div>
        )}
        <div className="divide-y divide-slate-200 border-t border-slate-200">
          {insightsQuery.isPending && (
            <p role="status" className="py-3 text-xs text-slate-600">
              Đang tải kiến thức…
            </p>
          )}
          {insightsQuery.isError && (
            <button
              type="button"
              className={`${button} mt-3`}
              onClick={() => void insightsQuery.refetch()}
            >
              Tải lại kiến thức tự học
            </button>
          )}
          {insightsQuery.isSuccess && !insights.length && (
            <p className="py-3 text-xs text-slate-600">Chưa có kiến thức tự học.</p>
          )}
          {insights.map((item) => (
            <article key={item.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 flex-1 break-words text-xs font-semibold text-slate-900">
                  {item.title}
                </p>
                <span className="text-xs text-slate-600">{item.qualityScore}/10</span>
              </div>
              <p className="whitespace-pre-wrap break-words text-xs leading-5 text-slate-600">
                {item.content}
              </p>
              {canManage ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={button}
                    disabled={changeInsight.isPending}
                    onClick={() => changeInsight.mutate({ id: item.id, enabled: !item.enabled })}
                  >
                    {item.enabled ? 'Tắt sử dụng' : 'Bật sử dụng'}
                  </button>
                  <button
                    type="button"
                    className={button}
                    disabled={changeInsight.isPending}
                    onClick={() => {
                      if (window.confirm(`Xóa mục kiến thức “${item.title}”?`))
                        changeInsight.mutate({ id: item.id });
                    }}
                  >
                    <Trash2 className="size-3.5" /> Xóa
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-500">{item.enabled ? 'Đang dùng' : 'Đã tắt'}</p>
              )}
            </article>
          ))}
        </div>
      </dialog>
    </div>
  );
}

function ScenarioEditor({
  scenario,
  editable,
  onChange,
  onDuplicate,
  onDelete,
}: {
  scenario: ScenarioFlow;
  editable: boolean;
  onChange: (patch: Partial<ScenarioFlow>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const [trigger, setTrigger] = useState('');
  const action = actionDetails[scenario.actionType];
  const normalized = trigger.trim().toLowerCase();
  function addTrigger() {
    if (!normalized || !editable || scenario.triggers.includes(normalized)) return;
    onChange({ triggers: [...scenario.triggers, normalized] });
    setTrigger('');
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Kịch bản</h3>
        {editable && (
          <div className="flex gap-1.5">
            <button type="button" className={button} onClick={onDuplicate}>
              <Copy className="size-3.5" /> Nhân bản
            </button>
            <button type="button" className={button} onClick={onDelete}>
              <Trash2 className="size-3.5" /> Xóa
            </button>
          </div>
        )}
      </div>
      <fieldset disabled={!editable} className="space-y-3.5">
        <label className={fieldLabel}>
          Tên
          <input
            className={input}
            value={scenario.name}
            onChange={(event) => onChange({ name: event.target.value })}
          />
        </label>
        <label className={fieldLabel}>
          Mô tả
          <textarea
            className={input}
            rows={2}
            value={scenario.description}
            onChange={(event) => onChange({ description: event.target.value })}
          />
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <label className={`${fieldLabel} max-w-32`}>
            Độ ưu tiên
            <input
              className={input}
              type="number"
              step="1"
              value={scenario.priority}
              onChange={(event) => {
                const value = event.target.valueAsNumber;
                if (Number.isFinite(value)) onChange({ priority: value });
              }}
            />
          </label>
          <label className="flex min-h-9 items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={scenario.enabled}
              onChange={(event) => onChange({ enabled: event.target.checked })}
            />
            Bật kịch bản
          </label>
        </div>
        <label className={fieldLabel}>
          Điều kiện
          <select
            className={input}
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
        {scenario.triggerType !== 'fallback' && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {[...new Set(scenario.triggers)].map((value) => (
                <span
                  key={value}
                  className="inline-flex max-w-full items-center gap-1 rounded-md bg-indigo-50 px-2 py-1 text-xs text-indigo-800"
                >
                  <span className="break-all">{value}</span>
                  {editable && (
                    <button
                      type="button"
                      aria-label={`Bỏ ${value}`}
                      className="shrink-0"
                      onClick={() =>
                        onChange({ triggers: scenario.triggers.filter((item) => item !== value) })
                      }
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </span>
              ))}
            </div>
            {editable && (
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  addTrigger();
                }}
              >
                <input
                  className={input}
                  value={trigger}
                  onChange={(event) => setTrigger(event.target.value)}
                  aria-label={scenario.triggerType === 'intent' ? 'Nhãn ý định mới' : 'Từ khóa mới'}
                  placeholder={
                    scenario.triggerType === 'intent' ? 'Nhãn ý định mới' : 'Từ khóa mới'
                  }
                />
                <button
                  type="submit"
                  className={button}
                  disabled={!normalized || scenario.triggers.includes(normalized)}
                >
                  Thêm
                </button>
              </form>
            )}
          </div>
        )}
        <label className={fieldLabel}>
          Hành động
          <select
            className={input}
            value={scenario.actionType}
            onChange={(event) => onChange({ actionType: event.target.value as ScenarioActionType })}
          >
            {Object.entries(actionDetails).map(([value, item]) => (
              <option key={value} value={value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        {action.field && (
          <label className={fieldLabel}>
            {action.fieldLabel}
            <textarea
              className={input}
              rows={5}
              value={scenario[action.field] ?? ''}
              onChange={(event) => {
                if (action.field) onChange({ [action.field]: event.target.value });
              }}
            />
          </label>
        )}
      </fieldset>
    </div>
  );
}

function OrchestraPreview({
  hidden,
  scenarios,
  run,
  onRun,
  onOpen,
}: {
  hidden: boolean;
  scenarios: ScenarioFlow[];
  run: { matched: ScenarioFlow | null } | null;
  onRun: (run: { matched: ScenarioFlow | null } | null) => void;
  onOpen: (id: string) => void;
}) {
  const [message, setMessage] = useState('');
  const [first, setFirst] = useState(false);
  const [intent, setIntent] = useState('');
  const matched = run?.matched;
  const action = matched && actionDetails[matched.actionType];
  const actionText = matched && action?.field ? matched[action.field] : undefined;

  return (
    <div hidden={hidden} className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">Chạy thử điều phối</h3>
        <p className="mt-1 text-xs leading-5 text-slate-600">
          Xem kịch bản và hành động khớp với tin nhắn mẫu. Bài thử chỉ kiểm tra quy tắc phân luồng.
        </p>
      </div>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!message.trim()) return;
          onRun({
            matched: matchScenario(
              { incomingText: message, isFirstMessage: first, intent },
              scenarios,
            ),
          });
        }}
      >
        <label className={fieldLabel}>
          Tin nhắn khách hàng
          <textarea
            className={input}
            rows={3}
            placeholder="Ví dụ: Sản phẩm này giá bao nhiêu?"
            value={message}
            onChange={(event) => {
              setMessage(event.target.value);
              onRun(null);
            }}
            required
          />
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={first}
            onChange={(event) => {
              setFirst(event.target.checked);
              onRun(null);
            }}
          />
          Đây là tin nhắn đầu tiên
        </label>
        {scenarios.some((item) => item.enabled && item.triggerType === 'intent') && (
          <label className={fieldLabel}>
            Nhãn ý định đầu vào
            <input
              className={input}
              value={intent}
              onChange={(event) => {
                setIntent(event.target.value);
                onRun(null);
              }}
            />
          </label>
        )}
        <button type="submit" className={`${primary} w-full`} disabled={!message.trim()}>
          <Play className="size-4" /> Chạy thử quy tắc
        </button>
      </form>
      <div aria-live="polite">
        {run && (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
            <h4 className="font-semibold text-slate-900">Kết quả chạy</h4>
            {matched && action ? (
              <>
                <p className="break-words font-semibold text-indigo-700">
                  {matched.name || 'Kịch bản chưa đặt tên'}
                </p>
                <p className="text-slate-600">
                  {triggerLabels[matched.triggerType]} · Ưu tiên {matched.priority}
                </p>
                <p className="font-medium text-slate-800">{action.label}</p>
                {action.field && (
                  <p className="whitespace-pre-wrap break-words text-slate-600">
                    {actionText || 'Chưa có nội dung cấu hình.'}
                  </p>
                )}
                <button type="button" className={button} onClick={() => onOpen(matched.id)}>
                  Mở kịch bản
                </button>
              </>
            ) : (
              <p className="text-slate-700">Không có kịch bản đang bật phù hợp.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
