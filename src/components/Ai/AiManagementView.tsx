import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileText,
  FlaskConical,
  Loader2,
  MessageSquare,
  Pencil,
  RefreshCw,
  RotateCcw,
  Send,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Workflow,
  X,
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { AiManagementPanel } from '../UserManagement/AiManagementPanel';
import { AiOrchestraPanel } from './AiOrchestraPanel';
import { useAuth } from '../../contexts/AuthContext';
import { Permission } from '../../lib/permissions';
import { api, ApiError } from '../../utils/apiClient';
import { useAutoTranslateSetting } from '../../features/messages/hooks/useAutoTranslateSetting';
import { useAiProfile, type AiProfile } from '../../features/messages/hooks/useAiProfile';
import { queryKeys } from '../../lib/queryClient';
import { inspectSuggestionResponse } from './suggestionDiagnostics';
import { knowledgeFileAccept, readKnowledgeFile } from './knowledgeFile';
import { KnowledgeLibrary, type KnowledgeDocument } from './KnowledgeLibrary';
import { ActionToast } from '../Common/ActionToast';
import { KnowledgeDocumentDetail } from './KnowledgeDocumentDetail';
import { KnowledgeRetrievalSettings } from './KnowledgeRetrievalSettings';
import type { RetrievalSettings } from '../../../shared/knowledgeRetrievalSettings';
import type { OrchestraSettings } from '../../../shared/aiOrchestraSettings';
import { KnowledgeDocumentEditor, type KnowledgeDraft } from './KnowledgeDocumentEditor';
import { defaultChunkSettings, type KnowledgeReindexRequest } from '../../../shared/knowledgeChunking';
import type { AiTraceStep } from '../../../shared/aiTrace';
import { DEFAULT_AI_SYSTEM_PROMPT, SYSTEM_PROMPT_MAX_LENGTH } from '../../../shared/aiSystemPrompt';
import { streamTestAi } from './testAiStream';
import { aiTestLanguages, aiTestLanguageLabels, type AiTestLanguage } from '../../../shared/aiTestLanguage';
import { AiTestTracePanel } from './AiTestTracePanel';
import { whatsAppAvatarFilename } from '../../../shared/whatsappScope';
import whatsappLogoUrl from '../../assets/whatsapp.svg';
import {
  assistantConfigurationFields,
  ragConfigurationFields,
  mergeConfigurationDraft,
  pickConfigurationScope,
} from '../../../shared/aiConfigurationScopes';

interface Configuration {
  provider?: string;
  apiKey?: string | null;
  hasApiKey?: boolean;
  ollamaUrl?: string | null;
  effectiveOllamaUrl?: string;
  effectiveBaseUrl?: string;
  model: string;
  translationModel?: string;
  embeddingModel: string;
  embeddingDimensions: number;
  reindexing?: boolean;
  retrievalSettings: RetrievalSettings;
  suggestionsEnabled: boolean;
  autoReplyEnabled: boolean;
  ragEnabled: boolean;
  timeoutMs: number;
  instructions: string;
  systemPrompt?: string;
  systemPromptTemplate?: string | null;
  updatedAt: string;
}

const PROVIDER_OPTIONS = [
  {
    id: 'ollama',
    label: 'Ollama',
    defaultUrl: 'http://127.0.0.1:11434',
    needsKey: false,
    defaultModel: 'gemma4:latest',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultUrl: 'https://api.openai.com/v1',
    needsKey: true,
    defaultModel: 'gpt-4o-mini',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    defaultUrl: 'https://api.deepseek.com/v1',
    needsKey: true,
    defaultModel: 'deepseek-chat',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    needsKey: true,
    defaultModel: 'gemini-2.0-flash',
  },
  {
    id: 'groq',
    label: 'Groq',
    defaultUrl: 'https://api.groq.com/openai/v1',
    needsKey: true,
    defaultModel: 'llama-3.3-70b-versatile',
  },
  {
    id: 'custom',
    label: 'Tùy chỉnh',
    defaultUrl: '',
    needsKey: true,
    defaultModel: '',
  },
] as const;

interface AutoReplyPhone {
  phoneNumberId: string;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  autoReplyEnabled: boolean;
}
interface KnowledgeSource {
  id: string;
  documentId: string;
  title: string;
  brand: string;
  content: string;
  score: number;
}
interface AiRun {
  id: string;
  requestId?: string;
  operation: string;
  status: string;
  stage: string;
  model: string;
  brand: string;
  durationMs: number;
  errorCode?: string;
  errorMessage?: string;
  rawOutput?: string;
  output?: unknown;
  sources?: unknown;
  createdAt: string;
}
interface AiRunsResponse {
  items: AiRun[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
interface TestResult {
  trace?: AiTraceStep[];
  sourceIds?: string[];
  response: unknown;
  suggestions: string[];
  valid: boolean;
  issues: string[];
  model?: string;
  runId?: string;
  durationMs?: number;
  sources: KnowledgeSource[];
  answer?: string;
  shouldAutoReply?: boolean;
  reason?: string;
}
interface TestChatMessage {
  sender: 'customer' | 'agent';
  content: string;
  result?: TestResult;
}
const CONFIG_KEY = ['ai', 'configuration'];
const AUTO_REPLY_PHONES_KEY = ['ai', 'auto-reply-phones'];
const KNOWLEDGE_KEY = ['ai', 'knowledge'];
const RUNS_KEY = ['ai', 'runs'];
const inputStyle =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50 disabled:text-slate-500';
const serverInputStyle =
  'w-full rounded-lg border border-transparent bg-slate-100 px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-500 focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-100 disabled:text-slate-500';
const secondaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:cursor-not-allowed disabled:opacity-50';
const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
const cardStyle = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5';
const blankDocument: KnowledgeDraft = {
  title: '',
  content: '',
  enabled: true,
  chunkSettings: { ...defaultChunkSettings },
};
const tabs = [
  { id: 'assistant', label: 'Cấu hình', icon: Settings },
  { id: 'orchestra', label: 'Orchestra', icon: Workflow },
  { id: 'knowledge', label: 'Kho kiến thức', icon: BookOpen },
  { id: 'test', label: 'Thử AI', icon: FlaskConical },
  { id: 'runs', label: 'Logs', icon: Activity },
] as const;
type Tab = (typeof tabs)[number]['id'];
const dateLabel = (value: string) => new Date(value).toLocaleString('vi-VN');
const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : 'Không xử lý được yêu cầu. Vui lòng thử lại.';

function getPageNumbers(current: number, total: number): (number | string)[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  if (current <= 4) {
    return [1, 2, 3, 4, 5, '...', total];
  }
  if (current >= total - 3) {
    return [1, '...', total - 4, total - 3, total - 2, total - 1, total];
  }
  return [1, '...', current - 1, current, current + 1, '...', total];
}

function LogCopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    void navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center justify-center rounded p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
      title={copied ? 'Đã sao chép' : 'Sao chép'}
      aria-label={copied ? 'Đã sao chép' : 'Sao chép'}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-600" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
    </button>
  );
}

