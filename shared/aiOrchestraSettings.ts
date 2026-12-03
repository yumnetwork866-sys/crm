export type ScenarioTriggerType =
  | 'intent'
  | 'keyword'
  | 'exact_message'
  | 'first_message'
  | 'complaint'
  | 'fallback';

export type ScenarioActionType =
  | 'reply_template'
  | 'prompt_override'
  | 'escalate_human'
  | 'rag_knowledge'
  | 'if_else';

export type IfElseOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'starts_with'
  | 'is_empty'
  | 'is_not_empty';

export interface IfElseCondition {
  variable: string;
  operator: IfElseOperator;
  value?: string;
}

export interface IfElseConfig {
  logicalOperator: 'and' | 'or';
  conditions: IfElseCondition[];
  trueTargetId?: string;
  falseTargetId?: string;
}

export interface ReplyMessageItem {
  text?: string;
  imageUrl?: string;
}

export interface ScenarioFlow {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  triggerType: ScenarioTriggerType;
  triggers: string[];
  actionType: ScenarioActionType;
  replyTemplate?: string;
  replyMessages?: ReplyMessageItem[];
  promptOverride?: string;
  systemPromptTemplate?: string;
  escalateMessage?: string;
  ifElseConfig?: IfElseConfig;
  priority: number;
  fromInput?: true;
  fromRouter?: true;
}

export interface AutoLearningSettings {
  enabled: boolean;
  cooldownMinutes: number;
  piiMaskingEnabled: boolean;
  autoApprove: boolean;
  schedule: 'realtime' | 'nightly';
  turnGroupingEnabled: boolean;
  turnGapMinutes: number;
  semanticDedupEnabled: boolean;
  semanticDedupThreshold: number;
  semanticDedupAction: 'skip' | 'merge';
  llmDistillEnabled: boolean;
  scanMaxMessages: number;
}

export interface CanvasNodePosition {
  x: number;
  y: number;
}

export const orchestraEntryNodeId = 'node_start';
export const orchestraRouterNodeId = 'node_classifier';
export function orchestraScenarioNodeId(id: string) {
  return `scenario:${id}`;
}

export interface OrchestraEdgeSteps {
  sourceId: string;
  targetId: string;
  stepIds: string[];
}

export interface ClassifierConfig {
  inputVariable?: string;
  model?: string;
  instruction?: string;
  memoryEnabled?: boolean;
  memoryWindow?: number;
  visionEnabled?: boolean;
}

export interface OrchestraSettings {
  autoLearning: AutoLearningSettings;
  scenarios: ScenarioFlow[];
  canvasPositions?: Record<string, CanvasNodePosition>;
  nodeTitles?: Record<string, string>;
  classifierConfig?: ClassifierConfig;
  disconnected?: { input: boolean; scenarioIds: string[] };
  edgeSteps?: OrchestraEdgeSteps[];
  classifierRemoved?: true;
}

export function resolveOrchestraEdgeSteps(input: unknown, scenarios: ScenarioFlow[]) {
  if (!Array.isArray(input)) return [];
  const nodeIds = new Set(scenarios.map(({ id }) => orchestraScenarioNodeId(id)));
  const usedSteps = new Set<string>();
  const routes = new Map<string, OrchestraEdgeSteps>();
  for (const value of input) {
    if (!value || typeof value !== 'object' || !Array.isArray(value.stepIds)) continue;
    const { sourceId, targetId } = value;
    if (
      sourceId !== orchestraEntryNodeId &&
      sourceId !== orchestraRouterNodeId &&
      !nodeIds.has(sourceId)
    )
      continue;
    if (
      targetId !== orchestraRouterNodeId &&
      !nodeIds.has(targetId)
    )
      continue;
    const key = `${sourceId}:${targetId}`;
    if (routes.has(key)) continue;
    const stepIds = value.stepIds.filter((id: unknown): id is string => {
      if (typeof id !== 'string') return false;
      const nodeId = orchestraScenarioNodeId(id);
      if (!nodeIds.has(nodeId) || usedSteps.has(nodeId) || nodeId === targetId) return false;
      usedSteps.add(nodeId);
      return true;
    });
    if (stepIds.length) routes.set(key, { sourceId, targetId, stepIds });
  }
  return [...routes.values()].filter(({ targetId }) => !usedSteps.has(targetId));
}

