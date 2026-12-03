import { describe, expect, it } from 'vitest';
import {
  computeNextAutoLearnRun,
  cosineSimilarity,
  extractTurnPairFromHistory,
  maskPII,
  matchScenario,
  parseDistilledFaqJson,
} from './autoLearningService';
import { defaultAutoLearningSettings, defaultScenarios } from '../../../shared/aiOrchestraSettings';

describe('autoLearningService', () => {
  describe('maskPII', () => {
    it('masks Vietnamese phone numbers', () => {
      const text = 'Khách hỏi SĐT: 0987654321 hoặc +84912345678 để liên hệ';
      const masked = maskPII(text);
      expect(masked).not.toContain('0987654321');
      expect(masked).not.toContain('+84912345678');
      expect(masked).toContain('[SĐT]');
    });

    it('masks email addresses', () => {
      const text = 'Gửi báo giá qua email test.customer@gmail.com nhé';
      const masked = maskPII(text);
      expect(masked).not.toContain('test.customer@gmail.com');
      expect(masked).toContain('[EMAIL]');
    });

    it('masks bank accounts', () => {
      const text = 'Chuyển tiền vào số tài khoản 19036582491024 Techcombank nha';
      const masked = maskPII(text);
      expect(masked).not.toContain('19036582491024');
      expect(masked).toContain('[STK_NGÂN_HÀNG]');
    });
  });

  describe('matchScenario', () => {
    it('matches complaint scenario when complaint keywords are present', () => {
      const matched = matchScenario(
        { incomingText: 'Sản phẩm này bị lỗi rồi, tôi muốn hoàn tiền' },
        defaultScenarios,
      );
      expect(matched?.id).toBe('complaint_escalation');
      expect(matched?.actionType).toBe('escalate_human');
    });

    it('matches greeting scenario for first message or greeting words', () => {
      const matched = matchScenario(
        { incomingText: 'Xin chào shop ơi', isFirstMessage: true },
        defaultScenarios,
      );
      expect(matched?.id).toBe('greeting');
    });

    it('matches pricing scenario when customer asks for price', () => {
      const matched = matchScenario(
        { incomingText: 'Sản phẩm này giá bao nhiêu vậy shop?' },
        defaultScenarios,
      );
      expect(matched?.id).toBe('sales_closing');
    });

    it('falls back to knowledge fallback for general questions', () => {
      const matched = matchScenario(
        { incomingText: 'Bên mình có chi nhánh ở Cần Thơ không' },
        defaultScenarios,
      );
      expect(matched?.id).toBe('knowledge_fallback');
    });
  });

  describe('computeNextAutoLearnRun', () => {
    it('returns null when auto learning is disabled', () => {
      expect(
        computeNextAutoLearnRun({ ...defaultAutoLearningSettings, enabled: false }, null, 1_000_000),
      ).toBeNull();
    });

    it('schedules realtime runs using cooldownMinutes', () => {
      const now = 1_700_000_000_000;
      const settings = {
        ...defaultAutoLearningSettings,
        enabled: true,
        schedule: 'realtime' as const,
        cooldownMinutes: 15,
      };
      expect(computeNextAutoLearnRun(settings, null, now)).toBe(now);
      expect(computeNextAutoLearnRun(settings, now - 5 * 60_000, now)).toBe(now + 10 * 60_000);
    });

    it('schedules nightly runs at 02:00 next day after running today', () => {
      const now = new Date(2026, 11, 2, 10, 0, 0, 0).getTime();
      const ranAt = new Date(2026, 11, 2, 2, 5, 0, 0).getTime();
      const settings = {
        ...defaultAutoLearningSettings,
        enabled: true,
        schedule: 'nightly' as const,
      };
      const next = computeNextAutoLearnRun(settings, ranAt, now);
      expect(next).toBe(new Date(2026, 11, 3, 2, 0, 0, 0).getTime());
    });
  });

  describe('extractTurnPairFromHistory', () => {
    const t = (min: number) => new Date(1_700_000_000_000 + min * 60_000);

    it('groups consecutive customer and agent messages into one turn on the last agent message', () => {
      const history = [
        { id: 'c1', sender: 'customer', content: 'Chào shop', timestamp: t(0) },
        { id: 'c2', sender: 'customer', content: 'Sản phẩm A giá bao nhiêu ạ?', timestamp: t(1) },
        { id: 'a1', sender: 'agent', content: 'Dạ chào bạn', timestamp: t(2) },
        { id: 'a2', sender: 'agent', content: 'Sản phẩm A hiện có giá 450k nha bạn.', timestamp: t(3) },
      ];

      expect(extractTurnPairFromHistory(history, 'a1')).toBeNull();
      expect(extractTurnPairFromHistory(history, 'a2')).toEqual({
        question: 'Chào shop\nSản phẩm A giá bao nhiêu ạ?',
        answer: 'Dạ chào bạn\nSản phẩm A hiện có giá 450k nha bạn.',
        originMessageIds: ['a1', 'a2'],
      });
    });

    it('stops grouping across large time gaps', () => {
      const history = [
        { id: 'c1', sender: 'customer', content: 'Tin nhắn cũ hôm qua', timestamp: t(0) },
        { id: 'c2', sender: 'customer', content: 'Hôm nay còn hàng không shop?', timestamp: t(20) },
        { id: 'a1', sender: 'admin', content: 'Dạ mẫu đó bên mình còn sẵn hàng ạ.', timestamp: t(21) },
      ];

      expect(extractTurnPairFromHistory(history, 'a1')).toEqual({
        question: 'Hôm nay còn hàng không shop?',
        answer: 'Dạ mẫu đó bên mình còn sẵn hàng ạ.',
        originMessageIds: ['a1'],
      });
    });
  });

  describe('cosineSimilarity', () => {
    it('computes normalized cosine similarity accurately', () => {
      expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
      expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
      expect(cosineSimilarity([1, 1], [1, 1])).toBeCloseTo(1);
      expect(cosineSimilarity([], [])).toBe(0);
    });
  });

  describe('parseDistilledFaqJson', () => {
    it('parses fenced JSON into reusable FAQ pair', () => {
      const parsed = parseDistilledFaqJson(
        '```json\n{"reusable": true, "question": "Chính sách bảo hành?", "answer": "Bảo hành 12 tháng."}\n```',
      );
      expect(parsed).toEqual({
        reusable: true,
        question: 'Chính sách bảo hành?',
        answer: 'Bảo hành 12 tháng.',
      });
    });

    it('handles non-reusable turns and invalid JSON safely', () => {
      expect(
        parseDistilledFaqJson('{"reusable": false, "question": "", "answer": ""}'),
      ).toEqual({
        reusable: false,
        question: '',
        answer: '',
      });
      expect(parseDistilledFaqJson('not json')).toBeNull();
    });
  });
});
