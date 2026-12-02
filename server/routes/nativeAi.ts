import { Router, type Request, type Response } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/authMiddleware';
import { conversationRetrievalQuery } from '../services/ai/conversationRetrieval';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { authenticateToken, requirePermission } from '../middleware/authMiddleware';
import { Permission } from '../auth/permissions';
import {
  buildAiSystemPrompt,
  getAiConfig,
  generateNativeAi,
  retrieveKnowledge,
  listAiModels,
  clearAiCache,
} from '../services/ai/nativeAiService';
import { testAiConnection, testOllamaConnection } from '../services/ai/ollamaModels';
import {
  getEffectiveOllamaUrl,
  getEffectiveBaseUrl,
  maskApiKey,
} from '../services/ai/aiSettings';
import {
  AiFailure,
  aiConfigSchema,
  assistantConfigSchema,
  autoReplyPhonesConfigSchema,
  ragConfigSchema,
  generationInputSchema,
  aiTestInputSchema,
  knowledgeSchema,
  retrievalSettingsSchema,
  splitKnowledge,
} from '../services/ai/contracts';
import {
  defaultIconForWorkflowKind,
  defaultOrchestraWorkflowId,
  orchestraWorkflowIcons,
  orchestraWorkflowKinds,
  resolveOrchestraSettings,
} from '../../shared/aiOrchestraSettings';
import type { OrchestraSettings, OrchestraWorkflowSummary } from '../../shared/aiOrchestraSettings';
import {
  listAutoLearnedInsights,
  toggleAutoLearnedInsight,
  deleteAutoLearnedInsight,
  getAutoLearningStatus,
  runAutoLearningJob,
} from '../services/ai/autoLearningService';
import { saveAiConfiguration } from '../services/ai/aiConfigurationService';
import { scheduleKnowledgeIndex } from '../services/ai/knowledgeIndexer';
import { realtimeHub } from '../services/realtimeHub';
import { createLogger } from '../lib/logger';
import { resolveRetrievalSettings } from '../../shared/knowledgeRetrievalSettings';
import { validateRerankSettings } from '../services/ai/rerankService';
import { updateKnowledgeChunk } from '../services/ai/knowledgeChunkEditor';
import { knowledgeReindexSchema, reindexKnowledgeDocument } from '../services/ai/knowledgeReindex';
import type { AiTestEvent, AiTraceStep } from '../../shared/aiTrace';

