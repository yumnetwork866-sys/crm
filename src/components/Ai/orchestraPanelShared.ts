import {
  BookOpen,
  GitBranch,
  MessageSquare,
  Sparkles,
  UserRound,
} from 'lucide-react';
import type {
  IfElseOperator,
  ScenarioTriggerType,
} from '../../../shared/aiOrchestraSettings';
import { previewOrchestraRoute } from '../../../shared/aiOrchestraSettings';
import { ApiError } from '../../utils/apiClient';

export const triggerLabels: Record<ScenarioTriggerType, string> = {
  keyword: 'Từ khóa',
  exact_message: 'Khớp tin nhắn',
  first_message: 'Tin nhắn đầu tiên',
  complaint: 'Từ khóa khiếu nại',
  intent: 'Nhãn ý định',
  fallback: 'Dự phòng',
};

export const actionDetails = {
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

export const ifElseOperators: { value: IfElseOperator; label: string; needsValue: boolean }[] = [
  { value: 'contains', label: 'Chứa', needsValue: true },
  { value: 'not_contains', label: 'Không chứa', needsValue: true },
  { value: 'equals', label: 'Bằng', needsValue: true },
  { value: 'not_equals', label: 'Khác', needsValue: true },
  { value: 'starts_with', label: 'Bắt đầu bằng', needsValue: true },
  { value: 'is_empty', label: 'Rỗng', needsValue: false },
  { value: 'is_not_empty', label: 'Không rỗng', needsValue: false },
];

export const systemVariables = [
  { name: 'sys.brand', type: 'String', desc: 'Tên thương hiệu / WABA' },
  { name: 'sys.waba_phone_id', type: 'String', desc: 'ID số điện thoại WABA' },
] as const;

export const userVariables = [
  { name: 'user.input', type: 'String', desc: 'Nội dung tin nhắn khách hàng' },
  { name: 'user.intent', type: 'String', desc: 'Nhãn ý định (nếu có)' },
  { name: 'user.is_first_message', type: 'Boolean', desc: 'Tin nhắn đầu tiên' },
  { name: 'user.id', type: 'String', desc: 'ID khách hàng (nếu có)' },
  { name: 'user.name', type: 'String', desc: 'Tên khách hàng' },
  { name: 'user.phone', type: 'String', desc: 'Số điện thoại khách hàng' },
] as const;

export const variableGroups = [
  {
    title: 'System Variables',
    items: systemVariables,
  },
  {
    title: 'User Variables',
    items: userVariables,
  },
] as const;

export const button =
  'inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-45';
export const primary =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold !text-white text-white shadow-xs hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-45';
export const iconButton =
  'inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-indigo-600';
export const input =
  'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-800 outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 disabled:bg-slate-50';
export const fieldLabel = 'grid gap-1.5 text-xs font-medium text-slate-700';

export type OrchestraRun = ReturnType<typeof previewOrchestraRoute> & {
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

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback;
}
