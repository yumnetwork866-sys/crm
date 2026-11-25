import { useEffect, useId, useRef, useState } from 'react';
import type { Ref } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Brain,
  Check,
  Copy,
  GitBranch,
  MessageSquare,
  PanelRight,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  UserRound,
  UserRoundPen,
  X,
} from 'lucide-react';
import {
  orchestraEntryNodeId as entryId,
  orchestraRouterNodeId as routerId,
  orchestraScenarioNodeId as scenarioNodeId,
  previewOrchestraRoute,
  resolveOrchestraEdgeSteps,
  resolveOrchestraSettings,
} from '../../../shared/aiOrchestraSettings';
import type {
  AutoLearningSettings,
  CanvasNodePosition,
  OrchestraEdgeSteps,
  OrchestraSettings,
  OrchestraWorkflowDetails,
  ScenarioActionType,
  ScenarioFlow,
  ScenarioTriggerType,
} from '../../../shared/aiOrchestraSettings';
import { api, ApiError } from '../../utils/apiClient';
import { ActionToast } from '../Common/ActionToast';
import {
  AiOrchestraCanvas,
  orchestraNodeHeight,
  orchestraNodeWidth,
  orchestraRouterHeight,
} from './AiOrchestraCanvas';
import type { OrchestraEdgeInsertion, OrchestraNode } from './AiOrchestraCanvas';
import { AiOrchestraAddNode, normalizeNodeSearch } from './AiOrchestraAddNode';
import { AiOrchestraNodeMenu } from './AiOrchestraNodeMenu';
import type { NodeAction } from './AiOrchestraNodeMenu';
import { OrchestraWorkflowIconBadge } from './OrchestraWorkflowAppearance';
import { orchestraNodeSections } from './orchestraNodeCatalog';
import type { AddableOrchestraNode } from './orchestraNodeCatalog';
import {
  orchestraListPath,
  orchestraWorkflowEndpoint,
  orchestraWorkflowKey,
  orchestraWorkflowsKey,
} from './orchestraWorkflows';

interface AutoLearnedItem {
  id: string;
  title: string;
  content: string;
  qualityScore: number;
  enabled: boolean;
}

const insightsKey = ['ai', 'orchestra', 'insights'] as const;
const entryTitle = 'User Input';
const classifierDescription =
  'Phân loại câu hỏi theo điều kiện và độ ưu tiên của các kịch bản nối với node.';
const classifierStructureMessage = 'Mỗi workflow hỗ trợ một node phân loại.';
const nodeOptions = orchestraNodeSections.flatMap(({ options }) => options);
const classifierOption = nodeOptions.find(({ existing }) => existing === 'classifier');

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
    description: 'Bổ sung hướng dẫn phản hồi cho AI.',
    keywords: 'LLM prompt',
    field: 'promptOverride',
    fieldLabel: 'Chỉ dẫn bổ sung',
    icon: Sparkles,
    style: 'bg-violet-50 text-violet-700',
  },
  reply_template: {
    label: 'Trả lời theo mẫu',
    description: 'Dùng câu trả lời soạn sẵn.',
    keywords: 'reply template',
    field: 'replyTemplate',
    fieldLabel: 'Nội dung mẫu',
    icon: MessageSquare,
    style: 'bg-sky-50 text-sky-700',
  },
  escalate_human: {
    label: 'Chuyển nhân viên',
    description: 'Định tuyến cuộc trò chuyện sang nhân viên.',
    keywords: 'handoff',
    field: 'escalateMessage',
    fieldLabel: 'Tin nhắn chuyển giao',
    icon: UserRound,
    style: 'bg-amber-700',
  },
  rag_knowledge: {
    label: 'Tra cứu kho kiến thức',
    description: 'Tìm thông tin trong kho kiến thức.',
    keywords: 'RAG knowledge retrieval',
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
const iconButton =
  'inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-indigo-600';
const input =
  'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-800 outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 disabled:bg-slate-50';
const fieldLabel = 'grid gap-1.5 text-xs font-medium text-slate-700';

type OrchestraRun = ReturnType<typeof previewOrchestraRoute>;

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback;
}

