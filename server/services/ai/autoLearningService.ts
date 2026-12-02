import { prisma } from '../../lib/prisma';
import { createLogger } from '../../lib/logger';
import {
  type AutoLearningSettings,
} from '../../../shared/aiOrchestraSettings';
import { defaultChunkSettings, splitKnowledge } from '../../../shared/knowledgeChunking';
import { scheduleKnowledgeIndex } from './knowledgeIndexer';
import { getAiConfig } from './aiSettings';

const log = createLogger('auto-learning');
const WORKER_CHECK_INTERVAL_MS = 60_000;
const DEFAULT_BATCH_SIZE = 100;
const MAX_BACKFILL_MESSAGES = 5000;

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
  qualityScore: number;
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

  return docs.map((doc) => {
    let qualityScore = 8;
    if (typeof doc.chunkSettings === 'object' && doc.chunkSettings !== null) {
      const raw = doc.chunkSettings as Record<string, any>;
      if (typeof raw.qualityScore === 'number') {
        qualityScore = raw.qualityScore;
      }
    }

    return {
      id: doc.id,
      title: doc.title,
      content: doc.content,
      qualityScore,
      enabled: doc.enabled,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      chunkCount: doc._count.chunks,
    };
  });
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

/**
 * Scan conversations between human agents and customers to extract Q&A knowledge.
 * Supports incremental recent scans (default 40 messages) and date-range backfill.
 */
export async function scanAndLearnFromRecentChats(
  settings: AutoLearningSettings,
  options: ScanAutoLearnOptions = {},
): Promise<AutoLearningRunResult> {
  if (!settings.enabled) {
    return { added: 0, skipped: 0, totalProcessed: 0 };
  }

  const isBackfill = Boolean(options.since || options.until);
  const batchSize = Math.min(200, Math.max(1, options.batchSize ?? (isBackfill ? DEFAULT_BATCH_SIZE : 40)));
  const maxMessages = Math.max(batchSize, options.maxMessages ?? (isBackfill ? MAX_BACKFILL_MESSAGES : 40));

  const timestampFilter: { gte?: Date; lte?: Date } = {};
  if (options.since) timestampFilter.gte = options.since;
  if (options.until) timestampFilter.lte = options.until;

  // Preload existing auto-learned docs once to avoid N+1 lookups during backfill
  const existingDocs = await prisma.aiKnowledgeDocument.findMany({
    where: { brandKey: 'auto-learn' },
    select: { title: true, chunkSettings: true },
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
    }
  }

  let added = 0;
  let skipped = 0;
  let totalProcessed = 0;
  let cursorId: string | undefined;

  while (totalProcessed < maxMessages) {
    const take = Math.min(batchSize, maxMessages - totalProcessed);
    const agentMessages = await prisma.whatsAppMessage.findMany({
      where: {
        sender: { in: ['agent', 'admin'] },
        content: { not: '' },
        ...(Object.keys(timestampFilter).length ? { timestamp: timestampFilter } : {}),
      },
      orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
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
      const rawAnswer = agentMsg.content.trim();
      // Skip very short answers (e.g. "ok", "dạ vâng", "chờ xíu")
      if (rawAnswer.length < 25) {
        skipped++;
        continue;
      }

      if (seenOriginIds.has(agentMsg.id)) {
        skipped++;
        continue;
      }

      // Find previous customer question in the same conversation
      const customerMsg = await prisma.whatsAppMessage.findFirst({
        where: {
          customerPhone: agentMsg.customerPhone,
          businessPhoneNumberId: agentMsg.businessPhoneNumberId,
          sender: 'customer',
          timestamp: { lte: agentMsg.timestamp },
        },
        orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          content: true,
        },
      });

      if (!customerMsg || customerMsg.content.trim().length < 8) {
        skipped++;
        continue;
      }

      const rawQuestion = customerMsg.content.trim();
      const snippet = rawQuestion.slice(0, 40);
      if (seenTitles.some((existingTitle) => existingTitle.includes(snippet))) {
        skipped++;
        continue;
      }

      // Apply PII Masking if enabled
      const cleanQuestion = settings.piiMaskingEnabled ? maskPII(rawQuestion) : rawQuestion;
      const cleanAnswer = settings.piiMaskingEnabled ? maskPII(rawAnswer) : rawAnswer;

      // Quality heuristics: reasonable length, clear sentence
      const qualityScore = Math.min(
        10,
        Math.max(
          6,
          Math.floor(
            7 +
              (cleanAnswer.length > 50 ? 1 : 0) +
              (cleanAnswer.length > 120 ? 1 : 0) +
              (cleanQuestion.includes('?') || cleanQuestion.includes('sao') || cleanQuestion.includes('thế nào') || cleanQuestion.includes('giá') ? 1 : 0),
          ),
        ),
      );

      if (qualityScore < settings.minQualityScore) {
        skipped++;
        continue;
      }

      const title = `[Tự học] ${cleanQuestion.slice(0, 60).replace(/\n/g, ' ')}`;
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
            qualityScore,
            originMessageId: agentMsg.id,
            learnedAt: new Date().toISOString(),
          },
          chunks: chunks.length ? { create: chunks } : undefined,
        },
      });

      seenOriginIds.add(agentMsg.id);
      seenTitles.push(title);
      scheduleKnowledgeIndex();
      added++;
      log.info({ docId: newDoc.id, title }, 'Auto-learned new insight from chat');
    }

    if (!isBackfill || agentMessages.length < take) break;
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
