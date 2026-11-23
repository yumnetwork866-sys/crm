export type ScenarioTriggerType =
  | 'intent'
  | 'keyword'
  | 'first_message'
  | 'complaint'
  | 'fallback';

export type ScenarioActionType =
  | 'reply_template'
  | 'prompt_override'
  | 'escalate_human'
  | 'rag_knowledge';

export interface ScenarioFlow {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  triggerType: ScenarioTriggerType;
  triggers: string[];
  actionType: ScenarioActionType;
  replyTemplate?: string;
  promptOverride?: string;
  escalateMessage?: string;
  priority: number;
}

export interface AutoLearningSettings {
  enabled: boolean;
  minQualityScore: number;
  cooldownMinutes: number;
  piiMaskingEnabled: boolean;
  autoApprove: boolean;
  schedule: 'realtime' | 'nightly';
}

export interface OrchestraSettings {
  autoLearning: AutoLearningSettings;
  scenarios: ScenarioFlow[];
}

export const defaultAutoLearningSettings: AutoLearningSettings = {
  enabled: true,
  minQualityScore: 8,
  cooldownMinutes: 15,
  piiMaskingEnabled: true,
  autoApprove: true,
  schedule: 'realtime',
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
  const rawLearning = typeof raw.autoLearning === 'object' && raw.autoLearning !== null
    ? raw.autoLearning
    : {};

  const autoLearning: AutoLearningSettings = {
    enabled: typeof rawLearning.enabled === 'boolean' ? rawLearning.enabled : defaultAutoLearningSettings.enabled,
    minQualityScore:
      typeof rawLearning.minQualityScore === 'number' &&
      rawLearning.minQualityScore >= 1 &&
      rawLearning.minQualityScore <= 10
        ? Math.round(rawLearning.minQualityScore)
        : defaultAutoLearningSettings.minQualityScore,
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
    schedule:
      rawLearning.schedule === 'nightly' ? 'nightly' : 'realtime',
  };

  let scenarios: ScenarioFlow[] = defaultScenarios;
  if (Array.isArray(raw.scenarios) && raw.scenarios.length > 0) {
    scenarios = raw.scenarios.map((item: any, index: number): ScenarioFlow => {
      const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `scenario_${index + 1}`;
      const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `Kịch bản ${index + 1}`;
      const description = typeof item.description === 'string' ? item.description.trim() : '';
      const enabled = typeof item.enabled === 'boolean' ? item.enabled : true;
      const validTriggers: ScenarioTriggerType[] = ['intent', 'keyword', 'first_message', 'complaint', 'fallback'];
      const triggerType: ScenarioTriggerType = validTriggers.includes(item.triggerType)
        ? item.triggerType
        : 'keyword';
      const triggers = Array.isArray(item.triggers)
        ? item.triggers.filter((t: any) => typeof t === 'string' && t.trim()).map((t: string) => t.trim().toLowerCase())
        : [];
      const validActions: ScenarioActionType[] = ['reply_template', 'prompt_override', 'escalate_human', 'rag_knowledge'];
      const actionType: ScenarioActionType = validActions.includes(item.actionType)
        ? item.actionType
        : 'prompt_override';
      const replyTemplate = typeof item.replyTemplate === 'string' ? item.replyTemplate : undefined;
      const promptOverride = typeof item.promptOverride === 'string' ? item.promptOverride : undefined;
      const escalateMessage = typeof item.escalateMessage === 'string' ? item.escalateMessage : undefined;
      const priority = typeof item.priority === 'number' ? item.priority : index + 1;

      return {
        id,
        name,
        description,
        enabled,
        triggerType,
        triggers,
        actionType,
        replyTemplate,
        promptOverride,
        escalateMessage,
        priority,
      };
    });
  }

  return {
    autoLearning,
    scenarios,
  };
}
