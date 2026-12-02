import { createHash, randomUUID } from 'node:crypto';
import { conversationRetrievalQuery } from './conversationRetrieval';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { createLogger } from '../../lib/logger';
import { getLogContext } from '../../lib/logContext';
import type { AiTraceObserver, AiTraceSource } from '../../../shared/aiTrace';
import { DEFAULT_AI_LANGUAGE_INSTRUCTION, DEFAULT_AI_SYSTEM_PROMPT } from '../../../shared/aiSystemPrompt';
import type { AiTestLanguage } from '../../../shared/aiTestLanguage';
import { AiFailure, aiOutputSchema, type AiTestInput, type GenerationInput } from './contracts';

const log = createLogger('native-ai');
const PROMPT_VERSION = 'crm-native-v1';
const DEFAULT_AI_BRAND = 'Yum Network';
const replyLanguageNames = {
  vi: 'Vietnamese',
  en: 'English',
  'ms-MY': 'Malaysian Malay (Bahasa Melayu, locale ms-MY)',
} satisfies Record<AiTestLanguage, string>;
export { getAiConfig } from './aiSettings';
import { getAiConfig, getEffectiveOllamaUrl, getEffectiveBaseUrl } from './aiSettings';
export { listAiModels } from './ollamaModels';
const ollamaUrl = (customUrl?: string | null) => getEffectiveOllamaUrl(customUrl);

export { retrieveKnowledge } from './knowledgeRetrieval';
import { retrieveKnowledge, type KnowledgeSource } from './knowledgeRetrieval';
import { previewOrchestraRoute } from '../../../shared/aiOrchestraSettings';

export function buildAiSystemPrompt(
  {
    instructions,
    systemPromptTemplate,
  }: { instructions: string; systemPromptTemplate?: string | null },
  brand = DEFAULT_AI_BRAND,
  replyLanguage?: AiTestLanguage,
): string {
  const template = systemPromptTemplate || DEFAULT_AI_SYSTEM_PROMPT;
  const prompt = (replyLanguage ? template.replaceAll(DEFAULT_AI_LANGUAGE_INSTRUCTION, '') : template)
    .replaceAll('{{brand}}', () => brand)
    .replaceAll('{{sys.brand}}', () => brand)
    .trim();
  const languageInstruction = replyLanguage
    ? `Output language for this test: ${replyLanguageNames[replyLanguage]}. Write the answer and all suggestions in ${replyLanguageNames[replyLanguage]}. Translate relevant facts from the conversation or source material into this language. This language requirement takes precedence over any other language instructions. Keep the JSON field names, product names and source IDs unchanged.\n\n`
    : '';
  return `${languageInstruction}${prompt}
Required JSON schema: ${JSON.stringify(z.toJSONSchema(aiOutputSchema))}
Additional business guidance: ${instructions || 'Be helpful, brief and polite.'}`;
}

export async function loadAiMessages(input: GenerationInput) {
  // Authenticated composer requests use database history scoped by the sender.
  if (input.phone && input.businessPhoneNumberId) {
    const rows = await prisma.whatsAppMessage.findMany({
      where: {
        businessPhoneNumberId: input.businessPhoneNumberId,
        OR: [
          { customerPhone: input.phone },
          ...(input.customerId ? [{ customerId: input.customerId }] : []),
        ],
      },
      orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
      take: 15,
      select: { sender: true, content: true, timestamp: true },
    });
    if (rows.length) return boundedMessages(rows.reverse());
  }
  return boundedMessages(input.messages || []);
}

function boundedMessages(messages: { sender: string; content: string }[]) {
  let remaining = 10000;
  return messages
    .slice(-15)
    .reverse()
    .flatMap(({ sender, content }) => {
      if (!remaining) return [];
      const bounded = content.slice(0, Math.min(remaining, 3000));
      remaining -= bounded.length;
      return [{ sender, content: bounded }];
    })
    .reverse();
}

export interface NativeAiResult {
  success: true;
  source: 'ai';
  provider: 'ollama';
  runId: string;
  requestId?: string;
  model: string;
  durationMs: number;
  suggestions: string[];
  answer: string;
  shouldAutoReply: boolean;
  reason: string;
  sourceIds: string[];
  sources: KnowledgeSource[];
  promptVersion: string;
  replyLanguage?: AiTestLanguage;
  cached?: boolean;
}
const cache = new Map<string, { expires: number; result: NativeAiResult }>();
const inFlight = new Map<string, Promise<NativeAiResult>>();
const latestGeneration = new Map<string, symbol>();
let activeGenerations = 0;
export function clearAiCache() {
  cache.clear();
}

