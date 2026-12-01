import {
  BookOpen,
  Braces,
  Code2,
  FileText,
  GitBranch,
  Globe,
  ListFilter,
  MessageSquare,
  Repeat2,
  ScanText,
  Sparkles,
  UserRound,
  Workflow,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ScenarioActionType } from '../../../shared/aiOrchestraSettings';

export interface OrchestraNodeOption {
  label: string;
  icon: LucideIcon;
  style: string;
  description?: string;
  keywords?: string;
  type?: ScenarioActionType;
  existing?: 'classifier';
}

export type AddableOrchestraNode = OrchestraNodeOption & { type: ScenarioActionType };

interface OrchestraNodeSection {
  label: string;
  options: OrchestraNodeOption[];
}

const knowledge: OrchestraNodeOption = {
  label: 'Knowledge Retrieval',
  icon: BookOpen,
  style: 'bg-emerald-600 text-white',
  type: 'rag_knowledge',
  description: 'Tra cứu kho kiến thức CRM.',
  keywords: 'RAG kiến thức',
};
const logic = 'bg-cyan-600 text-white';
const transform = 'bg-blue-500 text-white';
const utilities = 'bg-violet-500 text-white';

// Follow the Chatflow catalog order. Only entries with a CRM action can add a branch.
export const orchestraNodeSections: OrchestraNodeSection[] = [
  {
    label: '',
    options: [
      {
        label: 'LLM',
        icon: Sparkles,
        style: 'bg-indigo-500 text-white',
        type: 'prompt_override',
        description: 'Thêm chỉ dẫn phản hồi cho AI.',
        keywords: 'AI prompt chỉ dẫn',
      },
      knowledge,
      {
        label: 'Answer',
        icon: MessageSquare,
        style: 'bg-orange-500 text-white',
        type: 'reply_template',
        description: 'Dùng câu trả lời soạn sẵn.',
        keywords: 'trả lời theo mẫu template',
      },
      { label: 'Agent', icon: Workflow, style: 'bg-indigo-500 text-white' },
    ],
  },
  {
    label: 'Question Understand',
    options: [
      {
        label: 'Question Classifier',
        icon: GitBranch,
        style: 'bg-emerald-600 text-white',
        existing: 'classifier',
        description: 'Mở khối điều phối hiện có trên sơ đồ.',
        keywords: 'phân loại điều phối kịch bản',
      },
    ],
  },
  {
    label: 'Logic',
    options: [
      {
        label: 'IF',
        icon: GitBranch,
        style: logic,
        type: 'if_else',
        description: 'Rẽ nhánh IF theo điều kiện biến.',
        keywords: 'điều kiện rẽ nhánh if else',
      },
      { label: 'Human Input', icon: UserRound, style: logic, keywords: 'duyệt thủ công' },
      { label: 'Iteration', icon: Repeat2, style: logic },
      { label: 'Loop', icon: Repeat2, style: logic, keywords: 'vòng lặp' },
    ],
  },
  {
    label: 'Transform',
    options: [
      { label: 'Code', icon: Code2, style: transform },
      { label: 'Template', icon: FileText, style: transform },
      { label: 'Variable Aggregator', icon: Braces, style: transform },
      { label: 'Doc Extractor', icon: ScanText, style: transform, keywords: 'document extractor' },
      { label: 'Variable Assigner', icon: Braces, style: transform },
      { label: 'Parameter Extractor', icon: ScanText, style: transform },
    ],
  },
  {
    label: 'Utilities',
    options: [
      { label: 'HTTP Request', icon: Globe, style: utilities },
      { label: 'List Operator', icon: ListFilter, style: utilities, keywords: 'list filter' },
    ],
  },
];
