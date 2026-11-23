import { z } from 'zod';
import { aiTestLanguages } from '../../../shared/aiTestLanguage';
import { SYSTEM_PROMPT_MAX_LENGTH } from '../../../shared/aiSystemPrompt';
import { retrievalModes, hybridStrategies } from '../../../shared/knowledgeRetrievalSettings';
import {
  defaultChunkSettings,
  chunkSettingsError,
  normalizeKnowledgeText,
} from '../../../shared/knowledgeChunking';
export { splitKnowledge, normalizeKnowledgeText } from '../../../shared/knowledgeChunking';

export const retrievalSettingsSchema = z.object({
  version: z.literal(2).optional(),
  mode: z.enum(retrievalModes),
  topK: z.number().int().min(1).max(20),
  scoreThresholdEnabled: z.boolean(),
  scoreThreshold: z.number().min(0).max(1),
  hybridStrategy: z.enum([...hybridStrategies, 'rerank']).optional(),
  semanticWeight: z.number().min(0).max(1).optional(),
  rerankEnabled: z.boolean().optional(),
  rerankModel: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[\w.:/-]+$/)
    .optional(),
});

export const chunkSettingsSchema = z
  .object({
    delimiter: z.string().max(100).default(defaultChunkSettings.delimiter),
    maxLength: z.number().int().min(64).max(10000).default(defaultChunkSettings.maxLength),
    overlap: z.number().int().min(0).default(defaultChunkSettings.overlap),
    normalizeWhitespace: z.boolean().default(defaultChunkSettings.normalizeWhitespace),
    removeUrlsAndEmails: z.boolean().default(defaultChunkSettings.removeUrlsAndEmails),
  })
  .refine((settings) => !chunkSettingsError(settings), {
    message: 'Thiết lập chia đoạn không hợp lệ.',
  });

export const aiProviders = [
  'ollama',
  'openai',
  'deepseek',
  'gemini',
  'groq',
  'custom',
] as const;
export type AiProvider = (typeof aiProviders)[number];

export const aiConfigSchema = z.object({
  provider: z.enum(aiProviders).optional(),
  apiKey: z
    .string()
    .trim()
    .max(1000)
    .nullable()
    .optional()
    .transform((val) => (val === undefined ? undefined : val ? val.trim() : null)),
  ollamaUrl: z
    .union([
      z
        .string()
        .trim()
        .url('Địa chỉ URL máy chủ Ollama không hợp lệ (cần bắt đầu bằng http:// hoặc https://).')
        .max(500),
      z.literal(''),
      z.null(),
    ])
    .optional()
    .transform((val) =>
      val === undefined ? undefined : val ? val.trim().replace(/\/+$/, '') : null,
    ),
  model: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[\w.:/-]+$/),
  embeddingModel: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[\w.:/-]+$/)
    .optional(),
  translationModel: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[\w.:/-]+$/)
    .optional(),
  suggestionsEnabled: z.boolean(),
  autoReplyEnabled: z.boolean(),
  autoReplyPhoneUpdates: z.record(z.string().regex(/^\d{1,100}$/), z.boolean()).optional(),
  ragEnabled: z.boolean(),
  timeoutMs: z.number().int().min(5000).max(120000),
  instructions: z.string().trim().max(6000),
  systemPromptTemplate: z
    .string()
    .trim()
    .min(1)
    .max(SYSTEM_PROMPT_MAX_LENGTH)
    .nullable()
    .optional(),
  retrievalSettings: retrievalSettingsSchema.optional(),
  aiProfile: z
    .object({
      name: z.string().trim().min(1).max(80),
      avatarUrl: z
        .string()
        .trim()
        .max(2000)
        .nullable()
        .refine((value) => !value || value.startsWith('/uploads/ai/'), {
          message: 'Ảnh đại diện phải được tải lên hệ thống.',
        }),
    })
    .optional(),
});
export const assistantConfigSchema = aiConfigSchema.pick({
  provider: true,
  apiKey: true,
  ollamaUrl: true,
  model: true,
  translationModel: true,
  suggestionsEnabled: true,
  autoReplyEnabled: true,
  autoReplyPhoneUpdates: true,
  timeoutMs: true,
  instructions: true,
  systemPromptTemplate: true,
  aiProfile: true,
});
export const ragConfigSchema = aiConfigSchema.pick({
  embeddingModel: true,
  ragEnabled: true,
  retrievalSettings: true,
  autoReplyPhoneUpdates: true,
});
export const autoReplyPhonesConfigSchema = aiConfigSchema
  .pick({ autoReplyPhoneUpdates: true })
  .required();

export const knowledgeSchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(10),
  chunkSettings: chunkSettingsSchema.default(defaultChunkSettings),
  enabled: z.boolean().default(true),
});
export const generationInputSchema = z.object({
  force: z.boolean().optional(),
  phone: z.string().trim().max(160).optional(),
  customerName: z.string().trim().max(160).optional(),
  customerId: z.string().trim().max(160).optional(),
  businessPhoneNumberId: z.string().trim().max(100).optional(),
  brandName: z.string().trim().max(120).optional(),
  messages: z
    .array(
      z.object({
        sender: z.enum(['customer', 'agent']),
        content: z.string().max(10000),
        timestamp: z.string().optional(),
      }),
    )
    .max(30)
    .optional(),
});
export type GenerationInput = z.infer<typeof generationInputSchema>;
export const aiTestInputSchema = generationInputSchema.extend({
  replyLanguage: z.enum(aiTestLanguages).optional(),
});
export type AiTestInput = z.infer<typeof aiTestInputSchema>;
export const aiOutputSchema = z
  .object({
    suggestions: z.array(z.string().trim().min(1).max(1200)).min(1).max(3),
    answer: z.string().trim().max(2000),
    shouldAutoReply: z.boolean(),
    sourceIds: z.array(z.string().max(100)).max(6),
    reason: z.string().trim().max(400),
  })
  .strict();

export class AiFailure extends Error {
  constructor(
    public code: string,
    public stage: string,
    message: string,
    public status = 502,
    public runId?: string,
  ) {
    super(message);
  }
}

const STOP_WORDS = new Set(
  'la va cua cho minh toi ban anh chi em oi da a co khong nay voi ve duoc the nao mot nhung cac hay thi khi xin chao shop hello hi please the a an of for and is are to in it this that i you can could would saya nak boleh dan ini tu'.split(
    ' ',
  ),
);
export function knowledgeQuery(text: string) {
  return [...new Set(normalizeKnowledgeText(text).match(/[\p{L}\p{N}]{2,}/gu) || [])]
    .filter((word) => !STOP_WORDS.has(word))
    .slice(0, 24)
    .join(' | ');
}
