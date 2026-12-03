import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import type { OrchestraSettings, ReplyMessageItem } from '../../../shared/aiOrchestraSettings';
import { previewOrchestraRoute } from '../../../shared/aiOrchestraSettings';
import { MessageLightbox } from '../../features/messages/components/MessageLightbox';
import { api } from '../../utils/apiClient';
import { renderFormattedMessage } from '../../utils/formatMessageText';
import { actionDetails, errorMessage, type OrchestraRun } from './orchestraPanelShared';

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

export function OrchestraPreview({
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
