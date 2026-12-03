import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Copy,
  GitBranch,
  PanelRight,
  Play,
  RotateCcw,
  Settings,
  Trash2,
  UserRoundPen,
  X,
} from 'lucide-react';
import {
  orchestraEntryNodeId as entryId,
  orchestraRouterNodeId as routerId,
  orchestraScenarioNodeId as scenarioNodeId,
  resolveOrchestraEdgeSteps,
  resolveOrchestraSettings,
} from '../../../shared/aiOrchestraSettings';
import type {
  CanvasNodePosition,
  ClassifierConfig,
  IfElseConfig,
  OrchestraEdgeSteps,
  OrchestraSettings,
  OrchestraWorkflowDetails,
  ScenarioActionType,
  ScenarioFlow,
} from '../../../shared/aiOrchestraSettings';
import { DEFAULT_AI_SYSTEM_PROMPT } from '../../../shared/aiSystemPrompt';
import { api } from '../../utils/apiClient';
import { ActionToast } from '../Common/ActionToast';
import {
  AiOrchestraCanvas,
  orchestraNodeHeight,
  orchestraNodeWidth,
  orchestraRouterHeight,
} from './AiOrchestraCanvas';
import type { OrchestraEdgeInsertion, OrchestraNode } from './AiOrchestraCanvas';
import { AiOrchestraAddNode } from './AiOrchestraAddNode';
import { QuestionClassifierEditor } from './AiOrchestraClassifierEditor';
import { NodeInputPane, NodeLastRunView } from './AiOrchestraInspectorPanes';
import { AiOrchestraNodeMenu } from './AiOrchestraNodeMenu';
import type { NodeAction } from './AiOrchestraNodeMenu';
import { OrchestraPreview } from './AiOrchestraPreview';
import { ScenarioEditor } from './AiOrchestraScenarioEditor';
import { OrchestraWorkflowIconBadge } from './OrchestraWorkflowAppearance';
import { orchestraNodeSections } from './orchestraNodeCatalog';
import type { AddableOrchestraNode } from './orchestraNodeCatalog';
import {
  actionDetails,
  button,
  errorMessage,
  fieldLabel,
  iconButton,
  input,
  primary,
  triggerLabels,
  type OrchestraRun,
} from './orchestraPanelShared';
import {
  orchestraListPath,
  orchestraWorkflowEndpoint,
  orchestraWorkflowKey,
  orchestraWorkflowsKey,
} from './orchestraWorkflows';

const entryTitle = 'User Input';
const classifierDescription =
  'Phân loại câu hỏi theo điều kiện và độ ưu tiên của các kịch bản nối với node.';
const classifierStructureMessage = 'Mỗi workflow hỗ trợ một node phân loại.';
const nodeOptions = orchestraNodeSections.flatMap(({ options }) => options);
const classifierOption = nodeOptions.find(({ existing }) => existing === 'classifier');
const defaultClassifierTitle = classifierOption?.label ?? 'Question Classifier';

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
      setDraft(null);
      setToast({ message: 'Đã lưu workflow.', type: 'success' });
    },
    onError: (error) => notifyError(error, 'Không lưu được cấu hình.'),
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

  const runPath = run?.path ?? [];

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
    </div>
  );
}