const router = Router();
const log = createLogger('ai-management');
router.use(authenticateToken, requirePermission(Permission.AI_VIEW));
function failure(res: Response, error: unknown) {
  if (error instanceof AiFailure)
    return res.status(error.status).json({
      error: error.message,
      code: error.code,
      stage: error.stage,
      runId: error.runId,
      requestId: res.locals.requestId,
    });
  log.error({ err: error }, 'AI management request failed');
  return res.status(500).json({
    error: 'Không xử lý được yêu cầu quản lý AI.',
    code: 'AI_INTERNAL_ERROR',
    requestId: res.locals.requestId,
  });
}
router.get('/configuration', async (_req, res) => {
  try {
    const config = await getAiConfig();
    return res.json({
      ...config,
      apiKey: maskApiKey(config.apiKey),
      hasApiKey: Boolean(config.apiKey),
      effectiveOllamaUrl: getEffectiveOllamaUrl(config.ollamaUrl),
      effectiveBaseUrl: getEffectiveBaseUrl(config.provider, config.ollamaUrl),
      systemPrompt: buildAiSystemPrompt(config),
    });
  } catch (error) {
    return failure(res, error);
  }
});
router.get('/configuration/auto-reply-phones', async (_req, res) => {
  try {
    return res.json(
      await prisma.whatsAppConnection.findMany({
        where: { status: 'connected' },
        orderBy: [{ createdAt: 'asc' }, { phoneNumberId: 'asc' }],
        select: {
          phoneNumberId: true,
          displayPhoneNumber: true,
          verifiedName: true,
          autoReplyEnabled: true,
        },
      }),
    );
  } catch (error) {
    return failure(res, error);
  }
});
function updateConfiguration(
  schema:
    | typeof aiConfigSchema
    | typeof assistantConfigSchema
    | typeof ragConfigSchema
    | typeof autoReplyPhonesConfigSchema,
) {
  return async (req: Request, res: Response) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ error: 'Cấu hình AI không hợp lệ.', details: parsed.error.flatten() });
    try {
      const { config: result, reindexing, aiProfile } = await saveAiConfiguration(parsed.data);
      if (reindexing) scheduleKnowledgeIndex();
      clearAiCache();
      if (aiProfile) realtimeHub.broadcast('ai:profile', aiProfile);
      realtimeHub.broadcast('ai:status', {
        scope: 'global',
        ...('autoReplyEnabled' in parsed.data || 'ragEnabled' in parsed.data
          ? { isAiEnabled: result.autoReplyEnabled }
          : {}),
        ...('suggestionsEnabled' in parsed.data
          ? { suggestionsEnabled: result.suggestionsEnabled }
          : {}),
      });
      return res.json({
        ...result,
        systemPrompt: buildAiSystemPrompt(result),
        reindexing,
        ...(aiProfile ? { aiProfile } : {}),
      });
    } catch (error) {
      return failure(res, error);
    }
  };
}
router.put(
  '/configuration',
  requirePermission(Permission.AI_MANAGE),
  updateConfiguration(aiConfigSchema),
);
router.put(
  '/configuration/assistant',
  requirePermission(Permission.AI_MANAGE),
  updateConfiguration(assistantConfigSchema),
);
router.put(
  '/configuration/rag',
  requirePermission(Permission.AI_MANAGE),
  updateConfiguration(ragConfigSchema),
);
router.put(
  '/configuration/auto-reply-phones',
  requirePermission(Permission.AI_MANAGE),
  updateConfiguration(autoReplyPhonesConfigSchema),
);
router.put('/retrieval-settings', requirePermission(Permission.AI_MANAGE), async (req, res) => {
  const parsed = retrievalSettingsSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({
      error: 'Thiết lập truy xuất không hợp lệ. Top K từ 1 đến 20, ngưỡng điểm từ 0 đến 1.',
    });
  try {
    const current = await getAiConfig();
    const retrievalSettings = resolveRetrievalSettings(parsed.data, current.retrievalSettings);
    await validateRerankSettings(retrievalSettings);
    const config = await prisma.aiConfiguration.update({
      where: { id: 'default' },
      data: { retrievalSettings: { ...retrievalSettings } },
    });
    clearAiCache();
    realtimeHub.broadcast('ai:status', { scope: 'global' });
    return res.json({ retrievalSettings: resolveRetrievalSettings(config.retrievalSettings) });
  } catch (error) {
    return failure(res, error);
  }
});
const workflowSummarySelect = {
  id: true,
  name: true,
  description: true,
  kind: true,
  icon: true,
  tags: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AiOrchestraWorkflowSelect;

const workflowMetadataSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(280).default(''),
  tags: z
    .array(z.string().trim().min(1).max(24))
    .max(8)
    .transform((tags) => [...new Set(tags)])
    .optional(),
  icon: z.enum(orchestraWorkflowIcons).optional(),
});
const workflowCreateSchema = workflowMetadataSchema.extend({
  kind: z.enum(orchestraWorkflowKinds).default('workflow'),
});

const defaultWorkflowMetadataSelect = {
  name: true,
  description: true,
  icon: true,
  tags: true,
  updatedAt: true,
} satisfies Prisma.AiOrchestraWorkflowSelect;

type DefaultWorkflowMetadata = Prisma.AiOrchestraWorkflowGetPayload<{
  select: typeof defaultWorkflowMetadataSelect;
}>;

function loadDefaultWorkflowMetadata() {
  return prisma.aiOrchestraWorkflow.findUnique({
    where: { id: defaultOrchestraWorkflowId },
    select: defaultWorkflowMetadataSelect,
  });
}

