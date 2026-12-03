import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { createLogger } from '../../lib/logger';
import {
  type AutoLearningSettings,
} from '../../../shared/aiOrchestraSettings';
import { defaultChunkSettings, splitKnowledge } from '../../../shared/knowledgeChunking';
import { scheduleKnowledgeIndex } from './knowledgeIndexer';
import { getAiConfig, getEmbeddingSettings, type EmbeddingSettings } from './aiSettings';
import { embedQuery, getEmbeddingVersion } from './embeddingService';

const log = createLogger('auto-learning');
const WORKER_CHECK_INTERVAL_MS = 60_000;
const DEFAULT_BATCH_SIZE = 100;
const DEFAULT_INCREMENTAL_MAX_MESSAGES = 200;
const MAX_BACKFILL_MESSAGES = 5000;
const TURN_GAP_MS = 5 * 60_000;
const SEMANTIC_DEDUP_THRESHOLD = 0.86;

export interface ScanAutoLearnOptions {
  since?: Date;
  until?: Date;
  batchSize?: number;
  maxMessages?: number;
}

export interface AutoLearningRunResult {
  added: number;
  skipped: number;
  totalProcessed: number;
}

export interface AutoLearningStatus {
  workerRunning: boolean;
  isScanning: boolean;
  enabled: boolean;
  schedule: AutoLearningSettings['schedule'];
  cooldownMinutes: number;
  lastRunAt: string | null;
  lastRunTrigger: 'cron' | 'manual' | 'backfill' | null;
  lastResult: AutoLearningRunResult | null;
  lastError: string | null;
  nextRunAt: string | null;
}

let workerTimer: ReturnType<typeof setInterval> | null = null;
let isScanning = false;
let lastRunAtMs: number | null = null;
let lastCronRunAtMs: number | null = null;
let lastWatermarkMs: number | null = null;
let lastRunTrigger: 'cron' | 'manual' | 'backfill' | null = null;
let lastResult: AutoLearningRunResult | null = null;
let lastError: string | null = null;

/** Mask sensitive personal information (PII) like phone numbers, emails, and bank accounts */
export function maskPII(text: string): string {
  if (!text) return '';
  return text
    // Mask Vietnamese mobile phone numbers
    .replace(/(?:\+84|0)[35789]\d{8}\b/g, '[SĐT]')
    // Mask generic 10-11 digit numbers
    .replace(/\b0\d{9,10}\b/g, '[SĐT]')
    // Mask email addresses
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL]')
    // Mask bank account numbers (8-16 digits with space or standalone)
    .replace(/\b\d{4}\s\d{4}\s\d{4,8}\b/g, '[STK_NGÂN_HÀNG]')
    .replace(/\b\d{9,16}\b/g, (match) => {
      // Don't mask standard years (e.g. 2024, 2026) or short digits, only 9+ digits
      return match.length >= 9 ? '[STK_NGÂN_HÀNG]' : match;
    });
}

export { matchScenario } from '../../../shared/aiOrchestraSettings';

export interface AutoLearnedInsightItem {
  id: string;
  title: string;
  content: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  chunkCount: number;
}

/** List all documents learned automatically from chat */
export async function listAutoLearnedInsights(): Promise<AutoLearnedInsightItem[]> {
  const docs = await prisma.aiKnowledgeDocument.findMany({
    where: { brandKey: 'auto-learn' },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: {
      _count: {
        select: { chunks: true },
      },
    },
  });

  return docs.map((doc) => ({
    id: doc.id,
    title: doc.title,
    content: doc.content,
    enabled: doc.enabled,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    chunkCount: doc._count.chunks,
  }));
}

/** Toggle active status of an auto-learned document */
export async function toggleAutoLearnedInsight(id: string, enabled: boolean) {
  return prisma.aiKnowledgeDocument.update({
    where: { id },
    data: { enabled },
  });
}

/** Delete an auto-learned document and its chunks */
export async function deleteAutoLearnedInsight(id: string) {
  return prisma.aiKnowledgeDocument.delete({
    where: { id },
  });
}