function AiRunDetailCard({ run }: { run: AiRun }) {
  const output =
    typeof run.output === 'object' && run.output !== null
      ? (run.output as Record<string, any>)
      : null;
  const answer = typeof output?.answer === 'string' ? output.answer.trim() : '';
  const suggestions: string[] = Array.isArray(output?.suggestions) ? output.suggestions : [];
  const shouldAutoReply = output?.shouldAutoReply === true;
  const reason = typeof output?.reason === 'string' ? output.reason.trim() : '';
  const sourceIds: string[] = Array.isArray(output?.sourceIds) ? output.sourceIds : [];
  const issues: string[] = Array.isArray(output?.issues) ? output.issues : [];
  const sources: Record<string, any>[] = Array.isArray(run.sources)
    ? (run.sources as Record<string, any>[])
    : [];

  return (
    <div className="mt-3 space-y-3 pt-3 border-t border-slate-100 text-xs">
      {/* 1. Header Metadata gọn gàng */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
        <span>
          Model: <span className="font-medium text-slate-700">{run.model}</span>
        </span>
        <span className="text-slate-300">•</span>
        <span>
          Bước: <span className="font-medium text-slate-700">{run.stage}</span>
        </span>
        <span className="text-slate-300">•</span>
        <span className="inline-flex items-center gap-1 font-mono text-slate-600">
          ID: {run.id.slice(0, 8)}
          <LogCopyButton text={run.id} />
        </span>
        {run.requestId && (
          <>
            <span className="text-slate-300">•</span>
            <span className="inline-flex items-center gap-1 font-mono text-slate-600">
              Req: {run.requestId.slice(0, 8)}
              <LogCopyButton text={run.requestId} />
            </span>
          </>
        )}
      </div>

      {/* 2. Error banner nếu có */}
      {run.errorMessage && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/70 p-2.5 text-xs text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
          <div className="min-w-0 flex-1">
            <span className="font-semibold">{run.errorCode || 'Lỗi xử lý'}: </span>
            <span>{run.errorMessage}</span>
          </div>
        </div>
      )}

      {/* 3. Output: Câu trả lời */}
      {answer && (
        <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/30 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-emerald-800">
            <span className="flex items-center gap-1.5">
              <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
              Câu trả lời
            </span>
            <LogCopyButton text={answer} />
          </div>
          <p className="text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
            {answer}
          </p>
        </div>
      )}

      {/* 4. Output: Danh sách gợi ý */}
      {suggestions.length > 0 && (
        <div className="space-y-1.5">
          <span className="flex items-center gap-1 text-[11px] font-medium text-slate-600">
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            Gợi ý trả lời ({suggestions.length})
          </span>
          <div className="space-y-1">
            {suggestions.map((sug, i) => (
              <div
                key={i}
                className="flex items-start justify-between gap-2 rounded-md bg-slate-50 border border-slate-100 px-2.5 py-1.5 text-xs text-slate-700"
              >
                <span className="leading-relaxed flex-1">{sug}</span>
                <LogCopyButton text={sug} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. Tự động gửi & Lý do / Cảnh báo */}
      {(reason || issues.length > 0) && (
        <div className="space-y-1 text-[11px] text-slate-600">
          {reason && (
            <p className="flex items-baseline gap-1.5">
              <span className={`font-medium ${shouldAutoReply ? 'text-emerald-700' : 'text-amber-700'}`}>
                {shouldAutoReply ? '✓ Tự động gửi:' : '⊘ Không tự động gửi:'}
              </span>
              <span className="italic text-slate-500">{reason}</span>
            </p>
          )}
          {issues.length > 0 && (
            <p className="flex items-baseline gap-1.5 text-amber-800">
              <span className="font-medium shrink-0">Cảnh báo:</span>
              <span>{issues.join(' • ')}</span>
            </p>
          )}
        </div>
      )}

      {/* 6. Tài liệu nguồn RAG (dạng pills gọn gàng) */}
      {sources.length > 0 && (
        <div className="space-y-1.5">
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
            <FileText className="h-3.5 w-3.5 text-indigo-500" />
            Tài liệu tham khảo ({sources.length})
          </span>
          <div className="flex flex-wrap gap-1.5">
            {sources.map((src, idx) => {
              const isCited = sourceIds.includes(src.id);
              const score =
                typeof src.rerankScore === 'number'
                  ? `Rerank: ${src.rerankScore.toFixed(2)}`
                  : typeof src.semanticScore === 'number'
                    ? `Vector: ${src.semanticScore.toFixed(2)}`
                    : typeof src.score === 'number'
                      ? `Điểm: ${src.score.toFixed(2)}`
                      : null;
              return (
                <span
                  key={src.id || idx}
                  title={src.content ? `${src.title || 'Tài liệu'}\n\n${src.content}` : src.title}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] border transition ${
                    isCited
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 font-medium'
                      : 'border-slate-200 bg-slate-50/70 text-slate-600'
                  }`}
                >
                  {isCited && <Check className="h-3 w-3 text-emerald-600 shrink-0" />}
                  <span className="max-w-[200px] truncate">{src.title || 'Tài liệu không tên'}</span>
                  {score && (
                    <span className="text-[10px] text-slate-400 font-normal">
                      · {score}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* 7. Chi tiết kỹ thuật & Dữ liệu gốc gộp chung */}
      {(run.rawOutput || output) && (
        <details className="group/raw pt-1 text-[11px] text-slate-500 border-t border-slate-100">
          <summary className="cursor-pointer font-medium hover:text-slate-800 flex items-center gap-1 py-0.5 select-none">
            <ChevronRight className="h-3 w-3 transition group-open/raw:rotate-90 text-slate-400" />
            <span>Chi tiết kỹ thuật (Raw Output & JSON)</span>
          </summary>
          <div className="mt-2 space-y-2 pl-4">
            {run.rawOutput && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-medium text-slate-500">
                  <span>Output thô ({run.rawOutput.length} ký tự)</span>
                  <LogCopyButton text={run.rawOutput} />
                </div>
                <pre className="max-h-48 overflow-auto overscroll-contain whitespace-pre-wrap break-words rounded-md border border-slate-200/80 bg-slate-50 p-2 font-mono text-[11px] leading-relaxed text-slate-700">
                  {run.rawOutput}
                </pre>
              </div>
            )}
            {output && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-medium text-slate-500">
                  <span>Dữ liệu JSON</span>
                  <LogCopyButton text={JSON.stringify(run.output, null, 2)} />
                </div>
                <pre className="max-h-48 overflow-auto overscroll-contain rounded-md border border-slate-200/80 bg-slate-50 p-2 font-mono text-[11px] leading-relaxed text-slate-700">
                  {JSON.stringify(run.output, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </details>
      )}
    </div>
  );
}

function SettingSwitch({
  title,
  ariaLabel = title,
  label,
  description,
  avatar,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  ariaLabel?: string;
  label?: React.ReactNode;
  description?: string;
  avatar?: React.ReactNode;
  checked: boolean;
  disabled: boolean;
  onChange: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      {label ?? (
        <div className="flex min-w-0 items-center gap-3">
          {avatar}
          <div className="min-w-0">
            <p className="break-words text-sm font-medium text-slate-900">{title}</p>
            {description && <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>}
          </div>
        </div>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={onChange}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${checked ? 'bg-emerald-600' : 'bg-slate-200'}`}
      >
        <span
          className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`}
        />
      </button>
    </div>
  );
}

function Sources({ sources }: { sources: KnowledgeSource[] }) {
  if (!sources.length)
    return (
      <p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800">
        Không có tài liệu phù hợp.
      </p>
    );
  return (
    <div className="space-y-2">
      {sources.map((source) => (
        <details key={source.id} className="group rounded-xl border border-slate-200 bg-white p-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-slate-800">
            <FileText className="h-4 w-4 shrink-0 text-emerald-600" />
            <span className="min-w-0 flex-1 truncate">{source.title}</span>
            <ChevronDown className="h-4 w-4 shrink-0 transition group-open:rotate-180" />
          </summary>
          <p className="mt-3 whitespace-pre-wrap text-xs leading-6 text-slate-600">
            {source.content}
          </p>
        </details>
      ))}
    </div>
  );
}

export const AiManagementView: React.FC = () => {
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permission.AI_MANAGE);
  const { isAutoTranslateEnabled, setAutoTranslate } = useAutoTranslateSetting();
  const profileQuery = useAiProfile();
  const [profileDraft, setProfileDraft] = useState<AiProfile | null>(null);
  const [avatarData, setAvatarData] = useState<string | null | undefined>(undefined);
  const [profileBusy, setProfileBusy] = useState(false);
  const [autoTranslateDraft, setAutoTranslateDraft] = useState<boolean | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: Tab =
    tabs.find((item) => item.id === searchParams.get('tab') && (item.id !== 'runs' || canManage))
      ?.id || 'assistant';
  const setTab = (nextTab: Tab) => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set('tab', nextTab);
        return next;
      },
      { replace: true },
    );
  };
  const [draft, setDraft] = useState<Configuration | null>(null);
  const [orchestraDraft, setOrchestraDraft] = useState<OrchestraSettings | null>(null);
  const [assistantDirty, setAssistantDirty] = useState(false);
  const [ragDirty, setRagDirty] = useState(false);
  const [isEditingSystemPrompt, setIsEditingSystemPrompt] = useState(false);
  const [promptTemplateDraft, setPromptTemplateDraft] = useState<string | null | undefined>(
    undefined,
  );
  const systemPromptTemplate =
    promptTemplateDraft === undefined ? draft?.systemPromptTemplate : promptTemplateDraft;
  const saveAssistant = assistantDirty || promptTemplateDraft !== undefined;
  const [showAutoReplyPhones, setShowAutoReplyPhones] = useState(false);
  const [phoneSearch, setPhoneSearch] = useState('');
  const [phoneUpdates, setPhoneUpdates] = useState<Record<string, boolean>>({});
  const phoneUpdatesDirty = Object.keys(phoneUpdates).length > 0;
  const configurationDirty = saveAssistant || ragDirty || phoneUpdatesDirty;
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const serverDialog = useRef<HTMLDialogElement>(null);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [showConnectionError, setShowConnectionError] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [connectionTestResult, setConnectionTestResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const configuration = useQuery({
    queryKey: CONFIG_KEY,
    queryFn: () => api.get<Configuration>('/ai/configuration'),
  });
  const autoReplyPhones = useQuery({
    queryKey: AUTO_REPLY_PHONES_KEY,
    queryFn: () => api.get<AutoReplyPhone[]>('/ai/configuration/auto-reply-phones'),
    enabled: tab === 'assistant',
  });
  const phones = autoReplyPhones.data ?? [];
  const enabledPhoneCount = phones.filter(
    (phone) => phoneUpdates[phone.phoneNumberId] ?? phone.autoReplyEnabled,
  ).length;
  const selectedProvider = draft?.provider || configuration.data?.provider || 'ollama';
  const providerRequiresKey = PROVIDER_OPTIONS.find((provider) => provider.id === selectedProvider)?.needsKey;
  const models = useQuery({
    queryKey: ['ai', 'models', configuration.data?.provider, configuration.data?.ollamaUrl],
    queryFn: () =>
      api.get<{
        connected: boolean;
        models: string[];
        embeddingModels: string[];
        error: string | null;
      }>('/ai/models'),
    enabled: tab === 'assistant' && configuration.isSuccess,
    staleTime: 60000,
    refetchOnWindowFocus: false,
  });
  const knowledge = useQuery({
    queryKey: KNOWLEDGE_KEY,
    queryFn: () => api.get<KnowledgeDocument[]>('/ai/knowledge'),
    refetchInterval: (query) =>
      query.state.data?.some((doc) => ['pending', 'indexing'].includes(doc.embeddingStatus || ''))
        ? 5000
        : false,
  });
  const [runsPage, setRunsPage] = useState(1);
  const [runsLimit, setRunsLimit] = useState(20);
  const runs = useQuery({
    queryKey: [...RUNS_KEY, runsPage, runsLimit],
    queryFn: () =>
      api.get<AiRunsResponse | AiRun[]>(`/ai/runs?page=${runsPage}&limit=${runsLimit}`),
    enabled: tab === 'runs' && canManage,
    refetchOnWindowFocus: false,
  });
  const runList: AiRun[] = Array.isArray(runs.data) ? runs.data : runs.data?.items ?? [];
  const totalRunsPages = Array.isArray(runs.data)
    ? 1
    : Math.max(1, runs.data?.totalPages ?? 1);
  useEffect(() => {
    const saved = configuration.data;
    if (saved) {
      setDraft((previous) =>
        mergeConfigurationDraft(saved, previous, { assistant: assistantDirty, rag: ragDirty }),
      );
    }
  }, [configuration.data, assistantDirty, ragDirty]);
  useEffect(() => {
    const update = () => {
      void queryClient.invalidateQueries({ queryKey: CONFIG_KEY });
      void queryClient.invalidateQueries({ queryKey: AUTO_REPLY_PHONES_KEY });
    };
    window.addEventListener('ai:status_change', update);
    return () => window.removeEventListener('ai:status_change', update);
  }, [queryClient]);

  const [documentId, setDocumentId] = useState<string | null>(null);
  const [documentDraft, setDocumentDraft] = useState(blankDocument);
  const [isDocumentOpen, setIsDocumentOpen] = useState(false);
  const detailId = searchParams.get('document');
  const showDocumentDetail = (id: string | null) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (id) next.set('document', id);
      else next.delete('document');
      return next;
    });
  };
  const [documentBusy, setDocumentBusy] = useState(false);
  const [documentError, setDocumentError] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [question, setQuestion] = useState('');
  const [testReplyLanguage, setTestReplyLanguage] = useState<AiTestLanguage>('vi');
  const [testConversation, setTestConversation] = useState<TestChatMessage[]>([]);
  const [testPending, setTestPending] = useState(false);
  const [testTrace, setTestTrace] = useState<AiTraceStep[]>([]);
  const [traceResult, setTraceResult] = useState<TestResult | null>(null);
  const testInputRef = useRef<HTMLTextAreaElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chat = chatEndRef.current;
    chat?.scrollTo?.({ top: chat.scrollHeight, behavior: 'smooth' });
    if (!testPending && tab === 'test') {
      testInputRef.current?.focus();
      if (testInputRef.current && !testInputRef.current.value)
        testInputRef.current.style.height = 'auto';
    }
  }, [testConversation, testPending, tab]);
  const [testError, setTestError] = useState<{
    message: string;
    details?: unknown;
    requestId?: string;
  } | null>(null);
  const testController = useRef<AbortController | null>(null);
  useEffect(() => () => testController.current?.abort(), []);

  const updateDraft = (updates: Partial<Configuration>) => {
    setDraft((previous) => (previous ? { ...previous, ...updates } : previous));
    if (assistantConfigurationFields.some((field) => field in updates)) setAssistantDirty(true);
    if (ragConfigurationFields.some((field) => field in updates)) setRagDirty(true);
    setNotice('');
  };
  const handleTestConnection = async () => {
    setIsTestingConnection(true);
    setConnectionTestResult(null);
    setShowConnectionError(false);
    try {
      const provider = draft?.provider || configuration.data?.provider || 'ollama';
      const targetUrl =
        draft?.ollamaUrl !== undefined && draft?.ollamaUrl !== null
          ? draft.ollamaUrl
          : configuration.data?.effectiveBaseUrl || configuration.data?.effectiveOllamaUrl;
      const apiKey = draft?.apiKey !== undefined ? draft.apiKey : configuration.data?.apiKey;
      const res = await api.post<{
        connected: boolean;
        error?: string;
      }>('/ai/test-connection', { provider, url: targetUrl, apiKey });
      if (res.connected) {
        setConnectionTestResult({
          success: true,
          message: 'Kết nối thành công',
        });
        void queryClient.invalidateQueries({ queryKey: ['ai', 'models'] });
      } else {
        setConnectionTestResult({
          success: false,
          message: res.error || 'Không kết nối được dịch vụ AI.',
        });
      }
    } catch (err) {
      setConnectionTestResult({
        success: false,
        message: err instanceof Error ? err.message : 'Lỗi khi kiểm tra kết nối.',
      });
    } finally {
      setIsTestingConnection(false);
    }
  };
  const handleCancelChanges = () => {
    if (configuration.data) {
      setDraft(configuration.data);
    }
    setProfileDraft(null);
    setAvatarData(undefined);
    setAutoTranslateDraft(null);
    setPromptTemplateDraft(undefined);
    setIsEditingSystemPrompt(false);
    setAssistantDirty(false);
    setRagDirty(false);
    setPhoneUpdates({});
    setError('');
    setConnectionTestResult(null);
    setNotice('Đã khôi phục cài đặt ban đầu.');
  };
  const setAllAutoReplyPhones = (enable: boolean) => {
    setPhoneUpdates((previous) => {
      const next = { ...previous };
      phones.forEach((phone) => {
        if (phone.autoReplyEnabled === enable) {
          delete next[phone.phoneNumberId];
        } else {
          next[phone.phoneNumberId] = enable;
        }
      });
      return next;
    });
    setNotice('');
  };
  const updatePromptTemplate = (text: string | null) => {
    const template = text === DEFAULT_AI_SYSTEM_PROMPT ? null : text;
    setPromptTemplateDraft(template === draft?.systemPromptTemplate ? undefined : template);
    setNotice('');
    setError('');
  };
  const toggleAutoReplyPhone = (phone: AutoReplyPhone) => {
    setPhoneUpdates((previous) => {
      const next = { ...previous };
      const enabled = !(previous[phone.phoneNumberId] ?? phone.autoReplyEnabled);
      if (enabled === phone.autoReplyEnabled) delete next[phone.phoneNumberId];
      else next[phone.phoneNumberId] = enabled;
      return next;
    });
    setNotice('');
  };
  const saveConfiguration = async () => {
    if (!draft || !canManage || !configurationDirty || isSaving || profileBusy) return;
    if (promptTemplateDraft?.trim() === '') {
      setIsEditingSystemPrompt(true);
      setError('Nhập nội dung System prompt hoặc chọn Khôi phục mặc định.');
      return;
    }
    setIsSaving(true);
    setError('');
    setNotice('');
    try {
      const saveProfile = profileDraft !== null || avatarData !== undefined;
      let aiProfile = saveProfile ? profileDraft || profileQuery.data : undefined;
      if (saveProfile && !aiProfile)
        throw new Error('Chưa tải được hồ sơ trợ lý. Vui lòng thử lại.');
      if (aiProfile && avatarData !== undefined) {
        let avatarUrl: string | null = null;
        if (avatarData) {
          const upload = await api.post<{ url: string }>('/upload', {
            imageBase64: avatarData,
            folder: 'ai',
            customFilename: `ai-avatar-${Date.now()}`,
          });
          avatarUrl = upload.url;
        }
        aiProfile = { ...aiProfile, avatarUrl };
      }
      const scope =
        saveAssistant && ragDirty
          ? ''
          : saveAssistant
            ? '/assistant'
            : ragDirty
              ? '/rag'
              : '/auto-reply-phones';
      const saved = await api.put<Configuration & { aiProfile?: AiProfile }>(
        `/ai/configuration${scope}`,
        {
          ...(saveAssistant ? pickConfigurationScope(draft, 'assistant') : {}),
          ...(ragDirty ? pickConfigurationScope(draft, 'rag') : {}),
          autoReplyPhoneUpdates: phoneUpdatesDirty ? phoneUpdates : undefined,
          systemPromptTemplate: promptTemplateDraft,
          aiProfile,
        },
      );
      const { aiProfile: savedProfile, ...savedConfiguration } = saved;
      queryClient.setQueryData(CONFIG_KEY, savedConfiguration);
      void queryClient.invalidateQueries({ queryKey: ['ai', 'models'] });
      if (savedProfile) queryClient.setQueryData(queryKeys.aiProfile, savedProfile);
      if (autoTranslateDraft !== null) setAutoTranslate(autoTranslateDraft);
      setProfileDraft(null);
      setAvatarData(undefined);
      setAutoTranslateDraft(null);
      setPromptTemplateDraft(undefined);
      setIsEditingSystemPrompt(false);
      setAssistantDirty(false);
      setRagDirty(false);
      if (phoneUpdatesDirty) {
        await queryClient.cancelQueries({ queryKey: AUTO_REPLY_PHONES_KEY });
        queryClient.setQueryData<AutoReplyPhone[]>(AUTO_REPLY_PHONES_KEY, (previous) =>
          previous?.map((phone) => ({
            ...phone,
            autoReplyEnabled: phoneUpdates[phone.phoneNumberId] ?? phone.autoReplyEnabled,
          })),
        );
        void queryClient.invalidateQueries({ queryKey: AUTO_REPLY_PHONES_KEY });
      }
      setPhoneUpdates({});
      setDraft(savedConfiguration);
      setNotice(saved.reindexing ? 'Đã lưu. Đang reindex.' : 'Đã lưu.');
      if (saved.reindexing) await queryClient.invalidateQueries({ queryKey: KNOWLEDGE_KEY });
      serverDialog.current?.close();
    } catch (saveError) {
      setError(messageOf(saveError));
      if (saveError instanceof ApiError && saveError.status === 409 && phoneUpdatesDirty) {
        const refreshed = await autoReplyPhones.refetch();
        if (refreshed.isSuccess) {
          const connectedIds = new Set(refreshed.data.map((phone) => phone.phoneNumberId));
          setPhoneUpdates((previous) =>
            Object.fromEntries(Object.entries(previous).filter(([id]) => connectedIds.has(id))),
          );
        }
      }
    } finally {
      setIsSaving(false);
    }
  };
  const openDocument = (doc?: KnowledgeDocument) => {
    setDeleteId(null);
    setDocumentId(doc?.id || null);
    setDocumentDraft(
      doc
        ? {
            title: doc.title,
            content: doc.content,
            enabled: doc.enabled,
            chunkSettings: {
              ...defaultChunkSettings,
              ...doc.chunkSettings,
            },
          }
        : { ...blankDocument },
    );
    setDocumentError('');
    setIsDocumentOpen(true);
  };
  const importDocumentFile = async (file: File) => {
    if (!canManage || documentBusy) return;
    setError('');
    setDocumentBusy(true);
    try {
      const content = await readKnowledgeFile(file);
      if (content.trim().length < 10) {
        setError('Tài liệu cần có ít nhất 10 ký tự nội dung.');
        return;
      }
      const title = file.name.replace(/\.(txt|md|docx)$/i, '').slice(0, 160);
      setDocumentId(null);
      setDocumentDraft({ ...blankDocument, title, content });
      setDocumentError('');
      setIsDocumentOpen(true);
    } catch (fileError) {
      setError(messageOf(fileError));
    } finally {
      setDocumentBusy(false);
    }
  };
  const saveDocument = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManage || documentBusy) return;
    setDocumentBusy(true);
    setDocumentError('');
    try {
      if (documentId)
        await api.put(`/ai/knowledge/${encodeURIComponent(documentId)}`, documentDraft);
      else await api.post('/ai/knowledge', documentDraft);
      await queryClient.invalidateQueries({ queryKey: KNOWLEDGE_KEY });
      setIsDocumentOpen(false);
    } catch (saveError) {
      setDocumentError(messageOf(saveError));
    } finally {
      setDocumentBusy(false);
    }
  };
  const deleteDocument = async (id: string) => {
    if (!canManage || documentBusy) return;
    setDocumentBusy(true);
    setError('');
    try {
      await api.delete(`/ai/knowledge/${encodeURIComponent(id)}`);
      setDeleteId(null);
      setNotice('Đã xóa tài liệu.');
      await queryClient.invalidateQueries({ queryKey: KNOWLEDGE_KEY });
    } catch (deleteError) {
      setError(messageOf(deleteError));
    } finally {
      setDocumentBusy(false);
    }
  };
  const reindexDocument = async (id: string) => {
    if (!canManage || documentBusy) return;
    setDocumentBusy(true);
    setError('');
    setNotice('');
    try {
      const url = `/ai/knowledge/${encodeURIComponent(id)}`;
      const { document } = await api.get<{ document: KnowledgeDocument }>(url);
      const request: KnowledgeReindexRequest = {
        mode: 'rechunk',
        chunkSettings: { ...defaultChunkSettings, ...document.chunkSettings },
        expectedUpdatedAt: document.updatedAt,
      };
      await api.post(`${url}/reindex`, request);
      setNotice('Đã chia lại chunk. Đang tạo embedding.');
      await queryClient.invalidateQueries({ queryKey: KNOWLEDGE_KEY });
    } catch (indexError) {
      setError(messageOf(indexError));
    } finally {
      setDocumentBusy(false);
    }
  };
  const toggleDocument = async (doc: KnowledgeDocument) => {
    if (!canManage || documentBusy) return;
    setDocumentBusy(true);
    setError('');
    try {
      await api.patch(`/ai/knowledge/${encodeURIComponent(doc.id)}/enabled`, {
        enabled: !doc.enabled,
      });
      await queryClient.invalidateQueries({ queryKey: KNOWLEDGE_KEY });
    } catch (toggleError) {
      setError(messageOf(toggleError));
    } finally {
      setDocumentBusy(false);
    }
  };
  const testAi = async () => {
    if (!question.trim() || testController.current || testPending || !canManage) return;
    const customerMessage: TestChatMessage = { sender: 'customer', content: question.trim() };
    const controller = new AbortController();
    testController.current = controller;
    setTestPending(true);
    setTestTrace([]);
    setTraceResult(null);
    setTestError(null);
    setTestConversation((previous) => [...previous, customerMessage]);
    setQuestion('');
    try {
      const steps: AiTraceStep[] = [];
      const data = await streamTestAi(
        [...testConversation.slice(-14), customerMessage].map(({ sender, content }) => ({
          sender,
          content,
        })),
        controller.signal,
        (step) => {
          if (controller.signal.aborted) return;
          const index = steps.findIndex((previous) => previous.id === step.id);
          if (index < 0) steps.push(step);
          else steps[index] = step;
          setTestTrace([...steps]);
        },
        testReplyLanguage,
      );
      if (controller.signal.aborted) return;
      if (data.replyLanguage !== testReplyLanguage) {
        throw new Error('Backend chưa xác nhận ngôn ngữ đã chọn. Cần cập nhật backend Thử AI.');
      }
      const result: TestResult = {
        response: data,
        ...inspectSuggestionResponse(data),
        model: data.model as string,
        runId: data.runId as string,
        durationMs: data.durationMs as number,
        sources: (data.sources || []) as KnowledgeSource[],
        answer: data.answer as string,
        shouldAutoReply: data.shouldAutoReply as boolean,
        reason: data.reason as string,
        sourceIds: data.sourceIds as string[],
        trace: [...steps],
      };
      if (!result.valid || typeof result.answer !== 'string' || !result.answer.trim()) {
        throw new Error('AI chưa tạo được câu trả lời hợp lệ. Bạn có thể thử gửi lại.');
      }
      const answer = result.answer;
      setTraceResult(result);
      setTestConversation((previous) => [
        ...previous,
        { sender: 'agent', content: answer, result },
      ]);
    } catch (requestError) {
      if (!controller.signal.aborted) {
        setTestTrace((previous) =>
          previous.map((step) =>
            step.status === 'running'
              ? { ...step, status: 'error', detail: messageOf(requestError) }
              : step,
          ),
        );
        setTestConversation((previous) => previous.slice(0, -1));
        setQuestion(customerMessage.content);
        setTestError({
          message: messageOf(requestError),
          ...(requestError instanceof ApiError
            ? { details: requestError.details, requestId: requestError.requestId }
            : {}),
        });
      }
    } finally {
      if (!controller.signal.aborted) setTestPending(false);
      if (testController.current === controller) testController.current = null;
      void queryClient.invalidateQueries({ queryKey: RUNS_KEY });
    }
  };
  const resetTestConversation = () => {
    testController.current?.abort();
    testController.current = null;
    setTestPending(false);
    setTestTrace([]);
    setTraceResult(null);
    setTestConversation([]);
    setQuestion('');
    setTestError(null);
  };

  const installedModels = models.data?.models || [];
  const embeddingModels = models.data?.embeddingModels || [];
  const ollamaModels = (configuration.data?.provider || 'ollama') === 'ollama';
  const rerankModels = ollamaModels ? installedModels : [];
  const modelListUnavailable = models.isError || models.data?.connected === false;
  const modelPlaceholder = (options: string[]) =>
    models.isPending
      ? 'Đang tải model…'
      : modelListUnavailable
        ? 'Không tải được model'
        : options.length
          ? 'Chọn model…'
          : 'Không có model phù hợp';

  return (
    <div className="space-y-4 pb-6">
      <nav
        aria-label="Quản lý AI"
        className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100/80 p-1"
      >
        {tabs
          .filter((item) => item.id !== 'runs' || canManage)
          .map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => {
                setTab(id);
                setError('');
                setNotice('');
              }}
              className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${tab === id ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500 hover:bg-white/60 hover:text-slate-900'}`}
            >
              <Icon className="h-4 w-4" />
              {label}
              {id === 'assistant' && configurationDirty && (
                <span
                  title="Có thay đổi chưa lưu"
                  className="h-1.5 w-1.5 rounded-full bg-amber-500"
                >
                  <span className="sr-only">Chưa lưu</span>
                </span>
              )}
            </button>
          ))}
      </nav>
      {error && <ActionToast message={error} variant="error" onClose={() => setError('')} />}
      {notice && <ActionToast message={notice} onClose={() => setNotice('')} />}
      {!canManage && (
        <p className="rounded-xl bg-slate-100 px-4 py-3 text-xs text-slate-600">
          Chỉ xem · Cần quyền quản lý AI để chỉnh sửa.
        </p>
      )}

      {tab === 'assistant' && (
        <div className="space-y-4">
          {configuration.isPending ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
              <Loader2 className="mx-auto h-5 w-5 animate-spin mb-2 text-emerald-600" />
              Đang tải cấu hình…
            </div>
          ) : configuration.isError ? (
            <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              {messageOf(configuration.error)}
              <button
                type="button"
                className="ml-2 font-medium underline"
                onClick={() => void configuration.refetch()}
              >
                Thử lại
              </button>
            </div>
          ) : (
            draft && (
              <>
                <form
                  id="ai-configuration-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void saveConfiguration();
                  }}
                />

                {/* Card 1: Hồ sơ trợ lý */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
                  <AiManagementPanel
                    embedded
                    profile={profileDraft || profileQuery.data}
                    avatarPreview={avatarData}
                    disabled={!canManage || isSaving}
                    loading={profileQuery.isPending}
                    error={profileQuery.isError ? messageOf(profileQuery.error) : undefined}
                    onRetry={() => void profileQuery.refetch()}
                    onChange={(profile) => {
                      setProfileDraft(profile);
                      setAssistantDirty(true);
                      setNotice('');
                    }}
                    onAvatarChange={(image) => {
                      setAvatarData(image);
                      setAssistantDirty(true);
                      setNotice('');
                    }}
                    onBusyChange={setProfileBusy}
                  />
                </div>

                <dialog
                  ref={serverDialog}
                  id="ai-server-dialog"
                  aria-labelledby="ai-server-heading"
                  className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-auto rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/40"
                  onClose={() => setShowApiKey(false)}
                  onClick={(event) => {
                    if (event.target === event.currentTarget) event.currentTarget.close();
                  }}
                >
                  <div className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-2 border-b border-slate-100 px-4 py-3 sm:grid-cols-[auto_1fr_auto] sm:px-5">
                    <h2 id="ai-server-heading" className="flex items-center gap-2 text-base font-semibold">
                      <Server aria-hidden="true" className="h-4 w-4 text-emerald-700" />
                      Thiết lập
                    </h2>
                    {connectionTestResult && (
                      <div className="col-span-2 row-start-2 flex flex-wrap items-center gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:justify-end">
                        {connectionTestResult?.success && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {connectionTestResult.message}
                          </span>
                        )}
                        {connectionTestResult && !connectionTestResult.success && (
                          <button
                            type="button"
                            aria-label="Lỗi kết nối, xem chi tiết"
                            aria-expanded={showConnectionError}
                            aria-controls="ai-connection-error"
                            onClick={() => setShowConnectionError((previous) => !previous)}
                            className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                          >
                            Lỗi
                          </button>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      aria-label="Đóng thiết lập"
                      onClick={() => serverDialog.current?.close()}
                      className="col-start-2 row-start-1 rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 sm:col-start-3"
                    >
                      <X aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </div>
                  {connectionTestResult && !connectionTestResult.success && (
                    <p
                      id="ai-connection-error"
                      hidden={!showConnectionError}
                      className="mx-4 mt-3 break-words rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 sm:mx-5"
                    >
                      {connectionTestResult.message}
                    </p>
                  )}
                  <div className="space-y-4 px-4 py-4 sm:px-5">
                    <div>
                      <label htmlFor="ai-provider" className="mb-1.5 block text-sm font-medium text-slate-700">
                        Nhà cung cấp
                      </label>
                      <div className="relative">
                        <select
                          id="ai-provider"
                          className={`${serverInputStyle} appearance-none pr-9`}
                          value={draft.provider || 'ollama'}
                          disabled={!canManage || isSaving}
                          onChange={(event) => {
                            const newProvider = event.target.value;
                            const provMeta = PROVIDER_OPTIONS.find((p) => p.id === newProvider);
                            updateDraft({
                              provider: newProvider,
                              ollamaUrl: newProvider === 'custom' ? draft.ollamaUrl || '' : null,
                              model: provMeta?.defaultModel || draft.model,
                            });
                            setConnectionTestResult(null);
                          }}
                        >
                          {PROVIDER_OPTIONS.map((prov) => (
                            <option key={prov.id} value={prov.id}>
                              {prov.label}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      </div>
                    </div>

                    <div className="grid min-w-0 gap-3">
                      <div>
                        <label htmlFor="ollama-url" className="mb-1.5 block text-sm font-medium text-slate-700">
                          Base URL
                        </label>
                        <input
                          type="text"
                          id="ollama-url"
                          placeholder={
                            PROVIDER_OPTIONS.find((p) => p.id === (draft.provider || 'ollama'))?.defaultUrl ||
                            configuration.data?.effectiveBaseUrl ||
                            'http://127.0.0.1:11434'
                          }
                          value={draft.ollamaUrl ?? ''}
                          disabled={!canManage || isSaving}
                          className={`${serverInputStyle} truncate`}
                          onChange={(event) => updateDraft({ ollamaUrl: event.target.value })}
                        />
                      </div>

                      {providerRequiresKey && (
                        <div className="min-w-0">
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <label htmlFor="ai-api-key" className="block text-sm font-medium text-slate-700">
                              API Key
                            </label>
                            {draft.apiKey && (
                              <button
                                type="button"
                                disabled={!canManage || isSaving}
                                onClick={() => {
                                  updateDraft({ apiKey: null });
                                  setConnectionTestResult(null);
                                }}
                                className="text-xs text-slate-500 hover:text-slate-800 hover:underline disabled:opacity-50"
                              >
                                Xóa key
                              </button>
                            )}
                          </div>
                          <div className="relative">
                            <input
                              type={showApiKey ? 'text' : 'password'}
                              id="ai-api-key"
                              autoComplete="off"
                              spellCheck={false}
                              placeholder={
                                configuration.data?.hasApiKey ? '•••••••••••••••• (Đã lưu)' : 'Nhập API Key...'
                              }
                              value={draft.apiKey ?? ''}
                              disabled={!canManage || isSaving}
                              className={`${serverInputStyle} pr-10 font-mono`}
                              onChange={(event) => updateDraft({ apiKey: event.target.value })}
                            />
                            <button
                              type="button"
                              onClick={() => setShowApiKey(!showApiKey)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none"
                              title={showApiKey ? 'Ẩn API Key' : 'Hiện API Key'}
                            >
                              {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                  {error && (
                    <p role="alert" className="mx-4 mb-3 break-words text-sm text-rose-700 sm:mx-5">
                      {error}
                    </p>
                  )}
                  <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3 sm:px-5">
                    <button
                      type="button"
                      disabled={isTestingConnection}
                      onClick={() => void handleTestConnection()}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50"
                    >
                      {isTestingConnection ? 'Đang kiểm tra…' : 'Kiểm tra'}
                    </button>
                    <button
                      type="button"
                      disabled={!canManage || !configurationDirty || isSaving || profileBusy}
                      onClick={() => void saveConfiguration()}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50"
                    >
                      {isSaving ? 'Đang lưu…' : 'Lưu'}
                    </button>
                  </div>
                </dialog>

                {/* Card 2: Máy chủ & Mô hình hoạt động */}
                <div className="rounded-2xl border border-slate-200 bg-white shadow-sm divide-y divide-slate-100">
                  {/* Mô hình hoạt động (Model Hub: Chat, Embedding, Rerank) */}
                  <section
                    aria-labelledby="ai-models-heading"
                    className="p-5 sm:p-6"
                  >
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <h2
                        id="ai-models-heading"
                        className="text-sm font-semibold text-slate-800"
                      >
                        Model
                      </h2>
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        aria-controls="ai-server-dialog"
                        onClick={() => serverDialog.current?.showModal()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                      >
                        <Server aria-hidden="true" className="h-3.5 w-3.5" />
                        Thiết lập
                      </button>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      {/* 1. Model Trả lời */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="ai-model"
                            className="text-xs font-semibold text-slate-700"
                          >
                            Model trả lời
                          </label>
                          <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-1.5 py-0.5 rounded">
                            Chính
                          </span>
                        </div>
                        <div>
                          <select
                            id="ai-model"
                            form="ai-configuration-form"
                            className={inputStyle}
                            value={installedModels.includes(draft.model) ? draft.model : ''}
                            disabled={!canManage || isSaving || installedModels.length === 0}
                            onChange={(event) => updateDraft({ model: event.target.value })}
                          >
                            <option value="" disabled>{modelPlaceholder(installedModels)}</option>
                            {installedModels.map((model) => (
                              <option key={model} value={model}>{model}</option>
                            ))}
                          </select>
                        </div>
                        {models.data?.connected &&
                          !installedModels.includes(draft.model) && (
                            <p className="text-[11px] text-amber-700 font-medium">Model đang cấu hình không có trong danh sách từ Base URL.</p>
                          )}
                      </div>

                      {/* 2. Model Dịch */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="ai-translation-model"
                            className="text-xs font-semibold text-slate-700"
                          >
                            Model dịch
                          </label>
                          <span className="text-[11px] font-medium text-indigo-700 bg-indigo-50 border border-indigo-200/60 px-1.5 py-0.5 rounded">
                            Dịch thuật
                          </span>
                        </div>
                        <div>
                          <select
                            id="ai-translation-model"
                            form="ai-configuration-form"
                            className={inputStyle}
                            value={
                              installedModels.includes(draft.translationModel || '')
                                ? draft.translationModel
                                : ''
                            }
                            disabled={!canManage || isSaving || installedModels.length === 0}
                            onChange={(event) =>
                              updateDraft({ translationModel: event.target.value })
                            }
                          >
                            <option value="" disabled>{modelPlaceholder(installedModels)}</option>
                            {installedModels.map((model) => (
                              <option key={model} value={model}>{model}</option>
                            ))}
                          </select>
                        </div>
                        {models.data?.connected &&
                          draft.translationModel &&
                          !installedModels.includes(draft.translationModel) && (
                            <p className="text-[11px] text-amber-700 font-medium">
                              Model đang cấu hình không có trong danh sách từ Base URL.
                            </p>
                          )}
                      </div>

                      {/* 2. Model Embedding */}
                      <div
                        className={`rounded-xl border border-slate-200 p-4 space-y-2.5 ${
                          draft.ragEnabled ? 'bg-slate-50/60' : 'bg-slate-50/30 opacity-70'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="ai-embedding-model"
                            className="text-xs font-semibold text-slate-700"
                          >
                            Model embedding
                          </label>
                          <span className="text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200/60 px-1.5 py-0.5 rounded">
                            RAG
                          </span>
                        </div>
                        <div>
                          <select
                            id="ai-embedding-model"
                            form="ai-configuration-form"
                            className={inputStyle}
                            value={embeddingModels.includes(draft.embeddingModel) ? draft.embeddingModel : ''}
                            disabled={!canManage || isSaving || !draft.ragEnabled || embeddingModels.length === 0}
                            onChange={(event) =>
                              updateDraft({ embeddingModel: event.target.value })
                            }
                          >
                            <option value="" disabled>{modelPlaceholder(embeddingModels)}</option>
                            {embeddingModels.map((model) => (
                              <option key={model} value={model}>
                                {model}
                              </option>
                            ))}
                          </select>
                        </div>
                        {draft.embeddingModel !== configuration.data?.embeddingModel && (
                          <p className="text-[11px] text-amber-700 font-medium">⚠️ Đổi model sẽ reindex tài liệu khi lưu</p>
                        )}
                        {draft.ragEnabled && ollamaModels &&
                          models.data?.connected &&
                          !embeddingModels.includes(draft.embeddingModel) && (
                            <p className="text-[11px] text-amber-700 font-medium">
                              Embedding model chưa được cài đặt.
                            </p>
                          )}
                      </div>

                      {/* 3. Model Rerank */}
                      <div
                        className={`rounded-xl border border-slate-200 p-4 space-y-2.5 ${
                          draft.ragEnabled ? 'bg-slate-50/60' : 'bg-slate-50/30 opacity-70'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="ai-rerank-model"
                            className="text-xs font-semibold text-slate-700"
                          >
                            Model rerank
                          </label>
                          <span className="text-[11px] font-medium text-purple-700 bg-purple-50 border border-purple-200/60 px-1.5 py-0.5 rounded">
                            Xếp hạng
                          </span>
                        </div>
                        <div>
                          <select
                            id="ai-rerank-model"
                            form="ai-configuration-form"
                            value={rerankModels.includes(draft.retrievalSettings.rerankModel) ? draft.retrievalSettings.rerankModel : ''}
                            disabled={!canManage || isSaving || !draft.ragEnabled || rerankModels.length === 0}
                            onChange={(event) =>
                              updateDraft({
                                retrievalSettings: {
                                  ...draft.retrievalSettings,
                                  rerankModel: event.target.value,
                                },
                              })
                            }
                            className={inputStyle}
                          >
                            <option value="" disabled>{modelPlaceholder(rerankModels)}</option>
                            {rerankModels.map((model) => (
                              <option key={model} value={model}>
                                {model}
                              </option>
                            ))}
                          </select>
                        </div>
                        {draft.ragEnabled && ollamaModels &&
                          models.data?.connected &&
                          !rerankModels.includes(draft.retrievalSettings.rerankModel) && (
                            <p className="text-[11px] text-amber-700 font-medium">
                              Model chưa được cài trên Ollama.
                            </p>
                          )}
                      </div>
                    </div>
                  </section>

                  {/* Thời gian chờ (Timeout) */}
                  <div className="flex items-center justify-between px-5 py-3.5 sm:px-6 bg-slate-50/40">
                    <label htmlFor="ai-timeout" className="text-xs font-semibold text-slate-700">
                      Thời gian chờ (Timeout)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="ai-timeout"
                        form="ai-configuration-form"
                        type="number"
                        min={5}
                        max={120}
                        required
                        value={draft.timeoutMs / 1000}
                        disabled={!canManage || isSaving}
                        onChange={(event) =>
                          updateDraft({ timeoutMs: Number(event.target.value) * 1000 })
                        }
                        className="w-20 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-center text-sm font-medium text-slate-900 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50"
                      />
                      <span className="text-xs text-slate-500">giây</span>
                    </div>
                  </div>
                </div>

                {/* Card 3: Hành vi */}
                <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5 sm:p-6 space-y-3">
                  <div className="border-b border-slate-100 pb-2.5">
                    <h2 className="text-sm font-semibold text-slate-800">Hành vi</h2>
                  </div>
                  <div className="divide-y divide-slate-100">
                    <SettingSwitch
                      title="Gợi ý tin nhắn"
                      checked={draft.suggestionsEnabled}
                      disabled={!canManage || isSaving}
                      onChange={() =>
                        updateDraft({ suggestionsEnabled: !draft.suggestionsEnabled })
                      }
                    />

                    <div>
                      <SettingSwitch
                        title="Tự động trả lời"
                        ariaLabel="Tự động trả lời · Công tắc tổng"
                        label={
                          <button
                            type="button"
                            aria-expanded={showAutoReplyPhones}
                            aria-controls="ai-auto-reply-phones"
                            onClick={() => setShowAutoReplyPhones(!showAutoReplyPhones)}
                            className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 rounded text-left text-sm font-medium text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                          >
                            <span>Tự động trả lời</span>
                            {autoReplyPhones.isSuccess && (
                              <span className="text-xs font-normal text-slate-500">
                                ({enabledPhoneCount}/{phones.length} số đã chọn)
                              </span>
                            )}
                            <ChevronDown
                              className={`h-4 w-4 text-slate-400 transition-transform ${
                                showAutoReplyPhones ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                        }
                        checked={draft.autoReplyEnabled}
                        disabled={!canManage || isSaving || !draft.ragEnabled}
                        onChange={() => updateDraft({ autoReplyEnabled: !draft.autoReplyEnabled })}
                      />
                      {!draft.ragEnabled && (
                        <p className="pb-2 text-xs text-amber-700">
                          Bật truy xuất kiến thức (RAG) để sử dụng tự động trả lời.
                        </p>
                      )}

                      <div id="ai-auto-reply-phones" hidden={!showAutoReplyPhones}>
                        <div className="mb-3 mt-1 rounded-xl bg-slate-50 p-3 sm:p-4 border border-slate-200/70">
                          {autoReplyPhones.isPending ? (
                            <p role="status" className="py-2 text-xs text-slate-500">
                              Đang tải số WhatsApp…
                            </p>
                          ) : autoReplyPhones.isError ? (
                            <p role="alert" className="py-2 text-xs text-rose-700">
                              {messageOf(autoReplyPhones.error)}{' '}
                              <button
                                type="button"
                                className="underline"
                                onClick={() => void autoReplyPhones.refetch()}
                              >
                                Thử lại
                              </button>
                            </p>
                          ) : phones.length ? (
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setAllAutoReplyPhones(true)}
                                    className="text-xs font-medium text-emerald-700 hover:underline"
                                  >
                                    Chọn tất cả
                                  </button>
                                  <span className="text-slate-300">·</span>
                                  <button
                                    type="button"
                                    onClick={() => setAllAutoReplyPhones(false)}
                                    className="text-xs font-medium text-slate-600 hover:underline"
                                  >
                                    Bỏ chọn tất cả
                                  </button>
                                </div>
                                {phones.length > 3 && (
                                  <input
                                    type="text"
                                    placeholder="Tìm số WhatsApp..."
                                    value={phoneSearch}
                                    onChange={(e) => setPhoneSearch(e.target.value)}
                                    className="w-44 rounded-lg border border-slate-200 bg-white py-1 px-2.5 text-xs outline-none focus:border-emerald-500"
                                  />
                                )}
                              </div>
                              <ul className="divide-y divide-slate-200/70 max-h-60 overflow-y-auto pr-1">
                                {phones
                                  .filter((phone) => {
                                    if (!phoneSearch.trim()) return true;
                                    const q = phoneSearch.toLowerCase();
                                    return (
                                      (phone.displayPhoneNumber &&
                                        phone.displayPhoneNumber.toLowerCase().includes(q)) ||
                                      phone.phoneNumberId.toLowerCase().includes(q) ||
                                      (phone.verifiedName &&
                                        phone.verifiedName.toLowerCase().includes(q))
                                    );
                                  })
                                  .map((phone) => {
                                    const number = phone.displayPhoneNumber || phone.phoneNumberId;
                                    const name = phone.verifiedName?.trim();
                                    return (
                                      <li key={phone.phoneNumberId}>
                                        <SettingSwitch
                                          title={name || number}
                                          ariaLabel={
                                            name && name !== number ? `${name} · ${number}` : number
                                          }
                                          description={name && name !== number ? number : undefined}
                                          avatar={
                                            <img
                                              src={`/uploads/${whatsAppAvatarFilename(encodeURIComponent(phone.phoneNumberId))}`}
                                              alt=""
                                              loading="lazy"
                                              className="size-8 shrink-0 rounded-full bg-emerald-50 object-cover"
                                              onError={({ currentTarget }) => {
                                                if (
                                                  currentTarget.getAttribute('src') !==
                                                  whatsappLogoUrl
                                                )
                                                  currentTarget.src = whatsappLogoUrl;
                                              }}
                                            />
                                          }
                                          checked={
                                            phoneUpdates[phone.phoneNumberId] ??
                                            phone.autoReplyEnabled
                                          }
                                          disabled={!canManage || isSaving}
                                          onChange={() => toggleAutoReplyPhone(phone)}
                                        />
                                      </li>
                                    );
                                  })}
                              </ul>
                            </div>
                          ) : (
                            <p className="py-2 text-xs text-slate-500">
                              Chưa có số WhatsApp Business đã kết nối.
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    <SettingSwitch
                      title="Dịch sang tiếng Việt"
                      checked={autoTranslateDraft ?? isAutoTranslateEnabled}
                      disabled={!canManage || isSaving}
                      onChange={() => {
                        setAutoTranslateDraft(!(autoTranslateDraft ?? isAutoTranslateEnabled));
                        setAssistantDirty(true);
                        setNotice('');
                      }}
                    />
                  </div>
                </div>

                {/* Card 4: Truy xuất kiến thức (RAG) */}
                <div className="rounded-2xl border border-slate-200 bg-white shadow-sm divide-y divide-slate-100">
                  <div className="p-5 sm:p-6 flex items-center justify-between gap-4">
                    <h2 className="text-sm font-semibold text-slate-800">
                      Truy xuất kiến thức (RAG)
                    </h2>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draft.ragEnabled}
                      aria-label="Truy xuất kiến thức (RAG)"
                      disabled={!canManage || isSaving}
                      onClick={() =>
                        updateDraft({
                          ragEnabled: !draft.ragEnabled,
                          ...(draft.ragEnabled && draft.autoReplyEnabled
                            ? { autoReplyEnabled: false }
                            : {}),
                        })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${draft.ragEnabled ? 'bg-emerald-600' : 'bg-slate-200'}`}
                    >
                      <span
                        className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${draft.ragEnabled ? 'translate-x-6' : 'translate-x-1'}`}
                      />
                    </button>
                  </div>

                  {draft.ragEnabled && (
                    <div className="border-t border-slate-100 px-5 py-6 sm:px-6">
                      <KnowledgeRetrievalSettings
                        settings={draft.retrievalSettings}
                        disabled={!canManage || isSaving || !draft.ragEnabled}
                        onChange={(retrievalSettings) => updateDraft({ retrievalSettings })}
                        formId="ai-configuration-form"
                        idPrefix="configuration-retrieval"
                        showModelSelector={false}
                        wide
                      />
                    </div>
                  )}
                </div>

                {/* Card 5: Hướng dẫn tư vấn & Prompt */}
                <div className="rounded-2xl border border-slate-200 bg-white shadow-sm divide-y divide-slate-100">
                  <section aria-labelledby="ai-guidance-heading" className="p-5 sm:p-6 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 id="ai-guidance-heading" className="text-sm font-semibold text-slate-800">
                        Hướng dẫn tư vấn
                      </h2>
                      <span className="text-[11px] text-slate-400">
                        {draft.instructions.length.toLocaleString('vi-VN')} / 6.000 ký tự
                      </span>
                    </div>

                    <textarea
                      id="ai-instructions"
                      aria-label="Hướng dẫn tư vấn"
                      form="ai-configuration-form"
                      rows={5}
                      maxLength={6000}
                      value={draft.instructions}
                      disabled={!canManage || isSaving}
                      onChange={(event) => updateDraft({ instructions: event.target.value })}
                      className={`${inputStyle} resize-y leading-6`}
                      placeholder="Ví dụ: Xưng em, gọi khách là anh/chị. Trả lời ngắn gọn và hỏi lại khi thiếu thông tin…"
                    />
                  </section>

                  {draft.systemPrompt && (
                    <section
                      aria-labelledby="ai-system-prompt-heading"
                      className="p-5 sm:p-6 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <h2
                          id="ai-system-prompt-heading"
                          className="text-sm font-semibold text-slate-800"
                        >
                          System prompt
                        </h2>
                        {canManage &&
                          draft.systemPromptTemplate !== undefined &&
                          !isEditingSystemPrompt && (
                            <button
                              type="button"
                              aria-label="Chỉnh sửa System prompt"
                              title="Chỉnh sửa System prompt"
                              disabled={isSaving}
                              onClick={() => setIsEditingSystemPrompt(true)}
                              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                            >
                              <Pencil aria-hidden="true" className="size-3.5" />
                              Sửa prompt
                            </button>
                          )}
                      </div>

                      <div className="min-w-0 rounded-xl border border-slate-200 p-3">
                        {isEditingSystemPrompt ? (
                          <div className="space-y-3">
                            <textarea
                              autoFocus
                              aria-label="Nội dung System prompt"
                              aria-describedby="ai-system-prompt-help"
                              rows={10}
                              maxLength={SYSTEM_PROMPT_MAX_LENGTH}
                              value={systemPromptTemplate ?? DEFAULT_AI_SYSTEM_PROMPT}
                              disabled={isSaving}
                              onChange={(event) => updatePromptTemplate(event.target.value)}
                              className={`${inputStyle} resize-y font-mono text-xs leading-relaxed`}
                            />
                            <p id="ai-system-prompt-help" className="text-xs text-slate-400">
                              Dùng <code>{'{{brand}}'}</code> để chèn tên thương hiệu.
                            </p>
                            <div className="flex flex-wrap justify-end gap-2">
                              <button
                                type="button"
                                className={secondaryButton}
                                disabled={isSaving}
                                onClick={() => {
                                  setPromptTemplateDraft(undefined);
                                  setIsEditingSystemPrompt(false);
                                  setError('');
                                }}
                              >
                                Hủy
                              </button>
                              <button
                                type="button"
                                className={secondaryButton}
                                disabled={isSaving || systemPromptTemplate === null}
                                onClick={() => updatePromptTemplate(null)}
                              >
                                Khôi phục mặc định
                              </button>
                            </div>
                          </div>
                        ) : (
                          <pre className="whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-700">
                            {draft.systemPrompt}
                          </pre>
                        )}
                      </div>
                    </section>
                  )}
                </div>

                {/* Sticky Footer */}
                {canManage && (
                  <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 px-5 py-3.5 shadow-md backdrop-blur-sm">
                    <div>
                      {configurationDirty ? (
                        <p
                          role="status"
                          className="flex items-center gap-2 text-xs font-medium text-amber-700"
                        >
                          <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                          Có thay đổi chưa lưu
                        </p>
                      ) : (
                        <p className="flex items-center gap-1.5 text-xs text-slate-400">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                          Cấu hình đã đồng bộ
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {configurationDirty && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={handleCancelChanges}
                          className={secondaryButton}
                        >
                          <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                          Hủy thay đổi
                        </button>
                      )}
                      <button
                        form="ai-configuration-form"
                        type="submit"
                        disabled={!configurationDirty || isSaving || profileBusy}
                        className={primaryButton}
                      >
                        {isSaving ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Đang lưu…
                          </>
                        ) : (
                          'Lưu thay đổi'
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )
          )}
        </div>
      )}

      {tab === 'orchestra' && (
        <AiOrchestraPanel canManage={canManage} draft={orchestraDraft} setDraft={setOrchestraDraft} />
      )}

      {tab === 'test' && (
        <div className="grid gap-4 lg:h-[calc(100dvh-240px)] lg:min-h-[520px] lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)]">
          <section className="flex h-[calc(100dvh-240px)] min-h-[480px] min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-[#efeae2] shadow-sm lg:h-auto lg:min-h-0">
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-[#f0f2f5] px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-100 text-emerald-700">
                  {profileQuery.data?.avatarUrl ? (
                    <img
                      src={profileQuery.data.avatarUrl}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Bot className="h-6 w-6" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-[#111b21]">
                    {profileQuery.data?.name || 'Trợ lý AI'}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={resetTestConversation}
                className="inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs text-[#54656f] hover:bg-slate-200"
                title="Bắt đầu hội thoại mới"
              >
                <RefreshCw className="h-4 w-4" />
                <span className="hidden sm:inline">Hội thoại mới</span>
              </button>
            </header>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2">
              <label htmlFor="ai-test-language" className="text-xs font-medium text-slate-700">
                Ngôn ngữ trả lời
              </label>
              <select
                id="ai-test-language"
                className="max-w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:text-slate-500"
                value={testReplyLanguage}
                disabled={testPending || !canManage}
                onChange={(event) => setTestReplyLanguage(event.target.value as AiTestLanguage)}
              >
                {aiTestLanguages.map((language) => (
                  <option key={language} value={language}>
                    {aiTestLanguageLabels[language]}
                  </option>
                ))}
              </select>
            </div>
            <div
              ref={chatEndRef}
              role="log"
              aria-label="Hội thoại thử AI"
              aria-live="polite"
              aria-busy={testPending}
              className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-5 sm:px-8 lg:px-[10%]"
            >
              {testConversation.map((message, index) => (
                <div
                  key={index}
                  className={`flex ${message.sender === 'customer' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`min-w-0 max-w-[90%] rounded-[7.5px] px-3 py-2 shadow-sm sm:max-w-[75%] ${message.sender === 'customer' ? 'rounded-tr-none bg-[#d9fdd3]' : 'rounded-tl-none bg-white'}`}
                  >
                    <p className="whitespace-pre-wrap break-words text-sm leading-6 text-[#111b21]">
                      {message.content}
                    </p>
                    {message.result && (
                      <details className="mt-1 border-t border-black/5 pt-1 text-[11px] text-[#667781]">
                        <summary className="cursor-pointer select-none py-1">
                          {message.result.sources.length} nguồn · Chi tiết phản hồi
                        </summary>
                        <div className="mt-2 space-y-2 pb-1">
                          <p
                            className={`inline-flex items-center gap-1 rounded px-2 py-1 ${message.result.shouldAutoReply ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}
                          >
                            <ShieldCheck className="h-3 w-3" />
                            {message.result.shouldAutoReply
                              ? 'Đủ điều kiện auto-reply'
                              : 'Cần nhân viên duyệt'}
                          </p>
                          <p>{message.result.reason}</p>
                          <Sources sources={message.result.sources} />
                          <p>
                            {message.result.model}
                            {typeof message.result.durationMs === 'number'
                              ? ` · ${(message.result.durationMs / 1000).toFixed(1)}s`
                              : ''}
                          </p>
                        </div>
                      </details>
                    )}
                  </div>
                </div>
              ))}
              {testPending && (
                <div className="flex w-fit items-center gap-2 rounded-lg rounded-tl-none bg-white px-4 py-3 text-xs text-[#667781] shadow-sm">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                  Đang soạn tin…
                </div>
              )}
              {testError && (
                <div
                  role="alert"
                  className="mx-auto max-w-lg rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700"
                >
                  <p>{testError.message}</p>
                  <p className="mt-1">Tin nhắn được giữ trong ô nhập để bạn gửi lại.</p>
                </div>
              )}
            </div>
            <div className="shrink-0 border-t border-slate-200 bg-[#f0f2f5]">
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void testAi();
                }}
                className="flex items-end gap-3 px-3 py-3 sm:px-5"
              >
                <label htmlFor="ai-test-question" className="sr-only">
                  Tin nhắn của khách
                </label>
                <textarea
                  ref={testInputRef}
                  id="ai-test-question"
                  value={question}
                  maxLength={2000}
                  required
                  rows={1}
                  disabled={testPending || !canManage}
                  onChange={(event) => {
                    setQuestion(event.target.value);
                    event.currentTarget.style.height = 'auto';
                    event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 120)}px`;
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.key === 'Enter' &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      void testAi();
                    }
                  }}
                  placeholder={
                    canManage ? 'Nhập tin nhắn…' : 'Bạn cần quyền quản lý AI để chat thử.'
                  }
                  className="min-h-11 max-h-[120px] flex-1 resize-none rounded-lg border-0 bg-white px-4 py-3 text-sm leading-5 text-[#111b21] outline-none placeholder:text-[#8696a0] focus:ring-2 focus:ring-emerald-200 disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={testPending || !question.trim() || !canManage}
                  aria-label="Gửi tin nhắn"
                  title="Gửi tin nhắn"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1fa855] text-white transition hover:bg-[#1a924a] disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {testPending ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Send className="h-5 w-5" />
                  )}
                </button>
              </form>
            </div>
          </section>
          <AiTestTracePanel
            steps={testTrace}
            pending={testPending}
            result={traceResult}
            error={testError?.message}
          />
        </div>
      )}

      {tab === 'knowledge' && (
        <div>
          <input
            ref={fileRef}
            type="file"
            accept={knowledgeFileAccept}
            aria-label="Chọn file tài liệu kiến thức"
            className="hidden"
            disabled={!canManage || documentBusy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void importDocumentFile(file);
            }}
          />
          {isDocumentOpen ? (
            <KnowledgeDocumentEditor
              key={documentId || 'new'}
              draft={documentDraft}
              onChange={setDocumentDraft}
              onSave={(event) => void saveDocument(event)}
              onClose={() => setIsDocumentOpen(false)}
              busy={documentBusy}
              error={documentError}
              editing={!!documentId}
            />
          ) : detailId ? (
            <KnowledgeDocumentDetail
              key={detailId}
              id={detailId}
              canManage={canManage}
              busy={documentBusy}
              onBack={() => showDocumentDetail(null)}
              onEdit={openDocument}
              onToggle={(doc) => void toggleDocument(doc)}
              onReindex={(id) => void reindexDocument(id)}
            />
          ) : (
            <KnowledgeLibrary
              documents={knowledge.data || []}
              loading={knowledge.isPending}
              error={knowledge.isError ? messageOf(knowledge.error) : undefined}
              onRetry={() => void knowledge.refetch()}
              busy={documentBusy}
              canManage={canManage}
              deleteId={deleteId}
              onUpload={() => fileRef.current?.click()}
              onEdit={openDocument}
              onOpen={(doc) => showDocumentDetail(doc.id)}
              onReindex={(id) => void reindexDocument(id)}
              onToggle={(doc) => void toggleDocument(doc)}
              onRequestDelete={setDeleteId}
              onCancelDelete={() => setDeleteId(null)}
              onDelete={(id) => void deleteDocument(id)}
            />
          )}
        </div>
      )}

      {tab === 'runs' && canManage && (
        <section className={cardStyle}>
          {runs.isPending ? (
            <p className="py-12 text-center text-sm text-slate-500">Đang tải logs…</p>
          ) : runs.isError ? (
            <p role="alert" className="py-8 text-sm text-rose-700">
              {messageOf(runs.error)}
            </p>
          ) : !runList.length ? (
            <div className="py-14 text-center">
              <Activity className="mx-auto h-9 w-9 text-slate-300" />
              <p className="mt-3 text-sm text-slate-500">Chưa có lần chạy.</p>
              <button
                type="button"
                onClick={() => setTab('test')}
                className={`${secondaryButton} mt-4`}
              >
                Thử AI
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <>
              <div className="mt-4 space-y-2">
                {runList.map((run) => (
                  <details
                    key={run.id}
                    className="group rounded-xl border border-slate-200 p-3 sm:p-4"
                  >
                    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3">
                      <span
                        className={`rounded-lg px-2 py-1 text-xs font-semibold ${run.status === 'error' ? 'bg-rose-50 text-rose-700' : run.status === 'blocked' ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}
                      >
                        {run.status === 'error'
                          ? 'Lỗi'
                          : run.status === 'blocked'
                            ? 'Không gửi'
                            : 'Hoàn tất'}
                      </span>
                      <span className="min-w-0 flex-1 text-sm font-medium text-slate-800">
                        {run.operation === 'test'
                          ? 'Thử AI'
                          : run.operation === 'reply'
                            ? 'Tự động trả lời'
                            : 'Gợi ý'}
                        <span className="ml-2 text-xs font-normal text-slate-500">{run.brand}</span>
                      </span>
                      <span className="text-xs text-slate-500">
                        {(run.durationMs / 1000).toFixed(1)}s · {dateLabel(run.createdAt)}
                      </span>
                      <ChevronDown className="h-4 w-4 text-slate-400 transition group-open:rotate-180" />
                    </summary>
                    <AiRunDetailCard run={run} />
                  </details>
                ))}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <div className="flex items-center gap-2">
                  <label htmlFor="runs-page-size" className="text-xs text-slate-500 whitespace-nowrap">
                    Mỗi trang:
                  </label>
                  <select
                    id="runs-page-size"
                    value={runsLimit}
                    onChange={(e) => {
                      setRunsLimit(Number(e.target.value));
                      setRunsPage(1);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 outline-none focus:border-emerald-500"
                  >
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setRunsPage((p) => Math.max(1, p - 1))}
                    disabled={runsPage <= 1 || runs.isFetching}
                    aria-label="Trang trước"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Trước
                  </button>

                  {getPageNumbers(runsPage, totalRunsPages).map((p, idx) =>
                    p === '...' ? (
                      <span
                        key={`ellipsis-${idx}`}
                        className="px-1.5 text-xs text-slate-400 select-none"
                      >
                        …
                      </span>
                    ) : (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setRunsPage(Number(p))}
                        disabled={runs.isFetching || runsPage === p}
                        className={`min-w-8 h-8 rounded-lg text-xs transition ${
                          runsPage === p
                            ? 'bg-emerald-600 text-white font-semibold shadow-xs'
                            : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium'
                        }`}
                      >
                        {p}
                      </button>
                    ),
                  )}

                  <button
                    type="button"
                    onClick={() => setRunsPage((p) => Math.min(totalRunsPages, p + 1))}
                    disabled={runsPage >= totalRunsPages || runs.isFetching}
                    aria-label="Trang sau"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Sau <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
};
