import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { KnowledgeRetrievalSettings } from './KnowledgeRetrievalSettings';
import { defaultRetrievalSettings } from '../../../shared/knowledgeRetrievalSettings';

function renderSettings(
  props: Parameters<typeof KnowledgeRetrievalSettings>[0] = {},
  availableModels?: string[],
) {
  const client = new QueryClient();
  if (availableModels)
    client.setQueryData(['ai', 'models'], {
      connected: true,
      models: availableModels,
      provider: 'ollama',
    });
  const html = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(KnowledgeRetrievalSettings, props),
    ),
  );
  return { html, fieldset: html.match(/<fieldset[^>]*>/)?.[0] || '' };
}

describe('retrieval settings availability', () => {
  it.each(['rrf', 'weighted'] as const)(
    'shows %s fusion and a separate rerank switch',
    (hybridStrategy) => {
      for (const rerankEnabled of [true, false]) {
        const { html } = renderSettings({
          settings: { ...defaultRetrievalSettings, hybridStrategy, rerankEnabled },
        });
        expect(html.match(/name="retrieval-strategy"/g)).toHaveLength(2);
        expect(html).toContain('Weighted Score');
        expect(html).toContain('RRF');
        expect(html).not.toContain('Tùy chọn nâng cao');
        const toggle = html.match(/<button[^>]*aria-label="Rerank Model"[^>]*>/)?.[0];
        expect(toggle).toContain(`aria-checked="${rerankEnabled}"`);
        expect(html.includes('id="retrieval-rerank-model"')).toBe(rerankEnabled);
      }
    },
  );
  it.each(['keyword', 'vector', 'hybrid'] as const)(
    'shows the configured rerank model for %s search',
    (mode) => {
      const { html } = renderSettings(
        {
          settings: {
            ...defaultRetrievalSettings,
            mode,
            rerankEnabled: true,
            hybridStrategy: 'rrf',
          },
        },
        ['qwen3:4b'],
      );
      expect(html).toContain('qwen3:4b');
      expect(html).toContain('Ngưỡng điểm rerank');
      expect(html).not.toContain('Chưa kết nối model rerank');
    },
  );
  it('only offers models reported by the configured server', () => {
    const { html } = renderSettings(
      { settings: { ...defaultRetrievalSettings, rerankEnabled: true } },
      ['remote-model'],
    );
    expect(html).toContain('remote-model');
    expect(html).not.toContain('qwen3:4b');
  });
  it.each([
    ['vector', 'Vector Search', 2],
    ['keyword', 'Full-Text Search', 1],
    ['hybrid', 'Hybrid Search', 3],
  ] as const)('shows controls only inside the selected %s method', (mode, label, ranges) => {
    const { html } = renderSettings({
      settings: { ...defaultRetrievalSettings, mode, hybridStrategy: 'weighted' },
      wide: true,
    });
    expect(html).toContain(`aria-label="Thiết lập ${label}"`);
    expect(html.match(/role="group"/g)).toHaveLength(1);
    expect(html.match(/type="range"/g)).toHaveLength(ranges);
  });
  it('uses the shared form without its own save button when controlled by the configuration page', () => {
    const { html, fieldset } = renderSettings({
      settings: { ...defaultRetrievalSettings, hybridStrategy: 'weighted', semanticWeight: 0.7 },
      onChange: () => undefined,
      formId: 'ai-configuration-form',
    });
    expect(fieldset).not.toContain('disabled');
    expect(html).not.toContain('Lưu retrieval settings');
    expect(html).toContain('form="ai-configuration-form"');
    expect(html).toContain('SEMANTIC 0.70');
  });
  it('allows editing defaults when a loaded API response omits retrieval settings', () => {
    const { html, fieldset } = renderSettings({ settings: undefined, loading: false });
    expect(fieldset).not.toContain('disabled');
    expect(html).toContain('Weighted Score');
    expect(html).toContain('Full-Text Search');
  });
  it('allows editing a loaded configuration', () => {
    expect(renderSettings({ settings: defaultRetrievalSettings }).fieldset).not.toContain(
      'disabled',
    );
  });
  it('locks controls while loading and explains the state', () => {
    const { html, fieldset } = renderSettings({ loading: true });
    expect(fieldset).toContain('disabled');
    expect(html).toContain('Đang tải retrieval settings');
  });
  it('preserves permission restrictions', () => {
    expect(
      renderSettings({ settings: defaultRetrievalSettings, disabled: true }).fieldset,
    ).toContain('disabled');
  });
  it('reports loading errors with a retry action', () => {
    const { html, fieldset } = renderSettings({
      loadError: 'Lỗi kết nối',
      onRetry: () => undefined,
    });
    expect(fieldset).toContain('disabled');
    expect(html).toContain('Lỗi kết nối');
    expect(html).toContain('Thử lại');
  });
});
