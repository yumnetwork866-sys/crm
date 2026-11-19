export const aiTestLanguages = ['vi', 'en', 'ms-MY'] as const;
export type AiTestLanguage = (typeof aiTestLanguages)[number];

export const aiTestLanguageLabels: Record<AiTestLanguage, string> = {
  vi: 'Tiếng Việt',
  en: 'Tiếng Anh',
  'ms-MY': 'Tiếng Malaysia',
};
