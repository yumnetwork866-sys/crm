import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Brain,
  Calendar,
  Clock,
  HelpCircle,
  Play,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  resolveOrchestraSettings,
  type AutoLearningSettings,
  type OrchestraSettings,
} from '../../../shared/aiOrchestraSettings';
import { api } from '../../utils/apiClient';
import { ActionToast } from '../Common/ActionToast';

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

const orchestraKey = ['ai', 'orchestra', 'default'] as const;
const insightsKey = ['ai', 'orchestra', 'insights'] as const;
const learnStatusKey = ['ai', 'orchestra', 'learn-status'] as const;

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

function parseInsightContent(content: string): { question?: string; answer?: string; raw: string } {
  const match = content.match(
    /^Câu hỏi của khách:\s*([\s\S]*?)\n+Cách nhân viên trả lời:\s*([\s\S]*)$/,
  );
  if (!match) return { raw: content };
  return {
    question: match[1].trim(),
    answer: match[2].trim(),
    raw: content,
  };
}

function SettingSwitchRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/50 px-3 py-2">
      <div className="flex min-w-0 items-center gap-1.5">
        <p className="truncate text-xs font-medium text-slate-800">{label}</p>
        <span
          title={description}
          aria-label={description}
          className="inline-flex shrink-0 cursor-help text-slate-400 hover:text-slate-600"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-45 ${checked ? 'bg-indigo-600' : 'bg-slate-200'}`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${checked ? 'left-4.5' : 'left-0.5'}`}
        />
      </button>
    </div>
  );
}