export interface TurnMessage {
  id: string;
  sender: string;
  content: string;
  timestamp: Date;
}

const isAgentSender = (sender: string) => sender === 'agent' || sender === 'admin';

/** Group consecutive customer/agent messages around targetAgentId into one Q&A turn */
export function extractTurnPairFromHistory(
  chronologicalMessages: TurnMessage[],
  targetAgentId: string,
  maxGapMs = TURN_GAP_MS,
): { question: string; answer: string; originMessageIds: string[] } | null {
  const targetIndex = chronologicalMessages.findIndex((m) => m.id === targetAgentId);
  if (targetIndex < 0) return null;

  const target = chronologicalMessages[targetIndex];
  if (!isAgentSender(target.sender)) return null;

  // Defer to the last message in an agent reply burst to avoid duplicate entries per line
  const nextMsg = chronologicalMessages[targetIndex + 1];
  if (
    nextMsg &&
    isAgentSender(nextMsg.sender) &&
    nextMsg.timestamp.getTime() - target.timestamp.getTime() <= maxGapMs
  ) {
    return null;
  }

  const agentBurst: TurnMessage[] = [target];
  let cursor = targetIndex - 1;
  while (cursor >= 0) {
    const prev = chronologicalMessages[cursor];
    const head = agentBurst[0];
    if (!isAgentSender(prev.sender) || head.timestamp.getTime() - prev.timestamp.getTime() > maxGapMs) {
      break;
    }
    agentBurst.unshift(prev);
    cursor--;
  }

  const customerBurst: TurnMessage[] = [];
  while (cursor >= 0) {
    const prev = chronologicalMessages[cursor];
    if (prev.sender !== 'customer') break;
    if (
      customerBurst.length > 0 &&
      customerBurst[0].timestamp.getTime() - prev.timestamp.getTime() > maxGapMs
    ) {
      break;
    }
    customerBurst.unshift(prev);
    cursor--;
  }

  const question = customerBurst
    .map((m) => m.content.trim())
    .filter(Boolean)
    .join('\n');
  const answer = agentBurst
    .map((m) => m.content.trim())
    .filter(Boolean)
    .join('\n');

  if (!question || !answer) return null;
  return {
    question,
    answer,
    originMessageIds: agentBurst.map((m) => m.id),
  };
}

/** Cosine similarity between two numeric vectors */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export interface DistilledFaqResult {
  reusable: boolean;
  question: string;
  answer: string;
}

/** Parse JSON returned by LLM FAQ distillation */
export function parseDistilledFaqJson(rawText: string): DistilledFaqResult | null {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    const reusable = parsed.reusable === true;
    const question = typeof parsed.question === 'string' ? parsed.question.trim() : '';
    const answer = typeof parsed.answer === 'string' ? parsed.answer.trim() : '';
    if (reusable && (!question || !answer)) return null;
    return { reusable, question, answer };
  } catch {
    return null;
  }
}

