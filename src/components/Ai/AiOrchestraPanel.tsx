import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  GitBranch,
  GripVertical,
  ImagePlus,
  MessageSquare,
  PanelRight,
  Play,
  Plus,
  RotateCcw,
  Send,
  Settings,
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
  ClassifierConfig,
  IfElseCondition,
  IfElseConfig,
  IfElseOperator,
  OrchestraEdgeSteps,
  OrchestraSettings,
  OrchestraWorkflowDetails,
  ReplyMessageItem,
  ScenarioActionType,
  ScenarioFlow,
  ScenarioTriggerType,
} from '../../../shared/aiOrchestraSettings';
import {
  DEFAULT_AI_SYSTEM_PROMPT,
  SYSTEM_PROMPT_MAX_LENGTH,
} from '../../../shared/aiSystemPrompt';
import { api, ApiError } from '../../utils/apiClient';
import { renderFormattedMessage } from '../../utils/formatMessageText';
import { MessageLightbox } from '../../features/messages/components/MessageLightbox';
import { ActionToast } from '../Common/ActionToast';
import {
  AiOrchestraCanvas,
  orchestraNodeHeight,
  orchestraNodeWidth,
  orchestraRouterHeight,
} from './AiOrchestraCanvas';
import type { OrchestraEdgeInsertion, OrchestraNode } from './AiOrchestraCanvas';
import { AiOrchestraAddNode } from './AiOrchestraAddNode';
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

interface AutoLearningStatusItem {
  workerRunning: boolean;
  isScanning: boolean;
  enabled: boolean;
  schedule: 'realtime' | 'nightly';
  cooldownMinutes: number;
  lastRunAt: string | null;
  lastRunTrigger: 'cron' | 'manual' | 'backfill' | null;
  lastResult: { added: number; skipped: number; totalProcessed: number } | null;
  lastError: string | null;
  nextRunAt: string | null;
}

const insightsKey = ['ai', 'orchestra', 'insights'] as const;
const learnStatusKey = ['ai', 'orchestra', 'learn-status'] as const;
const entryTitle = 'User Input';
const classifierDescription =
  'Phân loại câu hỏi theo điều kiện và độ ưu tiên của các kịch bản nối với node.';
const classifierStructureMessage = 'Mỗi workflow hỗ trợ một node phân loại.';
const nodeOptions = orchestraNodeSections.flatMap(({ options }) => options);
const classifierOption = nodeOptions.find(({ existing }) => existing === 'classifier');
const defaultClassifierTitle = classifierOption?.label ?? 'Question Classifier';