function defaultWorkflowSummary(
  updatedAt: Date,
  metadata: DefaultWorkflowMetadata | null,
): OrchestraWorkflowSummary {
  return {
    id: defaultOrchestraWorkflowId,
    kind: 'chatflow',
    icon: z
      .enum(orchestraWorkflowIcons)
      .catch(defaultIconForWorkflowKind('chatflow'))
      .parse(metadata?.icon),
    name: metadata?.name ?? 'Workflow mặc định',
    description: metadata?.description ?? 'Quy trình điều phối AI dùng chung của CRM.',
    tags: metadata?.tags ?? [],
    createdBy: null,
    createdAt: null,
    updatedAt: (metadata && metadata.updatedAt > updatedAt
      ? metadata.updatedAt
      : updatedAt
    ).toISOString(),
  };
}

async function loadWorkflow(id: string) {
  if (id === defaultOrchestraWorkflowId) {
    const [config, metadata] = await Promise.all([getAiConfig(), loadDefaultWorkflowMetadata()]);
    return {
      workflow: defaultWorkflowSummary(config.updatedAt, metadata),
      orchestraSettings: config.orchestraSettings,
    };
  }
  const row = await prisma.aiOrchestraWorkflow.findUnique({
    where: { id },
    select: { ...workflowSummarySelect, settings: true },
  });
  if (!row) return null;
  const { settings, ...workflow } = row;
  return { workflow, orchestraSettings: resolveOrchestraSettings(settings) };
}

async function saveDefaultOrchestra(settings: OrchestraSettings) {
  const config = await prisma.aiConfiguration.update({
    where: { id: 'default' },
    data: { orchestraSettings: settings as unknown as Prisma.InputJsonValue },
  });
  clearAiCache();
  realtimeHub.broadcast('ai:status', { scope: 'global' });
  return {
    updatedAt: config.updatedAt,
    orchestraSettings: resolveOrchestraSettings(config.orchestraSettings),
  };
}

router.get('/orchestra/workflows', async (_req, res) => {
  try {
    const [config, workflows] = await Promise.all([
      getAiConfig(),
      prisma.aiOrchestraWorkflow.findMany({
        select: workflowSummarySelect,
        orderBy: { updatedAt: 'desc' },
      }),
    ]);
    const metadata = workflows.find(({ id }) => id === defaultOrchestraWorkflowId) ?? null;
    return res.json({
      items: [
        defaultWorkflowSummary(config.updatedAt, metadata),
        ...workflows.filter(({ id }) => id !== defaultOrchestraWorkflowId),
      ],
    });
  } catch (error) {
    return failure(res, error);
  }
});

router.post(
  '/orchestra/workflows',
  requirePermission(Permission.AI_MANAGE),
  async (req: AuthenticatedRequest, res) => {
    const parsed = workflowCreateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Thông tin workflow không hợp lệ.' });
    if (!req.user) return res.sendStatus(401);
    try {
      const workflow = await prisma.aiOrchestraWorkflow.create({
        data: {
          ...parsed.data,
          icon: parsed.data.icon ?? defaultIconForWorkflowKind(parsed.data.kind),
          createdBy: req.user.name,
        },
        select: workflowSummarySelect,
      });
      return res.status(201).json({ workflow });
    } catch (error) {
      return failure(res, error);
    }
  },
);

router.get('/orchestra/workflows/:id', async (req, res) => {
  try {
    const details = await loadWorkflow(String(req.params.id));
    if (!details) return res.status(404).json({ error: 'Không tìm thấy workflow.' });
    return res.json(details);
  } catch (error) {
    return failure(res, error);
  }
});

router.put(
  '/orchestra/workflows/:id',
  requirePermission(Permission.AI_MANAGE),
  async (req, res) => {
    try {
      const id = String(req.params.id);
      const settings = resolveOrchestraSettings(req.body);
      if (id === defaultOrchestraWorkflowId) {
        const metadata = await loadDefaultWorkflowMetadata();
        const saved = await saveDefaultOrchestra(settings);
        return res.json({
          workflow: defaultWorkflowSummary(saved.updatedAt, metadata),
          orchestraSettings: saved.orchestraSettings,
        });
      }
      const [workflow] = await prisma.aiOrchestraWorkflow.updateManyAndReturn({
        where: { id },
        data: { settings: settings as unknown as Prisma.InputJsonValue },
        select: workflowSummarySelect,
      });
      if (!workflow) return res.status(404).json({ error: 'Không tìm thấy workflow.' });
      return res.json({ workflow, orchestraSettings: settings });
    } catch (error) {
      return failure(res, error);
    }
  },
);

