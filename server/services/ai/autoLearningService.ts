import { prisma } from '../../lib/prisma';
import { createLogger } from '../../lib/logger';
import {
  type AutoLearningSettings,
  type ScenarioFlow,
} from '../../../shared/aiOrchestraSettings';
import { defaultChunkSettings, splitKnowledge } from '../../../shared/knowledgeChunking';
import { scheduleKnowledgeIndex } from './knowledgeIndexer';

const log = createLogger('auto-learning');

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

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasKeywordMatch(text: string, trigger: string): boolean {
  const t = trigger.trim().toLowerCase();
  if (!t) return false;
  if (t.length <= 3) {
    const regex = new RegExp(`(?:^|[\\s.,!?;/\\-])${escapeRegExp(t)}(?:$|[\\s.,!?;/\\-])`, 'i');
    return regex.test(text);
  }
  return text.includes(t);
}

/** Matches incoming message against prioritized scenarios */
export function matchScenario(
  input: {
    incomingText: string;
    isFirstMessage?: boolean;
    brandName?: string;
  },
  scenarios: ScenarioFlow[],
): ScenarioFlow | null {
  const activeScenarios = scenarios
    .filter((s) => s.enabled)
    .sort((a, b) => a.priority - b.priority);

  const textLower = input.incomingText.trim().toLowerCase();

  for (const scenario of activeScenarios) {
    if (scenario.triggerType === 'complaint') {
      const isComplaint = scenario.triggers.some((trigger) =>
        hasKeywordMatch(textLower, trigger),
      );
      if (isComplaint) return scenario;
    } else if (scenario.triggerType === 'first_message') {
      if (input.isFirstMessage) return scenario;
      const isGreeting = scenario.triggers.some((trigger) =>
        hasKeywordMatch(textLower, trigger),
      );
      if (isGreeting) return scenario;
    } else if (scenario.triggerType === 'keyword') {
      const hasKeyword = scenario.triggers.some((trigger) =>
        hasKeywordMatch(textLower, trigger),
      );
      if (hasKeyword) return scenario;
    } else if (scenario.triggerType === 'fallback') {
      return scenario;
    }
  }

  return null;
}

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
 * Scan recent conversations between human agents and customers to extract Q&A knowledge.
 */
export async function scanAndLearnFromRecentChats(
  settings: AutoLearningSettings,
): Promise<{ added: number; skipped: number; totalProcessed: number }> {
  if (!settings.enabled) {
    return { added: 0, skipped: 0, totalProcessed: 0 };
  }

  // Find recent messages from staff that follow a customer question
  const agentMessages = await prisma.whatsAppMessage.findMany({
    where: {
      sender: { in: ['agent', 'admin'] },
      content: { not: '' },
    },
    orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
    take: 40,
    select: {
      id: true,
      content: true,
      timestamp: true,
      customerPhone: true,
      businessPhoneNumberId: true,
    },
  });

  let added = 0;
  let skipped = 0;

  for (const agentMsg of agentMessages) {
    const rawAnswer = agentMsg.content.trim();
    // Skip very short answers (e.g. "ok", "dạ vâng", "chờ xíu")
    if (rawAnswer.length < 25) {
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

    // Check if we already learned this exact Q&A
    const snippet = rawQuestion.slice(0, 40);
    const existing = await prisma.aiKnowledgeDocument.findFirst({
      where: {
        brandKey: 'auto-learn',
        title: { contains: snippet },
      },
    });

    if (existing) {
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

    // Schedule background embedding indexing
    scheduleKnowledgeIndex();
    added++;
    log.info({ docId: newDoc.id, title }, 'Auto-learned new insight from chat');
  }

  return { added, skipped, totalProcessed: agentMessages.length };
}