export const defaultOrchestraWorkflowId = 'default';
export const orchestraWorkflowKinds = ['workflow', 'chatflow'] as const;
export const orchestraWorkflowIcons = ['bot', 'workflow', 'message', 'globe', 'sparkles'] as const;

export type OrchestraWorkflowKind = (typeof orchestraWorkflowKinds)[number];
export type OrchestraWorkflowIcon = (typeof orchestraWorkflowIcons)[number];

export function defaultIconForWorkflowKind(kind: OrchestraWorkflowKind): OrchestraWorkflowIcon {
  return kind === 'workflow' ? 'workflow' : 'message';
}

export interface OrchestraWorkflowMetadata {
  name: string;
  description: string;
  tags?: string[];
  icon?: OrchestraWorkflowIcon;
}

export interface OrchestraWorkflowSummary extends OrchestraWorkflowMetadata {
  id: string;
  kind: OrchestraWorkflowKind;
  tags: string[];
  icon: OrchestraWorkflowIcon;
  createdBy: string | null;
  createdAt: string | null;
  updatedAt: string;
}

export interface OrchestraWorkflowDetails {
  workflow: OrchestraWorkflowSummary;
  orchestraSettings: OrchestraSettings;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasKeywordMatch(text: string, trigger: string): boolean {
  const t = trigger.trim().toLowerCase();
  if (!t) return false;
  if (t.length <= 3) {
    const regex = new RegExp(`(?:^|[\\s.,!?;/\\-])${escapeRegExp(t)}(?:$|[\\s.,!?;/\\-])`, 'i');
    return regex.test(text);
  }
  return text.includes(t);
}

/** Matches incoming message against prioritized scenarios */
export function matchScenario(
  input: {
    incomingText: string;
    isFirstMessage?: boolean;
    brandName?: string;
    intent?: string;
    wabaPhoneId?: string;
    userId?: string;
    userName?: string;
    userPhone?: string;
  },
  scenarios: ScenarioFlow[],
): ScenarioFlow | null {
  const activeScenarios = scenarios
    .filter((s) => s.enabled)
    .sort((a, b) => a.priority - b.priority);

  const textLower = input.incomingText.trim().toLowerCase();
  const intent = input.intent?.trim().toLowerCase();
  const variables: Record<string, string | boolean | undefined> = {
    'user.input': input.incomingText,
    'sys.query': input.incomingText,
    'user.intent': input.intent ?? '',
    'sys.intent': input.intent ?? '',
    'user.is_first_message': Boolean(input.isFirstMessage),
    'sys.is_first_message': Boolean(input.isFirstMessage),
    'sys.brand': input.brandName ?? '',
    'sys.waba_phone_id': input.wabaPhoneId ?? '',
    'user.id': input.userId ?? '',
    'user.name': input.userName ?? '',
    'user.phone': input.userPhone ?? '',
  };
  let unmatchedIfFallback: ScenarioFlow | null = null;

  for (const scenario of activeScenarios) {
    if (scenario.actionType === 'if_else') {
      const passed = evaluateIfElse(scenario.ifElseConfig, variables);
      const nextId = passed
        ? scenario.ifElseConfig?.trueTargetId
        : scenario.ifElseConfig?.falseTargetId;
      if (nextId) return scenario;
      if (!unmatchedIfFallback) unmatchedIfFallback = scenario;
      continue;
    } else if (scenario.triggerType === 'intent') {
      if (intent && scenario.triggers.some((trigger) => trigger.trim().toLowerCase() === intent)) {
        return scenario;
      }
    } else if (scenario.triggerType === 'complaint') {
      const isComplaint = scenario.triggers.some((trigger) => hasKeywordMatch(textLower, trigger));
      if (isComplaint) return scenario;
    } else if (scenario.triggerType === 'first_message') {
      if (input.isFirstMessage) return scenario;
      const isGreeting = scenario.triggers.some((trigger) => hasKeywordMatch(textLower, trigger));
      if (isGreeting) return scenario;
    } else if (scenario.triggerType === 'exact_message') {
      if (
        textLower &&
        scenario.triggers.some((trigger) => trigger.trim().toLowerCase() === textLower)
      ) {
        return scenario;
      }
    } else if (scenario.triggerType === 'keyword') {
      const hasKeyword = scenario.triggers.some((trigger) => hasKeywordMatch(textLower, trigger));
      if (hasKeyword) return scenario;
    }
  }

  return (
    activeScenarios.find((scenario) => scenario.triggerType === 'fallback' && scenario.actionType !== 'if_else') ??
    unmatchedIfFallback
  );
}

export function evaluateIfElse(
  config: IfElseConfig | undefined,
  variables: Record<string, string | boolean | undefined>,
): boolean {
  const conditions = config?.conditions ?? [];
  if (conditions.length === 0) return false;
  const check = (cond: IfElseCondition): boolean => {
    const raw = variables[cond.variable];
    const actual = (raw === undefined ? '' : String(raw)).trim().toLowerCase();
    const expected = (cond.value ?? '').trim().toLowerCase();
    switch (cond.operator) {
      case 'equals':
        return actual === expected;
      case 'not_equals':
        return actual !== expected;
      case 'contains':
        return expected.length > 0 && actual.includes(expected);
      case 'not_contains':
        return expected.length === 0 || !actual.includes(expected);
      case 'starts_with':
        return expected.length > 0 && actual.startsWith(expected);
      case 'is_empty':
        return actual.length === 0;
      case 'is_not_empty':
        return actual.length > 0;
      default:
        return false;
    }
  };
  return config?.logicalOperator === 'or' ? conditions.some(check) : conditions.every(check);
}

export function previewOrchestraRoute(
  input: Parameters<typeof matchScenario>[0] & {
    wabaPhoneId?: string;
    userId?: string;
    userName?: string;
    userPhone?: string;
  },
  settings: OrchestraSettings,
  scope: 'workflow' | 'classifier' = 'workflow',
) {
  const { scenarios, edgeSteps = [], disconnected, classifierRemoved } = settings;
  const classifierConnected = !classifierRemoved && !disconnected?.input;
  const byId = new Map(scenarios.map((scenario) => [scenario.id, scenario]));
  const stepIds = new Set(edgeSteps.flatMap((edge) => edge.stepIds));
  const ifTargetIds = new Set(
    scenarios.flatMap((item) =>
      item.actionType === 'if_else'
        ? [item.ifElseConfig?.trueTargetId, item.ifElseConfig?.falseTargetId].filter(
            (id): id is string => Boolean(id),
          )
        : [],
    ),
  );
  const disconnectedIds = new Set(disconnected?.scenarioIds);
  const initialMatched = matchScenario(
    input,
    scenarios.filter(
      ({ id, fromInput, fromRouter }) =>
        !stepIds.has(id) &&
        !ifTargetIds.has(id) &&
        !disconnectedIds.has(id) &&
        (scope === 'classifier'
          ? !classifierRemoved && (!fromInput || fromRouter)
          : fromInput || classifierConnected),
    ),
  );
  const variables: Record<string, string | boolean | undefined> = {
    'user.input': input.incomingText,
    'sys.query': input.incomingText,
    'user.intent': input.intent ?? '',
    'sys.intent': input.intent ?? '',
    'user.is_first_message': Boolean(input.isFirstMessage),
    'sys.is_first_message': Boolean(input.isFirstMessage),
    'sys.brand': input.brandName ?? '',
    'sys.waba_phone_id': input.wabaPhoneId ?? '',
    'user.id': input.userId ?? '',
    'user.name': input.userName ?? '',
    'user.phone': input.userPhone ?? '',
  };
  const steps: ScenarioFlow[] = [];
  if (scope === 'classifier' && !classifierRemoved) {
    return { matched: initialMatched, path: [orchestraRouterNodeId], steps };
  }
  const path = [orchestraEntryNodeId];
  function follow(targetId: string) {
    const sourceId = path[path.length - 1];
    const edge = edgeSteps.find((edge) => edge.sourceId === sourceId && edge.targetId === targetId);
    for (const id of edge?.stepIds ?? []) {
      const step = byId.get(id);
      if (!step) continue;
      path.push(orchestraScenarioNodeId(id));
      steps.push(step);
    }
    path.push(targetId);
  }
  if (classifierConnected && !initialMatched?.fromInput) follow(orchestraRouterNodeId);
  let matched = initialMatched;
  const visited = new Set<string>();
  while (matched && !visited.has(matched.id)) {
    visited.add(matched.id);
    follow(orchestraScenarioNodeId(matched.id));
    if (matched.actionType !== 'if_else') break;
    const passed = evaluateIfElse(matched.ifElseConfig, variables);
    const nextId = passed ? matched.ifElseConfig?.trueTargetId : matched.ifElseConfig?.falseTargetId;
    if (nextId === orchestraRouterNodeId && !classifierRemoved) {
      steps.push(matched);
      follow(orchestraRouterNodeId);
      const routedNext = matchScenario(
        input,
        scenarios.filter(
          ({ id, fromInput, fromRouter }) =>
            !stepIds.has(id) &&
            !disconnectedIds.has(id) &&
            !visited.has(id) &&
            (!fromInput || fromRouter),
        ),
      );
      if (!routedNext) break;
      matched = routedNext;
      continue;
    }
    const nextScenario = nextId ? byId.get(nextId) : undefined;
    if (!nextScenario || !nextScenario.enabled || visited.has(nextScenario.id)) break;
    steps.push(matched);
    matched = nextScenario;
  }
  return { matched, path, steps };
}

export const defaultAutoLearningSettings: AutoLearningSettings = {
  enabled: true,
  cooldownMinutes: 15,
  piiMaskingEnabled: true,
  autoApprove: true,
  schedule: 'realtime',
  turnGroupingEnabled: true,
  turnGapMinutes: 5,
  semanticDedupEnabled: true,
  semanticDedupThreshold: 0.86,
  semanticDedupAction: 'skip',
  llmDistillEnabled: true,
  scanMaxMessages: 200,
};

export const defaultScenarios: ScenarioFlow[] = [
  {
    id: 'greeting',
    name: 'Chào hỏi & Phân luồng',
    description: 'Chào đón khách mới và định hướng nhu cầu tư vấn',
    enabled: true,
    triggerType: 'first_message',
    triggers: ['chào', 'alo', 'hi', 'hello', 'shop ơi', 'em ơi', 'tư vấn'],
    actionType: 'prompt_override',
    promptOverride:
      'Chào khách niềm nở, xưng hô lịch sự theo phong cách thương hiệu {{brand}}. Hỏi ngắn gọn nhu cầu của khách để tư vấn chính xác.',
    priority: 1,
  },
  {
    id: 'sales_closing',
    name: 'Báo giá & Chốt đơn',
    description: 'Hướng dẫn báo giá, đề xuất combo và hỗ trợ đặt hàng',
    enabled: true,
    triggerType: 'keyword',
    triggers: [
      'giá',
      'bao nhiêu',
      'combo',
      'ship',
      'phí ship',
      'đặt hàng',
      'mua',
      'thanh toán',
      'stk',
    ],
    actionType: 'prompt_override',
    promptOverride:
      'Báo giá rõ ràng, giới thiệu chương trình ưu đãi/combo nếu có. Hướng dẫn khách để lại SĐT và địa chỉ nhận hàng để chốt đơn nhanh.',
    priority: 2,
  },
  {
    id: 'complaint_escalation',
    name: 'Xử lý khiếu nại & Chuyển nhân viên',
    description: 'Tự động dừng AI và chuyển giao nhân viên khi khách bức xúc hoặc yêu cầu',
    enabled: true,
    triggerType: 'complaint',
    triggers: [
      'lỗi',
      'hỏng',
      'khiếu nại',
      'thất vọng',
      'lừa đảo',
      'hoàn tiền',
      'đổi trả',
      'gặp nhân viên',
      'người thật',
    ],
    actionType: 'escalate_human',
    escalateMessage:
      'Dạ em rất tiếc về sự cố này. Em xin phép chuyển cuộc trò chuyện sang chuyên viên tư vấn trực tiếp hỗ trợ mình ngay ạ!',
    priority: 3,
  },
  {
    id: 'knowledge_fallback',
    name: 'Tư vấn kiến thức chung (RAG)',
    description: 'Sử dụng Kho kiến thức & Dữ liệu tự học để giải đáp câu hỏi của khách',
    enabled: true,
    triggerType: 'fallback',
    triggers: ['*'],
    actionType: 'rag_knowledge',
    priority: 4,
  },
];

export const defaultOrchestraSettings: OrchestraSettings = {
  autoLearning: { ...defaultAutoLearningSettings },
  scenarios: [...defaultScenarios],
};

export function resolveOrchestraSettings(input: unknown): OrchestraSettings {
  if (!input || typeof input !== 'object') {
    return {
      autoLearning: { ...defaultAutoLearningSettings },
      scenarios: [...defaultScenarios],
    };
  }

  const raw = input as Record<string, any>;
  const rawLearning =
    typeof raw.autoLearning === 'object' && raw.autoLearning !== null ? raw.autoLearning : {};

  const autoLearning: AutoLearningSettings = {
    enabled:
      typeof rawLearning.enabled === 'boolean'
        ? rawLearning.enabled
        : defaultAutoLearningSettings.enabled,
    cooldownMinutes:
      typeof rawLearning.cooldownMinutes === 'number' &&
      rawLearning.cooldownMinutes >= 1 &&
      rawLearning.cooldownMinutes <= 1440
        ? Math.round(rawLearning.cooldownMinutes)
        : defaultAutoLearningSettings.cooldownMinutes,
    piiMaskingEnabled:
      typeof rawLearning.piiMaskingEnabled === 'boolean'
        ? rawLearning.piiMaskingEnabled
        : defaultAutoLearningSettings.piiMaskingEnabled,
    autoApprove:
      typeof rawLearning.autoApprove === 'boolean'
        ? rawLearning.autoApprove
        : defaultAutoLearningSettings.autoApprove,
    schedule: rawLearning.schedule === 'nightly' ? 'nightly' : 'realtime',
    turnGroupingEnabled:
      typeof rawLearning.turnGroupingEnabled === 'boolean'
        ? rawLearning.turnGroupingEnabled
        : defaultAutoLearningSettings.turnGroupingEnabled,
    turnGapMinutes:
      typeof rawLearning.turnGapMinutes === 'number' &&
      rawLearning.turnGapMinutes >= 1 &&
      rawLearning.turnGapMinutes <= 60
        ? Math.round(rawLearning.turnGapMinutes)
        : defaultAutoLearningSettings.turnGapMinutes,
    semanticDedupEnabled:
      typeof rawLearning.semanticDedupEnabled === 'boolean'
        ? rawLearning.semanticDedupEnabled
        : defaultAutoLearningSettings.semanticDedupEnabled,
    semanticDedupThreshold:
      typeof rawLearning.semanticDedupThreshold === 'number' &&
      rawLearning.semanticDedupThreshold >= 0.5 &&
      rawLearning.semanticDedupThreshold <= 0.99
        ? Number(rawLearning.semanticDedupThreshold.toFixed(2))
        : defaultAutoLearningSettings.semanticDedupThreshold,
    semanticDedupAction: rawLearning.semanticDedupAction === 'merge' ? 'merge' : 'skip',
    llmDistillEnabled:
      typeof rawLearning.llmDistillEnabled === 'boolean'
        ? rawLearning.llmDistillEnabled
        : defaultAutoLearningSettings.llmDistillEnabled,
    scanMaxMessages:
      typeof rawLearning.scanMaxMessages === 'number' &&
      rawLearning.scanMaxMessages >= 20 &&
      rawLearning.scanMaxMessages <= 1000
        ? Math.round(rawLearning.scanMaxMessages)
        : defaultAutoLearningSettings.scanMaxMessages,
  };

  let scenarios: ScenarioFlow[] = defaultScenarios;
  if (Array.isArray(raw.scenarios)) {
    scenarios = raw.scenarios
      .filter((item) => item && typeof item === 'object')
      .map((item: any, index: number): ScenarioFlow => {
        const id =
          typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `scenario_${index + 1}`;
        const name =
          typeof item.name === 'string' && item.name.trim()
            ? item.name.trim()
            : `Kịch bản ${index + 1}`;
        const description = typeof item.description === 'string' ? item.description.trim() : '';
        const enabled = typeof item.enabled === 'boolean' ? item.enabled : true;
        const validTriggers: ScenarioTriggerType[] = [
          'intent',
          'keyword',
          'exact_message',
          'first_message',
          'complaint',
          'fallback',
        ];
        const triggerType: ScenarioTriggerType = validTriggers.includes(item.triggerType)
          ? item.triggerType
          : 'keyword';
        const triggers = Array.isArray(item.triggers)
          ? item.triggers
              .filter((t: any) => typeof t === 'string' && t.trim())
              .map((t: string) => t.trim().toLowerCase())
          : [];
        const validActions: ScenarioActionType[] = [
          'reply_template',
          'prompt_override',
          'escalate_human',
          'rag_knowledge',
          'if_else',
        ];
        const actionType: ScenarioActionType = validActions.includes(item.actionType)
          ? item.actionType
          : 'prompt_override';
        const replyTemplate =
          typeof item.replyTemplate === 'string' ? item.replyTemplate : undefined;
        const rawReplyMessages: unknown = item.replyMessages;
        const replyMessages = Array.isArray(rawReplyMessages)
          ? rawReplyMessages
              .filter((entry: unknown): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
              .map((entry): ReplyMessageItem => ({
                ...(typeof entry.text === 'string' && entry.text.length > 0 ? { text: entry.text } : {}),
                ...(typeof entry.imageUrl === 'string' && entry.imageUrl.trim().length > 0
                  ? { imageUrl: entry.imageUrl.trim() }
                  : {}),
              }))
              .filter((entry) => entry.text !== undefined || entry.imageUrl !== undefined)
          : undefined;
        const promptOverride =
          typeof item.promptOverride === 'string' ? item.promptOverride : undefined;
        const systemPromptTemplate =
          typeof item.systemPromptTemplate === 'string' && item.systemPromptTemplate.trim()
            ? item.systemPromptTemplate
            : undefined;
        const escalateMessage =
          typeof item.escalateMessage === 'string' ? item.escalateMessage : undefined;
        const rawIfElse = item.ifElseConfig;
        const validOperators: IfElseOperator[] = [
          'equals',
          'not_equals',
          'contains',
          'not_contains',
          'starts_with',
          'is_empty',
          'is_not_empty',
        ];
        const ifElseConfig: IfElseConfig | undefined =
          rawIfElse && typeof rawIfElse === 'object'
            ? {
                logicalOperator: rawIfElse.logicalOperator === 'or' ? 'or' : 'and',
                conditions: Array.isArray(rawIfElse.conditions)
                  ? rawIfElse.conditions
                      .filter((c: any) => c && typeof c === 'object' && typeof c.variable === 'string')
                      .map((c: any): IfElseCondition => ({
                        variable: c.variable.trim(),
                        operator: validOperators.includes(c.operator) ? c.operator : 'equals',
                        ...(typeof c.value === 'string' ? { value: c.value } : {}),
                      }))
                  : [],
                ...(typeof rawIfElse.trueTargetId === 'string' && rawIfElse.trueTargetId.trim()
                  ? { trueTargetId: rawIfElse.trueTargetId.trim() }
                  : {}),
                ...(typeof rawIfElse.falseTargetId === 'string' && rawIfElse.falseTargetId.trim()
                  ? { falseTargetId: rawIfElse.falseTargetId.trim() }
                  : {}),
              }
            : undefined;
        const priority = Number.isFinite(item.priority) ? item.priority : index + 1;

        return {
          id,
          name,
          description,
          enabled,
          triggerType,
          triggers,
          actionType,
          replyTemplate,
          ...(replyMessages && replyMessages.length ? { replyMessages } : {}),
          promptOverride,
          ...(systemPromptTemplate ? { systemPromptTemplate } : {}),
          escalateMessage,
          ...(ifElseConfig ? { ifElseConfig } : {}),
          priority,
          ...(item.fromInput === true ? { fromInput: true } : {}),
          ...(item.fromInput === true && item.fromRouter === true ? { fromRouter: true } : {}),
        };
      });
  }

  const rawDisconnected = raw.disconnected;
  const inputDisconnected = rawDisconnected?.input === true;
  const disconnectedIds = new Set(
    Array.isArray(rawDisconnected?.scenarioIds) ? rawDisconnected.scenarioIds : [],
  );
  const disconnectedScenarioIds = scenarios
    .filter(({ id }) => disconnectedIds.has(id))
    .map(({ id }) => id);
  const edgeSteps = resolveOrchestraEdgeSteps(raw.edgeSteps, scenarios);
  const nodeTitles =
    raw.nodeTitles && typeof raw.nodeTitles === 'object'
      ? Object.fromEntries(
          Object.entries(raw.nodeTitles as Record<string, unknown>)
            .filter((entry): entry is [string, string] => {
              const [key, title] = entry;
              return (
                (key === orchestraEntryNodeId || key === orchestraRouterNodeId) &&
                typeof title === 'string' &&
                title.trim().length > 0
              );
            })
            .map(([key, title]) => [key, title.trim()]),
        )
      : undefined;

  const rawClassifier = (raw as { classifierConfig?: unknown }).classifierConfig;
  let classifierConfig: ClassifierConfig | undefined;
  if (rawClassifier && typeof rawClassifier === 'object') {
    const c = rawClassifier as Record<string, unknown>;
    const next: ClassifierConfig = {};
    if (typeof c.inputVariable === 'string' && c.inputVariable.trim()) {
      next.inputVariable = c.inputVariable.trim();
    }
    if (typeof c.model === 'string' && c.model.trim()) {
      next.model = c.model.trim();
    }
    if (typeof c.instruction === 'string' && c.instruction.trim()) {
      next.instruction = c.instruction;
    }
    if (c.memoryEnabled === true) {
      next.memoryEnabled = true;
      if (typeof c.memoryWindow === 'number' && Number.isFinite(c.memoryWindow)) {
        next.memoryWindow = Math.max(1, Math.min(200, Math.round(c.memoryWindow)));
      }
    }
    if (c.visionEnabled === true) {
      next.visionEnabled = true;
    }
    if (Object.keys(next).length > 0) {
      classifierConfig = next;
    }
  }

  return {
    autoLearning,
    scenarios,
    ...(raw.classifierRemoved === true ? { classifierRemoved: true } : {}),
    ...(edgeSteps.length ? { edgeSteps } : {}),
    ...(nodeTitles && Object.keys(nodeTitles).length ? { nodeTitles } : {}),
    ...(classifierConfig ? { classifierConfig } : {}),
    ...(inputDisconnected || disconnectedScenarioIds.length
      ? { disconnected: { input: inputDisconnected, scenarioIds: disconnectedScenarioIds } }
      : {}),
    canvasPositions:
      raw.canvasPositions && typeof raw.canvasPositions === 'object'
        ? Object.fromEntries(
            Object.entries(raw.canvasPositions)
              .filter(
                ([, pos]: [string, any]) =>
                  pos &&
                  typeof pos === 'object' &&
                  Number.isFinite(pos.x) &&
                  Number.isFinite(pos.y),
              )
              .map(([key, pos]: [string, any]) => [
                key,
                { x: Math.round(pos.x), y: Math.round(pos.y) },
              ]),
          )
        : undefined,
  };
}
