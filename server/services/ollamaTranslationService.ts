import { getOllamaUrl, getTranslationModel } from './ai/aiSettings';

const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
const DEFAULT_TRANSLATION_MODEL = 'qwen3:14b';
const DEFAULT_TRANSLATION_TIMEOUT_MS = 90_000;

const TARGET_LANGUAGES = {
  vi: 'Vietnamese',
  en: 'English',
  ms: 'Malay',
  'zh-Hans': 'Chinese (Simplified)',
  ja: 'Japanese',
  ko: 'Korean',
  th: 'Thai',
} as const;

export type TranslationTargetLanguage = keyof typeof TARGET_LANGUAGES;

interface OllamaChatResponse {
  message?: {
    content?: string;
  };
  error?: string;
}

export interface TranslationResult {
  translation: string;
  targetLanguage: TranslationTargetLanguage;
  model: string;
}

const VIETNAMESE_MARKS = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;
const VIETNAMESE_WORDS = /\b(?:không|được|mình|bạn|anh|chị|em|cảm|ơn|giá|giao|hàng|sản phẩm|bao nhiêu|nhé|ạ)\b/gi;

export function isLikelyVietnamese(text: string): boolean {
  if (VIETNAMESE_MARKS.test(text)) return true;
  return (text.match(VIETNAMESE_WORDS) || []).length >= 2;
}

const readPositiveInteger = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

export function normalizeTranslation(value: string): string {
  let cleaned = value
    .trim()
    .replace(/^```(?:\w+)?\s*/i, '')
    .replace(/\s*```$/, '')
    .replace(/^(?:translation|bản dịch|dịch|nghĩa)\s*:\s*/i, '')
    .trim();

  // Strip wrapping quotes if any
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'")) ||
    (cleaned.startsWith('“') && cleaned.endsWith('”'))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  // Filter out meta-disclaimers where the model asks for context or explains why it cannot translate
  const disclaimerPatterns = [
    /^(?:vui lòng|xin vui lòng|hãy|bạn vui lòng)\s+(?:cung cấp|cho biết)\s+thêm\s+(?:thông tin|ngữ cảnh)[\s\S]*/i,
    /^(?:không có ngữ cảnh cụ thể|do không có ngữ cảnh|thiếu ngữ cảnh)[\s\S]*/i,
    /^(?:tôi cần thêm thông tin|tôi không thể dịch|cần thêm ngữ cảnh)[\s\S]*/i,
    /^(?:please provide more context|without more context|could you provide)[\s\S]*/i,
  ];

  for (const pattern of disclaimerPatterns) {
    if (pattern.test(cleaned)) {
      // Try to extract a quoted translation or text after colon if present
      const candidate = cleaned.match(/(?:[:：]|\bnghĩa là\b)\s*["“']?([^"”'\n\r*]+)["”']?/i);
      if (candidate && candidate[1].trim()) {
        cleaned = candidate[1].trim();
      } else {
        cleaned = '';
      }
      break;
    }
  }

  // Remove trailing conversational notes
  cleaned = cleaned
    .replace(/\n+(?:vui lòng|xin vui lòng)\s+(?:cung cấp|cho biết)\s+thêm\s+(?:thông tin|ngữ cảnh)[\s\S]*$/i, '')
    .trim();

  return cleaned;
}

export function buildTranslationPrompt({
  text,
  targetName,
  targetLanguage,
}: {
  text: string;
  targetName: string;
  targetLanguage: string;
}): string {
  if (targetLanguage === 'vi') {
    return `Bạn là hệ thống dịch tự động tin nhắn khách hàng WhatsApp chuyên nghiệp sang Tiếng Việt.
Ngữ cảnh: Cuộc trò chuyện tư vấn bán hàng, chăm sóc khách hàng (mỹ phẩm, chăm sóc da, đơn hàng, vận chuyển...).
Đặc điểm tin nhắn gốc: Thường là tiếng lóng, viết tắt, ngôn ngữ chat đời thường (đặc biệt là tiếng Mã Lai / Malay / Manglish, Tiếng Anh, Tiếng Indonesia...).
Một số từ viết tắt/tiếng lóng Mã Lai thường gặp:
- "je" / "jer" = sahaja (chỉ... thôi)
- "sambung" = dùng tiếp, tiếp tục, mua thêm
- "nak" = muốn, cần
- "tak" / "x" = không
- "sama" / "yang sama" = loại giống vậy, cái như cũ, cùng loại
- "dh" / "dah" = đã, rồi
- "tq" / "ty" = cảm ơn
- "pm" = nhắn tin
- "cod" = giao hàng thu tiền tận nơi

QUY TẮC BẮT BUỘC:
1. Dịch trực tiếp, tự nhiên và ngắn gọn theo văn phong tư vấn bán hàng.
2. Tuyệt đối KHÔNG giải thích, KHÔNG thêm ghi chú.
3. Tuyệt đối KHÔNG hỏi lại (như "Vui lòng cung cấp thêm thông tin...", "Cần thêm ngữ cảnh...").
4. Tuyệt đối KHÔNG đưa ra danh sách các khả năng hoặc giả định ("Nếu...", "*"). Hãy luôn chọn một cách dịch phù hợp nhất.
5. Chỉ trả về DUY NHẤT nội dung bản dịch Tiếng Việt.

Tin nhắn cần dịch:
"""
${text}
"""`;
  }

  return `You are a professional translator for WhatsApp customer chat messages translating into ${targetName} (${targetLanguage}).
Context: E-commerce customer support (skincare, cosmetics, product inquiries, orders, shipping).
The source text often contains casual chat, slang, and abbreviations (especially Malay, Manglish, Indonesian, English).

STRICT RULES:
1. Translate directly, naturally, and concisely into ${targetName}.
2. Do NOT add any explanations, notes, or conversational greetings.
3. NEVER ask questions back or ask for more context.
4. NEVER provide multiple possibilities, bullets, or hypothetical options ("If...", "Depending on..."). Pick the single most natural translation.
5. Output ONLY the raw ${targetName} translation text.

Text to translate:
"""
${text}
"""`;
}

export async function translateWithOllama(input: {
  text: string;
  targetLanguage?: string;
}): Promise<TranslationResult> {
  const text = input.text.trim();
  if (!text) throw new Error('Nội dung cần dịch đang trống.');
  if (text.length > 5_000) throw new Error('Tin nhắn vượt quá giới hạn 5.000 ký tự.');

  const targetLanguage = (input.targetLanguage || 'vi') as TranslationTargetLanguage;
  const targetName = TARGET_LANGUAGES[targetLanguage];
  if (!targetName) throw new Error('Ngôn ngữ đích chưa được hỗ trợ.');

  const baseUrl = await getOllamaUrl();
  const model = await getTranslationModel();
  const timeoutMs = readPositiveInteger(
    process.env.OLLAMA_TRANSLATION_TIMEOUT_MS,
    DEFAULT_TRANSLATION_TIMEOUT_MS,
  );
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const prompt = buildTranslationPrompt({ text, targetName, targetLanguage });

  try {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        stream: false,
        keep_alive: '10m',
        options: { temperature: 0 },
      }),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => ({})) as OllamaChatResponse;
    if (!response.ok) {
      throw new Error(payload.error || `Ollama phản hồi mã lỗi ${response.status}.`);
    }

    const translation = normalizeTranslation(payload.message?.content || '');
    if (!translation) throw new Error('Ollama không trả về nội dung bản dịch.');

    return { translation, targetLanguage, model };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(
        `Ollama dịch quá thời gian chờ ${Math.round(timeoutMs / 1000)} giây.`,
        { cause: error },
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

