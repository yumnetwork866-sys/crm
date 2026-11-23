import { prisma } from '../../lib/prisma';
import {
  defaultRetrievalSettings,
  resolveRetrievalSettings,
} from '../../../shared/knowledgeRetrievalSettings';
import {
  resolveOrchestraSettings,
} from '../../../shared/aiOrchestraSettings';

export interface EmbeddingSettings {
  model: string;
  dimensions: number;
  ollamaUrl?: string | null;
}
export const DEFAULT_EMBEDDING_MODEL = 'embeddinggemma:300m';
export const DEFAULT_EMBEDDING_DIMENSIONS = 768;
export const DEFAULT_TRANSLATION_MODEL = 'qwen3:14b';

export function getEffectiveOllamaUrl(customUrl?: string | null): string {
  const custom = customUrl?.trim();
  if (custom) return custom.replace(/\/+$/, '');
  return (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
}

export async function getOllamaUrl(): Promise<string> {
  try {
    const config = await prisma.aiConfiguration.findUnique({
      where: { id: 'default' },
      select: { ollamaUrl: true },
    });
    return getEffectiveOllamaUrl(config?.ollamaUrl);
  } catch {
    return getEffectiveOllamaUrl();
  }
}

export const DEFAULT_PROVIDER_URLS: Record<string, string> = {
  ollama: 'http://127.0.0.1:11434',
  openai: 'https://api.openai.com/v1',
  deepseek: 'https://api.deepseek.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  groq: 'https://api.groq.com/openai/v1',
};

export function getEffectiveBaseUrl(provider = 'ollama', customUrl?: string | null): string {
  const custom = customUrl?.trim();
  if (custom) return custom.replace(/\/+$/, '');
  if (provider === 'ollama') {
    return (process.env.OLLAMA_URL || DEFAULT_PROVIDER_URLS.ollama).replace(/\/+$/, '');
  }
  return (DEFAULT_PROVIDER_URLS[provider] || '').replace(/\/+$/, '');
}

export function maskApiKey(key?: string | null): string {
  if (!key) return '';
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export const getAiConfig = async () => {
  const config = await prisma.aiConfiguration.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      model: process.env.AI_CHAT_MODEL || 'gemma4:latest',
      embeddingModel: process.env.AI_EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL,
      translationModel: process.env.OLLAMA_TRANSLATION_MODEL?.trim() || DEFAULT_TRANSLATION_MODEL,
    },
  });
  const configuredMinimum = Number(process.env.AI_EMBEDDING_MIN_SCORE || '0.55');
  return {
    ...config,
    effectiveOllamaUrl: getEffectiveOllamaUrl(config.ollamaUrl),
    effectiveBaseUrl: getEffectiveBaseUrl(config.provider, config.ollamaUrl),
    retrievalSettings: resolveRetrievalSettings(config.retrievalSettings, {
      ...defaultRetrievalSettings,
      scoreThreshold:
        Number.isFinite(configuredMinimum) && configuredMinimum >= 0 && configuredMinimum <= 1
          ? configuredMinimum
          : 0.55,
    }),
    orchestraSettings: resolveOrchestraSettings(config.orchestraSettings),
  };
};
export async function getEmbeddingSettings(): Promise<EmbeddingSettings> {
  try {
    const config = await prisma.aiConfiguration.findUnique({
      where: { id: 'default' },
      select: { embeddingModel: true, embeddingDimensions: true, ollamaUrl: true },
    });
    return {
      model:
        config?.embeddingModel || process.env.AI_EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL,
      dimensions: config?.embeddingDimensions || DEFAULT_EMBEDDING_DIMENSIONS,
      ollamaUrl: config?.ollamaUrl,
    };
  } catch {
    return {
      model: process.env.AI_EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL,
      dimensions: DEFAULT_EMBEDDING_DIMENSIONS,
      ollamaUrl: null,
    };
  }
}

export async function getTranslationModel(): Promise<string> {
  try {
    const config = await prisma.aiConfiguration.findUnique({
      where: { id: 'default' },
      select: { translationModel: true },
    });
    return (
      config?.translationModel?.trim() ||
      process.env.OLLAMA_TRANSLATION_MODEL?.trim() ||
      DEFAULT_TRANSLATION_MODEL
    );
  } catch {
    return process.env.OLLAMA_TRANSLATION_MODEL?.trim() || DEFAULT_TRANSLATION_MODEL;
  }
}