export function AiOrchestraPanel({
  workflowId,
  canManage,
  draft,
  setDraft,
}: {
  workflowId: string;
  canManage: boolean;
  draft: OrchestraSettings | null;
  setDraft: (draft: OrchestraSettings | null) => void;
}) {
  const queryClient = useQueryClient();
  const settingsKey = orchestraWorkflowKey(workflowId);
  const endpoint = orchestraWorkflowEndpoint(workflowId);
  const [activeId, selectNode] = useState(routerId);
  const [layoutVersion, resetViewport] = useState(0);
  const [panel, setPanel] = useState<'settings' | 'preview'>('settings');
  const [previewScope, setPreviewScope] = useState<'workflow' | 'classifier'>('workflow');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [actionFocusRequest, requestActionFocus] = useState(0);
  const [focusRequest, requestFocus] = useState<{ id: string } | null>(null);
  const [placement, setPlacement] = useState<
    (AddableOrchestraNode & { fromInput?: boolean }) | null
  >(null);
  const navigatorDialog = useRef<HTMLDialogElement>(null);
  const classifierHelp = useRef<HTMLDialogElement>(null);
  const classifierHelpTitle = useId();
  const workspace = useRef<HTMLDivElement>(null);
  const inspectorBody = useRef<HTMLDivElement>(null);
  const inspectorHeading = useRef<HTMLHeadingElement>(null);
  const inspectorToggle = useRef<HTMLButtonElement>(null);
  const inspectorId = useId();
  const [run, setRun] = useState<OrchestraRun | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const learningDialog = useRef<HTMLDialogElement>(null);
  const learningTitle = useId();

  const settingsQuery = useQuery({
    queryKey: settingsKey,
    queryFn: async () => {
      const response = await api.get<OrchestraWorkflowDetails>(endpoint);
      return {
        ...response,
        orchestraSettings: resolveOrchestraSettings(response.orchestraSettings),
      };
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
    mutationFn: (settings: OrchestraSettings) =>
      api.put<OrchestraWorkflowDetails>(endpoint, settings),
    onSuccess: async (saved) => {
      await queryClient.cancelQueries({ queryKey: settingsKey, exact: true });
      queryClient.setQueryData(settingsKey, {
        ...saved,
        orchestraSettings: resolveOrchestraSettings(saved.orchestraSettings),
      });
      void queryClient.invalidateQueries({ queryKey: orchestraWorkflowsKey, exact: true });
      setDraft(null);
      setToast({ message: 'Đã lưu workflow.', type: 'success' });
    },
    onError: (error) => notifyError(error, 'Không lưu được cấu hình.'),
  });

  const learn = useMutation({
    mutationFn: () => api.post<{ added: number }>(`${endpoint}/learn-now`),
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

  useEffect(() => {
    inspectorBody.current?.scrollTo(0, 0);
    if (inspectorOpen && panel === 'preview' && window.matchMedia('(max-width: 1023px)').matches) {
      document.getElementById(inspectorId)?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeId, inspectorId, inspectorOpen, panel]);

  useEffect(() => {
    if (inspectorOpen) inspectorHeading.current?.focus({ preventScroll: true });
  }, [inspectorOpen]);

  useEffect(() => {
    if (actionFocusRequest) {
      inspectorBody.current?.querySelector<HTMLSelectElement>('[data-orchestra-action]')?.focus();
    }
  }, [actionFocusRequest]);

  const current = draft ?? settingsQuery.data?.orchestraSettings;
  if (!current || !settingsQuery.data) {
    return (
      <div className="bg-white px-4 py-12 text-center text-sm text-slate-600">
        <Link to={orchestraListPath} className={`${button} mb-4`}>
          <ArrowLeft className="size-4" /> Về danh sách workflow
        </Link>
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
  const {
    scenarios,
    autoLearning,
    canvasPositions = {},
    disconnected,
    edgeSteps = [],
    classifierRemoved,
  } = current;
  const inlineIds = new Set(edgeSteps.flatMap((edge) => edge.stepIds));
  const disconnectedScenarioIds = new Set(disconnected?.scenarioIds);
  const ordered = scenarios
    .filter(({ id }) => !inlineIds.has(id))
    .sort(
      (a, b) =>
        Number(a.triggerType === 'fallback') - Number(b.triggerType === 'fallback') ||
        a.priority - b.priority,
    );
  const routedScenarios = ordered.filter((item) => !item.fromInput || item.fromRouter);
  const routedCount = routedScenarios.length;
  const insights = insightsQuery.data ?? [];
  const scenario = scenarios.find((item) => scenarioNodeId(item.id) === activeId);
  const defaultNodeId = classifierRemoved ? entryId : routerId;
  const selectedId = scenario || activeId === entryId ? activeId : defaultNodeId;
  const middle = 30 + Math.max(ordered.length - 1, 0) * 53;
  const nodes: OrchestraNode[] = [
    {
      id: entryId,
      title: entryTitle,
      detail: 'Nội dung khách hàng gửi',
      icon: UserRoundPen,
      iconClass: 'bg-blue-600',
      position: canvasPositions[entryId] ?? { x: 0, y: middle },
    },
    ...(!classifierRemoved
      ? [
          {
            id: routerId,
            title: 'Điều phối kịch bản',
            detail: `${ordered.filter((item) => item.enabled).length} kịch bản đang bật`,
            icon: classifierOption?.icon ?? GitBranch,
            iconClass: classifierOption?.style ?? 'bg-emerald-600 text-white',
            disconnected: disconnected?.input,
            position: canvasPositions[routerId] ?? {
              x: 277,
              y: middle + (orchestraNodeHeight - orchestraRouterHeight(routedCount)) / 2,
            },
          },
        ]
      : []),
    ...[...ordered, ...scenarios.filter(({ id }) => inlineIds.has(id))].map(
      (item, index): OrchestraNode => {
        const id = scenarioNodeId(item.id);
        const legacyId = legacyPositions[item.id] ?? `llm_${item.id}`;
        const action = actionDetails[item.actionType];
        const appearance = nodeOptions.find(({ type }) => type === item.actionType) ?? action;
        return {
          id,
          title: item.name || 'Kịch bản chưa đặt tên',
          detail: action.label,
          icon: appearance.icon,
          iconClass: appearance.style,
          position: canvasPositions[id] ??
            canvasPositions[legacyId] ?? { x: 554, y: 30 + index * 106 },
          disabled: !item.enabled,
          inline: inlineIds.has(item.id),
          disconnected: disconnectedScenarioIds.has(item.id),
          fromInput: item.fromInput,
          fromRouter: !item.fromInput || !!item.fromRouter,
          trigger: inlineIds.has(item.id) ? undefined : triggerLabels[item.triggerType],
        };
      },
    ),
  ];

  const selectedNode = nodes.find(({ id }) => id === selectedId) ?? nodes[0];

  function updateScenarios(
    next: ScenarioFlow[],
    nextPositions = canvasPositions,
    nextEdgeSteps = edgeSteps,
  ) {
    const routes = resolveOrchestraEdgeSteps(nextEdgeSteps, next);
    setDraft({
      ...current,
      autoLearning,
      scenarios: next,
      canvasPositions: nextPositions,
      edgeSteps: routes.length ? routes : undefined,
      disconnected: disconnected && {
        ...disconnected,
        scenarioIds: next.filter(({ id }) => disconnectedScenarioIds.has(id)).map(({ id }) => id),
      },
    });
    setRun(null);
  }

  function updateConnection(targetId: string, connected: boolean, fromInput = false) {
    let input = disconnected?.input ?? false;
    let nextScenarios = scenarios;
    if (targetId === routerId) {
      input = !connected;
    } else {
      const target = scenarios.find(({ id }) => scenarioNodeId(id) === targetId);
      if (!target) return;
      const wasConnected = !disconnectedScenarioIds.has(target.id);
      const direct = fromInput ? connected : wasConnected && target.fromInput === true;
      const routed = fromInput
        ? wasConnected && (!target.fromInput || target.fromRouter === true)
        : connected;
      if (direct || routed) {
        disconnectedScenarioIds.delete(target.id);
        nextScenarios = scenarios.map((item) =>
          item === target
            ? {
                ...item,
                fromInput: direct || undefined,
                fromRouter: (direct && routed) || undefined,
              }
            : item,
        );
      } else {
        disconnectedScenarioIds.add(target.id);
      }
    }
    const scenarioIds = [...disconnectedScenarioIds];
    setDraft({
      ...current,
      autoLearning,
      scenarios: nextScenarios,
      disconnected: input || scenarioIds.length ? { input, scenarioIds } : undefined,
    });
    setRun(null);
  }

  function openNode(id: string, locate = false) {
    selectNode(id);
    setPanel('settings');
    setInspectorOpen(true);
    if (locate) requestFocus({ id });
  }

  function closeInspector() {
    setInspectorOpen(false);
    window.requestAnimationFrame(() => inspectorToggle.current?.focus({ preventScroll: true }));
  }

  function startPlacement(option: AddableOrchestraNode, fromInput = classifierRemoved === true) {
    setPlacement({ ...option, fromInput });
    setInspectorOpen(false);
    if (window.matchMedia('(max-width: 1023px)').matches) {
      workspace.current?.scrollIntoView({ block: 'start' });
    }
  }

  function locateClassifier(connectInput = false) {
    if (editable && (classifierRemoved || (connectInput && disconnected?.input))) {
      const nextDisconnected = connectInput
        ? disconnected?.scenarioIds.length
          ? { input: false, scenarioIds: disconnected.scenarioIds }
          : undefined
        : disconnected;
      setDraft({
        ...current,
        autoLearning,
        scenarios,
        classifierRemoved: undefined,
        disconnected: nextDisconnected,
      });
      setRun(null);
    }
    setPlacement(null);
    openNode(routerId, true);
  }

  function deleteClassifier() {
    if (!editable) return;
    setDraft({ ...current, autoLearning, scenarios, classifierRemoved: true });
    setPlacement(null);
    setRun(null);
    setPreviewScope('workflow');
    setPanel('settings');
    setInspectorOpen(false);
    if (activeId === routerId) selectNode(entryId);
  }

  function insertionPosition(center: CanvasNodePosition): CanvasNodePosition {
    const x = Math.round(center.x - orchestraNodeWidth / 2);
    const top = Math.round(center.y - orchestraNodeHeight / 2);
    const gap = 16;
    for (let row = 0; ; row++) {
      for (const offset of row ? [-row, row] : [0]) {
        const y = top + offset * (orchestraNodeHeight + gap);
        const occupied = nodes.some(({ id, position }) => {
          const height = id === routerId ? orchestraRouterHeight(routedCount) : orchestraNodeHeight;
          return (
            x < position.x + orchestraNodeWidth + gap &&
            x + orchestraNodeWidth + gap > position.x &&
            y < position.y + height + gap &&
            y + orchestraNodeHeight + gap > position.y
          );
        });
        if (!occupied) return { x, y };
      }
    }
  }

  function addScenario(
    actionType: ScenarioActionType,
    {
      source,
      position,
      label,
      fromInput,
      insertion,
    }: {
      source?: ScenarioFlow;
      position?: CanvasNodePosition;
      label?: string;
      fromInput?: boolean;
      insertion?: OrchestraEdgeInsertion;
    } = {},
  ) {
    if (!editable) return;
    const id = `custom_${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`;
    const priority = scenarios.reduce((max, item) => Math.max(max, item.priority), 0) + 1;
    const baseName = source
      ? `${source.name} (bản sao)`
      : (label ?? actionDetails[actionType].label);
    const names = new Set(scenarios.map((scenario) => scenario.name));
    let name: string = baseName;
    for (let suffix = 2; names.has(name); suffix++) name = `${baseName} ${suffix}`;
    const next: ScenarioFlow = source
      ? { ...source, id, priority, name, enabled: false }
      : {
          id,
          priority,
          name,
          description: '',
          enabled: false,
          triggerType: 'keyword',
          triggers: [],
          actionType,
          ...(fromInput ? { fromInput: true } : {}),
        };
    const nodeId = scenarioNodeId(id);
    const sourceRoute = source && edgeSteps.find(({ stepIds }) => stepIds.includes(source.id));
    const sourceNode = source && nodes.find((node) => node.id === scenarioNodeId(source.id));
    const edgeInsertion =
      insertion ??
      (source &&
        sourceRoute &&
        sourceNode && {
          sourceId: sourceRoute.sourceId,
          targetId: sourceRoute.targetId,
          index: sourceRoute.stepIds.indexOf(source.id) + 1,
          center: {
            x: sourceNode.position.x + orchestraNodeWidth / 2,
            y: sourceNode.position.y + orchestraNodeHeight / 2,
          },
        });
    let routes = edgeSteps;
    if (edgeInsertion) {
      const { sourceId, targetId, index } = edgeInsertion;
      const route = edgeSteps.find(
        (item) => item.sourceId === sourceId && item.targetId === targetId,
      );
      const stepIds = [...(route?.stepIds ?? [])];
      stepIds.splice(index, 0, id);
      routes = [...edgeSteps.filter((item) => item !== route), { sourceId, targetId, stepIds }];
      if (!source) next.enabled = true;
    }
    const nodePosition = edgeInsertion ? insertionPosition(edgeInsertion.center) : position;
    const nextPositions = nodePosition
      ? { ...canvasPositions, [nodeId]: nodePosition }
      : canvasPositions;
    updateScenarios([...scenarios, next], nextPositions, routes);
    setPlacement(null);
    openNode(nodeId, !position);
  }

  function openPreview(scope: typeof previewScope = 'workflow') {
    if (previewScope !== scope) setRun(null);
    setPreviewScope(scope);
    setPanel('preview');
    setInspectorOpen(true);
  }

  async function copyNodeConfiguration(value: unknown) {
    try {
      await navigator.clipboard.writeText(JSON.stringify(value, null, 2));
      setToast({ message: 'Đã sao chép cấu hình node.', type: 'success' });
    } catch {
      setToast({ message: 'Không sao chép được cấu hình node.', type: 'error' });
    }
  }

  function deleteScenario(item: ScenarioFlow) {
    if (!editable) return;
    const id = scenarioNodeId(item.id);
    const childIds = edgeSteps
      .filter(({ targetId }) => targetId === id)
      .flatMap(({ stepIds }) => stepIds);
    const removedIds = new Set([item.id, ...childIds]);
    const nextPositions = { ...canvasPositions };
    for (const removedId of removedIds) delete nextPositions[scenarioNodeId(removedId)];
    updateScenarios(
      scenarios.filter(({ id: scenarioId }) => !removedIds.has(scenarioId)),
      nextPositions,
    );
    if (selectedId === id) selectNode(defaultNodeId);
  }

  function renderNodeMenu(node: OrchestraNode, scale: number) {
    const item = scenarios.find(({ id }) => scenarioNodeId(id) === node.id);
    const isClassifier = node.id === routerId;
    const actions: NodeAction[] = [
      {
        label: isClassifier ? 'Chạy thử bước này' : 'Chạy thử luồng',
        onSelect: () => openPreview(isClassifier ? 'classifier' : 'workflow'),
      },
      { label: 'Mở cấu hình', onSelect: () => openNode(node.id) },
    ];
    if (isClassifier) {
      if (editable) {
        actions.push(
          { label: 'Đổi node', unavailable: classifierStructureMessage },
          {
            label: 'Sao chép cấu hình',
            onSelect: () => {
              const routes = edgeSteps.filter(
                ({ sourceId, targetId }) => sourceId === routerId || targetId === routerId,
              );
              const steps = new Set(routes.flatMap(({ stepIds }) => stepIds));
              return copyNodeConfiguration({
                id: routerId,
                type: 'question_classifier',
                inputConnected: !disconnected?.input,
                scenarios: routedScenarios,
                disconnectedScenarioIds: routedScenarios
                  .filter(({ id }) => disconnectedScenarioIds.has(id))
                  .map(({ id }) => id),
                edgeSteps: routes,
                steps: scenarios.filter(({ id }) => steps.has(id)),
              });
            },
          },
          { label: 'Nhân bản', unavailable: classifierStructureMessage },
          { label: 'Xóa', danger: true, shortcut: 'Delete', onSelect: deleteClassifier },
        );
      }
      actions.push({ label: 'Xem tài liệu', onSelect: () => classifierHelp.current?.showModal() });
    } else if (editable && item) {
      actions.push(
        {
          label: 'Đổi hành động',
          onSelect: () => {
            openNode(node.id);
            requestActionFocus((request) => request + 1);
          },
        },
        {
          label: 'Sao chép cấu hình',
          onSelect: () => copyNodeConfiguration(item),
        },
        { label: 'Nhân bản', onSelect: () => addScenario(item.actionType, { source: item }) },
        { label: 'Xóa', onSelect: () => deleteScenario(item), danger: true, shortcut: 'Delete' },
      );
    }
    const description = isClassifier
      ? `${classifierDescription}${editable ? ` ${classifierStructureMessage}` : ''}`
      : item?.description || (item ? actionDetails[item.actionType].description : node.detail);
    return (
      <AiOrchestraNodeMenu
        title={node.title}
        description={description}
        actions={actions}
        scale={scale}
      />
    );
  }

  function updateLearning(patch: Partial<AutoLearningSettings>) {
    setDraft({ ...current, scenarios, autoLearning: { ...autoLearning, ...patch } });
  }

  const runPath = run?.path ?? [];
  const learningDirty = settingsQuery.data.orchestraSettings.autoLearning !== autoLearning;

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-white">
      {toast && (
        <ActionToast message={toast.message} variant={toast.type} onClose={() => setToast(null)} />
      )}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            to={orchestraListPath}
            className={iconButton}
            aria-label="Về danh sách workflow"
            title="Về danh sách workflow"
          >
            <ArrowLeft className="size-4" />
          </Link>
          <OrchestraWorkflowIconBadge
            icon={settingsQuery.data.workflow.icon}
            kind={settingsQuery.data.workflow.kind}
            className="size-9 rounded-lg"
            iconClassName="size-5"
          />
          <div className="min-w-0">
            <h1
              className="truncate text-sm font-semibold text-slate-900"
              title={settingsQuery.data.workflow.name}
            >
              {settingsQuery.data.workflow.name}
            </h1>
            <p role="status" className={`text-xs ${draft ? 'text-amber-700' : 'text-slate-500'}`}>
              {draft ? 'Có thay đổi chưa lưu' : canManage ? 'Đã đồng bộ' : 'Chỉ xem'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={button}
            aria-haspopup="dialog"
            onClick={() => navigatorDialog.current?.showModal()}
          >
            <Search className="size-4" /> Tìm node
          </button>
          <button
            type="button"
            className={`${button} text-indigo-700 aria-pressed:border-indigo-200 aria-pressed:bg-indigo-50`}
            aria-pressed={inspectorOpen && panel === 'preview'}
            aria-controls={inspectorId}
            onClick={() => openPreview()}
          >
            <Play className="size-4" /> Chạy thử
          </button>
          {!inspectorOpen && (
            <button
              ref={inspectorToggle}
              type="button"
              className={iconButton}
              title="Mở bảng cấu hình"
              aria-label="Mở bảng cấu hình"
              aria-controls={inspectorId}
              aria-expanded={false}
              onClick={() => openNode(selectedId)}
            >
              <PanelRight className="size-4" />
            </button>
          )}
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
                    setPlacement(null);
                    requestFocus(null);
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
                onClick={() => {
                  setPlacement(null);
                  save.mutate(current);
                }}
              >
                <Check className="size-4" /> {save.isPending ? 'Đang lưu…' : 'Lưu thay đổi'}
              </button>
            </>
          )}
        </div>
      </div>

      <div
        ref={workspace}
        className={`relative flex min-h-0 flex-1 bg-[#f6f7fb] ${inspectorOpen ? 'lg:pr-[24rem]' : ''}`}
        onKeyDown={(event) => {
          if (event.defaultPrevented) return;
          if (event.target instanceof Element && event.target.closest('[popover]')) return;
          if (event.key === 'Escape' && inspectorOpen) {
            event.preventDefault();
            closeInspector();
          } else if (
            event.key === 'Delete' &&
            editable &&
            !placement &&
            !event.repeat &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey &&
            event.target instanceof HTMLElement &&
            !event.target.isContentEditable &&
            !event.target.closest('input, textarea, select, [role="textbox"]') &&
            !(panel === 'preview' && event.target.closest('aside')) &&
            (scenario || selectedId === routerId)
          ) {
            event.preventDefault();
            if (scenario) deleteScenario(scenario);
            else deleteClassifier();
          }
        }}
      >
        <AiOrchestraCanvas
          key={layoutVersion}
          nodes={nodes}
          selectedId={selectedId}
          focusRequest={focusRequest}
          runPath={runPath}
          edgeSteps={edgeSteps}
          onSelect={(id, reason) => {
            if (reason === 'click') {
              openNode(id);
            } else {
              selectNode(id);
            }
          }}
          placement={editable ? placement : null}
          onPlace={(position) => {
            if (placement) {
              addScenario(placement.type, {
                position,
                label: placement.label,
                fromInput: placement.fromInput,
              });
            }
          }}
          onCancelPlacement={() => setPlacement(null)}
          renderNodeMenu={renderNodeMenu}
          onConnectionChange={editable ? updateConnection : undefined}
          renderConnectionAdd={
            editable
              ? (position, fromInput, close) => (
                  <AiOrchestraAddNode
                    autoOpen
                    classifierPresent={!classifierRemoved}
                    onClose={close}
                    variant="edge"
                    className="invisible size-0"
                    onLocateClassifier={() => locateClassifier(fromInput)}
                    onPick={(option) => {
                      if (position)
                        addScenario(option.type, { position, label: option.label, fromInput });
                      else startPlacement(option, fromInput);
                    }}
                  />
                )
              : undefined
          }
          renderEdgeAdd={
            editable
              ? (label, insertion) => (
                  <AiOrchestraAddNode
                    variant="edge"
                    classifierPresent={!classifierRemoved}
                    label={label}
                    onLocateClassifier={locateClassifier}
                    onPick={(option) =>
                      addScenario(option.type, { label: option.label, insertion })
                    }
                    className="grid size-6 place-items-center rounded-full border border-indigo-200 bg-white text-indigo-600 shadow-xs hover:border-indigo-500 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-600 aria-expanded:border-indigo-500 aria-expanded:bg-indigo-50"
                  />
                )
              : undefined
          }
          addControl={
            editable && (
              <AiOrchestraAddNode
                variant="toolbar"
                classifierPresent={!classifierRemoved}
                onLocateClassifier={locateClassifier}
                onPick={startPlacement}
                className="grid size-8 place-items-center rounded-md text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600 aria-expanded:bg-indigo-50 aria-expanded:text-indigo-700"
              />
            )
          }
          onMove={
            editable
              ? (positions) => {
                  setDraft({ ...current, canvasPositions: { ...canvasPositions, ...positions } });
                }
              : undefined
          }
        />

        <aside
          id={inspectorId}
          aria-label={panel === 'settings' ? 'Cấu hình Orchestra' : 'Chạy thử Orchestra'}
          className={`absolute inset-y-2 right-2 z-30 w-[min(23rem,calc(100%_-_1rem))] min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl motion-safe:duration-200 ${inspectorOpen ? 'visible translate-x-0 opacity-100 motion-safe:transition-[opacity,translate]' : 'invisible pointer-events-none translate-x-3 opacity-0 motion-safe:transition-[opacity,translate,visibility]'} flex`}
          inert={!inspectorOpen}
          aria-hidden={!inspectorOpen}
        >
          <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 px-3 py-2">
            {(panel === 'preview' || selectedId !== routerId) && (
              <button
                type="button"
                className={iconButton}
                title={panel === 'preview' ? 'Về bảng cấu hình' : 'Về điều phối kịch bản'}
                aria-label={panel === 'preview' ? 'Về bảng cấu hình' : 'Về điều phối kịch bản'}
                onClick={() => openNode(panel === 'preview' ? selectedId : defaultNodeId)}
              >
                <ArrowLeft className="size-4" />
              </button>
            )}
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {panel === 'preview' ? (
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-700">
                  <Play className="size-4" />
                </span>
              ) : (
                <span
                  className={`grid size-8 shrink-0 place-items-center rounded-lg ${selectedNode.iconClass}`}
                >
                  <selectedNode.icon
                    aria-hidden="true"
                    data-colored="true"
                    className="size-4 stroke-white!"
                  />
                </span>
              )}
              <h3
                ref={inspectorHeading}
                tabIndex={-1}
                className="truncate text-sm font-semibold text-slate-900 outline-none"
                title={panel === 'settings' ? selectedNode.title : undefined}
              >
                {panel === 'settings'
                  ? selectedNode.title
                  : previewScope === 'classifier'
                    ? 'Chạy thử phân loại câu hỏi'
                    : 'Chạy thử điều phối'}
              </h3>
            </div>
            <button
              type="button"
              className={iconButton}
              aria-label="Đóng bảng cấu hình"
              title="Đóng bảng cấu hình"
              onClick={closeInspector}
            >
              <X className="size-4" />
            </button>
          </div>
          <div ref={inspectorBody} className="min-h-0 flex-1 overflow-y-auto p-4">
            <OrchestraPreview
              hidden={panel !== 'preview'}
              scope={previewScope}
              settings={current}
              hasIntentRules={(previewScope === 'classifier' ? routedScenarios : ordered).some(
                (item) =>
                  item.enabled &&
                  !disconnectedScenarioIds.has(item.id) &&
                  item.triggerType === 'intent',
              )}
              run={run}
              onRun={setRun}
              onOpen={(id) => openNode(scenarioNodeId(id), true)}
              onLocate={(id) => {
                requestFocus({ id: id ? scenarioNodeId(id) : defaultNodeId });
                if (window.matchMedia('(max-width: 1023px)').matches) {
                  setInspectorOpen(false);
                  workspace.current?.scrollIntoView({ block: 'start' });
                }
              }}
            />
            {panel === 'settings' &&
              (scenario ? (
                <ScenarioEditor
                  key={scenario.id}
                  scenario={scenario}
                  inline={inlineIds.has(scenario.id)}
                  editable={editable}
                  onChange={(patch) =>
                    updateScenarios(
                      scenarios.map((item) =>
                        item.id === scenario.id ? { ...item, ...patch } : item,
                      ),
                    )
                  }
                  onDuplicate={() => addScenario(scenario.actionType, { source: scenario })}
                  onDelete={() => deleteScenario(scenario)}
                />
              ) : (
                <div className="space-y-4">
                  <p className="text-xs leading-5 text-slate-600">
                    {selectedId === entryId
                      ? 'Cung cấp nội dung tin nhắn, trạng thái tin nhắn đầu tiên và nhãn ý định nếu có.'
                      : 'Xét các kịch bản đang bật theo độ ưu tiên tăng dần. Chỉ xét nhánh dự phòng khi các điều kiện khác không khớp.'}
                  </p>
                  {selectedId === routerId && (
                    <div className="space-y-1.5">
                      {ordered.map((item, index) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => openNode(scenarioNodeId(item.id), true)}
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
                      <AiOrchestraAddNode
                        onLocateClassifier={locateClassifier}
                        onPick={startPlacement}
                        className={primary}
                      />
                      {!!Object.keys(canvasPositions).length && (
                        <button
                          type="button"
                          className={button}
                          onClick={() => {
                            setDraft({ ...current, canvasPositions: {} });
                            setPlacement(null);
                            requestFocus(null);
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

      <OrchestraNavigator
        dialogRef={navigatorDialog}
        nodes={nodes}
        scenarios={scenarios}
        selectedId={selectedId}
        onChoose={(id) => {
          navigatorDialog.current?.close();
          openNode(id, true);
        }}
      />

      <dialog
        ref={classifierHelp}
        aria-labelledby={classifierHelpTitle}
        className="m-auto w-[min(30rem,calc(100%_-_2rem))] rounded-2xl bg-white p-5 text-sm shadow-xl backdrop:bg-slate-900/40"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 id={classifierHelpTitle} className="font-semibold text-slate-900">
            Phân loại câu hỏi
          </h3>
          <button
            type="button"
            className={iconButton}
            aria-label="Đóng tài liệu"
            onClick={() => classifierHelp.current?.close()}
          >
            <X className="size-4" />
          </button>
        </div>
        <p className="mt-2 text-slate-700">{classifierDescription}</p>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-slate-700">
          <li>Nối node phân loại với các kịch bản cần xét.</li>
          <li>Mở từng kịch bản để đặt điều kiện, chỉnh độ ưu tiên và bật kịch bản.</li>
          <li>Dùng Chạy thử bước này để kiểm tra nhánh được chọn cho một tin nhắn.</li>
        </ol>
        <p className="mt-3 text-slate-600">
          Số ưu tiên nhỏ hơn được xét trước. Nhánh dự phòng được xét sau cùng.
        </p>
      </dialog>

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
  inline,
  editable,
  onChange,
  onDuplicate,
  onDelete,
}: {
  scenario: ScenarioFlow;
  inline: boolean;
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
        <span
          className={`rounded-md px-2 py-1 text-xs font-medium ${scenario.enabled ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}
        >
          {scenario.enabled ? 'Đang bật' : 'Đã tắt'}
        </span>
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
          {!inline && (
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
          )}
          <label className="flex min-h-9 items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={scenario.enabled}
              onChange={(event) => onChange({ enabled: event.target.checked })}
            />
            {inline ? 'Bật bước' : 'Bật kịch bản'}
          </label>
        </div>
        {!inline && (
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
        )}
        {!inline && scenario.triggerType !== 'fallback' && (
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
            data-orchestra-action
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
  scope,
  settings,
  hasIntentRules,
  run,
  onRun,
  onOpen,
  onLocate,
}: {
  hidden: boolean;
  scope: 'workflow' | 'classifier';
  settings: OrchestraSettings;
  hasIntentRules: boolean;
  run: OrchestraRun | null;
  onRun: (run: OrchestraRun | null) => void;
  onOpen: (id: string) => void;
  onLocate: (id?: string) => void;
}) {
  const [message, setMessage] = useState('');
  const [first, setFirst] = useState(false);
  const [intent, setIntent] = useState('');
  const matched = run?.matched;
  const isClassifier = scope === 'classifier';
  const action = matched && actionDetails[matched.actionType];
  const actionText = matched && action?.field ? matched[action.field] : undefined;

  return (
    <div hidden={hidden} className="space-y-4">
      <p className="text-xs leading-5 text-slate-600">
        {isClassifier
          ? 'Kiểm tra nhánh mà node phân loại sẽ chọn cho tin nhắn.'
          : 'Kiểm tra quy tắc phân luồng trên cấu hình đang mở.'}
      </p>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!message.trim()) return;
          onRun(
            previewOrchestraRoute(
              { incomingText: message, isFirstMessage: first, intent },
              settings,
              scope,
            ),
          );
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
        {hasIntentRules && (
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
        <div className="flex gap-2">
          <button type="submit" className={`${primary} flex-1`} disabled={!message.trim()}>
            <Play className="size-4" /> Chạy thử quy tắc
          </button>
          <button
            type="button"
            className={button}
            disabled={!message && !first && !intent}
            onClick={() => {
              setMessage('');
              setFirst(false);
              setIntent('');
              onRun(null);
            }}
          >
            <RotateCcw className="size-3.5" /> Đặt lại
          </button>
        </div>
      </form>
      <div aria-live="polite">
        {run && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
            <h4 className="font-semibold text-slate-900">
              {isClassifier ? 'Kết quả phân loại' : 'Đường đi của tin nhắn'}
            </h4>
            <ol className="space-y-2">
              {run.path.map((id) => {
                if (id === entryId) {
                  return (
                    <li key={id} className="flex items-center gap-2 text-slate-700">
                      <UserRoundPen className="size-3.5 text-slate-500" /> {entryTitle}
                    </li>
                  );
                }
                if (id === routerId)
                  return (
                    <li key={id} className="flex items-center gap-2 text-slate-700">
                      <GitBranch className="size-3.5 text-indigo-600" /> Điều phối kịch bản
                    </li>
                  );
                const step = run.steps.find((item) => scenarioNodeId(item.id) === id);
                if (!step) return null;
                const action = actionDetails[step.actionType];
                const Icon = action.icon;
                return (
                  <li key={id} className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <button
                      type="button"
                      className="flex items-center gap-2 font-medium text-slate-800 hover:underline"
                      onClick={() => onOpen(step.id)}
                    >
                      <Icon className="size-3.5 text-indigo-600" /> {step.name}
                    </button>
                    <p className="mt-1 text-slate-600">
                      {step.enabled ? action.label : 'Đã bỏ qua'}
                    </p>
                    {step.enabled && action.field && step[action.field] && (
                      <p className="mt-1 whitespace-pre-wrap break-words text-slate-600">
                        {step[action.field]}
                      </p>
                    )}
                  </li>
                );
              })}
              <li className="rounded-lg border border-slate-200 bg-white p-2.5">
                {matched && action ? (
                  <div className="space-y-1">
                    <p className="break-words font-semibold text-emerald-800">
                      {matched.name || 'Kịch bản chưa đặt tên'}
                    </p>
                    <p className="text-slate-600">
                      {triggerLabels[matched.triggerType]} · Ưu tiên {matched.priority}
                    </p>
                    {!isClassifier && <p className="font-medium text-slate-800">{action.label}</p>}
                    {!isClassifier && action.field && (
                      <p className="whitespace-pre-wrap break-words text-slate-600">
                        {actionText || 'Chưa có nội dung cấu hình.'}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-slate-700">Không có kịch bản đang bật phù hợp.</p>
                )}
              </li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={button}
                onClick={() => onLocate(isClassifier ? undefined : matched?.id)}
              >
                Xem trên sơ đồ <ArrowUpRight className="size-3.5" />
              </button>
              {matched && (
                <button type="button" className={button} onClick={() => onOpen(matched.id)}>
                  Mở kịch bản
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function OrchestraNavigator({
  dialogRef,
  nodes,
  scenarios,
  selectedId,
  onChoose,
}: {
  dialogRef: Ref<HTMLDialogElement>;
  nodes: OrchestraNode[];
  scenarios: ScenarioFlow[];
  selectedId: string;
  onChoose: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const titleId = useId();
  const terms = normalizeNodeSearch(query).split(/\s+/);
  const scenariosByNodeId = new Map(
    scenarios.map((scenario) => [scenarioNodeId(scenario.id), scenario]),
  );
  const results = nodes.filter((node) => {
    const scenario = scenariosByNodeId.get(node.id);
    const text = normalizeNodeSearch(
      [
        node.title,
        node.detail,
        node.trigger,
        scenario?.description,
        ...(scenario?.triggers ?? []),
      ].join(' '),
    );
    return terms.every((term) => text.includes(term));
  });

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => setQuery('')}
      className="m-auto w-[min(30rem,calc(100%_-_2rem))] rounded-xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/35"
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (results[0]) onChoose(results[0].id);
        }}
        className="flex items-center gap-2 border-b border-slate-200 p-2.5"
      >
        <h3 id={titleId} className="sr-only">
          Tìm node trên sơ đồ
        </h3>
        <Search className="ml-2 size-4 shrink-0 text-slate-500" />
        <input
          autoFocus
          type="search"
          aria-label="Tìm theo tên node, mô tả hoặc từ khóa"
          placeholder="Tìm theo tên hoặc từ khóa…"
          className="min-w-0 flex-1 rounded-md px-2 py-2 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button
          type="button"
          className={iconButton}
          aria-label="Đóng tìm node"
          onClick={(event) => event.currentTarget.closest('dialog')?.close()}
        >
          <X className="size-4" />
        </button>
      </form>
      <div className="max-h-[50dvh] overflow-y-auto p-2">
        {!results.length && (
          <p role="status" className="px-3 py-6 text-center text-sm text-slate-500">
            Không tìm thấy node phù hợp.
          </p>
        )}
        <ul className="space-y-1">
          {results.map((node) => (
            <li key={node.id}>
              <button
                type="button"
                aria-current={selectedId === node.id ? 'true' : undefined}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-indigo-600 aria-current:bg-indigo-50"
                onClick={() => onChoose(node.id)}
              >
                <span
                  className={`grid size-8 shrink-0 place-items-center rounded-lg ${node.iconClass}`}
                >
                  <node.icon
                    aria-hidden="true"
                    data-colored="true"
                    className="size-4 stroke-white!"
                  />
                </span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="truncate text-sm font-medium text-slate-900" title={node.title}>
                    {node.title}
                  </span>
                  <span className="truncate text-xs text-slate-600">
                    {node.disabled ? 'Đã tắt · ' : ''}
                    {node.detail}
                  </span>
                </span>
                <ArrowUpRight className="size-3.5 shrink-0 text-slate-400" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}