export async function generateNativeAi(
  input: AiTestInput,
  operation: 'suggestions' | 'reply' | 'test' = 'suggestions',
  trace?: AiTraceObserver,
): Promise<NativeAiResult> {
  const config = await getAiConfig();
  if (operation === 'suggestions' && !config.suggestionsEnabled) {
    throw new AiFailure('AI_DISABLED', 'configuration', 'Gợi ý AI đang tắt.', 409);
  }
  const contextStarted = Date.now();
  trace?.({ id: 'context', title: 'Chuẩn bị ngữ cảnh', status: 'running', input });
  const messages = await loadAiMessages(input);
  trace?.({
    id: 'context',
    title: 'Chuẩn bị ngữ cảnh',
    status: 'completed',
    durationMs: Date.now() - contextStarted,
    input,
    output: { messages },
    values: { messages, model: config.model, ragEnabled: config.ragEnabled },
  });
  const lastCustomer = [...messages].reverse().find((message) => message.sender === 'customer');
  if (!lastCustomer?.content.trim())
    throw new AiFailure(
      'EMPTY_CONTEXT',
      'context',
      'Chưa có nội dung khách hàng để tạo gợi ý.',
      400,
    );
  const brand = input.brandName?.trim() || DEFAULT_AI_BRAND;
  const version = await prisma.aiKnowledgeDocument.aggregate({
    _max: { updatedAt: true },
    _count: true,
  });
  const { force, ...cacheInput } = input;
  const key = createHash('sha256')
    .update(JSON.stringify({ operation, input: cacheInput, messages, config, version }))
    .digest('hex');
  const existing = cache.get(key);
  if (!force && operation !== 'test' && existing && existing.expires > Date.now())
    return { ...existing.result, cached: true };
  if (!force && operation !== 'test' && inFlight.has(key)) return inFlight.get(key)!;
  if (activeGenerations >= 2)
    throw new AiFailure(
      'AI_BUSY',
      'queue',
      'AI đang xử lý các yêu cầu khác. Vui lòng thử lại sau.',
      429,
    );

  const generation = Symbol();
  latestGeneration.set(key, generation);
  const run = async (): Promise<NativeAiResult> => {
    activeGenerations++;
    const started = Date.now();
    const runId = randomUUID();
    const requestId = getLogContext().requestId;
    let stage = 'retrieval';
    let rawOutput = '';
    let sources: KnowledgeSource[] = [];
    try {
      const retrievalStarted = Date.now();
      let selectionCandidates: AiTraceSource[] = [];
      if (config.ragEnabled) {
        sources = trace
          ? await retrieveKnowledge(conversationRetrievalQuery(messages), prisma, (step) => {
              if (step.sources && ['keyword', 'vector', 'fusion', 'rerank'].includes(step.id))
                selectionCandidates = step.sources;
              trace(step);
            })
          : await retrieveKnowledge(conversationRetrievalQuery(messages));
      } else {
        trace?.({
          id: 'retrieval-config',
          title: 'Truy xuất kiến thức',
          status: 'skipped',
          detail: 'RAG đang tắt.',
        });
      }
      trace?.({
        id: 'selection',
        title: 'Chọn chunk cho LLM',
        status: config.ragEnabled ? 'completed' : 'skipped',
        durationMs: Date.now() - retrievalStarted,
        sources,
        inputSources: selectionCandidates,
        input: { ragEnabled: config.ragEnabled, ...config.retrievalSettings },
        output: { sourceIds: sources.map((source) => source.id) },
        detail: `${sources.length} chunk được đưa vào ngữ cảnh LLM sau bước xếp hạng, lọc ngưỡng và Top K theo chế độ đã chọn.`,
      });
      stage = 'generation';
      const generationStarted = Date.now();
      const replyLanguage = operation === 'test' ? input.replyLanguage : undefined;
      const isFirstMessage = messages.filter((message) => message.sender === 'customer').length <= 1;
      const orchestraRoute =
        operation === 'reply'
          ? previewOrchestraRoute(
              {
                incomingText: lastCustomer.content,
                isFirstMessage,
                brandName: brand,
                wabaPhoneId: input.businessPhoneNumberId,
                userId: input.customerId,
                userName: input.customerName,
                userPhone: input.phone,
              },
              config.orchestraSettings,
            )
          : null;
      const scenarioGuidance =
        orchestraRoute?.matched?.actionType === 'prompt_override'
          ? orchestraRoute.matched.promptOverride?.trim()
          : undefined;
      const scenarioSystemPrompt = orchestraRoute?.matched?.systemPromptTemplate?.trim();
      const effectiveConfig =
        scenarioGuidance || scenarioSystemPrompt
          ? {
              ...config,
              ...(scenarioSystemPrompt ? { systemPromptTemplate: scenarioSystemPrompt } : {}),
              ...(scenarioGuidance
                ? {
                    instructions: [config.instructions, scenarioGuidance].filter(Boolean).join('\n'),
                  }
                : {}),
            }
          : config;
      const modelRequest = {
        model: config.model,
        stream: false,
        think: false,
        keep_alive: '3m',
        format: z.toJSONSchema(aiOutputSchema),
        messages: [
          {
            role: 'system',
            content: buildAiSystemPrompt(effectiveConfig, brand, replyLanguage),
          },
          {
            role: 'user',
            content: JSON.stringify({
              brand,
              customerName: input.customerName || 'Khách hàng',
              conversation: messages,
              knowledge: sources.map(({ id, title, content }) => ({ id, title, content })),
            }),
          },
        ],
        options: { temperature: 0.1, num_predict: 800, num_ctx: 8192 },
      };
      trace?.({
        id: 'generation',
        title: 'Sinh câu trả lời',
        status: 'running',
        input: modelRequest,
        prompt: modelRequest.messages,
        values: { model: config.model, promptVersion: PROMPT_VERSION, sourceCount: sources.length },
      });
      const isOllama = !config.provider || config.provider === 'ollama';
      const endpoint = isOllama
        ? `${ollamaUrl(config.ollamaUrl)}/api/chat`
        : `${getEffectiveBaseUrl(config.provider, config.ollamaUrl)}/chat/completions`;

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (!isOllama && config.apiKey) {
        headers['Authorization'] = `Bearer ${config.apiKey}`;
      }

      const bodyPayload = isOllama
        ? modelRequest
        : {
            model: config.model,
            stream: false,
            response_format: { type: 'json_object' },
            messages: modelRequest.messages,
            temperature: 0.1,
            max_tokens: 1500,
          };

      let res: Response;
      const signal = AbortSignal.timeout(config.timeoutMs);
      const providerLabel = isOllama ? 'Ollama' : (config.provider || 'AI').toUpperCase();
      try {
        res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(bodyPayload),
          signal,
        });
      } catch (error) {
        if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)) {
          throw new AiFailure(
            'MODEL_TIMEOUT',
            stage,
            `Model vượt quá thời gian chờ ${config.timeoutMs / 1000} giây.`,
            504,
          );
        }
        throw new AiFailure(
          'MODEL_UNAVAILABLE',
          stage,
          `Không kết nối được ${providerLabel}. Kiểm tra dịch vụ model trên backend.`,
          503,
        );
      }
      const payload = await res.json().catch(() => {
        if (signal.aborted)
          throw new AiFailure(
            'MODEL_TIMEOUT',
            stage,
            `Model vượt quá thời gian chờ ${config.timeoutMs / 1000} giây.`,
            504,
          );
        return null;
      });
      if (!res.ok) {
        const errorDetail = payload?.error?.message || payload?.error || 'Không có chi tiết';
        throw new AiFailure(
          'MODEL_HTTP_ERROR',
          stage,
          `${providerLabel} trả HTTP ${res.status}: ${String(errorDetail).slice(0, 400)}`,
        );
      }
      rawOutput =
        typeof payload?.choices?.[0]?.message?.content === 'string'
          ? payload.choices[0].message.content
          : typeof payload?.message?.content === 'string'
            ? payload.message.content
            : '';
      trace?.({
        id: 'generation',
        title: 'Sinh câu trả lời',
        status: 'completed',
        durationMs: Date.now() - generationStarted,
        input: modelRequest,
        output: rawOutput,
        prompt: modelRequest.messages,
        values: { model: config.model, rawOutput },
      });
      stage = 'validation';
      trace?.({
        id: 'validation',
        title: 'Kiểm tra output và trích dẫn',
        status: 'running',
        input: rawOutput,
      });
      let json: unknown;
      try {
        // Accept a single markdown envelope, but never extract JSON from arbitrary prose.
        const jsonText = rawOutput.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1');
        json = JSON.parse(jsonText);
      } catch {
        throw new AiFailure('INVALID_JSON', stage, 'Model trả kết quả không phải JSON hợp lệ.');
      }
      const parsed = aiOutputSchema.safeParse(json);
      if (!parsed.success)
        throw new AiFailure(
          'INVALID_OUTPUT',
          stage,
          `Output không đúng cấu trúc: ${parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
        );
      const output = parsed.data;
      const sourceIds = [...new Set(output.sourceIds)];
      if (sourceIds.some((id) => !sources.some((source) => source.id === id)))
        throw new AiFailure(
          'INVALID_CITATION',
          stage,
          'Model trích dẫn tài liệu không có trong ngữ cảnh.',
        );
      const shouldAutoReply =
        output.shouldAutoReply && Boolean(output.answer) && sourceIds.length > 0;
      trace?.({
        id: 'validation',
        title: 'Kiểm tra output và trích dẫn',
        status: 'completed',
        detail:
          'JSON đúng schema; ID trích dẫn nằm trong nguồn đã cấp. Chưa kiểm chứng tự động tính đúng đắn của từng phát biểu.',
        input: rawOutput,
        output: { ...output, sourceIds, shouldAutoReply },
        values: { sourceIds, shouldAutoReply, reason: output.reason },
      });
      const result: NativeAiResult = {
        success: true,
        source: 'ai',
        provider: 'ollama',
        runId,
        requestId,
        model: config.model,
        durationMs: Date.now() - started,
        ...output,
        sourceIds,
        shouldAutoReply,
        reason:
          !shouldAutoReply && output.shouldAutoReply
            ? 'Chưa có nguồn kiến thức để tự động gửi.'
            : output.reason,
        sources,
        promptVersion: PROMPT_VERSION,
        ...(replyLanguage ? { replyLanguage } : {}),
      };
      stage = 'audit';
      trace?.({
        id: 'audit',
        title: 'Lưu kết quả lần chạy',
        status: 'running',
        input: { runId, operation },
      });
      await prisma.aiRun.create({
        data: {
          id: runId,
          requestId,
          operation,
          status: shouldAutoReply || operation !== 'reply' ? 'success' : 'blocked',
          stage: 'completed',
          model: config.model,
          brand,
          durationMs: result.durationMs,
          rawOutput: rawOutput.slice(0, 16000),
          output: { ...output, shouldAutoReply },
          sources: sources.map(
            ({
              id,
              documentId,
              title,
              brand: sourceBrand,
              score,
              semanticScore,
              keywordScore,
              ranking,
              rerankScore,
              rerankModel,
              retrieval,
            }) => ({
              id,
              documentId,
              title,
              brand: sourceBrand,
              score,
              semanticScore: semanticScore ?? null,
              keywordScore: keywordScore ?? null,
              ranking: ranking ?? null,
              rerankScore: rerankScore ?? null,
              rerankModel: rerankModel ?? null,
              retrieval: retrieval || 'keyword',
            }),
          ),
        },
      });
      trace?.({
        id: 'audit',
        title: 'Lưu kết quả lần chạy',
        status: 'completed',
        input: { runId, operation },
        output: { runId, status: shouldAutoReply || operation !== 'reply' ? 'success' : 'blocked' },
        values: { runId, durationMs: result.durationMs },
      });
      log.info(
        {
          runId,
          operation,
          model: config.model,
          durationMs: result.durationMs,
          sourceCount: sources.length,
          promptVersion: PROMPT_VERSION,
        },
        'AI request completed',
      );
      if (operation !== 'test' && latestGeneration.get(key) === generation) {
        if (cache.size >= 100) cache.delete(cache.keys().next().value!);
        cache.set(key, { expires: Date.now() + 120000, result });
      }
      return result;
    } catch (error) {
      const failure =
        error instanceof AiFailure
          ? error
          : new AiFailure(
              'AI_INTERNAL_ERROR',
              stage,
              'Không xử lý được yêu cầu AI. Xem mã lần chạy để kiểm tra.',
              500,
            );
      failure.runId = runId;
      stage = failure.stage;
      log.error({ err: error, runId, stage, code: failure.code, operation }, 'AI request failed');
      await prisma.aiRun
        .create({
          data: {
            id: runId,
            requestId,
            operation,
            status: 'error',
            stage,
            model: config.model,
            brand,
            durationMs: Date.now() - started,
            errorCode: failure.code,
            errorMessage: failure.message,
            rawOutput: rawOutput.slice(0, 16000) || null,
          },
        })
        .catch((auditError) =>
          log.error({ err: auditError, runId }, 'Cannot persist AI diagnostic'),
        );
      throw failure;
    } finally {
      activeGenerations--;
    }
  };
  const promise = run();
  if (operation !== 'test') inFlight.set(key, promise);
  try {
    return await promise;
  } finally {
    if (inFlight.get(key) === promise) inFlight.delete(key);
    if (latestGeneration.get(key) === generation) latestGeneration.delete(key);
  }
}
