import { AiFailure } from './contracts';
import { getEffectiveOllamaUrl, getOllamaUrl, getEffectiveBaseUrl } from './aiSettings';

export const PROVIDER_DEFAULT_MODELS: Record<string, string[]> = {
  openai: ['gpt-4o-mini', 'gpt-4o', 'o3-mini', 'gpt-4-turbo'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  gemini: ['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-1.5-pro'],
  groq: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'mixtral-8x7b-32768'],
};

export interface ListModelsOptions {
  provider?: string;
  url?: string | null;
  apiKey?: string | null;
}

async function resolveOllamaUrl(customUrl?: string | null): Promise<string> {
  if (customUrl !== undefined && customUrl !== null) {
    return getEffectiveOllamaUrl(customUrl);
  }
  return getOllamaUrl();
}

export async function listAiModels(param?: string | null | ListModelsOptions) {
  const options: ListModelsOptions =
    typeof param === 'string' || param === null || param === undefined ? { url: param } : param;

  const provider = options.provider || 'ollama';

  if (provider !== 'ollama') {
    const targetUrl = getEffectiveBaseUrl(provider, options.url);
    try {
      const res = await fetch(`${targetUrl}/models`, {
        headers: options.apiKey ? { Authorization: `Bearer ${options.apiKey}` } : {},
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data?.data)) throw new Error('Danh sách model không hợp lệ');
      const models = data.data
        .map((model: { id?: string } | null) => model?.id)
        .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0);
      return {
        connected: true,
        url: targetUrl,
        models: [...new Set<string>(models)],
        embeddingModels: [] as string[],
        error: null as string | null,
      };
    } catch {
      return {
        connected: false,
        url: targetUrl,
        models: [] as string[],
        embeddingModels: [] as string[],
        error: 'Không tải được danh sách model từ Base URL.',
      };
    }
  }

  const targetUrl = await resolveOllamaUrl(options.url);
  try {
    const res = await fetch(`${targetUrl}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const models: { name: string; capabilities?: string[] }[] = await Promise.all(
      (Array.isArray(data.models) ? data.models : []).map(
        async (model: { name: string; capabilities?: string[] }) => {
          if (model.capabilities) return model;
          try {
            const details = await fetch(`${targetUrl}/api/show`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ model: model.name }),
              signal: AbortSignal.timeout(5000),
            });
            if (!details.ok) return model;
            return {
              ...model,
              capabilities: (await details.json()).capabilities as string[] | undefined,
            };
          } catch {
            return model;
          }
        },
      ),
    );
    return {
      connected: true,
      url: targetUrl,
      models: models
        .filter((model) => !model.capabilities?.includes('embedding'))
        .map((model) => model.name) as string[],
      embeddingModels: models
        .filter((model) => model.capabilities?.includes('embedding'))
        .map((model) => model.name) as string[],
      error: null as string | null,
    };
  } catch {
    return {
      connected: false,
      url: targetUrl,
      models: [] as string[],
      embeddingModels: [] as string[],
      error: 'Không kết nối được Ollama. Kiểm tra dịch vụ và OLLAMA_URL trên backend.',
    };
  }
}

export async function testOllamaConnection(customUrl?: string | null) {
  const targetUrl = await resolveOllamaUrl(customUrl);
  try {
    const res = await fetch(`${targetUrl}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      return {
        connected: false,
        url: targetUrl,
        count: 0,
        models: [] as string[],
        error: `Ollama phản hồi mã HTTP ${res.status} (${res.statusText || 'Lỗi'}).`,
      };
    }
    const data = await res.json();
    const modelList = Array.isArray(data.models)
      ? (data.models.map((m: { name: string }) => m.name).filter(Boolean) as string[])
      : [];
    return {
      connected: true,
      url: targetUrl,
      count: modelList.length,
      models: modelList,
      message: `Kết nối thành công! Tìm thấy ${modelList.length} model.`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const isTimeout =
      message.includes('timeout') ||
      (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'));
    return {
      connected: false,
      url: targetUrl,
      count: 0,
      models: [] as string[],
      error: isTimeout
        ? 'Kết nối quá thời gian chờ (Timeout sau 5s). Vui lòng kiểm tra lại IP, cổng 11434 và tường lửa.'
        : `Không kết nối được Ollama: ${message}`,
    };
  }
}

export async function testAiConnection(options: {
  provider?: string;
  url?: string | null;
  apiKey?: string | null;
}) {
  const provider = options.provider || 'ollama';
  if (provider === 'ollama') {
    return testOllamaConnection(options.url);
  }

  const targetUrl = getEffectiveBaseUrl(provider, options.url);
  const apiKey = options.apiKey?.trim();
  if (!apiKey && provider !== 'custom') {
    return {
      connected: false,
      url: targetUrl,
      count: 0,
      models: [],
      error: 'Vui lòng nhập API Key để kiểm tra kết nối.',
    };
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  try {
    const res = await fetch(`${targetUrl}/models`, {
      headers,
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      const data = await res.json().catch(() => null);
      const modelList = Array.isArray(data?.data)
        ? (data.data.map((m: { id?: string }) => m.id).filter(Boolean) as string[])
        : PROVIDER_DEFAULT_MODELS[provider] || [];
      return {
        connected: true,
        url: targetUrl,
        count: modelList.length,
        models: modelList,
        message: `Kết nối thành công tới ${provider.toUpperCase()}!`,
      };
    }

    if (res.status === 401) {
      return {
        connected: false,
        url: targetUrl,
        count: 0,
        models: [],
        error: 'API Key không chính xác hoặc đã hết hạn (HTTP 401).',
      };
    }

    if (res.status === 403) {
      return {
        connected: false,
        url: targetUrl,
        count: 0,
        models: [],
        error: 'Tài khoản không có quyền truy cập hoặc bị giới hạn (HTTP 403).',
      };
    }

    return {
      connected: false,
      url: targetUrl,
      count: 0,
      models: [],
      error: `Nhà cung cấp phản hồi mã HTTP ${res.status} (${res.statusText || 'Lỗi'}).`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const isTimeout =
      message.includes('timeout') ||
      (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'));
    return {
      connected: false,
      url: targetUrl,
      count: 0,
      models: [],
      error: isTimeout
        ? 'Kết nối quá thời gian chờ (Timeout sau 6s). Vui lòng kiểm tra lại URL hoặc mạng.'
        : `Không thể kết nối: ${message}`,
    };
  }
}

export async function requireInstalledEmbeddingModel(model: string, customUrl?: string | null) {
  const models = await listAiModels(customUrl);
  if (!models.connected)
    throw new AiFailure(
      'EMBEDDING_UNAVAILABLE',
      'configuration',
      models.error || 'Không kết nối được Ollama.',
      503,
    );
  if (!models.embeddingModels.includes(model))
    throw new AiFailure(
      'INVALID_EMBEDDING_MODEL',
      'configuration',
      'Chọn model embedding đã được cài trên Ollama.',
      400,
    );
}
