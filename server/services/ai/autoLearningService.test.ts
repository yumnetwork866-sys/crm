import { describe, expect, it } from 'vitest';
import { computeNextAutoLearnRun, maskPII, matchScenario } from './autoLearningService';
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
});