router.patch(
  '/orchestra/workflows/:id',
  requirePermission(Permission.AI_MANAGE),
  async (req: AuthenticatedRequest, res) => {
    const parsed = workflowMetadataSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Thông tin workflow không hợp lệ.' });
    if (!req.user) return res.sendStatus(401);
    const id = String(req.params.id);
    const data = parsed.data;
    try {
      if (id === defaultOrchestraWorkflowId) {
        const config = await getAiConfig();
        const metadata = await prisma.aiOrchestraWorkflow.upsert({
          where: { id },
          update: data,
          create: {
            ...data,
            id,
            kind: 'chatflow',
            icon: data.icon ?? defaultIconForWorkflowKind('chatflow'),
            createdBy: req.user.name,
          },
          select: defaultWorkflowMetadataSelect,
        });
        return res.json({ workflow: defaultWorkflowSummary(config.updatedAt, metadata) });
      }

      const [workflow] = await prisma.aiOrchestraWorkflow.updateManyAndReturn({
        where: { id },
        data,
        select: workflowSummarySelect,
      });
      if (!workflow) return res.status(404).json({ error: 'Không tìm thấy workflow.' });
      return res.json({ workflow });
    } catch (error) {
      return failure(res, error);
    }
  },
);

router.post(
  '/orchestra/workflows/:id/learn-now',
  requirePermission(Permission.AI_MANAGE),
  async (req, res) => {
    try {
      const details = await loadWorkflow(String(req.params.id));
      if (!details) return res.status(404).json({ error: 'Không tìm thấy workflow.' });
      const result = await runAutoLearningJob('manual', details.orchestraSettings.autoLearning);
      return res.json({ success: true, ...result });
    } catch (error) {
      return failure(res, error);
    }
  },
);

router.delete('/orchestra/workflows/:id', requirePermission(Permission.AI_MANAGE), async (req, res) => {
  const id = String(req.params.id);
  if (id === defaultOrchestraWorkflowId) {
    return res.status(409).json({ error: 'Workflow mặc định dùng chung của CRM và được bảo vệ.' });
  }

  try {
    await prisma.aiOrchestraWorkflow.deleteMany({ where: { id } });
    return res.status(204).end();
  } catch (error) {
    return failure(res, error);
  }
});

