import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Brain,
  Calendar,
  Play,
  RefreshCw,
  Search,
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
  enabled: boolean;
}

const orchestraKey = ['ai', 'orchestra', 'default'] as const;
const insightsKey = ['ai', 'orchestra', 'insights'] as const;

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
    <div
      title={description}
      className="flex items-center justify-between gap-3 py-2"
    >
      <span className="truncate text-xs text-slate-700">{label}</span>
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
  const saveTimerRef = useRef<number | null>(null);
  const [backfillSince, setBackfillSince] = useState('2026-11-23');
  const [backfillUntil, setBackfillUntil] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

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

  const savedSettings = orchestraQuery.data;
  const autoLearning = savedSettings?.autoLearning;

  const save = useMutation({
    mutationFn: (nextSettings: OrchestraSettings) =>
      api.put<{ orchestraSettings: OrchestraSettings }>('/ai/orchestra', nextSettings),
    onSuccess: (response) => {
      if (!saveTimerRef.current) {
        queryClient.setQueryData(orchestraKey, resolveOrchestraSettings(response.orchestraSettings));
      }
    },
    onError: (error) => {
      void queryClient.invalidateQueries({ queryKey: orchestraKey, exact: true });
      setToast({ message: errorText(error, 'Không lưu được cấu hình tự học.'), type: 'error' });
    },
  });

  const updateLearning = (patch: Partial<AutoLearningSettings>) => {
    if (!savedSettings || !autoLearning) return;
    const nextLearning = { ...autoLearning, ...patch };
    const nextSettings = { ...savedSettings, autoLearning: nextLearning };
    queryClient.setQueryData(orchestraKey, nextSettings);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      const latest = queryClient.getQueryData<OrchestraSettings>(orchestraKey) ?? nextSettings;
      save.mutate(latest);
    }, 300);
  };

  const learnNow = useMutation({
    mutationFn: () => api.post<{ added: number }>('/ai/orchestra/learn-now'),
    onSuccess: ({ added }) => {
      void queryClient.invalidateQueries({ queryKey: insightsKey });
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

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">Cấu hình tự học</h2>
              {save.isPending && (
                <span className="text-[11px] font-medium text-slate-400">Đang lưu…</span>
              )}
            </div>

            {orchestraQuery.isPending || !autoLearning ? (
              <p className="py-8 text-center text-xs text-slate-500">Đang tải cấu hình…</p>
            ) : (
              <div className="mt-3 space-y-3">
                <div className="divide-y divide-slate-100">
                  <div className="flex items-center justify-between gap-3 pb-2.5">
                    <span className="text-xs font-semibold text-slate-900">Bật học tự động</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoLearning.enabled}
                      disabled={!canManage}
                      onClick={() => updateLearning({ enabled: !autoLearning.enabled })}
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-45 ${autoLearning.enabled ? 'bg-indigo-600' : 'bg-slate-200'}`}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${autoLearning.enabled ? 'left-4.5' : 'left-0.5'}`}
                      />
                    </button>
                  </div>

                  <SettingSwitchRow
                    label="Che thông tin cá nhân (PII)"
                    description="Ẩn SĐT, email, số tài khoản trước khi lưu"
                    checked={autoLearning.piiMaskingEnabled}
                    disabled={!canManage}
                    onChange={(piiMaskingEnabled) => updateLearning({ piiMaskingEnabled })}
                  />
                  <SettingSwitchRow
                    label="Tự động duyệt"
                    description="Bật dùng ngay cho AI sau khi học"
                    checked={autoLearning.autoApprove}
                    disabled={!canManage}
                    onChange={(autoApprove) => updateLearning({ autoApprove })}
                  />
                </div>

                <label className="flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-700">Lịch chạy</span>
                  <select
                    disabled={!canManage}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none focus:border-indigo-400"
                    value={autoLearning.schedule}
                    onChange={(event) =>
                      updateLearning({
                        schedule: event.target.value as 'realtime' | 'nightly',
                      })
                    }
                  >
                    <option value="realtime">Định kỳ ({autoLearning.cooldownMinutes}p)</option>
                    <option value="nightly">Hàng đêm (02:00)</option>
                  </select>
                </label>

                <div className="border-t border-slate-100 pt-3">
                  <h3 className="mb-1.5 text-sm font-semibold text-slate-900">Cấu hình nâng cao</h3>
                  <div className="space-y-2.5 divide-y divide-slate-100">
                    <SettingSwitchRow
                      label="Chuẩn hóa FAQ bằng AI"
                      description="Lọc bỏ ca riêng lẻ, viết lại thành FAQ tổng quát"
                      checked={autoLearning.llmDistillEnabled}
                      disabled={!canManage}
                      onChange={(llmDistillEnabled) => updateLearning({ llmDistillEnabled })}
                    />

                    <div className="pt-2">
                      <SettingSwitchRow
                        label="Gom cụm tin nhắn"
                        description="Gộp các tin nhắn liên tiếp cùng người gửi"
                        checked={autoLearning.turnGroupingEnabled}
                        disabled={!canManage}
                        onChange={(turnGroupingEnabled) =>
                          updateLearning({ turnGroupingEnabled })
                        }
                      />
                      {autoLearning.turnGroupingEnabled && (
                        <label className="mt-1 flex items-center justify-between gap-3 pb-1 text-[11px] text-slate-500">
                          <span>Khoảng gom lượt (phút)</span>
                          <input
                            type="number"
                            min={1}
                            max={60}
                            disabled={!canManage}
                            className="h-7 w-16 rounded-md border border-slate-200 bg-white px-2 text-right text-xs text-slate-700 tabular-nums outline-none focus:border-indigo-400"
                            value={autoLearning.turnGapMinutes}
                            onChange={(event) =>
                              updateLearning({
                                turnGapMinutes: Math.min(
                                  60,
                                  Math.max(1, Number(event.target.value) || 5),
                                ),
                              })
                            }
                          />
                        </label>
                      )}
                    </div>

                    <div className="pt-2">
                      <SettingSwitchRow
                        label="Chống trùng Vector"
                        description="Phát hiện câu hỏi trùng ý nghĩa"
                        checked={autoLearning.semanticDedupEnabled}
                        disabled={!canManage}
                        onChange={(semanticDedupEnabled) =>
                          updateLearning({ semanticDedupEnabled })
                        }
                      />
                      {autoLearning.semanticDedupEnabled && (
                        <div className="mt-1.5 space-y-2 pb-1">
                          <label className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                            <span>Khi trùng</span>
                            <select
                              disabled={!canManage}
                              className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700 outline-none focus:border-indigo-400"
                              value={autoLearning.semanticDedupAction}
                              onChange={(event) =>
                                updateLearning({
                                  semanticDedupAction:
                                    event.target.value === 'merge' ? 'merge' : 'skip',
                                })
                              }
                            >
                              <option value="skip">Bỏ qua</option>
                              <option value="merge">Cập nhật nếu đầy đủ hơn</option>
                            </select>
                          </label>
                          <label className="block space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span>Ngưỡng tương đồng</span>
                              <span className="font-medium text-slate-700 tabular-nums">
                                {autoLearning.semanticDedupThreshold.toFixed(2)}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0.5}
                              max={0.99}
                              step={0.01}
                              disabled={!canManage}
                              className="h-1.5 w-full cursor-pointer accent-indigo-600 disabled:opacity-45"
                              value={autoLearning.semanticDedupThreshold}
                              onChange={(event) =>
                                updateLearning({
                                  semanticDedupThreshold: Number(event.target.value),
                                })
                              }
                            />
                          </label>
                        </div>
                      )}
                    </div>

                    <div className="grid gap-2 pt-2.5 sm:grid-cols-2">
                      {autoLearning.schedule === 'realtime' && (
                        <label className="space-y-1">
                          <span className="block text-[11px] text-slate-500">Chu kỳ (phút)</span>
                          <input
                            type="number"
                            min={5}
                            max={1440}
                            disabled={!canManage}
                            className="h-7 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700 tabular-nums outline-none focus:border-indigo-400"
                            value={autoLearning.cooldownMinutes}
                            onChange={(event) =>
                              updateLearning({
                                cooldownMinutes: Math.max(5, Number(event.target.value) || 15),
                              })
                            }
                          />
                        </label>
                      )}
                      <label className="space-y-1">
                        <span className="block text-[11px] text-slate-500">Số tin / lượt</span>
                        <input
                          type="number"
                          min={20}
                          max={1000}
                          step={20}
                          disabled={!canManage}
                          className="h-7 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700 tabular-nums outline-none focus:border-indigo-400"
                          value={autoLearning.scanMaxMessages}
                          onChange={(event) =>
                            updateLearning({
                              scanMaxMessages: Math.min(
                                1000,
                                Math.max(20, Number(event.target.value) || 200),
                              ),
                            })
                          }
                        />
                      </label>
                    </div>
                  </div>
                </div>

                {canManage && (
                  <div className="mt-4 border-t border-slate-100 pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 text-indigo-600" />
                        <h3 className="text-sm font-semibold text-slate-900">Quét &amp; Backfill</h3>
                      </div>
                      <button
                        type="button"
                        disabled={
                          learnNow.isPending ||
                          backfill.isPending ||
                          save.isPending ||
                          !autoLearning.enabled
                        }
                        onClick={() => learnNow.mutate()}
                        className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-45"
                      >
                        <Play className="h-3 w-3" />
                        {learnNow.isPending ? 'Đang quét…' : 'Quét nhanh'}
                      </button>
                    </div>

                    <div className="mt-2.5 space-y-2">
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
                          save.isPending ||
                          !autoLearning.enabled ||
                          !backfillSince
                        }
                        onClick={() => backfill.mutate()}
                        className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-45"
                      >
                        {backfill.isPending ? 'Đang chạy backfill…' : 'Chạy backfill theo ngày'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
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
                {search.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="mt-2.5 inline-flex h-7 items-center rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Xóa từ khóa
                  </button>
                )}
              </div>
            )}
            {filteredInsights.map((item) => {
              const parsed = parseInsightContent(item.content);
              const displayTitle = item.title.replace(/^\[Tự học\]\s*/, '');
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
                        {displayTitle}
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