async function distillTurnWithLlm(
  question: string,
  answer: string,
  config: Awaited<ReturnType<typeof getAiConfig>>,
): Promise<DistilledFaqResult | null> {
  try {
    const isOllama = !config.provider || config.provider === 'ollama';
    const endpoint = isOllama
      ? `${config.effectiveOllamaUrl}/api/chat`
      : `${config.effectiveBaseUrl}/chat/completions`;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (!isOllama && config.apiKey) {
      headers['Authorization'] = `Bearer ${config.apiKey}`;
    }

    const messages = [
      {
        role: 'system',
        content:
          'Bạn là chuyên gia biên tập kho kiến thức CSKH. Hãy đánh giá cặp hội thoại sau và trả về DUY NHẤT JSON hợp lệ dạng {"reusable": boolean, "question": string, "answer": string}. ' +
          'Chỉ đặt reusable=true nếu đoạn chat chứa kiến thức dùng chung cho nhiều khách (chính sách, giá, sản phẩm, bảo hành, giao hàng, hướng dẫn). ' +
          'Đặt reusable=false nếu chỉ là chào hỏi, xác nhận ngắn, tra cứu mã đơn riêng, hoặc xử lý tình huống cá biệt. ' +
          'Khi reusable=true, viết lại question và answer thành cặp FAQ tiếng Việt tổng quát, lịch sự, loại bỏ tên riêng/ngữ cảnh cá nhân.',
      },
      {
        role: 'user',
        content: `Khách hỏi:\n${question}\n\nNhân viên trả lời:\n${answer}`,
      },
    ];

    const body = isOllama
      ? {
          model: config.model,
          stream: false,
          format: 'json',
          messages,
          options: { temperature: 0.1, num_predict: 450 },
        }
      : {
          model: config.model,
          stream: false,
          response_format: { type: 'json_object' },
          messages,
          temperature: 0.1,
          max_tokens: 450,
        };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(Math.min(config.timeoutMs || 20_000, 20_000)),
    });
    if (!res.ok) return null;

    const payload = (await res.json()) as Record<string, any>;
    const text = isOllama
      ? String(payload?.message?.content ?? '')
      : String(payload?.choices?.[0]?.message?.content ?? '');
    return parseDistilledFaqJson(text);
  } catch {
    return null;
  }
}

async function checkDuplicateInsight(
  cleanQuestion: string,
  title: string,
  seenTitles: string[],
  seenEmbeddings: number[][],
  embeddingSettings: EmbeddingSettings | null,
  semanticThreshold: number,
): Promise<{ duplicate: boolean; matchedDocumentId?: string; vector: number[] | null }> {
  const normalizedTitle = title.trim().toLowerCase();
  if (seenTitles.some((existing) => existing.trim().toLowerCase() === normalizedTitle)) {
    return { duplicate: true, vector: null };
  }

  if (embeddingSettings) {
    try {
      const vector = await embedQuery(cleanQuestion, embeddingSettings);
      if (seenEmbeddings.some((existing) => cosineSimilarity(vector, existing) >= semanticThreshold)) {
        return { duplicate: true, vector };
      }

      const version = getEmbeddingVersion(embeddingSettings);
      const matches = await prisma.$queryRaw<Array<{ id: string; documentId: string }>>(Prisma.sql`
        SELECT c.id, c."documentId"
        FROM "AiKnowledgeChunk" c
        JOIN "AiKnowledgeDocument" d ON d.id = c."documentId"
        WHERE d."brandKey" = 'auto-learn'
          AND c."embeddingModel" = ${version}
          AND crm_ai_cosine(c.embedding, ${vector}::real[]) >= ${semanticThreshold}
        ORDER BY crm_ai_cosine(c.embedding, ${vector}::real[]) DESC
        LIMIT 1
      `);
      if (matches.length > 0) {
        return { duplicate: true, matchedDocumentId: matches[0].documentId, vector };
      }
      return { duplicate: false, vector };
    } catch {
      // Embedding service unavailable: fall back to prefix title check
    }
  }

  const snippet = cleanQuestion.slice(0, 40);
  return {
    duplicate: seenTitles.some((existingTitle) => existingTitle.includes(snippet)),
    vector: null,
  };
}

/**
 * Scan conversations between human agents and customers to extract Q&A knowledge.
 * Supports turn grouping, incremental watermark scans, semantic deduplication, and date-range backfill.
 */