router.get('/orchestra', async (_req, res) => {
  try {
    const config = await getAiConfig();
    return res.json({ orchestraSettings: config.orchestraSettings });
  } catch (error) {
    return failure(res, error);
  }
});
router.put('/orchestra', requirePermission(Permission.AI_MANAGE), async (req, res) => {
  try {
    const { orchestraSettings } = await saveDefaultOrchestra(resolveOrchestraSettings(req.body));
    return res.json({ orchestraSettings });
  } catch (error) {
    return failure(res, error);
  }
});
router.get('/orchestra/insights', async (_req, res) => {
  try {
    const items = await listAutoLearnedInsights();
    return res.json({ items });
  } catch (error) {
    return failure(res, error);
  }
});
router.patch('/orchestra/insights/:id', requirePermission(Permission.AI_MANAGE), async (req, res) => {
  try {
    const { enabled } = req.body;
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ error: 'Tham số enabled phải là boolean' });
    }
    const item = await toggleAutoLearnedInsight(String(req.params.id), enabled);
    return res.json({ success: true, item });
  } catch (error) {
    return failure(res, error);
  }
});
router.delete('/orchestra/insights/:id', requirePermission(Permission.AI_MANAGE), async (req, res) => {
  try {
    await deleteAutoLearnedInsight(String(req.params.id));
    return res.json({ success: true });
  } catch (error) {
    return failure(res, error);
  }
});
router.post('/orchestra/learn-now', requirePermission(Permission.AI_MANAGE), async (_req, res) => {
  try {
    const config = await getAiConfig();
    const result = await runAutoLearningJob('manual', config.orchestraSettings.autoLearning);
    return res.json({ success: true, ...result });
  } catch (error) {
    return failure(res, error);
  }
});
router.get('/orchestra/learn-status', async (_req, res) => {
  try {
    return res.json(await getAutoLearningStatus());
  } catch (error) {
    return failure(res, error);
  }
});
router.post('/orchestra/learn-backfill', requirePermission(Permission.AI_MANAGE), async (req, res) => {
  try {
    const rawSince = typeof req.body?.since === 'string' ? req.body.since.trim() : '';
    const rawUntil = typeof req.body?.until === 'string' ? req.body.until.trim() : '';
    const workflowId = typeof req.body?.workflowId === 'string' ? req.body.workflowId.trim() : '';
    const since = new Date(rawSince.length === 10 ? `${rawSince}T00:00:00` : rawSince);
    if (!rawSince || Number.isNaN(since.getTime())) {
      return res.status(400).json({ error: 'Ngày bắt đầu backfill không hợp lệ.' });
    }
    const until = rawUntil
      ? new Date(rawUntil.length === 10 ? `${rawUntil}T23:59:59.999` : rawUntil)
      : undefined;
    if (until && Number.isNaN(until.getTime())) {
      return res.status(400).json({ error: 'Ngày kết thúc backfill không hợp lệ.' });
    }
    const settings = workflowId
      ? (await loadWorkflow(workflowId))?.orchestraSettings.autoLearning
      : (await getAiConfig()).orchestraSettings.autoLearning;
    if (!settings) {
      return res.status(404).json({ error: 'Không tìm thấy workflow.' });
    }
    const result = await runAutoLearningJob('backfill', settings, { since, until });
    return res.json({ success: true, ...result });
  } catch (error) {
    return failure(res, error);
  }
});
router.get('/models', async (_req, res) => {
  try {
    const config = await getAiConfig();
    const provider = config.provider || 'ollama';
    const url = getEffectiveBaseUrl(provider, config.ollamaUrl);
    return res.json({ ...await listAiModels({ provider, url, apiKey: config.apiKey }), provider });
  } catch (error) {
    return failure(res, error);
  }
});
router.post('/test-connection', requirePermission(Permission.AI_MANAGE), async (req, res) => {
  try {
    const url = typeof req.body?.url === 'string' ? req.body.url : null;
    const provider = typeof req.body?.provider === 'string' ? req.body.provider : 'ollama';
    let apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : null;
    if (apiKey && apiKey.includes('••••')) {
      const current = await getAiConfig().catch(() => null);
      apiKey = current?.apiKey || null;
    }
    const result = await testAiConnection({ provider, url, apiKey });
    return res.json(result);
  } catch (error) {
    return failure(res, error);
  }
});
router.get('/knowledge', async (_req, res) => {
  try {
    const documents = await prisma.aiKnowledgeDocument.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 200,
      include: { _count: { select: { chunks: true } } },
    });
    // Count each run once per document, even when several chunks were retrieved.
    const counts = documents.length
      ? await prisma.$queryRaw<{ documentId: string; retrievalCount: number }[]>(Prisma.sql`
          SELECT source->>'documentId' AS "documentId",
            COUNT(DISTINCT run.id)::int AS "retrievalCount"
          FROM "AiRun" run
          CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN jsonb_typeof(run.sources) = 'array' THEN run.sources ELSE '[]'::jsonb END
          ) AS source
          WHERE source->>'documentId' IN (${Prisma.join(documents.map((document) => document.id))})
          GROUP BY source->>'documentId'
        `)
      : [];
    const countByDocument = new Map(counts.map((row) => [row.documentId, row.retrievalCount]));
    return res.json(
      documents.map((document) => ({
        ...document,
        retrievalCount: countByDocument.get(document.id) ?? 0,
      })),
    );
  } catch (error) {
    return failure(res, error);
  }
});
router.get('/knowledge/:id', async (req, res) => {
  const page = Math.max(1, Math.min(1000000, Math.floor(Number(req.query.page) || 1)));
  const pageSize = [10, 25, 50].includes(Number(req.query.pageSize))
    ? Number(req.query.pageSize)
    : 10;
  const search = String(req.query.search || '')
    .trim()
    .slice(0, 200);
  try {
    const document = await prisma.aiKnowledgeDocument.findUnique({
      where: { id: String(req.params.id) },
      include: { _count: { select: { chunks: true } } },
    });
    if (!document) return res.status(404).json({ error: 'Không tìm thấy tài liệu.' });
    const where = {
      documentId: document.id,
      ...(search ? { content: { contains: search, mode: 'insensitive' as const } } : {}),
    };
    const [total, chunks] = await Promise.all([
      prisma.aiKnowledgeChunk.count({ where }),
      prisma.aiKnowledgeChunk.findMany({
        where,
        orderBy: { ordinal: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { id: true, ordinal: true, content: true },
      }),
    ]);
    return res.json({ document, chunks, total });
  } catch (error) {
    return failure(res, error);
  }
});
router.put(
  '/knowledge/:id/chunks/:chunkId',
  requirePermission(Permission.AI_MANAGE),
  async (req, res) => {
    const content = req.body?.content;
    const originalContent = req.body?.originalContent;
    if (typeof content !== 'string' || !content.trim() || typeof originalContent !== 'string')
      return res.status(400).json({ error: 'Nội dung chunk không được để trống.' });
    try {
      const result = await updateKnowledgeChunk(
        String(req.params.id),
        String(req.params.chunkId),
        content.trim(),
        originalContent,
      );
      clearAiCache();
      scheduleKnowledgeIndex();
      return res.json(result);
    } catch (error) {
      return failure(res, error);
    }
  },
);
router.post('/knowledge', requirePermission(Permission.AI_MANAGE), async (req, res) => {
  const parsed = knowledgeSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: 'Tài liệu cần tiêu đề và nội dung ít nhất 10 ký tự.' });
  try {
    const { title, content, enabled, chunkSettings } = parsed.data;
    const chunks = splitKnowledge(content, title, chunkSettings);
    if (!chunks.length)
      return res.status(400).json({ error: 'Tài liệu không còn nội dung sau khi xử lý.' });
    const result = await prisma.aiKnowledgeDocument.create({
      data: {
        title,
        content,
        chunkSettings,
        brand: '*',
        brandKey: '*',
        enabled,
        chunks: { create: chunks },
      },
    });
    clearAiCache();
    scheduleKnowledgeIndex();
    return res.status(201).json(result);
  } catch (error) {
    return failure(res, error);
  }
});
router.patch(
  '/knowledge/:id/enabled',
  requirePermission(Permission.AI_MANAGE),
  async (req, res) => {
    if (typeof req.body?.enabled !== 'boolean')
      return res.status(400).json({ error: 'Trạng thái tài liệu không hợp lệ.' });
    try {
      const result = await prisma.aiKnowledgeDocument.update({
        where: { id: String(req.params.id) },
        data: { enabled: req.body.enabled },
      });
      clearAiCache();
      return res.json(result);
    } catch (error) {
      return failure(res, error);
    }
  },
);
router.put('/knowledge/:id', requirePermission(Permission.AI_MANAGE), async (req, res) => {
  const parsed = knowledgeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Nội dung tài liệu không hợp lệ.' });
  try {
    const id = String(req.params.id);
    const { title, content, enabled, chunkSettings } = parsed.data;
    const chunks = splitKnowledge(content, title, chunkSettings);
    if (!chunks.length)
      return res.status(400).json({ error: 'Tài liệu không còn nội dung sau khi xử lý.' });
    const result = await prisma.$transaction(async (tx) => {
      await tx.aiKnowledgeChunk.deleteMany({ where: { documentId: id } });
      return tx.aiKnowledgeDocument.update({
        where: { id },
        data: {
          title,
          content,
          chunkSettings,
          brand: '*',
          brandKey: '*',
          enabled,
          embeddingStatus: 'pending',
          embeddingError: null,
          embeddingModel: null,
          indexingToken: null,
          indexingLeaseUntil: null,
          chunks: { create: chunks },
        },
      });
    });
    clearAiCache();
    scheduleKnowledgeIndex();
    return res.json(result);
  } catch (error) {
    return failure(res, error);
  }
});
router.post('/knowledge/:id/reindex', requirePermission(Permission.AI_MANAGE), async (req, res) => {
  const parsed = knowledgeReindexSchema.safeParse(req.body ?? {});
  if (!parsed.success)
    return res.status(400).json({
      error: 'Cấu hình Reindex không hợp lệ. Kiểm tra thiết lập chia đoạn và phiên bản tài liệu.',
    });
  try {
    const id = String(req.params.id);
    const result = await reindexKnowledgeDocument(id, parsed.data);
    clearAiCache();
    scheduleKnowledgeIndex();
    return res.json(result);
  } catch (error) {
    return failure(res, error);
  }
});
router.delete('/knowledge/:id', requirePermission(Permission.AI_MANAGE), async (req, res) => {
  try {
    await prisma.aiKnowledgeDocument.delete({ where: { id: String(req.params.id) } });
    clearAiCache();
    return res.json({ success: true });
  } catch (error) {
    return failure(res, error);
  }
});
router.post(
  '/test',
  requirePermission(Permission.AI_MANAGE),
  rateLimit({ windowMs: 60000, limit: 12, standardHeaders: true, legacyHeaders: false }),
  async (req, res) => {
    const parsed = aiTestInputSchema.safeParse(req.body);
    if (!parsed.success && parsed.error.issues.some((issue) => issue.path[0] === 'replyLanguage')) {
      return res.status(400).json({ error: 'Ngôn ngữ trả lời không hợp lệ.' });
    }
    if (
      !parsed.success ||
      !parsed.data.messages?.some(
        (message) => message.sender === 'customer' && message.content.trim(),
      )
    )
      return res.status(400).json({ error: 'Nhập nội dung khách hàng để thử AI.' });
    try {
      // Test always uses supplied sample messages; it never reads a real conversation or sends to Meta.
      const { customerId: _customerId, businessPhoneNumberId: _phoneId, ...sample } = parsed.data;
      if (req.get('accept')?.includes('application/x-ndjson')) {
        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders();
        const send = (event: AiTestEvent) => {
          if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(event)}\n`);
        };
        const steps = new Map<string, AiTraceStep>();
        const heartbeat = setInterval(() => send({ type: 'heartbeat' }), 15000);
        const stopHeartbeat = () => clearInterval(heartbeat);
        res.once('close', stopHeartbeat);
        try {
          const result = await generateNativeAi(sample, 'test', (step) => {
            steps.set(step.id, step);
            send({ type: 'step', step });
          });
          send({ type: 'result', result: { ...result } });
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Không chạy được thử AI.';
          for (const step of steps.values()) {
            if (step.status === 'running')
              send({ type: 'step', step: { ...step, status: 'error', detail: message } });
          }
          send({
            type: 'error',
            error: message,
            ...(error instanceof AiFailure
              ? { code: error.code, stage: error.stage, runId: error.runId }
              : {}),
          });
        } finally {
          stopHeartbeat();
          res.off('close', stopHeartbeat);
          res.end();
        }
        return;
      }
      return res.json(await generateNativeAi(sample, 'test'));
    } catch (error) {
      return failure(res, error);
    }
  },
);
router.get('/runs', requirePermission(Permission.AI_MANAGE), async (req, res) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(5, parseInt(String(req.query.limit || '20'), 10) || 20));
    const skip = (page - 1) * limit;

    const [total, items] = await prisma.$transaction([
      prisma.aiRun.count(),
      prisma.aiRun.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.json({
      items,
      total,
      page,
      limit,
      totalPages,
    });
  } catch (error) {
    return failure(res, error);
  }
});
router.post(
  '/retrieve',
  rateLimit({ windowMs: 60000, limit: 20, standardHeaders: true, legacyHeaders: false }),
  async (req, res) => {
    if (
      typeof req.body?.question !== 'string' ||
      !req.body.question.trim() ||
      req.body.question.length > 2000
    )
      return res.status(400).json({ error: 'Nhập câu hỏi hợp lệ.' });
    const parsed = generationInputSchema.pick({ messages: true }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Lịch sử hội thoại không hợp lệ.' });
    const question = conversationRetrievalQuery([
      ...(parsed.data.messages || []).slice(-14),
      { sender: 'customer', content: req.body.question },
    ]);
    try {
      return res.json({ sources: await retrieveKnowledge(question) });
    } catch (error) {
      return failure(res, error);
    }
  },
);
export default router;