const triggerLabels: Record<ScenarioTriggerType, string> = {
  keyword: 'Từ khóa',
  exact_message: 'Khớp tin nhắn',
  first_message: 'Tin nhắn đầu tiên',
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
  if_else: {
    label: 'IF',
    description: 'Rẽ nhánh IF theo điều kiện biến.',
    keywords: 'if else condition branch',
    field: null,
    fieldLabel: '',
    icon: GitBranch,
    style: 'bg-cyan-50 text-cyan-700',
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

type OrchestraRun = ReturnType<typeof previewOrchestraRoute> & {
  input?: {
    user: {
      input: string;
      is_first_message: boolean;
      intent?: string;
      name?: string;
      phone?: string;
    };
    sys: {
      brand?: string;
      waba_phone_id?: string;
    };
  };
};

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
  const classifierHelp = useRef<HTMLDialogElement>(null);
  const classifierHelpTitle = useId();
  const workspace = useRef<HTMLDivElement>(null);
  const inspectorBody = useRef<HTMLDivElement>(null);
  const inspectorDrawer = useRef<HTMLElement>(null);
  const inspectorHeading = useRef<HTMLHeadingElement>(null);
  const inspectorToggle = useRef<HTMLButtonElement>(null);
  const inspectorId = useId();
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [previewVersion, setPreviewVersion] = useState(0);
  const [previewContextOpen, setPreviewContextOpen] = useState(false);
  const [run, setRun] = useState<OrchestraRun | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const learningDialog = useRef<HTMLDialogElement>(null);
  const learningTitle = useId();
  const [backfillSince, setBackfillSince] = useState('2026-11-23');
  const [backfillUntil, setBackfillUntil] = useState('');

  const modelsQuery = useQuery({
    queryKey: ['ai', 'models', 'orchestra'],
    queryFn: async () => (await api.get<{ models?: string[] }>('/ai/models')).models ?? [],
    staleTime: 60_000,
    retry: false,
  });
  const availableModels = modelsQuery.data ?? [];

  const aiConfigQuery = useQuery({
    queryKey: ['ai', 'configuration', 'orchestra'],
    queryFn: async () =>
      await api.get<{ systemPromptTemplate?: string | null }>('/ai/configuration'),
    staleTime: 60_000,
    retry: false,
  });
  const defaultSystemPrompt = aiConfigQuery.data?.systemPromptTemplate ?? DEFAULT_AI_SYSTEM_PROMPT;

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
  const learnStatusQuery = useQuery({
    queryKey: learnStatusKey,
    queryFn: () => api.get<AutoLearningStatusItem>('/ai/orchestra/learn-status'),
    refetchInterval: 15_000,
  });
  const notifyError = (error: unknown, fallback: string) =>
    setToast({ message: errorMessage(error, fallback), type: 'error' });

  const save = useMutation({
    mutationFn: (settings: OrchestraSettings) =>
      api.put<OrchestraWorkflowDetails>(endpoint, settings),
    onSuccess: async (saved, submitted) => {
      const orchestraSettings = resolveOrchestraSettings(saved.orchestraSettings);
      if (orchestraSettings.classifierRemoved !== submitted.classifierRemoved) {
        setToast({
          message: 'Máy chủ chưa lưu trạng thái của node phân loại. Bản nháp vẫn còn để lưu lại.',
          type: 'error',
        });
        return;
      }
      await queryClient.cancelQueries({ queryKey: settingsKey, exact: true });
      queryClient.setQueryData(settingsKey, {
        ...saved,
        orchestraSettings,
      });
      void queryClient.invalidateQueries({ queryKey: orchestraWorkflowsKey, exact: true });
      void queryClient.invalidateQueries({ queryKey: learnStatusKey, exact: true });
      setDraft(null);
      setToast({ message: 'Đã lưu workflow.', type: 'success' });
    },
    onError: (error) => notifyError(error, 'Không lưu được cấu hình.'),
  });

  const learn = useMutation({
    mutationFn: () => api.post<{ added: number }>(`${endpoint}/learn-now`),
    onSuccess: ({ added }) => {
      void queryClient.invalidateQueries({ queryKey: insightsKey });
      void queryClient.invalidateQueries({ queryKey: learnStatusKey, exact: true });
      setToast({ message: `Đã thêm ${added} mục kiến thức từ hội thoại.`, type: 'success' });
    },
    onError: (error) => notifyError(error, 'Không thể học từ hội thoại.'),
  });

  const backfill = useMutation({
    mutationFn: () =>
      api.post<{ added: number; skipped: number; totalProcessed: number }>(
        '/ai/orchestra/learn-backfill',
        {
          since: backfillSince,
          ...(backfillUntil ? { until: backfillUntil } : {}),
          workflowId,
        },
      ),
    onSuccess: ({ added, skipped, totalProcessed }) => {
      void queryClient.invalidateQueries({ queryKey: insightsKey });
      void queryClient.invalidateQueries({ queryKey: learnStatusKey, exact: true });
      setToast({
        message: `Backfill xong ${totalProcessed} tin nhắn: thêm ${added} mục, bỏ qua ${skipped}.`,
        type: 'success',
      });
    },
    onError: (error) => notifyError(error, 'Không thể chạy backfill.'),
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

  useEffect(() => {
    setEditingTitle(false);
  }, [activeId, panel, inspectorOpen]);

  useEffect(() => {
    if (!inspectorOpen) return;
    function handleOutsidePointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (inspectorDrawer.current?.contains(target)) return;
      if (
        target.closest(
          `[aria-controls="${inspectorId}"], [data-orchestra-node], [data-orchestra-port], dialog, [popover]`,
        )
      ) {
        return;
      }
      setInspectorOpen(false);
    }
    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
  }, [inspectorOpen, inspectorId]);

  const availableSettings = draft ?? settingsQuery.data?.orchestraSettings;
  if (!availableSettings || !settingsQuery.data) {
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

  const current = availableSettings;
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
  const ifTargetIds = new Set(
    scenarios.flatMap((item) =>
      item.actionType === 'if_else'
        ? [item.ifElseConfig?.trueTargetId, item.ifElseConfig?.falseTargetId].filter(
            (id): id is string => Boolean(id),
          )
        : [],
    ),
  );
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
  const startTitle = current.nodeTitles?.[entryId] ?? entryTitle;
  const routerTitle = current.nodeTitles?.[routerId] ?? defaultClassifierTitle;
  const nodes: OrchestraNode[] = [
    {
      id: entryId,
      title: startTitle,
      detail: 'Nội dung khách hàng gửi',
      icon: UserRoundPen,
      iconClass: 'bg-blue-600',
      position: canvasPositions[entryId] ?? { x: 0, y: middle },
    },
    ...(!classifierRemoved
      ? [
          {
            id: routerId,
            title: routerTitle,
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
          trigger:
            inlineIds.has(item.id) || ifTargetIds.has(item.id) || item.actionType === 'if_else'
              ? undefined
              : triggerLabels[item.triggerType],
          ...(item.actionType === 'if_else'
            ? {
                isIfNode: true,
                trueTargetId: item.ifElseConfig?.trueTargetId
                  ? item.ifElseConfig.trueTargetId === routerId
                    ? routerId
                    : scenarioNodeId(item.ifElseConfig.trueTargetId)
                  : undefined,
                falseTargetId: item.ifElseConfig?.falseTargetId
                  ? item.ifElseConfig.falseTargetId === routerId
                    ? routerId
                    : scenarioNodeId(item.ifElseConfig.falseTargetId)
                  : undefined,
              }
            : {}),
        };
      },
    ),
  ];

  const selectedNode = nodes.find(({ id }) => id === selectedId) ?? nodes[0];

  function updateScenarios(
    next: ScenarioFlow[],
    nextPositions = canvasPositions,
    nextEdgeSteps = edgeSteps,
    nextDisconnected = disconnected,
  ) {
    const routes = resolveOrchestraEdgeSteps(nextEdgeSteps, next);
    const nextDisconnectedIds = new Set(nextDisconnected?.scenarioIds);
    const scenarioIds = next.filter(({ id }) => nextDisconnectedIds.has(id)).map(({ id }) => id);
    const inputDisconnected = nextDisconnected?.input ?? false;
    setDraft({
      ...current,
      autoLearning,
      scenarios: next,
      canvasPositions: nextPositions,
      edgeSteps: routes.length ? routes : undefined,
      disconnected:
        inputDisconnected || scenarioIds.length
          ? { input: inputDisconnected, scenarioIds }
          : undefined,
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

  function updateIfBranch(
    ifNodeId: string,
    branch: 'true' | 'false',
    targetNodeId?: string,
  ) {
    const ifScenario = scenarios.find(({ id }) => scenarioNodeId(id) === ifNodeId);
    if (!ifScenario) return;
    const resolvedTargetId =
      targetNodeId === routerId
        ? routerId
        : targetNodeId
          ? scenarios.find(({ id }) => scenarioNodeId(id) === targetNodeId)?.id
          : undefined;
    const baseConfig: IfElseConfig = ifScenario.ifElseConfig ?? {
      logicalOperator: 'and',
      conditions: [{ variable: '', operator: 'equals', value: '' }],
    };
    const nextConfig: IfElseConfig = {
      ...baseConfig,
      ...(branch === 'true'
        ? { trueTargetId: resolvedTargetId }
        : { falseTargetId: resolvedTargetId }),
    };
    updateScenarios(
      scenarios.map((item) =>
        item.id === ifScenario.id ? { ...item, ifElseConfig: nextConfig } : item,
      ),
    );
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

  function startPlacement(option: AddableOrchestraNode, fromInput = false) {
    setPlacement({ ...option, fromInput });
    setInspectorOpen(false);
    if (window.matchMedia('(max-width: 1023px)').matches) {
      workspace.current?.scrollIntoView({ block: 'start' });
    }
  }

  function updateClassifierConfig(patch: Partial<ClassifierConfig>) {
    if (!editable) return;
    const merged: ClassifierConfig = { ...current.classifierConfig, ...patch };
    const cleaned = resolveOrchestraSettings({ ...current, classifierConfig: merged }).classifierConfig;
    setDraft({
      ...current,
      autoLearning,
      scenarios,
      classifierConfig: cleaned,
    });
  }

  function commitTitle() {
    const trimmed = titleDraft.trim();
    setEditingTitle(false);
    if (!editable || !trimmed || trimmed === selectedNode.title) return;
    if (scenario) {
      updateScenarios(
        scenarios.map((item) => (item.id === scenario.id ? { ...item, name: trimmed } : item)),
      );
      return;
    }
    const nextTitles = { ...current.nodeTitles };
    const defaultTitle = selectedId === entryId ? entryTitle : defaultClassifierTitle;
    if (trimmed === defaultTitle) {
      delete nextTitles[selectedId];
    } else {
      nextTitles[selectedId] = trimmed;
    }
    setDraft({
      ...current,
      autoLearning,
      scenarios,
      nodeTitles: Object.keys(nextTitles).length ? nextTitles : undefined,
    });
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
      ifBranch,
    }: {
      source?: ScenarioFlow;
      position?: CanvasNodePosition;
      label?: string;
      fromInput?: boolean;
      insertion?: OrchestraEdgeInsertion;
      ifBranch?: { ifNodeId: string; branch: 'true' | 'false' };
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
      ? { ...source, id, priority, name, enabled: true }
      : {
          id,
          priority,
          name,
          description: '',
          enabled: true,
          triggerType: 'keyword',
          triggers: [],
          actionType,
          ...(actionType === 'if_else'
            ? {
                ifElseConfig: {
                  logicalOperator: 'and' as const,
                  conditions: [{ variable: '', operator: 'equals' as const, value: '' }],
                },
              }
            : {}),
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
    const nextDisconnected =
      !edgeInsertion && !fromInput && !source
        ? {
            input: disconnected?.input ?? false,
            scenarioIds: [...disconnectedScenarioIds, id],
          }
        : disconnected;
    const updatedScenarios = ifBranch
      ? scenarios.map((item) => {
          if (scenarioNodeId(item.id) !== ifBranch.ifNodeId) return item;
          const baseConfig: IfElseConfig = item.ifElseConfig ?? {
            logicalOperator: 'and',
            conditions: [{ variable: '', operator: 'equals', value: '' }],
          };
          return {
            ...item,
            ifElseConfig: {
              ...baseConfig,
              ...(ifBranch.branch === 'true' ? { trueTargetId: id } : { falseTargetId: id }),
            },
          };
        })
      : scenarios;
    updateScenarios([...updatedScenarios, next], nextPositions, routes, nextDisconnected);
    setPlacement(null);
    openNode(nodeId, !position);
  }

  function addClassifierClass() {
    if (!editable) return;
    const id = `custom_${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`;
    const priority = scenarios.reduce((max, item) => Math.max(max, item.priority), 0) + 1;
    const names = new Set(scenarios.map((item) => item.name));
    let index = ordered.length + 1;
    let name = `Class ${index}`;
    while (names.has(name)) {
      index += 1;
      name = `Class ${index}`;
    }
    const next: ScenarioFlow = {
      id,
      priority,
      name,
      description: '',
      enabled: true,
      triggerType: 'intent',
      triggers: [],
      actionType: 'prompt_override',
    };
    updateScenarios([...scenarios, next]);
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
            className={`${button} text-indigo-700 aria-pressed:border-indigo-200 aria-pressed:bg-indigo-50`}
            aria-pressed={inspectorOpen && panel === 'preview'}
            aria-controls={inspectorId}
            onClick={() => openPreview()}
          >
            <Play className="size-4" /> Preview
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
        className={`relative flex min-h-0 flex-1 bg-[#f6f7fb] ${inspectorOpen && panel === 'preview' ? 'lg:pr-[24rem]' : ''}`}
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
          onIfBranchChange={editable ? updateIfBranch : undefined}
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
              ? (position, fromInput, close, ifBranch) => (
                  <AiOrchestraAddNode
                    autoOpen
                    classifierPresent={!classifierRemoved}
                    onClose={close}
                    variant="edge"
                    className="invisible size-0"
                    onLocateClassifier={() => locateClassifier(fromInput)}
                    onPick={(option) => {
                      if (position)
                        addScenario(option.type, {
                          position,
                          label: option.label,
                          fromInput,
                          ifBranch,
                        });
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

        {/* Preview Drawer (right side) */}
        <aside
          ref={panel === 'preview' ? inspectorDrawer : undefined}
          id={panel === 'preview' ? inspectorId : undefined}
          aria-label="Chạy thử Orchestra"
          className={`absolute inset-y-2 right-2 z-30 w-[min(23rem,calc(100%_-_1rem))] min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl motion-safe:duration-200 ${inspectorOpen && panel === 'preview' ? 'visible translate-x-0 opacity-100 motion-safe:transition-[opacity,translate]' : 'invisible pointer-events-none translate-x-3 opacity-0 motion-safe:transition-[opacity,translate,visibility]'} flex`}
          inert={!(inspectorOpen && panel === 'preview')}
          aria-hidden={!(inspectorOpen && panel === 'preview')}
        >
          <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 px-3 py-2">
            <h3
              ref={panel === 'preview' ? inspectorHeading : undefined}
              tabIndex={-1}
              className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 outline-none"
            >
              {previewScope === 'classifier' ? 'Preview · Classifier' : 'Preview'}
            </h3>
            <button
              type="button"
              className={`${iconButton} ${previewContextOpen ? 'bg-indigo-50 text-indigo-600' : ''}`}
              aria-label="Cấu hình"
              aria-pressed={previewContextOpen}
              title="Cấu hình"
              onClick={() => setPreviewContextOpen((open) => !open)}
            >
              <Settings className="size-4" />
            </button>
            <button
              type="button"
              className={iconButton}
              aria-label="Làm mới hội thoại"
              title="Làm mới"
              onClick={() => {
                setPreviewVersion((version) => version + 1);
                setRun(null);
              }}
            >
              <RotateCcw className="size-4" />
            </button>
            <button
              type="button"
              className={iconButton}
              aria-label="Đóng bảng chạy thử"
              title="Đóng bảng chạy thử"
              onClick={closeInspector}
            >
              <X className="size-4" />
            </button>
          </div>
          <div
            ref={panel === 'preview' ? inspectorBody : undefined}
            className="min-h-0 flex-1 overflow-y-auto p-4"
          >
            <OrchestraPreview
              hidden={panel !== 'preview'}
              scope={previewScope}
              resetVersion={previewVersion}
              contextOpen={previewContextOpen}
              settings={current}
              hasIntentRules={(previewScope === 'classifier' ? routedScenarios : ordered).some(
                (item) =>
                  item.enabled &&
                  !disconnectedScenarioIds.has(item.id) &&
                  item.triggerType === 'intent',
              )}
              run={run}
              onRun={setRun}
            />
          </div>
        </aside>

        {/* n8n-style Node Settings Popup (Input Left | Settings Center | Output Right) */}
        {inspectorOpen && panel === 'settings' && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-0 backdrop-blur-[1px] sm:p-6">
            <section
              ref={inspectorDrawer}
              id={inspectorId}
              role="dialog"
              aria-modal="true"
              aria-label={`Cấu hình ${selectedNode.title}`}
              className="flex h-[100dvh] w-full flex-col overflow-hidden bg-white shadow-2xl sm:h-[min(46rem,calc(100dvh-3rem))] sm:w-[min(74rem,calc(100vw-3rem))] sm:rounded-2xl sm:border sm:border-slate-200"
            >
              <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 py-2.5 sm:px-4">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span
                    className={`grid size-8 shrink-0 place-items-center rounded-lg ${selectedNode.iconClass}`}
                  >
                    <selectedNode.icon
                      aria-hidden="true"
                      data-colored="true"
                      className="size-4 stroke-white!"
                    />
                  </span>
                  {editable && editingTitle ? (
                    <input
                      autoFocus
                      value={titleDraft}
                      aria-label="Tên node"
                      onChange={(event) => setTitleDraft(event.target.value)}
                      onBlur={commitTitle}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          commitTitle();
                        } else if (event.key === 'Escape') {
                          event.preventDefault();
                          setEditingTitle(false);
                        }
                      }}
                      className="min-w-0 flex-1 rounded border border-indigo-400 bg-white px-2 py-0.5 text-sm font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-100"
                    />
                  ) : (
                    <h3
                      ref={inspectorHeading}
                      tabIndex={-1}
                      onDoubleClick={() => {
                        if (!editable) return;
                        setTitleDraft(selectedNode.title);
                        setEditingTitle(true);
                      }}
                      className={`truncate text-sm font-semibold text-slate-900 outline-none ${editable ? 'cursor-text' : ''}`}
                      title={editable ? `${selectedNode.title} (nhấn đúp để đổi tên)` : selectedNode.title}
                    >
                      {selectedNode.title}
                    </h3>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {editable && scenario && (
                    <>
                      <button
                        type="button"
                        className={iconButton}
                        aria-label="Nhân bản"
                        title="Nhân bản"
                        onClick={() => addScenario(scenario.actionType, { source: scenario })}
                      >
                        <Copy className="size-4" />
                      </button>
                      <button
                        type="button"
                        className={`${iconButton} hover:bg-rose-50 hover:text-rose-600`}
                        aria-label="Xóa"
                        title="Xóa"
                        onClick={() => deleteScenario(scenario)}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </>
                  )}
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
              </div>

              {/* 3-Column n8n Layout (always 3 columns, horizontal scroll on narrow screens) */}
              <div className="grid min-h-0 flex-1 grid-cols-[minmax(14rem,0.95fr)_minmax(20rem,1.45fr)_minmax(15rem,1fr)] overflow-x-auto overflow-y-hidden">
                {/* LEFT: INPUT */}
                <div className="flex min-h-0 min-w-0 flex-col border-r border-slate-200 bg-slate-50/60">
                  <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 px-4 py-2.5">
                    <span className="text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
                      Input
                    </span>
                    {run?.input && (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                        LAST RUN
                      </span>
                    )}
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto p-4">
                    <NodeInputPane run={run} />
                  </div>
                </div>

                {/* CENTER: SETTINGS */}
                <div className="flex min-h-0 min-w-0 flex-col bg-white">
                  <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 px-4 py-2">
                    <span className="border-b-2 border-indigo-600 pb-0.5 text-[11px] font-semibold tracking-wide text-slate-900 uppercase">
                      Parameters
                    </span>
                    <button
                      type="button"
                      aria-label="Chạy thử"
                      title="Chạy thử"
                      className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 text-[11px] font-semibold !text-white text-white shadow-xs transition hover:bg-indigo-700"
                      onClick={() => openPreview(selectedId === routerId ? 'classifier' : 'workflow')}
                    >
                      <Play className="size-3" /> Chạy thử
                    </button>
                  </div>
                  <div ref={inspectorBody} className="min-h-0 flex-1 overflow-y-auto p-4">
                    {scenario ? (
                      <ScenarioEditor
                        key={scenario.id}
                        scenario={scenario}
                        defaultSystemPrompt={defaultSystemPrompt}
                        inline={inlineIds.has(scenario.id) || ifTargetIds.has(scenario.id)}
                        editable={editable}
                        onChange={(patch) =>
                          updateScenarios(
                            scenarios.map((item) =>
                              item.id === scenario.id ? { ...item, ...patch } : item,
                            ),
                          )
                        }
                      />
                    ) : selectedId === routerId ? (
                      <QuestionClassifierEditor
                        config={current.classifierConfig}
                        availableModels={availableModels}
                        classes={routedScenarios.filter(
                          (item) =>
                            !disconnectedScenarioIds.has(item.id) && item.actionType !== 'if_else',
                        )}
                        editable={editable}
                        onChangeConfig={updateClassifierConfig}
                        onUpdateClass={(id, patch) =>
                          updateScenarios(
                            scenarios.map((item) => (item.id === id ? { ...item, ...patch } : item)),
                          )
                        }
                        onDeleteClass={deleteScenario}
                        onAddClass={addClassifierClass}
                      />
                    ) : null}
                  </div>
                </div>

                {/* RIGHT: OUTPUT */}
                <div className="flex min-h-0 min-w-0 flex-col border-l border-slate-200 bg-slate-50/60">
                  <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 px-4 py-2.5">
                    <span className="text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
                      Output
                    </span>
                    {run && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          run.matched
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {run.matched ? 'SUCCEEDED' : 'NO MATCH'}
                      </span>
                    )}
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto p-4">
                    <NodeLastRunView
                      run={run}
                      isClassifier={selectedId === routerId}
                    />
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>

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
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">
              Lịch chạy cron
              <select
                className="rounded-md border border-slate-200 p-1"
                value={autoLearning.schedule}
                onChange={(event) =>
                  updateLearning({ schedule: event.target.value as 'realtime' | 'nightly' })
                }
              >
                <option value="realtime">Định kỳ theo phút</option>
                <option value="nightly">Hàng đêm (02:00)</option>
              </select>
            </label>
            {autoLearning.schedule === 'realtime' && (
              <label className="flex items-center gap-2">
                Chu kỳ (phút)
                <input
                  type="number"
                  min={5}
                  max={1440}
                  className="w-20 rounded-md border border-slate-200 p-1"
                  value={autoLearning.cooldownMinutes}
                  onChange={(event) =>
                    updateLearning({
                      cooldownMinutes: Math.max(5, Number(event.target.value) || 15),
                    })
                  }
                />
              </label>
            )}
          </div>
        </fieldset>
        {learnStatusQuery.data && (
          <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-slate-700">
                Cronjob:{' '}
                {learnStatusQuery.data.isScanning
                  ? 'Đang quét…'
                  : learnStatusQuery.data.enabled && learnStatusQuery.data.workerRunning
                    ? 'Đang bật'
                    : 'Đang tạm dừng'}
              </span>
              {learnStatusQuery.data.nextRunAt && (
                <span>
                  Lần tới: {new Date(learnStatusQuery.data.nextRunAt).toLocaleString('vi-VN')}
                </span>
              )}
            </div>
            {learnStatusQuery.data.lastRunAt && (
              <p className="mt-1">
                Lần gần nhất: {new Date(learnStatusQuery.data.lastRunAt).toLocaleString('vi-VN')} (
                {learnStatusQuery.data.lastRunTrigger})
                {learnStatusQuery.data.lastResult
                  ? ` · +${learnStatusQuery.data.lastResult.added} mới, bỏ qua ${learnStatusQuery.data.lastResult.skipped}/${learnStatusQuery.data.lastResult.totalProcessed}`
                  : ''}
              </p>
            )}
            {learnStatusQuery.data.lastError && (
              <p className="mt-1 text-rose-600">Lỗi: {learnStatusQuery.data.lastError}</p>
            )}
          </div>
        )}
        {canManage && (
          <div className="mb-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={primary}
                disabled={
                  !editable ||
                  learn.isPending ||
                  backfill.isPending ||
                  !autoLearning.enabled ||
                  learningDirty
                }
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
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs">
              <span className="font-medium text-slate-700">Backfill:</span>
              <label className="flex items-center gap-1.5 text-slate-600">
                Từ
                <input
                  type="date"
                  value={backfillSince}
                  onChange={(event) => setBackfillSince(event.target.value)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                />
              </label>
              <label className="flex items-center gap-1.5 text-slate-600">
                Đến
                <input
                  type="date"
                  value={backfillUntil}
                  onChange={(event) => setBackfillUntil(event.target.value)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                />
              </label>
              <button
                type="button"
                className="inline-flex min-h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45"
                disabled={
                  !editable ||
                  backfill.isPending ||
                  learn.isPending ||
                  !autoLearning.enabled ||
                  !backfillSince ||
                  learningDirty
                }
                onClick={() => backfill.mutate()}
              >
                {backfill.isPending ? 'Đang backfill…' : 'Chạy backfill'}
              </button>
            </div>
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

const ifElseOperators: { value: IfElseOperator; label: string; needsValue: boolean }[] = [
  { value: 'contains', label: 'Chứa', needsValue: true },
  { value: 'not_contains', label: 'Không chứa', needsValue: true },
  { value: 'equals', label: 'Bằng', needsValue: true },
  { value: 'not_equals', label: 'Khác', needsValue: true },
  { value: 'starts_with', label: 'Bắt đầu bằng', needsValue: true },
  { value: 'is_empty', label: 'Rỗng', needsValue: false },
  { value: 'is_not_empty', label: 'Không rỗng', needsValue: false },
];

function PromptVariableEditor({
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

function ScenarioEditor({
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

function VariableDropInput({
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

function IfElseEditor({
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

interface PreviewChatItem {
  id: string;
  role: 'customer' | 'bot';
  time: string;
  messages: ReplyMessageItem[];
  matchedName?: string;
  matchedId?: string;
  actionLabel?: string;
  pending?: boolean;
  error?: string;
}

function formatPreviewTime() {
  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());
}

const PREVIEW_CONTEXT_STORAGE_KEY = 'yumcrm_orchestra_preview_context';

function readStoredPreviewContext(): {
  selectedWabaPhoneId: string;
  testUserName: string;
  testUserPhone: string;
} {
  try {
    const raw = window.localStorage.getItem(PREVIEW_CONTEXT_STORAGE_KEY);
    if (!raw) return { selectedWabaPhoneId: '', testUserName: '', testUserPhone: '' };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      selectedWabaPhoneId:
        typeof parsed.selectedWabaPhoneId === 'string' ? parsed.selectedWabaPhoneId : '',
      testUserName: typeof parsed.testUserName === 'string' ? parsed.testUserName : '',
      testUserPhone: typeof parsed.testUserPhone === 'string' ? parsed.testUserPhone : '',
    };
  } catch {
    return { selectedWabaPhoneId: '', testUserName: '', testUserPhone: '' };
  }
}

function OrchestraPreview({
  hidden,
  scope,
  resetVersion,
  contextOpen,
  settings,
  hasIntentRules,
  run: _run,
  onRun,
}: {
  hidden: boolean;
  scope: 'workflow' | 'classifier';
  resetVersion: number;
  contextOpen: boolean;
  settings: OrchestraSettings;
  hasIntentRules: boolean;
  run: OrchestraRun | null;
  onRun: (run: OrchestraRun | null) => void;
}) {
  const [message, setMessage] = useState('');
  const [intent, setIntent] = useState('');
  const [storedContext] = useState(readStoredPreviewContext);
  const [selectedWabaPhoneId, setSelectedWabaPhoneId] = useState(storedContext.selectedWabaPhoneId);
  const [testUserName, setTestUserName] = useState(storedContext.testUserName);
  const [testUserPhone, setTestUserPhone] = useState(storedContext.testUserPhone);
  const [chat, setChat] = useState<PreviewChatItem[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const isClassifier = scope === 'classifier';

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PREVIEW_CONTEXT_STORAGE_KEY,
        JSON.stringify({ selectedWabaPhoneId, testUserName, testUserPhone }),
      );
    } catch {
      // Ignore storage quota or private browsing errors.
    }
  }, [selectedWabaPhoneId, testUserName, testUserPhone]);

  const phonesQuery = useQuery({
    queryKey: ['meta', 'business-phones', 'orchestra'],
    queryFn: async () =>
      await api.get<{
        success?: boolean;
        selectedPhoneNumberId?: string;
        phoneNumbers?: Array<{
          id: string;
          verifiedName?: string;
          displayPhoneNumber?: string;
        }>;
      }>('/meta/business-phones'),
    staleTime: 60_000,
    retry: false,
  });
  const wabaPhones = phonesQuery.data?.phoneNumbers ?? [];
  const activeWabaPhone =
    wabaPhones.find((phone) => phone.id === selectedWabaPhoneId) ??
    wabaPhones.find((phone) => phone.id === phonesQuery.data?.selectedPhoneNumberId) ??
    wabaPhones[0];
  const effectiveWabaPhoneId = activeWabaPhone?.id ?? '';
  const effectiveBrand = activeWabaPhone?.verifiedName?.trim() || undefined;

  useEffect(() => {
    if (!resetVersion) return;
    setChat([]);
    setMessage('');
    setIntent('');
  }, [resetVersion]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat]);

  async function sendMessage(overrideText?: string) {
    const trimmed = (overrideText ?? message).trim();
    if (!trimmed || isGenerating) return;
    const now = formatPreviewTime();
    const isFirstMessage = !chat.some((item) => item.role === 'customer');
    const trimmedName = testUserName.trim();
    const trimmedPhone = testUserPhone.trim();
    const route = previewOrchestraRoute(
      {
        incomingText: trimmed,
        isFirstMessage,
        intent,
        brandName: effectiveBrand,
        wabaPhoneId: effectiveWabaPhoneId || undefined,
        userName: trimmedName || undefined,
        userPhone: trimmedPhone || undefined,
      },
      settings,
      scope,
    );
    onRun({
      ...route,
      input: {
        user: {
          input: trimmed,
          is_first_message: isFirstMessage,
          ...(intent.trim() ? { intent: intent.trim() } : {}),
          ...(trimmedName ? { name: trimmedName } : {}),
          ...(trimmedPhone ? { phone: trimmedPhone } : {}),
        },
        sys: {
          ...(effectiveBrand ? { brand: effectiveBrand } : {}),
          ...(effectiveWabaPhoneId ? { waba_phone_id: effectiveWabaPhoneId } : {}),
        },
      },
    });

    const userMsg: PreviewChatItem = {
      id: `u_${Date.now()}`,
      role: 'customer',
      time: now,
      messages: [{ text: trimmed }],
    };
    const botId = `b_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const matched = route.matched;
    const actionLabel = matched ? actionDetails[matched.actionType].label : undefined;

    if (!overrideText) setMessage('');

    if (!matched) {
      setChat((prev) => [
        ...prev,
        userMsg,
        {
          id: botId,
          role: 'bot',
          time: now,
          messages: [{ text: 'Không có nhánh phù hợp với tin nhắn này.' }],
        },
      ]);
      return;
    }

    if (matched.actionType === 'reply_template') {
      const items: ReplyMessageItem[] = matched.replyMessages?.length
        ? matched.replyMessages
        : [{ text: matched.replyTemplate || 'Chưa có nội dung trả lời mẫu.' }];
      setChat((prev) => [
        ...prev,
        userMsg,
        {
          id: botId,
          role: 'bot',
          time: now,
          messages: items,
          matchedName: matched.name || 'Kịch bản chưa đặt tên',
          matchedId: matched.id,
          actionLabel,
        },
      ]);
      return;
    }

    if (matched.actionType === 'if_else') {
      setChat((prev) => [
        ...prev,
        userMsg,
        {
          id: botId,
          role: 'bot',
          time: now,
          messages: [{ text: 'Điều kiện IF đã chạy nhưng chưa chọn nhánh đích.' }],
          matchedName: matched.name || 'IF',
          matchedId: matched.id,
          actionLabel,
        },
      ]);
      return;
    }

    if (matched.actionType === 'escalate_human') {
      setChat((prev) => [
        ...prev,
        userMsg,
        {
          id: botId,
          role: 'bot',
          time: now,
          messages: [{ text: matched.escalateMessage || 'Đã chuyển tiếp nhân viên hỗ trợ.' }],
          matchedName: matched.name || 'Kịch bản chưa đặt tên',
          matchedId: matched.id,
          actionLabel,
        },
      ]);
      return;
    }

    const historyPayload = [
      ...chat.flatMap((entry) =>
        entry.messages
          .filter((m) => m.text?.trim())
          .map((m) => ({
            sender: entry.role === 'customer' ? ('customer' as const) : ('agent' as const),
            content: m.text!.trim(),
          })),
      ),
      { sender: 'customer' as const, content: trimmed },
    ];

    setChat((prev) => [
      ...prev,
      userMsg,
      {
        id: botId,
        role: 'bot',
        time: now,
        messages: [],
        matchedName: matched.name || 'Kịch bản chưa đặt tên',
        matchedId: matched.id,
        actionLabel,
        pending: true,
      },
    ]);
    setIsGenerating(true);

    try {
      const response = await api.post<{ answer?: string; suggestions?: string[] }>('/ai/test', {
        messages: historyPayload,
      });
      const replyText =
        response.answer?.trim() ||
        response.suggestions?.[0]?.trim() ||
        (matched.promptOverride?.trim()
          ? `(AI đã xử lý theo chỉ dẫn: ${matched.promptOverride})`
          : 'AI chưa trả về nội dung phản hồi.');
      setChat((prev) =>
        prev.map((item) =>
          item.id === botId ? { ...item, pending: false, messages: [{ text: replyText }] } : item,
        ),
      );
    } catch (error) {
      setChat((prev) =>
        prev.map((item) =>
          item.id === botId
            ? {
                ...item,
                pending: false,
                messages: [
                  { text: matched.promptOverride || 'Không gọi được AI để tạo phản hồi thử.' },
                ],
                error: errorMessage(error, 'Lỗi kết nối AI'),
              }
            : item,
        ),
      );
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <div hidden={hidden} className={hidden ? 'hidden' : 'flex h-full flex-col gap-2.5'}>
      {contextOpen && (
        <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 text-[11px]">
          <span className="block font-semibold text-slate-600">Cấu hình</span>
          {wabaPhones.length > 0 && (
            <select
              aria-label="Số WABA chạy thử"
              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-800 outline-none focus:border-indigo-500"
              value={effectiveWabaPhoneId}
              onChange={(event) => setSelectedWabaPhoneId(event.target.value)}
            >
              {wabaPhones.map((phone) => (
                <option key={phone.id} value={phone.id}>
                  {phone.verifiedName || 'WhatsApp'} ({phone.displayPhoneNumber || phone.id})
                </option>
              ))}
            </select>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              aria-label="Tên khách hàng thử"
              placeholder="user.name"
              className="min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-800 outline-none focus:border-indigo-500"
              value={testUserName}
              onChange={(event) => setTestUserName(event.target.value)}
            />
            <input
              type="text"
              aria-label="SĐT khách hàng thử"
              placeholder="user.phone"
              className="min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-800 outline-none focus:border-indigo-500"
              value={testUserPhone}
              onChange={(event) => setTestUserPhone(event.target.value)}
            />
          </div>
        </div>
      )}

      {hasIntentRules && (
        <input
          aria-label="Nhãn ý định đầu vào"
          placeholder="Nhãn ý định (tuỳ chọn)…"
          className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white"
          value={intent}
          onChange={(event) => setIntent(event.target.value)}
        />
      )}

      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto rounded-2xl border border-slate-200/80 bg-gradient-to-b from-slate-50/90 to-slate-100/50 p-3">
        {!chat.length && (
          <div className="flex h-full min-h-44 flex-col items-center justify-center px-3 text-center">
            <p className="text-xs font-semibold text-slate-600">Bắt đầu trò chuyện thử</p>
          </div>
        )}
        {chat.map((entry) =>
          entry.role === 'customer' ? (
            <div key={entry.id} className="flex flex-col items-end gap-1">
              <div
                style={{ color: '#ffffff' }}
                className="max-w-[84%] rounded-2xl rounded-br-sm bg-indigo-600 px-3.5 py-2 text-xs leading-5 whitespace-pre-wrap text-white! shadow-xs"
              >
                {entry.messages[0]?.text}
              </div>
              <span className="px-1 text-[10px] text-slate-400 tabular-nums">{entry.time}</span>
            </div>
          ) : (
            <div key={entry.id} className="space-y-1.5">
                {entry.pending ? (
                  <div className="inline-flex items-center gap-1 rounded-2xl rounded-tl-sm border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-xs">
                    <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.2s]" />
                    <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.1s]" />
                    <span className="size-1.5 animate-bounce rounded-full bg-slate-400" />
                  </div>
                ) : (
                  <div className="space-y-1">
                    {entry.messages.map((msg, idx) => (
                      <div key={idx} className="flex justify-start">
                        <div className="max-w-[92%] space-y-1.5 rounded-2xl rounded-tl-sm border border-slate-200/80 bg-white px-3.5 py-2 text-xs leading-5 text-slate-800 shadow-xs">
                          {msg.imageUrl && (
                            <button
                              type="button"
                              onClick={() => setLightboxImage(msg.imageUrl!)}
                              className="block w-full overflow-hidden rounded-lg border border-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600"
                              title="Bấm để phóng to ảnh"
                            >
                              <img
                                src={msg.imageUrl}
                                alt={`Ảnh phản hồi ${idx + 1}`}
                                className="max-h-40 w-full cursor-zoom-in object-cover transition hover:opacity-95"
                              />
                            </button>
                          )}
                          {msg.text && (
                            <div className="whitespace-pre-wrap break-words">
                              {renderFormattedMessage(msg.text)}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {entry.error && <p className="text-[10px] text-amber-700">Lưu ý: {entry.error}</p>}
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                  <span className="tabular-nums">{entry.time}</span>
                </div>
            </div>
          ),
        )}
        <div ref={chatEndRef} />
      </div>

      <form
        className="flex items-end gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs transition focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-100"
        onSubmit={(event) => {
          event.preventDefault();
          void sendMessage();
        }}
      >
        <textarea
          aria-label="Nhập tin nhắn thử"
          rows={1}
          placeholder="Nhập tin nhắn khách hàng…"
          className="max-h-24 min-h-8 min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-xs leading-5 text-slate-800 outline-none placeholder:text-slate-400"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void sendMessage();
            }
          }}
        />
        <button
          type="submit"
          aria-label="Gửi tin nhắn thử"
          disabled={!message.trim() || isGenerating}
          className="grid size-8 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white transition hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400"
        >
          <Send className="size-3.5" />
        </button>
      </form>
      <MessageLightbox imageUrl={lightboxImage} onClose={() => setLightboxImage(null)} />
    </div>
  );
}

const systemVariables = [
  { name: 'sys.brand', type: 'String', desc: 'Tên thương hiệu / WABA' },
  { name: 'sys.waba_phone_id', type: 'String', desc: 'ID số điện thoại WABA' },
] as const;

const userVariables = [
  { name: 'user.input', type: 'String', desc: 'Nội dung tin nhắn khách hàng' },
  { name: 'user.intent', type: 'String', desc: 'Nhãn ý định (nếu có)' },
  { name: 'user.is_first_message', type: 'Boolean', desc: 'Tin nhắn đầu tiên' },
  { name: 'user.id', type: 'String', desc: 'ID khách hàng (nếu có)' },
  { name: 'user.name', type: 'String', desc: 'Tên khách hàng' },
  { name: 'user.phone', type: 'String', desc: 'Số điện thoại khách hàng' },
] as const;

function QuestionClassifierEditor({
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

const variableGroups = [
  {
    title: 'System Variables',
    items: systemVariables,
  },
  {
    title: 'User Variables',
    items: userVariables,
  },
] as const;

function NodeInputPane({ run }: { run: OrchestraRun | null }) {
  return (
    <div className="space-y-4 text-xs">
      {run?.input && (
        <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3">
          <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
            Dữ liệu đầu vào
          </span>
          <pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 text-[11px] leading-relaxed text-slate-100">
            {JSON.stringify(run.input, null, 2)}
          </pre>
        </div>
      )}

      {variableGroups.map((group) => (
        <details key={group.title} open className="group space-y-1.5">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase select-none">
            <ChevronRight className="size-3.5 text-slate-400 transition group-open:rotate-90" />
            {group.title}
          </summary>
          <div className="space-y-1.5 pl-1">
            {group.items.map((variable) => (
              <div
                key={variable.name}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData('application/x-orchestra-var', variable.name);
                  event.dataTransfer.setData('text/plain', variable.name);
                  event.dataTransfer.effectAllowed = 'copy';
                }}
                title={variable.desc}
                className="flex cursor-grab items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs transition hover:border-indigo-300 hover:bg-indigo-50/40 active:cursor-grabbing"
              >
                <code className="truncate font-semibold text-slate-800">{variable.name}</code>
                <span className="shrink-0 rounded bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">
                  {variable.type}
                </span>
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

function NodeLastRunView({
  run,
  isClassifier,
}: {
  run: OrchestraRun | null;
  isClassifier: boolean;
}) {
  if (!run) return null;

  return (
    <div className="space-y-3 text-xs">
      <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3">
        <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
          Dữ liệu đầu ra
        </span>
        <pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 text-[11px] leading-relaxed text-slate-100">
          {JSON.stringify(
            isClassifier
              ? { class_name: run.matched?.name ?? null }
              : {
                  matched: run.matched?.name ?? null,
                  actionType: run.matched?.actionType ?? null,
                  steps: run.steps.map((step) => step.name),
                },
            null,
            2,
          )}
        </pre>
      </div>
    </div>
  );
}