export async function scanAndLearnFromRecentChats(
  settings: AutoLearningSettings,
  options: ScanAutoLearnOptions = {},
): Promise<AutoLearningRunResult> {
  if (!settings.enabled) {
    return { added: 0, skipped: 0, totalProcessed: 0 };
  }

  const isBackfill = Boolean(options.since || options.until);
  const batchSize = Math.min(200, Math.max(1, options.batchSize ?? DEFAULT_BATCH_SIZE));
  const configuredMax = Math.min(1000, Math.max(20, settings.scanMaxMessages || DEFAULT_INCREMENTAL_MAX_MESSAGES));
  const maxMessages = Math.max(
    batchSize,
    options.maxMessages ?? (isBackfill ? MAX_BACKFILL_MESSAGES : configuredMax),
  );
  const turnGapMs = settings.turnGroupingEnabled
    ? Math.max(1, settings.turnGapMinutes) * 60_000
    : -1;
  const semanticThreshold = Math.min(0.99, Math.max(0.5, settings.semanticDedupThreshold || SEMANTIC_DEDUP_THRESHOLD));

  // Preload existing auto-learned docs once to avoid N+1 lookups
  const existingDocs = await prisma.aiKnowledgeDocument.findMany({
    where: { brandKey: 'auto-learn' },
    select: { title: true, chunkSettings: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  const seenOriginIds = new Set<string>();
  const seenTitles: string[] = [];
  for (const doc of existingDocs) {
    seenTitles.push(doc.title);
    if (typeof doc.chunkSettings === 'object' && doc.chunkSettings !== null) {
      const originId = (doc.chunkSettings as Record<string, unknown>).originMessageId;
      if (typeof originId === 'string' && originId) {
        seenOriginIds.add(originId);
      }
      const originIds = (doc.chunkSettings as Record<string, unknown>).originMessageIds;
      if (Array.isArray(originIds)) {
        for (const id of originIds) {
          if (typeof id === 'string' && id) seenOriginIds.add(id);
        }
      }
    }
  }

  if (!isBackfill && lastWatermarkMs === null && existingDocs[0]?.createdAt) {
    lastWatermarkMs = existingDocs[0].createdAt.getTime();
  }

  const timestampFilter: { gte?: Date; lte?: Date; gt?: Date } = {};
  if (isBackfill) {
    if (options.since) timestampFilter.gte = options.since;
    if (options.until) timestampFilter.lte = options.until;
  } else if (lastWatermarkMs !== null) {
    timestampFilter.gt = new Date(lastWatermarkMs);
  }

  const incrementalAsc = !isBackfill && lastWatermarkMs !== null;
  const aiConfig = settings.llmDistillEnabled ? await getAiConfig().catch(() => null) : null;
  const embeddingSettings = settings.semanticDedupEnabled
    ? await getEmbeddingSettings().catch(() => null)
    : null;
  const seenEmbeddings: number[][] = [];

  let added = 0;
  let skipped = 0;
  let totalProcessed = 0;
  let cursorId: string | undefined;
  let newestSeenMs = lastWatermarkMs;

  while (totalProcessed < maxMessages) {
    const take = Math.min(batchSize, maxMessages - totalProcessed);
    const agentMessages = await prisma.whatsAppMessage.findMany({
      where: {
        sender: { in: ['agent', 'admin'] },
        content: { not: '' },
        ...(Object.keys(timestampFilter).length ? { timestamp: timestampFilter } : {}),
      },
      orderBy: incrementalAsc
        ? [{ timestamp: 'asc' }, { id: 'asc' }]
        : [{ timestamp: 'desc' }, { id: 'desc' }],
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      take,
      select: {
        id: true,
        content: true,
        timestamp: true,
        customerPhone: true,
        businessPhoneNumberId: true,
      },
    });

    if (!agentMessages.length) break;
    totalProcessed += agentMessages.length;
    cursorId = agentMessages[agentMessages.length - 1]?.id;

    for (const agentMsg of agentMessages) {
      const msgTime = agentMsg.timestamp.getTime();
      if (newestSeenMs === null || msgTime > newestSeenMs) {
        newestSeenMs = msgTime;
      }

      if (seenOriginIds.has(agentMsg.id)) {
        skipped++;
        continue;
      }

      // Fetch surrounding conversation window to group consecutive customer/agent turns
      const windowEnd = new Date(msgTime + Math.max(0, turnGapMs));
      const recentWindow = await prisma.whatsAppMessage.findMany({
        where: {
          customerPhone: agentMsg.customerPhone,
          businessPhoneNumberId: agentMsg.businessPhoneNumberId,
          timestamp: { lte: windowEnd },
          content: { not: '' },
        },
        orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
        take: settings.turnGroupingEnabled ? 15 : 8,
        select: {
          id: true,
          sender: true,
          content: true,
          timestamp: true,
        },
      });
      recentWindow.reverse();

      const turn = extractTurnPairFromHistory(recentWindow, agentMsg.id, turnGapMs);
      if (!turn || turn.answer.length < 25 || turn.question.length < 8) {
        skipped++;
        continue;
      }

      if (turn.originMessageIds.some((id) => seenOriginIds.has(id))) {
        skipped++;
        continue;
      }

      // Apply PII Masking if enabled
      const maskedQuestion = settings.piiMaskingEnabled ? maskPII(turn.question) : turn.question;
      const maskedAnswer = settings.piiMaskingEnabled ? maskPII(turn.answer) : turn.answer;

      // Distill into clean reusable FAQ with LLM when enabled (no heuristic fallback)
      let cleanQuestion = maskedQuestion;
      let cleanAnswer = maskedAnswer;
      if (settings.llmDistillEnabled) {
        if (!aiConfig) {
          skipped++;
          continue;
        }
        const distilled = await distillTurnWithLlm(maskedQuestion, maskedAnswer, aiConfig);
        if (!distilled || !distilled.reusable) {
          skipped++;
          continue;
        }
        cleanQuestion = distilled.question;
        cleanAnswer = distilled.answer;
      }

      const title = `[Tự học] ${cleanQuestion.slice(0, 60).replace(/\n/g, ' ')}`;
      const dedup = await checkDuplicateInsight(
        cleanQuestion,
        title,
        seenTitles,
        seenEmbeddings,
        embeddingSettings,
        semanticThreshold,
      );
      if (dedup.duplicate) {
        if (settings.semanticDedupAction === 'merge' && dedup.matchedDocumentId) {
          const existingDoc = await prisma.aiKnowledgeDocument.findUnique({
            where: { id: dedup.matchedDocumentId },
            select: { id: true, title: true, content: true, chunkSettings: true },
          });
          if (existingDoc && cleanAnswer.length > existingDoc.content.length * 0.65) {
            const mergedContent = `Câu hỏi của khách: ${cleanQuestion}\n\nCách nhân viên trả lời: ${cleanAnswer}`;
            if (mergedContent.length > existingDoc.content.length) {
              const mergedChunks = splitKnowledge(mergedContent, existingDoc.title, defaultChunkSettings);
              const prevSettings =
                typeof existingDoc.chunkSettings === 'object' && existingDoc.chunkSettings !== null
                  ? (existingDoc.chunkSettings as Record<string, unknown>)
                  : {};
              await prisma.aiKnowledgeDocument.update({
                where: { id: existingDoc.id },
                data: {
                  content: mergedContent,
                  chunkSettings: {
                    ...prevSettings,
                    mergedAt: new Date().toISOString(),
                    originMessageId: agentMsg.id,
                  },
                  chunks: {
                    deleteMany: {},
                    ...(mergedChunks.length ? { create: mergedChunks } : {}),
                  },
                },
              });
              for (const id of turn.originMessageIds) seenOriginIds.add(id);
              scheduleKnowledgeIndex();
              added++;
              continue;
            }
          }
        }
        skipped++;
        continue;
      }

      const content = `Câu hỏi của khách: ${cleanQuestion}\n\nCách nhân viên trả lời: ${cleanAnswer}`;
      const chunks = splitKnowledge(content, title, defaultChunkSettings);

      const newDoc = await prisma.aiKnowledgeDocument.create({
        data: {
          title,
          brand: '*',
          brandKey: 'auto-learn',
          content,
          enabled: settings.autoApprove,
          chunkSettings: {
            ...defaultChunkSettings,
            source: 'auto_learned',
            originMessageId: agentMsg.id,
            originMessageIds: turn.originMessageIds,
            learnedAt: new Date().toISOString(),
          },
          chunks: chunks.length ? { create: chunks } : undefined,
        },
      });

      for (const id of turn.originMessageIds) seenOriginIds.add(id);
      seenTitles.push(title);
      if (dedup.vector) seenEmbeddings.push(dedup.vector);
      scheduleKnowledgeIndex();
      added++;
      log.info({ docId: newDoc.id, title }, 'Auto-learned new insight from chat');
    }

    if (agentMessages.length < take) break;
  }

  if (!isBackfill && newestSeenMs !== null) {
    lastWatermarkMs = newestSeenMs;
  }

  return { added, skipped, totalProcessed };
}

/** Compute next scheduled cron run timestamp (ms) or null when disabled */
export function computeNextAutoLearnRun(
  settings: AutoLearningSettings,
  lastCronMs: number | null,
  nowMs = Date.now(),
): number | null {
  if (!settings.enabled) return null;
  if (settings.schedule === 'nightly') {
    const now = new Date(nowMs);
    const target = new Date(now);
    target.setHours(2, 0, 0, 0);
    const ranToday =
      lastCronMs !== null &&
      new Date(lastCronMs).toDateString() === now.toDateString();
    if (ranToday || now.getHours() >= 2 && lastCronMs !== null && lastCronMs >= target.getTime()) {
      target.setDate(target.getDate() + 1);
    } else if (now.getHours() >= 2 && lastCronMs === null) {
      // Eligible immediately on first check after 02:00
      return nowMs;
    }
    return target.getTime();
  }
  const intervalMs = Math.max(1, settings.cooldownMinutes) * 60_000;
  return lastCronMs === null ? nowMs : lastCronMs + intervalMs;
}

export async function runAutoLearningJob(
  trigger: 'cron' | 'manual' | 'backfill',
  settings: AutoLearningSettings,
  options: ScanAutoLearnOptions = {},
): Promise<AutoLearningRunResult> {
  if (isScanning) {
    throw new Error('Tiến trình tự học đang chạy, vui lòng đợi hoàn tất.');
  }
  isScanning = true;
  try {
    const result = await scanAndLearnFromRecentChats(settings, options);
    const now = Date.now();
    lastRunAtMs = now;
    if (trigger === 'cron') lastCronRunAtMs = now;
    lastRunTrigger = trigger;
    lastResult = result;
    lastError = null;
    return result;
  } catch (error) {
    lastRunAtMs = Date.now();
    lastRunTrigger = trigger;
    lastError = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    isScanning = false;
  }
}

export async function getAutoLearningStatus(): Promise<AutoLearningStatus> {
  const config = await getAiConfig();
  const settings = config.orchestraSettings.autoLearning;
  const nextMs = computeNextAutoLearnRun(settings, lastCronRunAtMs);
  return {
    workerRunning: Boolean(workerTimer),
    isScanning,
    enabled: settings.enabled,
    schedule: settings.schedule,
    cooldownMinutes: settings.cooldownMinutes,
    lastRunAt: lastRunAtMs ? new Date(lastRunAtMs).toISOString() : null,
    lastRunTrigger,
    lastResult,
    lastError,
    nextRunAt: nextMs ? new Date(nextMs).toISOString() : null,
  };
}

async function runCronCycle() {
  if (isScanning) return;
  try {
    const config = await getAiConfig();
    const settings = config.orchestraSettings.autoLearning;
    if (!settings.enabled) return;
    const nextMs = computeNextAutoLearnRun(settings, lastCronRunAtMs);
    if (nextMs === null || Date.now() < nextMs) return;
    const result = await runAutoLearningJob('cron', settings);
    if (result.added > 0) {
      log.info(result, 'Auto-learning cron cycle completed');
    }
  } catch (error) {
    log.error({ err: error }, 'Auto-learning cron cycle failed');
  }
}

export function startAutoLearningWorker() {
  if (workerTimer) return;
  workerTimer = setInterval(() => void runCronCycle(), WORKER_CHECK_INTERVAL_MS);
  log.info('Auto-learning cron worker started');
}

export function stopAutoLearningWorker() {
  if (!workerTimer) return;
  clearInterval(workerTimer);
  workerTimer = null;
}