export function AutoLearningPanel({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<AutoLearningSettings | null>(null);
  const [backfillSince, setBackfillSince] = useState('2026-11-23');
  const [backfillUntil, setBackfillUntil] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const orchestraQuery = useQuery({
    queryKey: orchestraKey,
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

  const learnStatusQuery = useQuery({
    queryKey: learnStatusKey,
    queryFn: () => api.get<AutoLearningStatusItem>('/ai/orchestra/learn-status'),
    refetchInterval: 15_000,
  });

  const savedSettings = orchestraQuery.data;
  const autoLearning = draft ?? savedSettings?.autoLearning;
  const isDirty = draft !== null;

  const updateLearning = (patch: Partial<AutoLearningSettings>) => {
    if (!autoLearning) return;
    setDraft({ ...autoLearning, ...patch });
  };

  const save = useMutation({
    mutationFn: (nextLearning: AutoLearningSettings) =>
      api.put<{ orchestraSettings: OrchestraSettings }>('/ai/orchestra', {
        ...savedSettings,
        autoLearning: nextLearning,
      }),
    onSuccess: (response) => {
      queryClient.setQueryData(orchestraKey, resolveOrchestraSettings(response.orchestraSettings));
      setDraft(null);
      void queryClient.invalidateQueries({ queryKey: learnStatusKey, exact: true });
      setToast({ message: 'Đã lưu cấu hình tự học.', type: 'success' });
    },
    onError: (error) =>
      setToast({ message: errorText(error, 'Không lưu được cấu hình tự học.'), type: 'error' }),
  });

  const learnNow = useMutation({
    mutationFn: () => api.post<{ added: number }>('/ai/orchestra/learn-now'),
    onSuccess: ({ added }) => {
      void queryClient.invalidateQueries({ queryKey: insightsKey });
      void queryClient.invalidateQueries({ queryKey: learnStatusKey, exact: true });
      setToast({ message: `Đã thêm ${added} mục kiến thức từ hội thoại.`, type: 'success' });
    },
    onError: (error) =>
      setToast({ message: errorText(error, 'Không thể học từ hội thoại.'), type: 'error' }),
  });

  const backfill = useMutation({
    mutationFn: () =>
      api.post<{ added: number; skipped: number; totalProcessed: number }>(
        '/ai/orchestra/learn-backfill',
        {
          since: backfillSince,
          ...(backfillUntil ? { until: backfillUntil } : {}),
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
    onError: (error) =>
      setToast({ message: errorText(error, 'Không thể chạy backfill.'), type: 'error' }),
  });

  const changeInsight = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled?: boolean }) =>
      enabled === undefined
        ? api.delete(`/ai/orchestra/insights/${encodeURIComponent(id)}`)
        : api.patch(`/ai/orchestra/insights/${encodeURIComponent(id)}`, { enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: insightsKey }),
    onError: (error) =>
      setToast({ message: errorText(error, 'Không thể cập nhật mục kiến thức.'), type: 'error' }),
  });

  const insights = insightsQuery.data ?? [];
  const enabledCount = useMemo(() => insights.filter((item) => item.enabled).length, [insights]);
  const filteredInsights = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return insights.filter((item) => {
      if (filter === 'enabled' && !item.enabled) return false;
      if (filter === 'disabled' && item.enabled) return false;
      if (!keyword) return true;
      return (
        item.title.toLowerCase().includes(keyword) || item.content.toLowerCase().includes(keyword)
      );
    });
  }, [insights, filter, search]);

  const status = learnStatusQuery.data;
  const triggerLabels: Record<'cron' | 'manual' | 'backfill', string> = {
    cron: 'Cron tự động',
    manual: 'Chạy tay',
    backfill: 'Backfill',
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-700">
            <Clock className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-slate-500">Cronjob</span>
              {status && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    status.isScanning
                      ? 'bg-amber-50 text-amber-700'
                      : status.enabled && status.workerRunning
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      status.isScanning
                        ? 'bg-amber-500'
                        : status.enabled && status.workerRunning
                          ? 'bg-emerald-500'
                          : 'bg-slate-400'
                    }`}
                  />
                  {status.isScanning
                    ? 'Đang quét'
                    : status.enabled && status.workerRunning
                      ? 'Đang bật'
                      : 'Tạm dừng'}
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs font-semibold text-slate-800">
              {status?.nextRunAt
                ? `Lần tới: ${new Date(status.nextRunAt).toLocaleString('vi-VN')}`
                : 'Chưa lên lịch'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
            <Brain className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-medium text-slate-500">Kiến thức đã học</span>
            <p className="mt-0.5 text-xs font-semibold text-slate-800">
              {enabledCount}/{insights.length} mục đang bật
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-medium text-slate-500">Lần quét gần nhất</span>
            <p className="mt-0.5 truncate text-xs font-semibold text-slate-800">
              {status?.lastRunAt
                ? `${triggerLabels[status.lastRunTrigger ?? 'manual']} · +${status.lastResult?.added ?? 0} mới`
                : 'Chưa có lượt chạy'}
            </p>
            {status?.lastError && (
              <p className="truncate text-[11px] text-rose-600">{status.lastError}</p>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">Cấu hình tự học</h2>
              {canManage && isDirty && autoLearning && (
                <button
                  type="button"
                  disabled={save.isPending}
                  onClick={() => save.mutate(autoLearning)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white shadow-xs hover:bg-indigo-700 disabled:opacity-45"
                >
                  <Save className="h-3.5 w-3.5" />
                  {save.isPending ? 'Đang lưu…' : 'Lưu'}
                </button>
              )}
            </div>

            {orchestraQuery.isPending || !autoLearning ? (
              <p className="py-8 text-center text-xs text-slate-500">Đang tải cấu hình…</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                <SettingSwitchRow
                  label="Bật học tự động"
                  description="Cho phép cron và quét hội thoại hoạt động"
                  checked={autoLearning.enabled}
                  disabled={!canManage}
                  onChange={(enabled) => updateLearning({ enabled })}
                />
                <SettingSwitchRow
                  label="Che thông tin cá nhân (PII)"
                  description="Ẩn SĐT, email, số tài khoản trước khi lưu"
                  checked={autoLearning.piiMaskingEnabled}
                  disabled={!canManage}
                  onChange={(piiMaskingEnabled) => updateLearning({ piiMaskingEnabled })}
                />
                <SettingSwitchRow
                  label="Tự động bật kiến thức mới"
                  description="Dùng ngay cho AI mà không cần duyệt tay"
                  checked={autoLearning.autoApprove}
                  disabled={!canManage}
                  onChange={(autoApprove) => updateLearning({ autoApprove })}
                />

                <div className="grid gap-2.5 pt-1 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="block text-[11px] font-medium text-slate-500">
                      Điểm tối thiểu
                    </span>
                    <select
                      disabled={!canManage}
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                      value={autoLearning.minQualityScore}
                      onChange={(event) =>
                        updateLearning({ minQualityScore: Number(event.target.value) })
                      }
                    >
                      {Array.from({ length: 10 }, (_, index) => index + 1).map((score) => (
                        <option key={score}>{score}</option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] font-medium text-slate-500">
                      Lịch chạy cron
                    </span>
                    <select
                      disabled={!canManage}
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                      value={autoLearning.schedule}
                      onChange={(event) =>
                        updateLearning({
                          schedule: event.target.value as 'realtime' | 'nightly',
                        })
                      }
                    >
                      <option value="realtime">Định kỳ theo phút</option>
                      <option value="nightly">Hàng đêm (02:00)</option>
                    </select>
                  </label>
                </div>

                {autoLearning.schedule === 'realtime' && (
                  <label className="block space-y-1">
                    <span className="block text-[11px] font-medium text-slate-500">
                      Chu kỳ chạy (phút)
                    </span>
                    <input
                      type="number"
                      min={5}
                      max={1440}
                      disabled={!canManage}
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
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
            )}
          </section>

          {canManage && autoLearning && (
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-indigo-600" />
                  <h3 className="text-sm font-semibold text-slate-900">Quét &amp; Backfill</h3>
                </div>
                <button
                  type="button"
                  disabled={
                    learnNow.isPending || backfill.isPending || !autoLearning.enabled || isDirty
                  }
                  onClick={() => learnNow.mutate()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-45"
                >
                  <Play className="h-3.5 w-3.5" />
                  {learnNow.isPending ? 'Đang quét…' : 'Quét nhanh'}
                </button>
              </div>

              <div className="mt-3 space-y-2.5">
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="space-y-1 text-[11px] text-slate-500">
                    <span className="block font-medium">Từ ngày</span>
                    <input
                      type="date"
                      value={backfillSince}
                      onChange={(event) => setBackfillSince(event.target.value)}
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] text-slate-500">
                    <span className="block font-medium">Đến ngày (tùy chọn)</span>
                    <input
                      type="date"
                      value={backfillUntil}
                      onChange={(event) => setBackfillUntil(event.target.value)}
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={
                    backfill.isPending ||
                    learnNow.isPending ||
                    !autoLearning.enabled ||
                    !backfillSince ||
                    isDirty
                  }
                  onClick={() => backfill.mutate()}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-45"
                >
                  {backfill.isPending ? 'Đang chạy backfill…' : 'Chạy backfill theo ngày'}
                </button>
                {isDirty && (
                  <p className="text-[11px] text-amber-700">
                    Hãy bấm <strong>Lưu</strong> cấu hình trước khi quét hoặc backfill.
                  </p>
                )}
              </div>
            </section>
          )}
        </aside>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-xs">
              {(
                [
                  ['all', `Tất cả (${insights.length})`],
                  ['enabled', `Đang bật (${enabledCount})`],
                  ['disabled', `Đang tắt (${insights.length - enabledCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    filter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label className="flex h-8 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-slate-400 transition-colors focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-100">
                <Search className="h-3.5 w-3.5 shrink-0" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Tìm kiến thức tự học…"
                  className="w-44 !border-0 !bg-transparent !p-0 text-xs text-slate-700 !shadow-none outline-none placeholder:text-slate-400"
                />
              </label>
              <button
                type="button"
                onClick={() => void insightsQuery.refetch()}
                title="Làm mới danh sách"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-[70vh] space-y-2.5 overflow-y-auto p-4 sm:p-5">
            {insightsQuery.isPending && (
              <p className="py-14 text-center text-xs text-slate-500">Đang tải kiến thức…</p>
            )}
            {insightsQuery.isError && (
              <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">
                {errorText(insightsQuery.error, 'Không tải được kiến thức đã tự học.')}
              </p>
            )}
            {insightsQuery.isSuccess && !filteredInsights.length && (
              <div className="py-16 text-center">
                <Brain className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 text-xs text-slate-400">
                  {search.trim()
                    ? 'Không có mục nào khớp với từ khóa.'
                    : 'Chưa có kiến thức nào trong bộ lọc này.'}
                </p>
              </div>
            )}
            {filteredInsights.map((item) => {
              const parsed = parseInsightContent(item.content);
              return (
                <article
                  key={item.id}
                  className={`rounded-xl border p-3.5 transition-colors ${
                    item.enabled
                      ? 'border-slate-200/80 bg-white'
                      : 'border-slate-200/60 bg-slate-50/60 opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="truncate text-xs font-semibold text-slate-900">
                        {item.title}
                      </span>
                      <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                        {item.qualityScore}/10
                      </span>
                    </div>
                    {canManage && (
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={item.enabled}
                          aria-label={`Bật hoặc tắt ${item.title}`}
                          disabled={changeInsight.isPending}
                          onClick={() =>
                            changeInsight.mutate({ id: item.id, enabled: !item.enabled })
                          }
                          className={`relative h-4 w-7 rounded-full transition-colors disabled:opacity-40 ${item.enabled ? 'bg-indigo-600' : 'bg-slate-200'}`}
                        >
                          <span
                            className={`absolute top-0.5 h-3 w-3 rounded-full bg-white shadow-xs transition-transform ${item.enabled ? 'left-3.5' : 'left-0.5'}`}
                          />
                        </button>
                        <button
                          type="button"
                          disabled={changeInsight.isPending}
                          onClick={() => changeInsight.mutate({ id: item.id })}
                          aria-label={`Xóa ${item.title}`}
                          className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {parsed.question && parsed.answer ? (
                    <div className="mt-2.5 grid gap-2 text-xs">
                      <div className="rounded-lg bg-slate-50 px-3 py-2">
                        <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          Khách hỏi
                        </span>
                        <p className="whitespace-pre-wrap text-slate-700">{parsed.question}</p>
                      </div>
                      <div className="rounded-lg bg-indigo-50/40 px-3 py-2">
                        <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-indigo-500">
                          Nhân viên trả lời
                        </span>
                        <p className="whitespace-pre-wrap text-slate-700">{parsed.answer}</p>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-600">
                      {parsed.raw}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      </div>

      {toast && (
        <ActionToast message={toast.message} variant={toast.type} onClose={() => setToast(null)} />
      )}
    </div>
  );
}
